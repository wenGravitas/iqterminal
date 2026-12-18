import{decodeHeatmapTile,type HeatmapHeader,type HeatmapTile}from'./tile-format';
import{packAndValidate,unpackHeatmapTransport}from'./tile-packed';
export const MAP_CACHE_BASE=32*1024*1024;
export const OI_OVERVIEW_LIMIT=48*1024*1024;
// A $100 strip covers $25,600. Crossing a strip boundary can otherwise
// force $500 rows even though the detailed view fits the shared cache.
export const OI_DETAIL_LIMIT=64*1024*1024;
export function mapViewLimit(priceWidth:number,oi:boolean){
 if(oi&&priceWidth===100)return OI_DETAIL_LIMIT;
 return oi&&priceWidth===500?OI_OVERVIEW_LIMIT:MAP_CACHE_BASE;
}
/** Coordinates remain compact in both worker and UI caches. Financial fields are
 * read directly as Float64; no per-cell objects or expanded retained row array. */
class PackedHeatmapValues{
 readonly length:number;readonly canonicalBytes:number;private view:DataView;private offset:number;private count:number;
 constructor(buffer:ArrayBuffer,private header:HeatmapHeader){this.view=new DataView(buffer);this.offset=this.view.getUint32(16,true);this.count=this.view.getUint32(12,true);this.length=this.count*6;this.canonicalBytes=this.view.getUint32(20,true);}
 at(index:number):number{
  const row=Math.floor(index/6),column=index%6;if(!Number.isInteger(index)||index<0||index>=this.length)throw Error('Packed heatmap index');
  const v=this.view,o=this.offset,n=this.count;
  switch(column){
   case 0:return this.header.from+v.getUint32(o+row*4,true);
   case 1:return this.header.from+v.getUint32(o+n*4+row*4,true);
   case 2:return this.header.priceTile*256+v.getUint8(o+n*8+row);
   case 3:return v.getUint16(o+n*9+row*2,true);
   case 4:return v.getFloat64(o+n*11+row*8,true);
   default:return v.getFloat64(o+n*19+row*8,true);
  }
 }
}
export type NumericalHeatmapTile=HeatmapTile|{header:HeatmapHeader;values:PackedHeatmapValues};
export function canonicalHeatmapBytes(tile:NumericalHeatmapTile){return tile.values instanceof Float64Array?tile.values.buffer.byteLength:tile.values.canonicalBytes;}
export function heatmapValues(tile:NumericalHeatmapTile):(index:number)=>number{const values=tile.values;return values instanceof Float64Array?index=>values[index]:index=>values.at(index);}
export function packResidentHeatmapTile(canonical:ArrayBuffer){
 const {header,buffer}=packAndValidate(canonical);
 return{buffer,tile:{header,values:new PackedHeatmapValues(buffer,header)}};
}
/** Only for the original columns that produced the hash-checked canonical bytes. */
export function retainHeatmapColumns(buffer:ArrayBuffer,canonical:ArrayBuffer){
 const {header}=decodeHeatmapTile(canonical);
 return{buffer,tile:{header,values:new PackedHeatmapValues(buffer,header)}};
}
export function decodeResidentHeatmapTile(buffer:ArrayBuffer):NumericalHeatmapTile{
 if(buffer.byteLength<24)throw Error('Truncated resident heatmap');
 const canonical=unpackHeatmapTransport(buffer,new DataView(buffer).getUint32(20,true));
 return retainHeatmapColumns(buffer,canonical).tile;
}
