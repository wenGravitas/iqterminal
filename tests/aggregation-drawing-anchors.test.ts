import {expect,it} from 'vitest';
import {registerBuiltinDrawingTools,encodeClipboardPayload,decodeClipboardPayload,type Drawing} from 'openalgo-charts/draw';
import {CandleDomain} from '../src/aggregation/candle-domain';
import {DrawingAnchorProjection,drawingAnchors,DRAWING_ANCHOR_FIELD,DRAWING_ANCHOR_LIMITS} from '../src/aggregation/drawing-anchors';
import type {Candle} from '../src/feed/protocol';
registerBuiltinDrawingTools();
const now=Date.UTC(2026,11,6,9),spec={version:1,kind:'trend-reversal',continuation:'50',reversal:'29',distanceUnit:'ticks'} as const;
const event=(ordinal:number,time=now,id=`event:${ordinal}`):Candle=>({t:time,o:100,h:110,l:90,c:101,v:1,closed:true,revision:1,aggregationId:id,aggregationOrdinal:ordinal,aggregationCloseMs:time,aggregationFirstExecution:`source:agg:${ordinal*2+1}`,aggregationLastExecution:`source:agg:${ordinal*2+2}`});
function projection(key='source-a',candles=[event(0),event(1)],aggregation:typeof spec|{version:1;kind:'trend-reversal';continuation:string;reversal:string;distanceUnit:'ticks'}=spec){const domain=new CandleDomain('event');domain.setSnapshot(candles);return new DrawingAnchorProjection({key,aggregation,candles:domain});}
const native=()=>new DrawingAnchorProjection({key:'utc',aggregation:{version:1,kind:'time',period:1,unit:'minute'},candles:new CandleDomain('time')});
const drawing=(times:number[],tool='trend-line'):Drawing=>({id:'drawing',tool,points:times.map((time,i)=>({time,price:100+i})),paneIndex:0,zIndex:0,style:{color:'#aabbcc'},props:{label:'keep'}});
const apply=(d:Drawing,projection:DrawingAnchorProjection):Drawing=>({...d,...projection.project(d)});

