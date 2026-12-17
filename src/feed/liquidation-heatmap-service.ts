import{HeatmapTransportUnavailable}from'../liquidation-map/tile-batch';
import{readHeatmapJson}from'../liquidation-map/tile-json';
import{validateHeatmapProfile,type HeatmapCurrentProfile}from'../liquidation-map/current-profile';
import{HeatmapTileClient,selectHeatmapTier,heatmapManifestRange,type HeatmapViewport,type HeatmapViewData}from'../liquidation-map/tile-client';
import{mapSettings,type MapSettings,type MapBatch}from'../liquidation-map/model';
interface Consumer {attempts:number;retryAt?:number;view:HeatmapViewport;settings:MapSettings;abort:AbortController;revision:number;pending:boolean;queued?:MapBatch;key:string;data?:HeatmapViewData;loading?:boolean;profileAsOf?:number;profileError?:string}
/** Independent prepared-history path. No JSON history paging, replay, viewport
 * compaction, shrinking lookback or per-chart market connections. */
export class LiquidationHeatmapService {
 private consumers=new Map<string,Consumer>();private closed=false;private timer?:ReturnType<typeof setTimeout>;private polling=false;private profileAbort=new AbortController();private profile?:HeatmapCurrentProfile;
 private profileEtag?:string;
 constructor(private emit:(event:MapBatch)=>void,private tiles=new HeatmapTileClient(),private now=()=>Date.now(),private fetcher:typeof fetch=fetch,private profilePath='/market-data/v1/liquidation-map/profile'){}
 subscribe(id:string,from:number,to:number,value:MapSettings,viewport?:Omit<HeatmapViewport,'from'|'to'>){
  if(this.closed)return;if(!viewport){this.emit({type:'liquidation-map-batch',ids:[id],error:'Heatmap awaits chart price bounds'});return;}
  const settings=mapSettings(value);
  // Two adjacent $25 rows always belong to the same 256-row source tile.
  if(settings.model==='estimated-oi'&&settings.priceWidth===50)settings.priceWidth=25;
  const view={from:Math.max(0,Math.floor(from)),to:Math.ceil(to),...viewport},selection=selectHeatmapTier(view,{resolution:settings.resolution,priceWidth:settings.priceWidth}),key=JSON.stringify(heatmapManifestRange(view,selection));let c=this.consumers.get(id);
  // Preserve the complete admitted working set for an enclosed viewport. A
  // smaller aligned grid is not an eviction: dropping its boundary bodies
  // would force IPC cloning/validation when a small zoom exposes them again.
  // Keep the original admitted bounds in c.data; only presentation gets the
  // current requested bounds. Extensions and tier changes still acquire data.
  const resident=c?.data,bounds=resident?.requested;
  if(c&&!c.loading&&resident?.complete&&bounds&&selection.resolution===resident.manifest.resolution&&selection.priceWidth===resident.manifest.priceWidth&&view.from>=bounds.from&&view.to<=bounds.to&&view.priceFrom>=bounds.priceFrom&&view.priceTo<=bounds.priceTo){
   const changed=Object.keys(view).some(k=>view[k as keyof HeatmapViewport]!==c!.view[k as keyof HeatmapViewport]);c.view=view;c.settings=settings;c.key=key;
   if(changed)this.deliver(id,c,{type:'liquidation-map-batch',ids:[id],tileView:{...resident,requested:view}});return;
  }
  if(c&&c.key===key){const changed=c.view.from!==view.from||c.view.to!==view.to;c.view=view;c.settings=settings;if(changed&&c.data?.complete){c.data={...c.data,requested:view};this.deliver(id,c,{type:'liquidation-map-batch',ids:[id],tileView:c.data});}return;}
  if(c){c.abort.abort();c.abort=new AbortController();c.revision++;c.view=view;c.settings=settings;c.key=key;c.queued=undefined;c.data=undefined;c.attempts=0;c.retryAt=undefined;}
  else{if(this.consumers.size>=8)return;c={attempts:0,view,settings,key,abort:new AbortController(),revision:1,pending:false};this.consumers.set(id,c);}
  if(this.profileAbort.signal.aborted)this.profileAbort=new AbortController();
  // Keep the normal deadline for a slow or unavailable history request.
  // Once the first map is delivered, read its independent profile immediately.
  if(!this.timer&&!this.polling)this.firstProfile=settings.model==='estimated-oi';
  this.schedule();
  void this.load(id,c);
 }
 private load(id:string,c:Consumer){
  c.loading=true;c.attempts++;c.retryAt=undefined;const consumer=c,revision=c.revision,current=()=>!this.closed&&this.consumers.get(id)===consumer&&consumer.revision===revision&&!consumer.abort.signal.aborted;
  const deliver=(data:HeatmapViewData)=>{if(current()){consumer.data=data;this.deliver(id,consumer,{type:'liquidation-map-batch',ids:[id],tileView:data});}};
  return this.tiles.read(c.view,{resolution:c.settings.resolution,priceWidth:c.settings.priceWidth},consumer.abort.signal,deliver).then(deliver,error=>{if(current()){
   const transient=error instanceof HeatmapTransportUnavailable||error instanceof TypeError||(error as Error).name==='TimeoutError';
   if(transient&&consumer.attempts<3)consumer.retryAt=this.now()+2000*2**(consumer.attempts-1);
   this.deliver(id,consumer,{type:'liquidation-map-batch',ids:[id],error:(error as Error).message+(consumer.retryAt?' · retrying history':'')});
  }}).finally(()=>{if(current()){
    consumer.loading=false;
    if(this.firstProfile&&this.timer){
     clearTimeout(this.timer);this.timer=undefined;void this.poll(true);
    }
   }
   this.schedule();});
 }

