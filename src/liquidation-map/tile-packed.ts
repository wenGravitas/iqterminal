import{decodeHeatmapTile,validateHeatmapHeader,HEATMAP_MAX_BYTES,HEATMAP_MAX_RUNS}from'./tile-format';
/** Optional lossless transport transform. The canonical IHM1 prefix/header and
 * financial Float64 bits survive unchanged. Integer-only coordinates use bounded
 * offsets; unpacking recreates the canonical bytes for the ordinary SHA check. */
export function packHeatmapTransport(buffer:ArrayBuffer):ArrayBuffer{
 const tile=decodeHeatmapTile(buffer),source=new DataView(buffer),offset=source.getUint32(16,true),count=source.getUint32(12,true),out=new ArrayBuffer(offset+count*27),view=new DataView(out);
 new Uint8Array(out,0,offset).set(new Uint8Array(buffer,0,offset));
 for(let i=0;i<count;i++){const row=offset+i*48,from=source.getFloat64(row,true)-tile.header.from,to=source.getFloat64(row+8,true)-tile.header.from;if(from<0||to>0xffffffff)throw Error('Packed heatmap time capacity');
  view.setUint32(offset+i*4,from,true);view.setUint32(offset+count*4+i*4,to,true);view.setUint8(offset+count*8+i,source.getFloat64(row+16,true)-tile.header.priceTile*256);view.setUint16(offset+count*9+i*2,source.getFloat64(row+24,true),true);
  new Uint8Array(out,offset+count*11+i*8,8).set(new Uint8Array(buffer,row+32,8));new Uint8Array(out,offset+count*19+i*8,8).set(new Uint8Array(buffer,row+40,8));
 }return out;
}
export function unpackHeatmapTransport(buffer:ArrayBuffer,expectedBytes:number):ArrayBuffer{
 if(buffer.byteLength<24||buffer.byteLength>HEATMAP_MAX_BYTES||!Number.isSafeInteger(expectedBytes)||expectedBytes<24||expectedBytes>HEATMAP_MAX_BYTES)throw Error('Packed heatmap size');
 const source=new DataView(buffer),metadata=source.getUint32(8,true),count=source.getUint32(12,true),offset=source.getUint32(16,true);
 if(source.getUint32(0,true)!==0x314d4849||source.getUint32(4,true)!==1||metadata>512*1024||count>HEATMAP_MAX_RUNS||offset!==Math.ceil((24+metadata)/8)*8||offset+count*27!==buffer.byteLength||offset+count*48!==expectedBytes||source.getUint32(20,true)!==expectedBytes)throw Error('Packed heatmap envelope');
 const header=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(buffer,24,metadata)));validateHeatmapHeader(header);
 const out=new ArrayBuffer(expectedBytes),view=new DataView(out);new Uint8Array(out,0,offset).set(new Uint8Array(buffer,0,offset));
 for(let i=0;i<count;i++){const row=offset+i*48,from=source.getUint32(offset+i*4,true),to=source.getUint32(offset+count*4+i*4,true);if(from>=to||to>header.to-header.from)throw Error('Packed heatmap interval');
  view.setFloat64(row,header.from+from,true);view.setFloat64(row+8,header.from+to,true);view.setFloat64(row+16,header.priceTile*256+source.getUint8(offset+count*8+i),true);view.setFloat64(row+24,source.getUint16(offset+count*9+i*2,true),true);
  new Uint8Array(out,row+32,8).set(new Uint8Array(buffer,offset+count*11+i*8,8));new Uint8Array(out,row+40,8).set(new Uint8Array(buffer,offset+count*19+i*8,8));
 }return out;
}
