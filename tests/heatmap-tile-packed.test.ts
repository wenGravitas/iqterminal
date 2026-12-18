import{test}from'vitest';import assert from'node:assert/strict';import{encodeHeatmapTile,decodeHeatmapTile,type HeatmapHeader}from'../src/liquidation-map/tile-format';import{packHeatmapTransport,unpackHeatmapTransport}from'../src/liquidation-map/tile-packed';
const from=Math.floor(1796137500000/(3600000*64))*(3600000*64),header:HeatmapHeader={format:1,semantics:'exact-stock-runs',dataset:'fixture',modelVersion:'v4',sourceHead:1,resolution:3600000,priceWidth:25,from,to:from+3600000*64,priceTile:9,priceBins:256,layers:[{instrumentId:'hl:BTC',venue:'hyperliquid',kind:'observed',side:'long',scenario:'reported',leverage:null,quote:'USD',quoteVerified:true,modelVersion:'v4',riskVersion:'reported'}],states:[{quality:[],sources:[]}],coverage:[{from,to:from+3600000*64,state:0}]};
test('packed coordinates preserve canonical bytes and exact financial Float64 values',()=>{
 const rows:number[]=[];for(let i=0;i<1000;i++)rows.push(from+i*60000,from+i*60000+53789,header.priceTile*256+i%256,0,(i+1)/7,(i+1)/11*60000);
 rows.push(from+64*3600000-1,from+64*3600000,header.priceTile*256+255,0,Number.MIN_VALUE,Number.MAX_VALUE);
 const canonical=encodeHeatmapTile({header,values:Float64Array.from(rows)}),packed=packHeatmapTransport(canonical),restored=unpackHeatmapTransport(packed,canonical.byteLength);assert.deepEqual(new Uint8Array(restored),new Uint8Array(canonical));assert.ok(packed.byteLength<canonical.byteLength);assert.deepEqual(decodeHeatmapTile(restored).values,Float64Array.from(rows));
 const empty=encodeHeatmapTile({header,values:new Float64Array()});assert.deepEqual(packHeatmapTransport(empty),empty);assert.deepEqual(unpackHeatmapTransport(empty,empty.byteLength),empty);
});
test('malformed packed envelopes and intervals cannot allocate or admit invalid canonical data',()=>{
 const canonical=encodeHeatmapTile({header,values:new Float64Array([from,from+1000,header.priceTile*256,0,1,60000])}),packed=packHeatmapTransport(canonical),offset=new DataView(packed).getUint32(16,true);
 assert.throws(()=>unpackHeatmapTransport(packed,canonical.byteLength+1),/envelope/);assert.throws(()=>unpackHeatmapTransport(packed.slice(0,-1),canonical.byteLength),/envelope/);
 for(const at of[0,4,8,12,16,20]){const bad=packed.slice(0);new DataView(bad).setUint32(at,0xffffffff,true);assert.throws(()=>unpackHeatmapTransport(bad,canonical.byteLength),/envelope/);}
 const bad=packed.slice(0);new DataView(bad).setUint32(offset+4,0xffffffff,true);assert.throws(()=>unpackHeatmapTransport(bad,canonical.byteLength),/interval/);
});

import {restoreFinancialColumns} from '../src/liquidation-map/tile-packed';
test('wire vector restores both fields with separate layer and bin predictors',()=>{
 const bytes=new Uint8Array(24+27*4),view=new DataView(bytes.buffer);
 view.setUint32(12,4,true);view.setUint32(16,24,true);bytes.set([1,2,1,1],56);view.setUint16(64,511,true);
 bytes.set(Buffer.from('01091118020a1218030b1318040c1418050d1518060e1618070f17180810182821293118222a3218232b3318242c3418252d3518262e3618272f371828303868','hex'),68);
 restoreFinancialColumns(bytes.buffer);
 assert.deepEqual([...bytes.slice(68)],Array.from({length:64},(_,i)=>i+1));
 view.setUint16(64,512,true);
 assert.throws(()=>restoreFinancialColumns(bytes.buffer),/layer/);
 assert.throws(()=>restoreFinancialColumns(bytes.buffer.slice(0,-1)),/columns/);
});
