import {it,expect} from 'vitest';
import {CandleDomain} from '../src/aggregation/candle-domain';
import {EventDrawingGeometry,type LogicalAxisTransform} from '../src/aggregation/event-drawing-geometry';
import type {Candle} from '../src/feed/protocol';
const row=(ordinal:number,key:number):Candle=>({t:1000,o:100,h:100,l:100,c:100,v:1,revision:1,closed:true,aggregationId:`id:${key}`,aggregationFirstExecution:`source:agg:${key}`,aggregationOrdinal:ordinal,aggregationCloseMs:1000});
function geometry(rows:Candle[]){const d=new CandleDomain('event',5000,'execution');d.setSnapshot(rows);const keys=rows.map(c=>d.coordinate(c));const axis:LogicalAxisTransform={toLogical(x){let i=0;while(i<keys.length-2&&x>keys[i+1]!)i++;return i+(x-keys[i]!)/(keys[i+1]!-keys[i]!);},toCoordinate(index){const i=Math.max(0,Math.min(keys.length-2,Math.floor(index)));return keys[i]!+(index-i)*(keys[i+1]!-keys[i]!);}};return {d,g:new EventDrawingGeometry(d,axis)};}
it('captures fractional and future offsets in candle steps across sparse execution keys',()=>{
 const {g}=geometry([row(10,100),row(11,10000),row(12,10001)]);
 const a=g.capture(5050);expect(a.offset).toBe(.5);expect(g.resolve(a)).toBe(5050);
 const future=g.capture(10003.5);expect(future.offset).toBe(2.5);expect(g.resolve(future)).toBe(10003.5);
 const prepended=geometry([row(9,99),row(10,100),row(11,10000),row(12,10001)]);expect(prepended.g.resolve(a)).toBe(5050);
});
it('migrates legacy ordinal offsets only across proved contiguous observations',()=>{
 const {g}=geometry([row(10,100),row(11,10000),row(12,10001)]),a={...g.capture(100),offset:1.5};expect(g.resolveLegacy(a,10)).toBe(10000.5);
 expect(geometry([row(10,100),row(12,10001)]).g.resolveLegacy(a,10)).toBeNull();expect(g.resolveLegacy({...a,offset:4},10)).toBe(10003);
});
it('retains unresolved identities and refuses lossy native transforms',()=>{
 const {d,g}=geometry([row(10,100),row(11,10000)]),a=g.capture(100);expect(g.resolve({...a,execution:'other'})).toBeNull();
 const broken=new EventDrawingGeometry(d,{toLogical:x=>x,toCoordinate:x=>x+1});expect(()=>broken.capture(100)).toThrow('precision');
});
