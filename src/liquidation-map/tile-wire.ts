import {isOiInventory} from './model';
import{mapViewLimit,decodeResidentHeatmapTile}from'./tile-resident';
import{decodeHeatmapTile}from'./tile-format';import type{CachedTile}from'./tile-cache';import type{HeatmapViewData}from'./tile-client';
export type HeatmapViewWire=Omit<HeatmapViewData,'tiles'>&{retain:string[];tiles:Array<{hash:string;buffer:ArrayBuffer;encoding?:'packed-columns-v1'}>};
/** Per-subscription ordered IPC references. Only newly acquired numerical bodies
 * cross the worker boundary; retained history is not cloned for each live edge. */
export class HeatmapTileSender{
 private sent=new Map<string,Set<string>>();
 pack(ids:string[],data:HeatmapViewData):HeatmapViewWire{const retain=data.tiles.map(t=>t.hash),tiles=data.tiles.filter(t=>ids.some(id=>!this.sent.get(id)?.has(t.hash))).map(t=>({hash:t.hash,buffer:t.buffer.slice(0),...(t.encoding?{encoding:t.encoding}:{})}));for(const id of ids)this.sent.set(id,new Set(retain));return{...data,retain,tiles};}
 release(id:string){this.sent.delete(id);}
}
export class HeatmapTileReceiver{
 private consumers=new Map<string,Map<string,CachedTile>>();private pool=new Map<string,CachedTile>();
 unpack(id:string,wire:HeatmapViewWire):HeatmapViewData{
  if(!Array.isArray(wire.retain)||wire.retain.length>512||new Set(wire.retain).size!==wire.retain.length||!Array.isArray(wire.tiles)||wire.tiles.length>512)throw Error('Invalid heatmap IPC capacity');
  const previous=this.consumers.get(id),incoming=new Map<string,CachedTile>();let bytes=0;
  for(const t of wire.tiles){if(!/^[a-f0-9]{64}$/.test(t.hash)||!(t.buffer instanceof ArrayBuffer)||t.encoding!==undefined&&t.encoding!=='packed-columns-v1'||incoming.has(t.hash)||!wire.retain.includes(t.hash))throw Error('Invalid heatmap IPC body');const value=this.pool.get(t.hash)??{...t,tile:t.encoding==='packed-columns-v1'?decodeResidentHeatmapTile(t.buffer):decodeHeatmapTile(t.buffer)};incoming.set(t.hash,value);}
  const retained=new Map<string,CachedTile>();for(const hash of wire.retain){const t=incoming.get(hash)??previous?.get(hash);if(!t)throw Error('Missing retained heatmap IPC body');const h=t.tile.header;if(h.dataset!==wire.manifest.dataset||h.modelVersion!==wire.manifest.modelVersion||h.resolution!==wire.manifest.resolution||h.priceWidth!==wire.manifest.priceWidth||h.sourceHead>wire.manifest.sourceHead)throw Error('Heatmap IPC identity conflict');bytes+=t.buffer.byteLength;if(bytes>mapViewLimit(h.priceWidth,isOiInventory(h)))throw Error('Heatmap IPC memory capacity');retained.set(hash,t);}
  this.consumers.set(id,retained);for(const[hash,t]of retained)this.pool.set(hash,t);this.sweep();const{retain,tiles,...metadata}=wire;return{...metadata,tiles:[...retained.values()]};
 }
 private sweep(){const live=new Set([...this.consumers.values()].flatMap(c=>[...c.keys()]));for(const hash of this.pool.keys())if(!live.has(hash))this.pool.delete(hash);}
 release(id:string){this.consumers.delete(id);this.sweep();}
 clear(){this.consumers.clear();this.pool.clear();}
}
