import{decodeHeatmapTile,validateHeatmapHeader,HEATMAP_MAX_BYTES,HEATMAP_MAX_RUNS}from'./tile-format';
/** Optional lossless transport transform. The canonical IHM1 prefix/header and
 * financial Float64 bits survive unchanged. Integer-only coordinates use bounded
 * offsets; unpacking recreates the canonical bytes for the ordinary SHA check. */
export function packHeatmapTransport(buffer:ArrayBuffer):ArrayBuffer{
 return packAndValidate(buffer).buffer;
}
// Copy the financial bits without creating four typed-array views per row.
function copy64(source:DataView,from:number,target:DataView,to:number){
 target.setUint32(to,source.getUint32(from,true),true);
 target.setUint32(to+4,source.getUint32(from+4,true),true);
}
export function packAndValidate(buffer:ArrayBuffer){
 const tile=decodeHeatmapTile(buffer),source=new DataView(buffer),offset=source.getUint32(16,true),count=source.getUint32(12,true),out=new ArrayBuffer(offset+count*27),view=new DataView(out);
 new Uint8Array(out,0,offset).set(new Uint8Array(buffer,0,offset));
 for(let i=0;i<count;i++){const row=offset+i*48,from=source.getFloat64(row,true)-tile.header.from,to=source.getFloat64(row+8,true)-tile.header.from;if(from<0||to>0xffffffff)throw Error('Packed heatmap time capacity');
  view.setUint32(offset+i*4,from,true);view.setUint32(offset+count*4+i*4,to,true);view.setUint8(offset+count*8+i,source.getFloat64(row+16,true)-tile.header.priceTile*256);view.setUint16(offset+count*9+i*2,source.getFloat64(row+24,true),true);
  copy64(source,row+32,view,offset+count*11+i*8);copy64(source,row+40,view,offset+count*19+i*8);
 }return {buffer:out,header:tile.header};
}
export function unpackHeatmapTransport(buffer:ArrayBuffer,expectedBytes:number):ArrayBuffer{
 if(buffer.byteLength<24||buffer.byteLength>HEATMAP_MAX_BYTES||!Number.isSafeInteger(expectedBytes)||expectedBytes<24||expectedBytes>HEATMAP_MAX_BYTES)throw Error('Packed heatmap size');
 const source=new DataView(buffer),metadata=source.getUint32(8,true),count=source.getUint32(12,true),offset=source.getUint32(16,true);
 if(source.getUint32(0,true)!==0x314d4849||source.getUint32(4,true)!==1||metadata>512*1024||count>HEATMAP_MAX_RUNS||offset!==Math.ceil((24+metadata)/8)*8||offset+count*27!==buffer.byteLength||offset+count*48!==expectedBytes||source.getUint32(20,true)!==expectedBytes)throw Error('Packed heatmap envelope');
 const header=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(buffer,24,metadata)));validateHeatmapHeader(header);
 const out=new ArrayBuffer(expectedBytes),view=new DataView(out);new Uint8Array(out,0,offset).set(new Uint8Array(buffer,0,offset));
 for(let i=0;i<count;i++){const row=offset+i*48,from=source.getUint32(offset+i*4,true),to=source.getUint32(offset+count*4+i*4,true);if(from>=to||to>header.to-header.from)throw Error('Packed heatmap interval');
  view.setFloat64(row,header.from+from,true);view.setFloat64(row+8,header.from+to,true);view.setFloat64(row+16,header.priceTile*256+source.getUint8(offset+count*8+i),true);view.setFloat64(row+24,source.getUint16(offset+count*9+i*2,true),true);
  copy64(source,offset+count*11+i*8,view,row+32);copy64(source,offset+count*19+i*8,view,row+40);
 }return out;
}

/** Invert the optional gzip-xor-columns-v1 member before ordinary packed
 * validation and canonical SHA verification. Never round-trip through Number
 * arithmetic on financial fields. The input is owned by the batch decoder. */
export function restoreFinancialColumns(buffer:ArrayBuffer){
 if(buffer.byteLength<24||buffer.byteLength>HEATMAP_MAX_BYTES)throw Error('Invalid wire size');
 const view=new DataView(buffer),count=view.getUint32(12,true),offset=view.getUint32(16,true);
 if(offset<24||count>HEATMAP_MAX_RUNS||offset+count*27!==buffer.byteLength)throw Error('Invalid wire columns');
 const bytes=new Uint8Array(buffer),base=offset+11*count,planes=bytes.slice(base);
 const last=new Uint32Array(512*256);
 for(let i=0;i<count;i++){
  const layer=view.getUint16(offset+9*count+2*i,true);
  if(layer>=512)throw Error('Invalid wire layer');
  const key=layer*256+bytes[offset+8*count+i],prev=last[key]-1;
  last[key]=i+1;
  for(let j=0;j<16;j++){
   const k=base+(j>>3)*count*8+i*8+(j&7);
   bytes[k]=planes[j*count+i]^(prev<0?0:bytes[k+(prev-i)*8]);
  }
 }
}