it('retains independent same-time candle identities through canonical serialization and native projection',()=>{
 const p=projection(),d=p.captureGeometry(drawing([1,2])),saved=p.canonical(d);
 expect(saved.points.map(point=>point.time)).toEqual([now/1000,now/1000]);const metadata=drawingAnchors(saved)!;expect(metadata.anchors.map(anchor=>anchor.kind==='event'?anchor.id:null)).toEqual(['event:0','event:1']);
 const onNative=apply(saved,native());expect(onNative.points.map(point=>point.time)).toEqual([now/1000,now/1000]);expect(native().resolved(onNative)).toBe(true);
 const restored=apply(onNative,p);expect(restored.points).toEqual(d.points);expect(p.resolved(restored)).toBe(true);expect(restored.props!.label).toBe('keep');
});
it('preserves fractional and future offsets without manufacturing UTC dates in other domains',()=>{
 const p=projection(),d=p.captureGeometry(drawing([1.25,6.5])),saved=p.canonical(d),onNative=apply(saved,native());
 expect(saved.points.map(point=>point.time)).toEqual([now/1000,now/1000]);expect(native().resolved(onNative)).toBe(false);
 const back=apply(onNative,p);expect(back.points.map(point=>point.time)).toEqual([1.25,6.5]);expect(p.resolved(back)).toBe(true);
 const other=projection('other',[event(0),event(1)],{...spec,continuation:'70'});expect(other.resolved(apply(saved,other))).toBe(false);
});
it('treats unannotated loaded drawings as legacy UTC, including before event history is available',()=>{
 const empty=projection('source-a',[]),legacy=drawing([now/1000,now/1000]),waiting=apply(legacy,empty);expect(empty.resolved(waiting)).toBe(false);expect(waiting.points).toEqual(legacy.points);
 const ready=projection(),loaded=apply(waiting,ready);expect(ready.resolved(loaded)).toBe(true);expect(loaded.points.map(point=>point.time)).toEqual([2,2]);
 expect(drawingAnchors(loaded)!.anchors.every(anchor=>anchor.kind==='time')).toBe(true);expect(()=>empty.captureGeometry(drawing([1,2]))).toThrow('observed candles');
});
it('keeps exact source ordinals outside a retained slice and resolves a new source epoch by matching execution identity',()=>{
 const p=projection(),saved=p.canonical(p.captureGeometry(drawing([1,2]))),tail=projection('source-a',[event(10,now+1000)]);expect(apply(saved,tail).points.map(point=>point.time)).toEqual([1,2]);
 const warm=projection('new-epoch',[{...event(10),aggregationId:'new-event',aggregationFirstExecution:'source:agg:1'}]);const projected=apply(saved,warm);expect(projected.points[0]!.time).toBe(11);expect(warm.resolved(projected)).toBe(false);
 const ambiguous=projection('new-epoch',[{...event(10),aggregationFirstExecution:'other:agg:1'}]);expect(ambiguous.resolved(apply(saved,ambiguous))).toBe(false);
});
it('preserves source references on style-only edits, recaptures moved anchors, and never promotes unresolved placeholders',()=>{
 const p=projection(),first=p.captureGeometry(drawing([1,2])),before=drawingAnchors(first)!;
 const styled=p.captureGeometry({...first,style:{color:'#112233'}});expect(drawingAnchors(styled)!.anchors).toEqual(before.anchors);
 const moved=p.captureGeometry({...first,points:[{...first.points[0]!,time:2.5},first.points[1]!]});expect(drawingAnchors(moved)!.anchors[0]).toMatchObject({kind:'event',id:'event:1',offset:.5});expect(drawingAnchors(moved)!.anchors[1]).toEqual(before.anchors[1]);
 const pending=apply(p.canonical(moved),native()),restyled=native().captureGeometry({...pending,style:{color:'#ffffff'}});expect(native().resolved(restyled)).toBe(false);expect(drawingAnchors(restyled)!.anchors).toEqual(drawingAnchors(moved)!.anchors);
});
it('survives the native clipboard sanitizer for a bounded 512-point brush without changing prices',()=>{
 const p=projection('source-a',Array.from({length:512},(_,i)=>event(i,now,`event:${i}:${'x'.repeat(180)}`))),live=p.captureGeometry(drawing(Array.from({length:512},(_,i)=>i+1),'brush')),saved=p.canonical(live),json=encodeClipboardPayload([saved]),decoded=decodeClipboardPayload(json)!;
 expect(decoded).toHaveLength(1);const copy={...decoded[0]!,id:'copy',zIndex:0} as Drawing,back=apply(copy,p);expect(back.points).toEqual(live.points);expect(drawingAnchors(back)!.anchors).toHaveLength(512);expect((saved.props![DRAWING_ANCHOR_FIELD] as string[]).length).toBeGreaterThan(1);
});
it('rejects malformed/future or oversized metadata without touching the source document',()=>{
 const p=projection(),source=p.captureGeometry(drawing([1,2])),before=JSON.stringify(source);
 for(const chunks of [[],['{'],[JSON.stringify({...drawingAnchors(source),version:3})],Array(65).fill('x'),['x'.repeat(4097)]])expect(()=>drawingAnchors({...source,props:{...source.props,[DRAWING_ANCHOR_FIELD]:chunks}})).toThrow();
 expect(JSON.stringify(source)).toBe(before);expect(()=>p.captureGeometry(drawing(Array(513).fill(1),'brush'))).toThrow();expect(()=>p.captureGeometry(drawing([1,3+DRAWING_ANCHOR_LIMITS.offset]))).toThrow('offset');
});
it('leaves viewport drawings and their metadata entirely outside time projection',()=>{
 const p=projection(),d={...drawing([],'rectangle'),space:'viewport' as const,viewportPoints:[{x:.1,y:.2},{x:.5,y:.6}]};expect(p.captureGeometry(d)).toBe(d);expect(p.canonical(d)).toBe(d);expect(apply(d,p)).toEqual(d);expect(p.resolved(d)).toBe(true);
});
it('maps fractional geometry through known opening times but never extrapolates a future event clock',()=>{
 const p=projection('source-a',[event(0,now),event(1,now+2000),event(2,now+4000)]),live=p.captureGeometry(drawing([1.5,2.5])),saved=p.canonical(live),onNative=apply(saved,native());
 expect(saved.points.map(point=>point.time)).toEqual([(now+1000)/1000,(now+3000)/1000]);expect(native().resolved(onNative)).toBe(true);expect(apply(onNative,p).points).toEqual(live.points);
 const gap=apply(drawing([(now+1000)/1000,(now+3000)/1000]),p);expect(gap.points.map(point=>point.time)).toEqual([1.5,2.5]);expect(p.resolved(gap)).toBe(true);
 const future=p.captureGeometry(drawing([3.5,4])),waiting=apply(p.canonical(future),native());expect(native().resolved(waiting)).toBe(false);
 const extended=projection('source-a',[event(0,now),event(1,now+2000),event(2,now+4000),event(3,now+8000)]),observed=apply(future,extended);expect(native().resolved(apply(extended.canonical(observed),native()))).toBe(true);
});

it('persists execution-key anchors with logical offsets and migrates proved legacy ordinal geometry',()=>{
 const domain=new CandleDomain('event',5000,'execution');domain.setSnapshot([event(0),event(1)]);
 const p=new DrawingAnchorProjection({key:'source-a',aggregation:spec,candles:domain,logicalAxis:{toLogical:x=>(x-1)/2,toCoordinate:i=>1+2*i}});
 const live=p.captureGeometry(drawing([2,10])),saved=p.canonical(live);expect(drawingAnchors(saved)!.version).toBe(2);
 expect(drawingAnchors(saved)!.anchors[0]).toMatchObject({kind:'event-key',offset:.5,execution:'source:agg:1'});
 expect(apply(saved,p).points).toEqual(live.points);expect(native().resolved(apply(saved,native()))).toBe(false);
 const legacy=projection().canonical(projection().captureGeometry(drawing([1.5,2])));expect(apply(legacy,p).points.map(v=>v.time)).toEqual([2,3]);
 expect(()=>new DrawingAnchorProjection({key:'source-a',aggregation:spec,candles:domain})).toThrow('transforms');
});
