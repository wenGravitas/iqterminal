import {historyScheduler} from './history-scheduler';
import {sharedDemand} from '../history/budget';
import {coarsenMapCells,compactMapColumns} from '../liquidation-map/lod';
import { mapSettings, type MapSettings, type MapPayload, type MapBatch } from '../liquidation-map/model';
class MapCapacity extends Error { constructor(message:string,readonly exhausted=false){super(message);} }
const MAX_PAYLOAD_BYTES=8*1024*1024;
const MAX_RESIDENT_BYTES=16*1024*1024; // one v2 window; total cache stays 32MiB
const MAX_CELLS=100000;
// Alignment can expand a seven-day viewport by one tile. Page time ranges
// within the API limit while retaining both edge tiles.
function boundedSegments(segments:Array<{from:number;to:number;after:number}>,resolution:number){
    const span=Math.floor(7*86400000/resolution)*resolution;
    return segments.flatMap(segment=>{
        const parts:Array<typeof segment>=[];
        for(let from=segment.from;from<segment.to;from+=span)parts.push({...segment,from,to:Math.min(segment.to,from+span)});
        return parts;
    });
}
// V2 keeps mandatory boundaries. Estimate resident objects, not repeated JSON
// property names; cell strings are explicitly interned below. Conservative V8
// object/number/array allowance, with column metadata counted in full.
const columnBytes=(column:MapPayload['columns'][number],profile=false)=>JSON.stringify({...column,cells:[],scenarioCatalog:undefined,quality:undefined}).length*2+column.cells.length*8;
interface Client {
    from: number;
    to: number;
    settings: MapSettings;
    pending: boolean;
    dirty: boolean;
    running?: boolean;
    revision?: number;
    queued?: MapBatch;
    onProgress?: (payload:MapPayload)=>void;
}
/** Shared worker acquisition: visual filters do not change the server model. */
export class LiquidationMapService {
    private clients = new Map<string, Client>();
    private cache = new Map<string, {
        at: number;
        payload: MapPayload;
    }>();
    private cacheBytes = 0;
    private learnedLod = new Map<number,{resolution:number;span:number}>();
    private generation = 0;
    private boundaryHistory=false;
    private learnedSpan=new Map<string,number>();
    private learnedPriceWidth=new Map<number,number>();
    private disposed = false;
    private sizes = new Map<string, number>();
    private flights = new Map<string, Promise<MapPayload>>();
    private progress = new Map<string, Set<(payload: MapPayload) => void>>();
    private timer?: ReturnType<typeof setInterval>;
    private abort = new AbortController();
    constructor(private emit: (event: MapBatch) => void) { }
    subscribe(id: string, from: number, to: number, settings: MapSettings) {
        if(this.disposed)return;
        const existing=this.clients.get(id);
        if(existing){
            // Small live-edge movements can use correctly timestamped overlapping history.
            // Fence disjoint navigation and grid changes without starving a moving chart.
            const superseded=to<=existing.from||from>=existing.to||settings.priceWidth!==existing.settings.priceWidth||settings.resolution!==existing.settings.resolution;
            if(superseded){existing.revision=(existing.revision??0)+1;existing.queued=undefined;}
            existing.from=from;existing.to=to;existing.settings=mapSettings(settings);existing.dirty=true;}
        else {if(this.clients.size>=8)return;this.clients.set(id,{from,to,settings:mapSettings(settings),pending:false,dirty:true});}
        if(!this.timer)this.timer=setInterval(()=>{for(const c of this.clients.values())c.dirty=true;void this.flush();},10000);
        void this.flush();
    }
    ack(id: string) { const c = this.clients.get(id); if (c) {
        c.pending = false;
        if(c.queued){const batch=c.queued;c.queued=undefined;this.deliver(id,c,batch);}
        else if (c.dirty)
            void this.flush();
    } }
    unsubscribe(id: string) {
        const listener=this.clients.get(id)?.onProgress;
        if(listener)for(const listeners of this.progress.values())listeners.delete(listener);
        this.clients.delete(id); if (!this.clients.size) {
        clearInterval(this.timer);
        this.timer = undefined;
        this.abort.abort();
        this.abort = new AbortController();
        this.flights.clear();
        this.progress.clear();
    } }
    private async read(c: Client, progress?: (payload: MapPayload) => void, active:()=>boolean=()=>true) {
        // Freeze a request while viewport/settings updates queue behind its ACK.
        const acquisitionStarted=performance.now();let lodAttempts=0;
        const signal=this.abort.signal,requestedWidth=c.settings.priceWidth,request={...c,settings:{...c.settings,priceWidth:this.learnedPriceWidth.get(c.settings.priceWidth)??c.settings.priceWidth}}, learned=this.learnedLod.get(c.settings.priceWidth);
        const end=Math.min(c.to,Date.now()+c.settings.resolution);
        const span=Math.max(1,Math.min(end-c.from,c.settings.lookback));
        const spanKey=`${c.settings.priceWidth}:${c.settings.resolution}`,knownSpan=this.learnedSpan.get(spanKey);
        let admittedSpan=Math.min(span,knownSpan??span),limited=admittedSpan<span;
        if(limited)request.from=Math.max(request.from,end-admittedSpan);
        const publish=progress;
        let minimum=learned?Math.min(3600000,c.settings.resolution*Math.ceil(learned.resolution*span/learned.span/c.settings.resolution)):0;
        for(;;){
            if(!active()||signal.aborted||this.disposed)throw Error('Liquidation Map request canceled');
            try{
                lodAttempts++;let payload=await this.readLevel(request,minimum,publish);
                if(limited){payload={...payload,historyLimited:true};if(!this.disposed&&!signal.aborted){this.learnedSpan.delete(spanKey);this.learnedSpan.set(spanKey,admittedSpan);while(this.learnedSpan.size>12)this.learnedSpan.delete(this.learnedSpan.keys().next().value!);}}
                if(minimum&&!this.disposed){this.learnedLod.delete(request.settings.priceWidth);this.learnedLod.set(request.settings.priceWidth,{resolution:payload.resolution,span});while(this.learnedLod.size>12)this.learnedLod.delete(this.learnedLod.keys().next().value!);}
                if(payload.priceWidth>requestedWidth){this.learnedPriceWidth.delete(requestedWidth);this.learnedPriceWidth.set(requestedWidth,payload.priceWidth);while(this.learnedPriceWidth.size>12)this.learnedPriceWidth.delete(this.learnedPriceWidth.keys().next().value!);}
                return payload.acquisition?{...payload,acquisition:{...payload.acquisition,attemptWorkerElapsedMs:payload.acquisition.workerElapsedMs,workerElapsedMs:performance.now()-acquisitionStarted,lodAttempts}}:payload;
            }catch(error){
                if(!(error instanceof MapCapacity)||this.disposed||signal.aborted)throw error;
                // Local spatial coarsening already exhausted the same bounded window.
                // Re-downloading it at another starting width cannot fix that. Retain
                // the right edge of the requested view and report limited coverage.
                if(error.exhausted){
                    if(admittedSpan<=60000)throw Error('Liquidation Map history capacity; reduce price detail');
                    admittedSpan=Math.max(60000,Math.floor(admittedSpan/2));
                    request.from=Math.max(c.from,end-admittedSpan);limited=true;minimum=0;
                    continue;
                }
                // Mandatory v2 boundaries cannot be removed by time downsampling.
                // Coarsen the absolute price grid instead, without losing stock or ends.
                if(this.boundaryHistory&&request.settings.priceWidth<10000){request.settings={...request.settings,priceWidth:Math.min(10000,request.settings.priceWidth*2)};continue;}
                if(this.boundaryHistory)throw Error('Liquidation Map boundary budget exceeded; shorten lookback');
                const resolution=Math.min(3600000,Math.max(minimum,request.settings.resolution*Math.max(1,Math.ceil(span/(64*request.settings.resolution)))));
                if(resolution>=3600000)throw Error('Liquidation Map tile budget exceeded; shorten lookback or increase price grouping');
                minimum=Math.min(3600000,resolution*2);
            }
        }
    }
    private async readLevel(c: Client, minimumResolution:number, progress?: (payload: MapPayload) => void) {
        const started=performance.now();
        const instrument=import.meta.env.VITE_DIAGNOSTICS==='1';
        if (import.meta.env.VITE_DATA_MODE !== 'staging')
            throw Error('Liquidation Map requires the shared staging backend');
        const settings=c.settings;
        const requested = settings.resolution;
        const end = Math.min(c.to, Date.now() + requested), start = Math.max(0, c.from, end - settings.lookback);
        if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end)throw Error('No recorded Liquidation Map time range in this viewport');
        // Time LOD is an as-of stock snapshot, never a sum through time. Bound
        // the visible window to roughly 64 columns before requesting detail.
        const resolution = Math.min(3600000, Math.max(minimumResolution, requested * Math.max(1, Math.ceil((end - start) / (64 * requested)))));
        const to = Math.ceil(end / resolution) * resolution, from = Math.max(0, Math.floor(start / resolution) * resolution);
        const key = `${from}:${to}:${resolution}:${settings.priceWidth}`;
        const exact = this.cache.get(key);
        const compatible = [...this.cache.values()].filter(item => item.payload.resolution === resolution && item.payload.priceWidth === settings.priceWidth && item.payload.from < to && item.payload.to > from);
        const cached = exact ?? compatible.sort((a,b) => Math.min(b.payload.to,to)-Math.max(b.payload.from,from) - (Math.min(a.payload.to,to)-Math.max(a.payload.from,from)))[0];
        const fresh = cached && Date.now() - cached.at < 10000;
        if (fresh && cached.payload.from <= from && cached.payload.to >= to)
            return { ...cached.payload, from, to, ...(instrument?{acquisition:{workerElapsedMs:performance.now()-started,requests:0,headersMs:0,bodyMs:0,decodeMs:0,bytes:0,cache:'warm' as const}}:{}) };
        const existing = this.flights.get(key);
        if (existing) {
            const listeners=this.progress.get(key);
            if(progress)listeners?.add(progress);
            try{return await existing;}finally{if(progress)listeners?.delete(progress);}
        }
        if(this.flights.size>=8)throw Error('Liquidation Map request capacity; retrying');
        const listeners=new Set<(payload:MapPayload)=>void>();
        if(progress)listeners.add(progress);
        this.progress.set(key,listeners);
        const signal=this.abort.signal;
        const task = (async () => {
            let generation=this.generation;
            const timings={workerElapsedMs:0,requests:0,headersMs:0,bodyMs:0,decodeMs:0,bytes:0,cache:'network' as const,serverTimings:[] as string[]};
            const columns = new Map<number,MapPayload['columns'][number]>();
            let activeWidth=cached?.payload.priceWidth??settings.priceWidth;
            const sizesByColumn=new Map<number,number>(),strings=new Map<string,string>(),metadata=new Map<string,unknown>(),cellPool=new Map<string,MapPayload['columns'][number]['cells'][number]>();let cellBytes=0,stringBytes=0,retainedBytes=0,cellCount=0;
            const intern=(column:MapPayload['columns'][number])=>{for(const key of ['scenarioCatalog','quality'] as const){const value=column[key];if(!value)continue;const id=JSON.stringify(value);let shared=metadata.get(id);if(shared===undefined){shared=value;metadata.set(id,value);stringBytes+=128+id.length*2;}(column as unknown as Record<string,unknown>)[key]=shared;}for(const cell of column.cells)for(const [key,value] of Object.entries(cell))if(typeof value==='string'){let shared=strings.get(value);if(shared===undefined){strings.set(value,value);shared=value;stringBytes+=40+value.length*2;}(cell as unknown as Record<string,unknown>)[key]=shared;}column.cells=column.cells.map(cell=>{const id=JSON.stringify(cell),shared=cellPool.get(id);if(shared)return shared;cellPool.set(id,cell);cellBytes+=392;return cell;});};
            const append=(items:MapPayload['columns'])=>{for(let column of items){
                const old=columns.get(column.availableAt);if(old&&old.revision>column.revision)continue;
                if(this.boundaryHistory){if(activeWidth>settings.priceWidth)column={...column,cells:coarsenMapCells(column.cells,activeWidth)};intern(column);}
                const bytes=this.boundaryHistory?columnBytes(column):JSON.stringify(column).length*2;
                retainedBytes+=bytes-(sizesByColumn.get(column.availableAt)??0);cellCount+=column.cells.length-(old?.cells.length??0);
                columns.set(column.availableAt,column);sizesByColumn.set(column.availableAt,bytes);
                while(retainedBytes+stringBytes+cellBytes>(this.boundaryHistory?MAX_RESIDENT_BYTES:MAX_PAYLOAD_BYTES)-65536||cellCount>MAX_CELLS||columns.size>2048){
                    if(this.boundaryHistory){
                        const compact=compactMapColumns([...columns.values()],resolution);
                        if(compact.length<columns.size){columns.clear();sizesByColumn.clear();cellPool.clear();cellBytes=0;retainedBytes=0;cellCount=0;for(const row of compact){intern(row);const size=columnBytes(row);columns.set(row.availableAt,row);sizesByColumn.set(row.availableAt,size);retainedBytes+=size;cellCount+=row.cells.length;}if(retainedBytes+stringBytes+cellBytes<MAX_RESIDENT_BYTES-65536&&cellCount<=MAX_CELLS&&columns.size<=2048)break;}
                    }
                    if(!this.boundaryHistory||activeWidth*2>10000)throw new MapCapacity('Liquidation Map retained tile budget',this.boundaryHistory);
                    activeWidth*=2;retainedBytes=0;cellCount=0;sizesByColumn.clear();cellPool.clear();cellBytes=0;
                    for(const [at,previous] of columns){const grouped={...previous,cells:coarsenMapCells(previous.cells,activeWidth)};intern(grouped);const size=columnBytes(grouped);columns.set(at,grouped);sizesByColumn.set(at,size);retainedBytes+=size;cellCount+=grouped.cells.length;}
                }
                if(columns.size>2048)throw new MapCapacity('Liquidation Map retained column budget',this.boundaryHistory);
            }};
            if(cached)append(cached.payload.columns);
            let segments: Array<{from:number;to:number;after:number}> = [];
            if (!cached) segments.push({from,to,after:0});
            else {
                if (from < cached.payload.from) segments.push({from,to:Math.min(to,cached.payload.from),after:0});
                if (to > cached.payload.to) segments.push({from:Math.max(from,cached.payload.to),to,after:0});
                if (!fresh) segments.push({from:Math.max(from,cached.payload.from),to:Math.min(to,cached.payload.to),after:cached.payload.head});
            }
            segments=boundedSegments(segments,resolution);
            let head: number | undefined, payload = cached?.payload, reset = false;
            let lastProgress=-Infinity;
            const snapshot=(page:MapPayload):MapPayload=>({...page,generation,from,to,resolution,priceWidth:activeWidth,
                profile:page.profile&&this.boundaryHistory?{...page.profile,cells:coarsenMapCells(page.profile.cells,activeWidth)}:page.profile,
                columns:[...columns.values()].sort((a,b)=>a.availableAt-b.availableAt)});
            for (let segmentIndex=0; segmentIndex<segments.length; segmentIndex++) {
                const segment = segments[segmentIndex];
                let after = segment.after;
                while (true) {
                    const params = new URLSearchParams({from:String(segment.from),to:String(segment.to),resolution:String(resolution),priceWidth:String(activeWidth),after:String(after)});
                    if (head !== undefined) params.set('head',String(head));
                    const requestStarted=performance.now();
                    const url='/market-data/v1/liquidation-map/tiles?'+params;
                    const load=async(shared:AbortSignal)=>{
                        const response=await fetch(url,{signal:AbortSignal.any([shared,AbortSignal.timeout(25000)])});
                        const serverTiming=response.headers.get('server-timing'),headersMs=performance.now()-requestStarted;
                        if(!response.ok){await response.body?.cancel();return {status:response.status,serverTiming,headersMs};}
                        const bodyStarted=performance.now(),reader=response.body?.getReader();
                        if(!reader)throw Error('Missing Liquidation Map body');
                        const chunks:Uint8Array[]=[];let size=0;
                        try{
                            for(;;){
                                const chunk=await reader.read();if(chunk.done)break;
                                size+=chunk.value.byteLength;
                                if(size>MAX_PAYLOAD_BYTES){await reader.cancel();throw new MapCapacity('Liquidation Map response body capacity');}
                                chunks.push(chunk.value);
                            }
                        }finally{reader.releaseLock();}
                        const decodeStarted=performance.now();
                        const body=new Uint8Array(size);let offset=0;
                        for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.byteLength;}
                        const page:MapPayload=JSON.parse(new TextDecoder().decode(body));
                        return {page,status:response.status,serverTiming,headersMs,size,bodyMs:decodeStarted-bodyStarted,decodeMs:performance.now()-decodeStarted};
                    };
                    const response=sharedDemand?await historyScheduler.read(url+'#generation='+generation,'heatmap',signal,load,0,undefined,'legacy-map:'+resolution+':'+activeWidth):await load(signal);
                    if(generation!==this.generation)throw Error('Liquidation Map source reset; retrying');
                    if(response.serverTiming)timings.serverTimings.push(response.serverTiming);
                    timings.requests++;timings.headersMs+=response.headersMs;
                    if (response.status===409 && !reset) {
                        columns.clear();sizesByColumn.clear();strings.clear();metadata.clear();cellPool.clear();cellBytes=0;stringBytes=0;retainedBytes=0;cellCount=0; head=undefined;reset=true;
                        generation=++this.generation;this.cache.clear();this.sizes.clear();this.cacheBytes=0;
                        segments=boundedSegments([{from,to,after:0}],resolution);segmentIndex=-1;break;
                    }
                    if (!response.page) throw Error(`Liquidation Map HTTP ${response.status}`);
                    timings.bodyMs+=response.bodyMs;timings.bytes+=response.size;timings.decodeMs+=response.decodeMs;
                    const page=response.page;
                    if(page.version!==1||page.semantics!=='conditional-exposure'||!Array.isArray(page.columns)||page.columns.length>256||!Array.isArray(page.sources)||!Number.isSafeInteger(page.head)||page.next!==null&&(!Number.isSafeInteger(page.next)||page.next<=after)) throw Error('Invalid Liquidation Map response');
                    if(page.historyVersion===2)this.boundaryHistory=true;
                    payload=page;head=page.head;append(page.columns);
                    // Publish bounded cumulative snapshots, never cache incomplete coverage.
                    // ACK backpressure below coalesces these to one unsent snapshot per consumer.
                    if((page.next!==null||segmentIndex+1<segments.length)&&!signal.aborted&&!this.disposed&&performance.now()-lastProgress>=500){
                        const partial=snapshot(page);
                        if(partial.columns.reduce((n,c)=>n+c.cells.length,0)+(partial.profile?.cells.length??0)<=MAX_CELLS){
                            lastProgress=performance.now();
                            for(const listener of listeners)listener({...partial,historyLoading:true});
                        }
                    }
                    if(page.next===null)break;
                    after=page.next;
                }
            }
            if(!payload)throw Error('Missing Liquidation Map payload');
            const merged=[...columns.values()].sort((a,b)=>a.availableAt-b.availableAt), latest=merged.at(-1),carry=merged.filter(column=>column.availableAt<from&&column.availableAt>=from-Math.max(resolution,120000)).at(-1);
            payload={...payload,generation,from,to,resolution,priceWidth:activeWidth,profile:payload.profile&&this.boundaryHistory?{...payload.profile,cells:coarsenMapCells(payload.profile.cells,activeWidth)}:payload.profile,columns:merged.filter(column=>column===latest||column===carry||column.availableAt>=from&&column.availableAt<to).slice(-2048)};
            if(payload.columns.reduce((n,c)=>n+c.cells.length,0)+(payload.profile?.cells.length??0)>MAX_CELLS)throw new MapCapacity('Liquidation Map history/profile cell budget',this.boundaryHistory);
            if(instrument){timings.workerElapsedMs=performance.now()-started;payload.acquisition=timings;}
            if(this.disposed||signal.aborted)return payload;
            if(this.boundaryHistory&&payload.profile)intern(payload.profile);
            const bytes=this.boundaryHistory?payload.columns.reduce((n,c)=>n+columnBytes(c),0)+(payload.profile?columnBytes(payload.profile,true):0)+stringBytes+cellBytes+JSON.stringify({...payload,columns:[],profile:undefined}).length*2:JSON.stringify(payload).length*2;
            if(bytes>(this.boundaryHistory?MAX_RESIDENT_BYTES:MAX_PAYLOAD_BYTES))throw new MapCapacity('Liquidation Map worker payload capacity',this.boundaryHistory);
            this.cacheBytes-=this.sizes.get(key)??0;this.cache.set(key,{at:Date.now(),payload});this.sizes.set(key,bytes);this.cacheBytes+=bytes;
            while(this.cache.size>12||this.cacheBytes>32*1024*1024){const oldest=this.cache.keys().next().value!;this.cacheBytes-=this.sizes.get(oldest)??0;this.sizes.delete(oldest);this.cache.delete(oldest);}
            return payload;
        })();
        this.flights.set(key, task);
        try {
            return await task;
        }
        finally {
            if(this.flights.get(key)===task){this.flights.delete(key);this.progress.delete(key);}
        }
    }
    private deliver(id:string,c:Client,batch:MapBatch){
        if(c.pending){c.queued=batch;return;}
        c.pending=true;
        this.emit(batch);
    }
    private async flush() { for (const [id, c] of this.clients) {
        if (c.running || c.pending || !c.dirty) continue;
        c.running=true;c.dirty=false;
        const revision=c.revision,request={...c,settings:{...c.settings}};
        const current=()=>this.clients.get(id)===c&&c.revision===revision&&!this.disposed;
        const progress=c.onProgress=(partial:MapPayload)=>{
            if(current())this.deliver(id,c,{type:'liquidation-map-batch',ids:[id],payload:partial});
        };
        try {
            // Bootstrap the visible right edge through the same bounded reader/cache.
            // A cold multi-hour journal must not delay the useful recent map.
            const span=Math.min(request.to-request.from,request.settings.lookback);
            if(!this.cache.size&&span>30*60000){
                const resolution=Math.min(3600000,request.settings.resolution*Math.max(1,Math.ceil(span/(64*request.settings.resolution))));
                const end=Math.min(request.to,Date.now()+request.settings.resolution);
                const recent=await this.read({...request,from:Math.max(request.from,end-resolution),to:end,settings:{...request.settings,resolution}},progress,current);
                if(current())this.deliver(id,c,{type:'liquidation-map-batch',ids:[id],payload:{...recent,historyLoading:true}});
            }
            if(!current())return;
            const payload = await this.read(request,progress,current);
            if(current())this.deliver(id,c,{ type: 'liquidation-map-batch', ids: [id], payload });
        } catch (e) {
            if(current())this.deliver(id,c,{ type: 'liquidation-map-batch', ids: [id], error: (e as Error).message });
        } finally {
            c.running=false;c.onProgress=undefined;
            if(this.clients.get(id)===c&&c.dirty&&!c.pending)void this.flush();
        }
    } }
    dispose() { this.disposed=true; for (const id of [...this.clients.keys()])
        this.unsubscribe(id); this.cache.clear(); this.sizes.clear(); this.learnedLod.clear();this.learnedPriceWidth.clear();this.learnedSpan.clear(); this.cacheBytes = 0; }
}
