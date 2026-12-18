import{restoreFinancialColumns,unpackHeatmapTransport}from'./tile-packed';
/** Transport only: each member remains an independently verified IHM1 tile. */
export class HeatmapRevisionExpired extends Error {}
export class HeatmapTransportUnavailable extends Error {}
export function heatmapHttpError(message:string,status:number){return status>=500||status===429||status===408?new HeatmapTransportUnavailable(message):new Error(message);}
interface BatchBody {canonical:ArrayBuffer;packed?:ArrayBuffer}
export interface BatchMember {hash:string;bytes:number}
async function bounded(stream:ReadableStream<Uint8Array>,maximum:number,signal:AbortSignal){
 const reader=stream.getReader(),chunks:Uint8Array[]=[];let size=0;
 const cancel=()=>void reader.cancel(signal.reason).catch(()=>{});signal.addEventListener('abort',cancel,{once:true});
 try{for(;;){signal.throwIfAborted();const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>maximum){await reader.cancel();throw Error('Heatmap batch body capacity');}chunks.push(part.value);}signal.throwIfAborted();}
 finally{signal.removeEventListener('abort',cancel);reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length;}return bytes;
}
export async function fetchHeatmapBatch(fetcher:typeof fetch,refs:BatchMember[],signal:AbortSignal,packed=false):Promise<Map<string,BatchBody>>{
 if(!refs.length||refs.length>16||new Set(refs.map(r=>r.hash)).size!==refs.length||refs.some(r=>!/^[a-f0-9]{64}$/.test(r.hash)||!Number.isSafeInteger(r.bytes)||r.bytes<24||r.bytes>8*1024*1024)||refs.reduce((n,r)=>n+r.bytes,0)>32*1024*1024)throw Error('Invalid heatmap batch references');
 const response=await fetcher.call(globalThis,'/market-data/v2/liquidation-map/batch?tiles='+refs.map(r=>r.hash).join(',')+(packed?'&packed=1':''),{signal,headers:packed?{'X-IQ-Heatmap-Codec':'xor-columns-v1'}:undefined});
 if(response.status===404)throw new HeatmapRevisionExpired('Prepared tile revision expired');
 if(!response.ok)throw heatmapHttpError(`Prepared heatmap batch unavailable (${response.status})`,response.status);
 if(!response.headers.get('content-type')?.startsWith('application/vnd.iq.heatmap-batch-v1')||!response.body)throw Error('Invalid heatmap batch response');
 const bytes=await bounded(response.body,8*1024*1024+8192,signal);if(bytes.length<24)throw Error('Truncated heatmap batch');
 const header=new DataView(bytes.buffer),offset=header.getUint32(16,true);
 if(header.getUint32(0,true)!==0x31424849||header.getUint32(4,true)!==1||header.getUint32(12,true)!==refs.length||header.getUint32(20,true)!==bytes.length||header.getUint32(8,true)>8192||offset!==24+header.getUint32(8,true)||offset>bytes.length)throw Error('Invalid heatmap batch header');
 const entries=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(24,offset))) as Array<BatchMember&{length:number;encoding?:string}>;
 if(!Array.isArray(entries)||entries.length!==refs.length)throw Error('Invalid heatmap batch members');
 let cursor=offset;const result=new Map<string,BatchBody>();
 for(let i=0;i<entries.length;i++){
  const entry=entries[i],ref=refs[i];if(entry.hash!==ref.hash||entry.bytes!==ref.bytes||!Number.isSafeInteger(entry.length)||entry.length<1||cursor+entry.length>bytes.length)throw Error('Heatmap batch member mismatch');
  if(entry.encoding!==undefined&&entry.encoding!=='gzip'&&entry.encoding!=='gzip-packed-columns-v1'&&!(packed&&entry.encoding==='gzip-xor-columns-v1'))throw Error('Unknown heatmap batch encoding');
  // Feed the bounded batch directly, without copying each member into a
  // separate Blob. Keep compressed input chunks small for backpressure.
  const end=cursor+entry.length;
  let position=cursor;
  const stream=new ReadableStream<Uint8Array<ArrayBuffer>>({
   pull(controller){
    const next=Math.min(end,position+65536);
    controller.enqueue(bytes.subarray(position,next));
    position=next;
    if(position===end)controller.close();
   }
  }).pipeThrough(new DecompressionStream('gzip'));
  const decoded=(await bounded(stream,ref.bytes,signal)).buffer as ArrayBuffer;
  const shuffled=entry.encoding==='gzip-xor-columns-v1';
  if(shuffled)restoreFinancialColumns(decoded);
  const columns=shuffled||entry.encoding==='gzip-packed-columns-v1'?decoded:undefined;
  const canonical=columns?unpackHeatmapTransport(columns,ref.bytes):decoded;
  if(canonical.byteLength!==ref.bytes)throw Error('Heatmap batch decoded length mismatch');
  result.set(ref.hash,{canonical,packed:columns});cursor+=entry.length;
 }
 if(cursor!==bytes.length)throw Error('Trailing heatmap batch bytes');return result;
}
