/** Browser-compatible binary contract. No Node, transport, model replay or DOM.
 * Time is exact information availability in milliseconds. Stocks are never
 * summed across time. Each row is a half-open constant aggregate stock run. */
export const HEATMAP_FORMAT=1;
export const HEATMAP_STRIDE=6; // from, to, absolute price-bin index, layer, base quantity, native notional
export const HEATMAP_MAX_RUNS=100000;
export const HEATMAP_MAX_BYTES=8*1024*1024;
export const HEATMAP_TIME_TIERS=[60000,300000,900000,3600000] as const;
export const HEATMAP_PRICE_TIERS=[5,25,100,500] as const;
export interface HeatmapLayer {
 instrumentId:string;venue:string;kind:'observed'|'estimated';side:'long'|'short';
 scenario:string;leverage:number|null;quote:string;quoteVerified:boolean;
 modelVersion:string;riskVersion:string;
}
export interface HeatmapCoverage {
 from:number;to:number;quality:string[];
 sources:Array<{venue:string;state:string;message:string;markQuality?:string}>;
}
export interface HeatmapHeader {
 validFrom?:number;validTo?:number;
 format:1;semantics:'exact-stock-runs';dataset:string;modelVersion:string;
 sourceHead:number;resolution:number;priceWidth:number;from:number;to:number;
 priceTile:number;priceBins:number;layers:HeatmapLayer[];
 states:Array<Omit<HeatmapCoverage,'from'|'to'>>;coverage:Array<{from:number;to:number;state:number}>;
}
export interface HeatmapTile {header:HeatmapHeader;values:Float64Array}
const MAGIC=0x314d4849; // IHM1, little endian
const PREFIX=24;
const integer=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v);
function string(v:unknown){return typeof v==='string'&&v.length>0&&v.length<=300;}
export function validateHeatmapHeader(h:HeatmapHeader){
 if(!h||h.format!==1||h.semantics!=='exact-stock-runs'||!string(h.dataset)||!string(h.modelVersion)||!integer(h.sourceHead)||h.sourceHead<0||!HEATMAP_TIME_TIERS.includes(h.resolution as any)||!HEATMAP_PRICE_TIERS.includes(h.priceWidth as any)||!integer(h.from)||!integer(h.to)||h.from<0||h.to<=h.from||h.to-h.from!==h.resolution*64||h.from%(h.resolution*64)!==0||!integer(h.priceTile)||h.priceTile<0||h.priceBins!==256||!Array.isArray(h.layers)||h.layers.length>512||!Array.isArray(h.coverage)||h.coverage.length>10000||!Array.isArray(h.states)||h.states.length>512)throw Error('Invalid heatmap tile header');
 if((h.validFrom!==undefined||h.validTo!==undefined)&&(!integer(h.validFrom)||!integer(h.validTo)||h.validFrom!<h.from||h.validTo!>h.to||h.validFrom!>=h.validTo!))throw Error('Invalid heatmap fragment interval');
 const ids=new Set<string>();
 for(const l of h.layers){if(!l||![l.instrumentId,l.venue,l.scenario,l.quote,l.modelVersion,l.riskVersion].every(string)||!['observed','estimated'].includes(l.kind)||!['long','short'].includes(l.side)||typeof l.quoteVerified!=='boolean'||l.leverage!==null&&(!(l.leverage>0)||!Number.isFinite(l.leverage)))throw Error('Invalid heatmap layer');const id=JSON.stringify(l);if(ids.has(id))throw Error('Duplicate heatmap layer');ids.add(id);}
 for(const state of h.states)if(!Array.isArray(state.quality)||state.quality.length>64||!state.quality.every(string)||!Array.isArray(state.sources)||state.sources.length>16||state.sources.some(s=>!s||![s.venue,s.state,s.message].every(string)||s.markQuality!==undefined&&!string(s.markQuality)))throw Error('Invalid heatmap quality state');
 let end=h.from;
 for(const c of h.coverage){if(!integer(c.from)||!integer(c.to)||c.from<end||c.to<=c.from||c.to>h.to||!integer(c.state)||c.state<0||c.state>=h.states.length)throw Error('Invalid heatmap coverage');end=c.to;}

}
export function validateHeatmapRuns({header:h,values}:HeatmapTile){
 validateHeatmapHeader(h);
 if(!(values instanceof Float64Array)||values.length%HEATMAP_STRIDE||values.length/HEATMAP_STRIDE>HEATMAP_MAX_RUNS)throw Error('Heatmap run capacity');
 // Starts are ordered. Walk each contiguous coverage span once, even
 // when many layers have long runs across the same quality boundaries.
 let at=0,covered=-Infinity,previous=-Infinity;
 const slots=h.layers.length*h.priceBins;
 const dense=slots<=values.length/HEATMAP_STRIDE?new Float64Array(slots):undefined;
 const last=new Map<number,number>();
 for(let i=0;i<values.length;i+=HEATMAP_STRIDE){const from=values[i],to=values[i+1],price=values[i+2],layer=values[i+3],quantity=values[i+4],notional=values[i+5];
  if(!integer(from)||!integer(to)||from<(h.validFrom??h.from)||to>(h.validTo??h.to)||from>=to||from<previous||!integer(price)||price<h.priceTile*h.priceBins||price>=(h.priceTile+1)*h.priceBins||!integer(layer)||layer<0||layer>=h.layers.length||!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(notional)||notional<=0)throw Error('Invalid heatmap run');
  if(from>=covered){
   while(at<h.coverage.length&&h.coverage[at].to<=from)at++;
   if(at===h.coverage.length||h.coverage[at].from>from)throw Error('Heatmap run outside coverage');
   covered=h.coverage[at++].to;
   while(at<h.coverage.length&&h.coverage[at].from===covered)covered=h.coverage[at++].to;
  }
  if(covered<to)throw Error('Heatmap run crosses missing coverage');
  const key=layer*h.priceBins+(price-h.priceTile*h.priceBins);if((dense?dense[key]:last.get(key)??0)>from)throw Error('Overlapping heatmap stock');
  if(dense)dense[key]=to;else last.set(key,to);
  previous=from;
 }
}
export function encodeHeatmapTile(tile:HeatmapTile):ArrayBuffer{
 validateHeatmapRuns(tile);
 const json=new TextEncoder().encode(JSON.stringify(tile.header));if(json.length>512*1024)throw Error('Heatmap metadata capacity');
 const offset=Math.ceil((PREFIX+json.length)/8)*8,total=offset+tile.values.byteLength;if(total>HEATMAP_MAX_BYTES)throw Error('Heatmap encoded capacity');
 const buffer=new ArrayBuffer(total),view=new DataView(buffer);view.setUint32(0,MAGIC,true);view.setUint32(4,HEATMAP_FORMAT,true);view.setUint32(8,json.length,true);view.setUint32(12,tile.values.length/HEATMAP_STRIDE,true);view.setUint32(16,offset,true);view.setUint32(20,total,true);
 new Uint8Array(buffer,PREFIX,json.length).set(json);
 for(let i=0;i<tile.values.length;i++)view.setFloat64(offset+i*8,tile.values[i],true);
 return buffer;
}
export function decodeHeatmapTile(buffer:ArrayBuffer):HeatmapTile{
 if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<PREFIX||buffer.byteLength>HEATMAP_MAX_BYTES)throw Error('Invalid heatmap binary size');
 const view=new DataView(buffer),length=view.getUint32(8,true),count=view.getUint32(12,true),offset=view.getUint32(16,true);
 if(view.getUint32(0,true)!==MAGIC||view.getUint32(4,true)!==HEATMAP_FORMAT||length>512*1024||count>HEATMAP_MAX_RUNS||offset!==Math.ceil((PREFIX+length)/8)*8||offset+count*HEATMAP_STRIDE*8!==buffer.byteLength||view.getUint32(20,true)!==buffer.byteLength)throw Error('Invalid heatmap binary envelope');
 const header=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(buffer,PREFIX,length))) as HeatmapHeader;
 // Supported production hosts (ARM64/x86-64) are little endian; fail explicitly elsewhere.
 if(new Uint8Array(new Uint16Array([1]).buffer)[0]!==1)throw Error('Unsupported heatmap byte order');
 const tile={header,values:new Float64Array(buffer,offset,count*HEATMAP_STRIDE)};validateHeatmapRuns(tile);return tile;
}