 private firstProfile=false;
 private schedule(){if(!this.closed&&this.consumers.size&&!this.timer&&!this.polling)this.timer=setTimeout(()=>{this.timer=undefined;void this.poll();},2000);}
 private async poll(profileOnly=false){
  if(this.closed||this.polling||!this.consumers.size)return;this.polling=true;this.firstProfile=false;
  try{if(profileOnly){await this.currentProfile();return;}await Promise.all([this.currentProfile(),...([...this.consumers].map(async([id,c])=>{
   if(!c.loading&&c.retryAt!==undefined&&c.retryAt<=this.now()){await this.load(id,c);return;}
   if(c.loading||!c.data?.complete||c.view.to<this.now()-120000)return;
   const revision=c.revision,data=c.data,signal=c.abort.signal;c.loading=true;
   const current=()=>!this.closed&&this.consumers.get(id)===c&&c.revision===revision&&!signal.aborted;
   try{const next=await this.tiles.edge(data,c.view,signal);if(current()){c.data=next;if(next.manifest.generation!==data.manifest.generation)this.deliver(id,c,{type:'liquidation-map-batch',ids:[id],tileView:next});}}
   catch(error){if(current())this.deliver(id,c,{type:'liquidation-map-batch',ids:[id],error:(error as Error).message});}
   finally{if(current())c.loading=false;}
  }))]);}finally{this.polling=false;this.schedule();}
 }
 private async currentProfile(){
  const signal=this.profileAbort.signal;
  try{const response=await readHeatmapJson(this.fetcher,this.profilePath,signal,2*1024*1024,this.profileEtag?{'If-None-Match':this.profileEtag}:undefined);if(response.status!==200&&(response.status!==304||!this.profile))throw Error(`Current heatmap profile unavailable (${response.status})`);const profile=response.status===304?this.profile!:validateHeatmapProfile(response.value);
   signal.throwIfAborted();if(this.closed)return;if(this.profile&&profile.asOf<this.profile.asOf)throw Error('Current heatmap profile time regressed');this.profile=profile;
   if(response.status===200)this.profileEtag=response.etag&&/^"[a-f0-9]{64}"$/.test(response.etag)?response.etag:undefined;
   const delayed=profile.modelVersion.startsWith('estimated-oi-v1:')&&profile.profile&&this.now()>=profile.profile.at+90000;
   const currentError=delayed?'Current OI inventory is delayed; retained history remains available':profile.profile?.quality.includes('oi-update-delayed')?'OI update delayed · known inventory continues to retire on native marks':undefined;
   for(const[id,c]of this.consumers){if(response.status===304&&c.profileAsOf===profile.asOf&&c.profileError===currentError)continue;
    const changed=response.status!==304||c.profileAsOf!==profile.asOf||c.profileError!==currentError;c.profileAsOf=profile.asOf;c.profileError=currentError;this.deliver(id,c,{type:'liquidation-map-batch',ids:[id],...(changed?{currentProfile:profile}:{}),currentError});}
  }catch(error){if(!signal.aborted&&!this.closed)for(const[id,c]of this.consumers){c.profileError=(error as Error).message;this.deliver(id,c,{type:'liquidation-map-batch',ids:[id],currentError:c.profileError});}}
 }
 private deliver(id:string,c:Consumer,batch:MapBatch){if(c.pending){c.queued={...c.queued,...batch};if(batch.tileView)c.queued.error=undefined;return;}c.pending=true;this.emit(batch);}
 ack(id:string){const c=this.consumers.get(id);if(!c)return;c.pending=false;if(c.queued){const batch=c.queued;c.queued=undefined;this.deliver(id,c,batch);}}
 unsubscribe(id:string){this.consumers.get(id)?.abort.abort();this.consumers.delete(id);if(!this.consumers.size){this.profileAbort.abort();if(this.timer){clearTimeout(this.timer);this.timer=undefined;}}}
 diagnostics(){return{clients:this.consumers.size,tiles:this.tiles.cache.diagnostics()};}
 dispose(){this.closed=true;this.profileAbort.abort();if(this.timer)clearTimeout(this.timer);this.timer=undefined;for(const c of this.consumers.values())c.abort.abort();this.consumers.clear();this.tiles.close();}
}
