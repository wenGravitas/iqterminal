import {describe,it,expect,vi,afterEach}from 'vitest';
import {cvdSettings,cvdAnchorAt,CVD_STEP as M,CvdCalculation,cvdValues,validateCvdPayload,type CvdPayload,type CvdRequest}from '../src/feed/cvd';
import {compactCvd,CvdPlotModel,cvdNumericPlotKey}from '../src/chart/cvd-model';
import {fullWindowSmaRange} from '../src/scripts/composition';
import {CvdService}from '../src/feed/cvd-service';
import {parseBinanceAggTrade,parseBinanceSpotAggTrade}from '../src/feed/footprint';
import {validateInstances,nativeInstance}from '../src/indicators/model';
const day=Date.UTC(2026,9,19),source='binance:spot' as const;
const request=(patch:Partial<CvdRequest>={}):CvdRequest=>({sources:['binance:spot','binance:perpetual'],anchor:'daily',origin:day,custom:day,...patch});
const payload=(values:number[],patch:Partial<CvdPayload>={}):CvdPayload=>({version:1,source:'binance:spot:BTCUSDT',stepMs:M,from:day,to:day+values.length*M,revision:1,snapshot:true,watermark:100,baseUnit:'BTC',quoteUnit:'USDT',
 buckets:values.map((base,i)=>({time:day+i*M,base,quote:base*(10+i),revision:1})),coverage:{from:day,to:day+values.length*M,gaps:[]},status:'live',asOf:day+values.length*M,...patch});
afterEach(()=>vi.useRealTimers());
it('adds tiered venue quantities exactly before final Float64 chart conversion',()=>{
 const settings=cvdSettings({sources:['binance:spot','binance:perpetual'],groups:[{id:'both',name:'Both',markets:['binance:spot','binance:perpetual'],revision:1}]}),plot=new CvdPlotModel();
 for(const [source,baseText,quoteText]of [['binance:spot','9007199254740993.00000001','9007199254740993.1'],['binance:perpetual','-9007199254740993','-9007199254740993']] as const)plot.update({source,points:[{time:day+M,period:day,base:Number(baseText),quote:Number(quoteText),baseText,quoteText,observed:true,available:true,partial:false,reset:true}],snapshot:true,removeBefore:day,coverage:{from:day,to:day+M,gaps:[]},status:'live',message:'Recorded history',asOf:day+M,stepMs:M});
 plot.derive(settings,'btc');expect(plot.value('total')!.value).toBe(0.00000001);
 const outputs=plot.projectNumericOutputs(settings,[{t:day,o:1,h:1,l:1,c:1,v:1,revision:1,closed:true}],M,day+M);expect(outputs.find(p=>p.plotKey==='cvdTotalBtc')!.values).toEqual([0.00000001]);expect(outputs.find(p=>p.plotKey==='cvdTotalUsdt')!.values).toEqual([0.1]);
});
it('keeps exact known-zero intervals complete and uses the declared chart grid',()=>{
 const plot=new CvdPlotModel(),settings=cvdSettings({sources:[source]}),end=day+5*M;
 plot.update({source,points:[{time:end,period:day,base:0,quote:0,baseText:'0',quoteText:'0',observed:false,available:true,partial:false,reset:true}],snapshot:true,removeBefore:day,coverage:{from:day,to:end,gaps:[]},status:'live',message:'Recorded history',asOf:end,stepMs:5*M});
 plot.derive(settings,'btc');expect(plot.value(source)).toMatchObject({value:0,partial:false});expect(plot.lines.get(source)!.stepMs).toBe(5*M);const output=plot.projectNumericOutputs(settings,[{t:day,o:1,h:1,l:1,c:1,v:1,revision:1,closed:true}],5*M,end);expect(output.find(p=>p.plotKey==='cvdTotalBtc')).toMatchObject({values:[0],quality:'complete'});
});
it('samples event candles at their real closes and keeps the supplied ordinal axis',()=>{
 const plot=new CvdPlotModel(),settings=cvdSettings({sources:[source],anchor:'continuous',origin:day}),step=5*M;
 plot.update({source,points:[1,2,3].map(i=>({time:day+i*step,period:day,base:10*i,quote:100*i,baseText:String(10*i),quoteText:String(100*i),observed:true,available:true,partial:false,reset:false})),snapshot:true,removeBefore:day,coverage:{from:day,to:day+3*step,gaps:[]},status:'live',message:'',asOf:day+3*step,stepMs:step});
 const candles=[0,1].map(ordinal=>({t:day,o:1,h:1,l:1,c:1,v:1,revision:1,closed:true,aggregationId:`event-${ordinal}`,aggregationOrdinal:ordinal,aggregationCloseMs:day+(ordinal+1)*step}));
 plot.deriveEvent(settings,'btc',candles,step,day+3*step,candles.map(candle=>candle.aggregationCloseMs),[1000,2000]);
 const points=plot.lines.get('total')!.points;
 expect(points.map(point=>[point.axis,point.time,point.value,point.partial])).toEqual([[1000,day,10,false],[2000,day,20,false]]);
 expect(plot.value('total',2000)).toMatchObject({axis:2000,value:20});
});
it('samples CVD at actual custom-time bucket ends without mistaking the carrier interval for a gap',()=>{
 const plot=new CvdPlotModel(),settings=cvdSettings({sources:[source],anchor:'continuous',origin:day}),step=20*M;
 plot.update({source,points:[1,2].map(i=>({time:day+i*step,period:day,base:10*i,quote:100*i,baseText:String(10*i),quoteText:String(100*i),observed:true,available:true,partial:false,reset:false})),snapshot:true,removeBefore:day,coverage:{from:day,to:day+2*step,gaps:[]},status:'live',message:'',asOf:day+2*step,stepMs:step});
 const candles=[0,1].map(i=>({t:day+i*step,o:1,h:1,l:1,c:1,v:1,revision:1,closed:true,aggregationEndMs:day+(i+1)*step}));
 const output=plot.projectNumericOutputs(settings,candles,5*M,day+2*step,candles.map(c=>c.aggregationEndMs)).find(p=>p.plotKey==='cvdTotalBtc');
 expect(output).toMatchObject({values:[10,20],quality:'complete',available:true});expect(output!.resets).toEqual([]);
});
describe('executed flow CVD',()=>{
 it('formats compact values without erasing tiny positives or awkward suffix boundaries',()=>{
   expect([999999,999.9,1e-9,-1000000,0].map(compactCvd)).toEqual(['+1M','+1K','+1e-9','−1M','0']);
 });
 it('calculates +100 -40 +20 exactly and keeps signed executed quote separate',()=>{
   const calc=new CvdCalculation(request());calc.apply(payload([100,-40,20]));
   expect(calc.snapshot().map(p=>p.base)).toEqual([100,60,80]);
   expect(calc.snapshot().map(p=>p.quote)).toEqual([1000,560,800]);
   expect(calc.snapshot().every(p=>!p.partial)).toBe(true);
 });
 it('is idempotent for repeated history, overlap and reconnect snapshots, revises suffixes',()=>{
   const calc=new CvdCalculation(request()),initial=payload([100,-40,20]);calc.apply(initial);calc.apply(initial);
   expect(calc.snapshot().at(-1)?.base).toBe(80);
   const changed=payload([100,-10,20],{revision:2});changed.buckets.forEach(b=>b.revision=2);
   calc.apply({...changed,snapshot:false,buckets:[changed.buckets[1]!]});
   expect(calc.snapshot().map(p=>p.base)).toEqual([100,90,110]);
   calc.apply(initial); // explicit authoritative restart snapshot can reset revision
   expect(calc.snapshot().at(-1)?.base).toBe(80);
   calc.apply({...initial,snapshot:false,revision:0,buckets:[]});
   expect(calc.snapshot().at(-1)?.base).toBe(80);
 });
 it('resets on UTC days and Mondays, and rounds custom anchors forward without pre-anchor flow',()=>{
   expect(cvdAnchorAt(day+5*86400000+100,request({anchor:'weekly'}))).toBe(day);
   expect(cvdAnchorAt(day+7*86400000,request({anchor:'weekly'}))).toBe(day+7*86400000);
   const daily=new CvdCalculation(request());daily.apply(payload([1,2],{from:day+86400000-M,to:day+86400000+M,buckets:[{time:day+86400000-M,base:5,quote:50,revision:1},{time:day+86400000,base:2,quote:20,revision:1}],coverage:{from:day,to:day+86400000+M,gaps:[]},asOf:day+86400000+M}));
   expect(daily.snapshot().map(p=>p.base)).toEqual([5,2]);expect(daily.snapshot()[1]?.reset).toBe(true);
   const custom=new CvdCalculation(request({anchor:'custom',custom:day+1}));custom.apply(payload([100,-40,20]));
   expect(custom.snapshot().map(p=>p.base)).toEqual([-40,-20]);expect(cvdAnchorAt(day,request({anchor:'custom',custom:day+1}))).toBe(day+M);
 });
 it('preserves cumulative checkpoints through pruning and handles earlier pagination/backfill',()=>{
   const calc=new CvdCalculation(request({anchor:'continuous'}));calc.apply(payload([100,-40,20]));
   const pruned=payload([20],{from:day+2*M,to:day+4*M,revision:2,snapshot:false,buckets:[{time:day+3*M,base:5,quote:65,revision:2}],coverage:{from:day,to:day+4*M,gaps:[]},asOf:day+4*M});
   calc.apply(pruned);expect(calc.snapshot().map(p=>p.base)).toEqual([80,85]);
   const backfilled=payload([100,-40,20,5],{revision:3});backfilled.buckets.forEach(b=>b.revision=3);
   calc.apply(backfilled);expect(calc.snapshot().map(p=>p.base)).toEqual([100,60,80,85]);
 });
 it('keeps Bybit observations inside a sub-minute session gap partial after reconnect',()=>{
   const calc=new CvdCalculation(request({sources:['bybit:perpetual']}));
   const gap={from:day+M+14725,to:day+M+17456};
   const input=payload([0,-7.532,1],{source:'bybit:perpetual:BTCUSDT',
     coverage:{from:day,to:day+3*M,gaps:[gap]}});
   input.buckets[1]!.quote=-328158.7932;
   calc.apply(input);
   calc.apply({...input,status:'live',snapshot:false,buckets:[],revision:2});
   const points=calc.snapshot();
   expect(points[0]?.partial).toBe(false);
   expect(points[1]).toMatchObject({base:-7.532,quote:-328158.7932,observed:false,partial:true});
   expect(points[2]).toMatchObject({observed:true,partial:true});
 });
 it('distinguishes confirmed zero from missing flow and does not repair gaps on reconnect',()=>{
   const calc=new CvdCalculation(request());calc.apply(payload([10,0,20],{coverage:{from:day,to:day+3*M,gaps:[{from:day+M,to:day+2*M}]}}));
   expect(calc.snapshot().map(p=>p.observed)).toEqual([true,false,true]);expect(calc.snapshot()[2]?.partial).toBe(true);
   calc.apply(payload([10,0,20],{status:'live',snapshot:false,buckets:[],coverage:{from:day,to:day+3*M,gaps:[{from:day+M,to:day+2*M}]}}));
   expect(calc.snapshot()[2]?.partial).toBe(true);
   calc.apply(payload([10,0,20],{revision:2,status:'live'}));
   // An explicit successful coverage repair can make the already-cached zero complete.
   expect(calc.snapshot()[2]?.partial).toBe(false);
   const partial=new CvdCalculation(request());partial.apply(payload([10],{coverage:{from:day+1000,to:day+30000,gaps:[]},asOf:day+30000}));
   expect(partial.snapshot()[0]?.partial).toBe(true);
 });
 it('does not draw an invented zero before any observed source data',()=>{
   const calc=new CvdCalculation(request());calc.apply(payload([0,0],{coverage:{from:day+3*M,to:day+3*M,gaps:[]}}));
   expect(calc.snapshot().every(p=>!p.available)).toBe(true);
   const plot=new CvdPlotModel();plot.update({source,points:calc.snapshot(),snapshot:true,removeBefore:day,coverage:{from:day+3*M,to:day+3*M,gaps:[]},status:'awaiting',message:'No observations',asOf:day+3*M});
   plot.derive(cvdSettings({sources:[source]}),'btc');expect(plot.value('total')?.value).toBeNull();
   const zero=new CvdCalculation(request());zero.apply(payload([0,0]));expect(zero.snapshot().at(-1)).toMatchObject({available:true,observed:true,base:0,partial:false});
 });
 it('keeps independent source identity; overlapping groups deduplicate totals and filtered groups',()=>{
   const values=new Map([['a',{value:100,observed:true,partial:false}],['b',{value:60,observed:true,partial:false}],['c',{value:20,observed:true,partial:false}]]);
   const groups=[{id:'one',name:'One',markets:['a','b'],revision:1},{id:'two',name:'Two',markets:['b','c'],revision:1}] as any;
   expect(cvdValues(['a','b','c'] as any,values,groups).total.value).toBe(180);
   const filtered=cvdValues(['a','c']as any,values,groups);
   expect(filtered.total.value).toBe(120);expect(filtered.groups.map(g=>[g.value,g.filtered])).toEqual([[100,true],[20,true]]);
   const config=cvdSettings({sources:['binance:spot','binance:perpetual','hyperliquid:perpetual']});
   expect(config.sources).toEqual(['binance:spot','binance:perpetual']);
   expect(cvdSettings({sources:[]}).sources).toEqual([]);
 });
 it('line hiding and venue/aggregation presentation never change the deduplicated total',()=>{
   const plot=new CvdPlotModel(),calc=new CvdCalculation(request());calc.apply(payload([100,-40,20]));
   const s={source,points:calc.snapshot(),snapshot:true,removeBefore:day,coverage:payload([]).coverage,status:'live' as const,message:'',asOf:day+3*M};
   plot.update(s);plot.update({...s,source:'binance:perpetual',points:calc.snapshot().map(p=>({...p,base:p.base*2,quote:p.quote*2}))});
   const settings=cvdSettings({sources:['binance:spot','binance:perpetual'],groups:[{id:'mix',name:'My basket',markets:['binance:spot','binance:perpetual'],revision:1}]});
   plot.derive(settings,'btc');expect(plot.value('total')?.value).toBe(240);
   plot.derive({...settings,hidden:['binance:spot'],mode:'aggregations'},'btc');
   expect(plot.value('total')?.value).toBe(240);expect(plot.value('mix')?.value).toBe(240);
   plot.derive({...settings,sources:['binance:spot'],mode:'aggregations'},'btc');
   expect(plot.value('total')?.value).toBe(80);expect(plot.lines.get('mix')?.filtered).toBe(true);
   plot.derive(settings,'usdt');expect(plot.value('total')?.value).toBe(2400);
 });
 it('projects stable BTC and executed-notional outputs onto host candles without future sampling',()=>{
   const plot=new CvdPlotModel(),calc=new CvdCalculation(request()),history=payload([100,-40,20],{asOf:day+150000});
   calc.apply(history);
   const spot={source:'binance:spot' as const,points:calc.snapshot(),snapshot:true,removeBefore:day,coverage:history.coverage,status:'live' as const,message:'',asOf:history.asOf};
   const perpetual={...spot,source:'binance:perpetual' as const,points:spot.points.map(point=>({...point,base:point.base*2,quote:point.quote*2}))};
   plot.update(spot);plot.update(perpetual);
   const settings=cvdSettings({sources:['binance:spot','binance:perpetual'],groups:[{id:'core',name:'BTC core',markets:['binance:spot','binance:perpetual'],revision:1}]});
   const forming=[{t:day,o:1,h:1,l:1,c:1,v:0,revision:1,closed:false}];
   const projected=plot.projectNumericOutputs(settings,forming,5*M,day+150000);
   expect(projected.find(output=>output.plotKey==='cvdTotalBtc')?.values).toEqual([240]);
   expect(projected.find(output=>output.plotKey==='cvdTotalUsdt')?.values).toEqual([2400]);
   expect(projected.map(output=>output.plotKey)).toEqual(expect.arrayContaining(['cvdVenueBinanceSpotBtc','cvdVenueBinanceSpotUsdt',cvdNumericPlotKey('group:core','BTC'),cvdNumericPlotKey('group:core','USDT')]));
   expect(projected.every(output=>output.values.length===forming.length&&output.quality==='complete')).toBe(true);
   const changedMode=plot.projectNumericOutputs(cvdSettings({...settings,mode:'aggregations',hidden:['total'],units:'usdt'}),forming,5*M,day+150000);
   expect(changedMode.map(output=>output.plotKey)).toEqual(projected.map(output=>output.plotKey));
   expect(changedMode.find(output=>output.plotKey==='cvdTotalBtc')?.values).toEqual([240]);
   const closed=[{...forming[0]!,closed:true}],closedAtTwoMinutes=plot.projectNumericOutputs(settings,closed,2*M,day+120000);
   expect(closedAtTwoMinutes.find(output=>output.plotKey==='cvdTotalBtc')?.values).toEqual([180]);
   expect(closedAtTwoMinutes.find(output=>output.plotKey==='cvdTotalUsdt')?.values).toEqual([1680]);
   const gapTimeline=[{...forming[0]!,closed:true},{...forming[0]!,t:day+M,closed:true},{...forming[0]!,t:day+5*M,closed:true},
     {...forming[0]!,t:day+6*M,closed:true},{...forming[0]!,t:day+7*M,closed:true}];
   const afterGap=plot.projectNumericOutputs(settings,gapTimeline,M,day+8*M).find(output=>output.plotKey==='cvdTotalBtc')!;
   expect(afterGap.quality).toBe('partial');expect(afterGap.resets.some(reset=>reset.fromTime===day+5*M)).toBe(true);
   const sma=fullWindowSmaRange(afterGap.values,2,0,afterGap.values.length,gapTimeline.map(candle=>candle.t),afterGap.resets);
   expect(sma[2]).toBeNull();expect(sma[3]).toBe((afterGap.values[2]!+afterGap.values[3]!)/2);
 });
 it('retains stale contributions in the total and marks later combined samples incomplete',()=>{
   const plot=new CvdPlotModel(),calc=new CvdCalculation(request());calc.apply(payload([100,-40,20]));
   plot.update({source,points:calc.snapshot().slice(0,1),snapshot:true,removeBefore:day,coverage:{from:day,to:day+M,gaps:[]},status:'stale',message:'disconnect',asOf:day+3*M});
   plot.update({source:'binance:perpetual',points:calc.snapshot(),snapshot:true,removeBefore:day,coverage:{from:day,to:day+3*M,gaps:[]},status:'live',message:'',asOf:day+3*M});
   plot.derive(cvdSettings({}),'btc');expect(plot.value('total')).toMatchObject({value:180,partial:true});
   expect(plot.value(source)?.value).toBeNull();
 });
 it('incremental replacement equals full replay over many corrected buckets',()=>{
   const calc=new CvdCalculation(request()),values=Array.from({length:300},(_,i)=>Math.sin(i)*10);
   calc.apply(payload(values));for(let i=250;i<300;i++){values[i]=i%2?17:-9;const p=payload(values,{revision:i+2,snapshot:false});p.buckets=p.buckets.slice(i);p.buckets.forEach(b=>b.revision=i+2);calc.apply(p);}
   const fresh=new CvdCalculation(request());fresh.apply(payload(values));
   expect(calc.snapshot()).toEqual(fresh.snapshot());
 });
 it('verifies adapter maker semantics, base/quote conversions and persisted settings',()=>{
   const raw={e:'aggTrade',s:'BTCUSDT',a:1,f:1,l:1,T:day,E:day,p:'100',q:'2',m:true};
   expect(parseBinanceAggTrade(raw)).toMatchObject({trade:{side:'sell',quantity:2}});
   expect(parseBinanceSpotAggTrade({...raw,m:false})).toMatchObject({trade:{side:'buy',market:'spot',quantity:2}});
   expect(parseBinanceAggTrade({...raw,m:'false'})).toHaveProperty('rejected');
   const settings=cvdSettings({anchor:'continuous',origin:day,custom:day+123,mode:'aggregations',hidden:['total'],colors:{'binance:spot':'#abc123'}});
   const native=nativeInstance('native.multi-venue-cvd',{...settings});
   expect(validateInstances(JSON.parse(JSON.stringify([native])))).toEqual([native]);
   expect(validateInstances([])).toEqual([]);
 });
 it('rejects mismatched instruments, units, unbounded/duplicate buckets',()=>{
   expect(()=>validateCvdPayload(payload([1]),source)).not.toThrow();
   expect(()=>validateCvdPayload({...payload([1]),source:'binance:spot:ETHUSDT'},source)).toThrow();
   expect(()=>validateCvdPayload({...payload([1]),quoteUnit:'USD'},source)).toThrow();
   const p=payload([1]);p.buckets.push(p.buckets[0]!);expect(()=>validateCvdPayload(p,source)).toThrow();
 });
});
describe('shared CVD worker service',()=>{
 it('shares history per underlying market and ACK-coalesces without double counting',async()=>{
   vi.useFakeTimers();const events:any[]=[],calls:string[]=[];
   const fetcher=vi.fn(async(url:any)=>{calls.push(String(url));const src=String(url).includes('market=spot')?source:'binance:perpetual';return new Response(JSON.stringify({...payload([100,-40,20]),source:src+':BTCUSDT'}));});
   const service=new CvdService({},event=>events.push(event),true,fetcher as any,()=>day+3*M);
   service.subscribe('one',request());service.subscribe('two',request());
   await vi.advanceTimersByTimeAsync(20);
   expect(calls).toHaveLength(2);expect(events).toHaveLength(2);
   for(const e of events)service.ack(e.ids[0],e.generation,e.batchId);
   const update=payload([100,-10,20],{revision:2,snapshot:false});update.buckets[1]!.revision=2;service.ingest(source,update);service.ingest(source,update);
   for(const e of [...events])service.ack(e.ids[0],e.generation,e.batchId);
   expect(service.diagnostics().sources.every(s=>s.buckets===3)).toBe(true);
   service.unsubscribe('one');expect(service.diagnostics().clients).toBe(1);
   service.unsubscribe('two');expect(service.diagnostics().sources).toEqual([]);
   service.dispose();
 });
 it('reuses direct execution feeds, deduplicates IDs and keeps unrepaired reconnect gaps',()=>{
   vi.useFakeTimers();let clock=day+30000,receive:any;const release=vi.fn(),subscribe=vi.fn((_id,fn)=>{receive=fn;return release;}),events:any[]=[];
   const service=new CvdService({spot:{subscribeExecutions:subscribe} as any},e=>events.push(e),false,undefined,()=>clock);
   service.subscribe('one',request({sources:[source]}));service.subscribe('two',request({sources:[source]}));
   expect(subscribe).toHaveBeenCalledTimes(1);
   const trade={executionId:'a',timeMs:clock,side:'buy',quantity:2,price:100,quoteNotionalText:'200'};
   receive([trade,trade],{state:'live'},day);for(const e of [...events])service.ack(e.ids[0],e.generation,e.batchId);
   expect(events.at(-1).series[0].points.at(-1)).toMatchObject({base:2,quote:200,available:true});
   clock+=M;receive([],{state:'reconnecting'},day);for(const e of [...events])service.ack(e.ids[0],e.generation,e.batchId);
   clock+=M;receive([{...trade,executionId:'b',timeMs:clock,side:'sell',quantity:1,price:120,quoteNotionalText:'120'}],{state:'live'},day);
   for(const e of [...events])service.ack(e.ids[0],e.generation,e.batchId);
   expect(events.at(-1).series[0].points.at(-1)).toMatchObject({base:1,quote:80,partial:true});
   expect(events.at(-1).series[0].coverage.gaps.length).toBeGreaterThan(0);
   service.unsubscribe('one');expect(release).not.toHaveBeenCalled();service.unsubscribe('two');expect(release).toHaveBeenCalledTimes(1);
 });
 it('does not connect any source for empty membership, or enable fixtures as a fallback',async()=>{
   vi.useFakeTimers();const requestFn=vi.fn(async()=>{throw Error('offline');}),events:any[]=[];
   const service=new CvdService({},e=>events.push(e),true,requestFn as any,()=>day+3*M);
   service.subscribe('empty',request({sources:[]}));await vi.advanceTimersByTimeAsync(500);expect(requestFn).not.toHaveBeenCalled();
   service.subscribe('one',request({sources:[source]}));await vi.advanceTimersByTimeAsync(20);
   expect(events.at(-1)?.series[0]).toMatchObject({status:'unavailable',points:[],asOf:0});expect(service.diagnostics().fixture).toBe(false);service.dispose();
 });
 it('normalizes duplicate incomplete-history errors and keeps last data time through failed retries',async()=>{
   vi.useFakeTimers();let now=day+3*M;
   const responses:any[]=[new Response(''),{ok:true,status:200,text:async()=>'   '}];
   const fetcher=vi.fn(async()=>responses.shift()),events:any[]=[];
   const service=new CvdService({},event=>events.push(event),true,fetcher as any,()=>now);
   const ack=(event:any)=>service.ack(event.ids[0],event.generation,event.batchId);
   try{
     service.subscribe('one',request({sources:[source]}));await vi.advanceTimersByTimeAsync(20);
     expect(events).toHaveLength(1);
     expect(events[0].series[0]).toMatchObject({status:'unavailable',message:'Signed history unavailable: Incomplete JSON response',asOf:0});
     ack(events[0]);now+=5000;await vi.advanceTimersByTimeAsync(5000);
     expect(fetcher).toHaveBeenCalledTimes(2);expect(events).toHaveLength(1);
   }finally{service.dispose();}
 });
 it('keeps the HTTP status when a failed history response has no JSON body',async()=>{
   vi.useFakeTimers();const events:any[]=[],fetcher=vi.fn(async()=>new Response('',{status:502}));
   const service=new CvdService({},event=>events.push(event),true,fetcher as any,()=>day+3*M);
   try{
     service.subscribe('one',request({sources:[source]}));await vi.advanceTimersByTimeAsync(20);
     expect(events.at(-1)?.series[0]).toMatchObject({status:'unavailable',message:'Signed history unavailable: Execution history HTTP 502',asOf:0});
   }finally{service.dispose();}
 });
 it('lets a slow full snapshot finish while delta timeouts and cancellation stay bounded',async()=>{
   vi.useFakeTimers();vi.setSystemTime(day+3*M);
   const events:any[]=[],timeouts:number[]=[],signals:AbortSignal[]=[];
   const timeoutSpy=vi.spyOn(AbortSignal,'timeout').mockImplementation((milliseconds:number)=>{
     timeouts.push(milliseconds);const controller=new AbortController();
     setTimeout(()=>controller.abort(new DOMException('The operation timed out','TimeoutError')),milliseconds);
     return controller.signal;
   });
   const wait=(signal:AbortSignal|null|undefined,milliseconds:number)=>new Promise<void>((resolve,reject)=>{
     const finish=()=>{signal?.removeEventListener('abort',cancel);resolve();};
     const cancel=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);reject(signal?.reason??new DOMException('Aborted','AbortError'));};
     const timer=setTimeout(finish,milliseconds);
     if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
   });
   const fetcher=vi.fn(async(url:string,init?:RequestInit)=>{
     const signal=init?.signal??undefined;signals.push(signal as AbortSignal);
     const since=Number(new URL(url,'http://localhost').searchParams.get('since'));
     if(since===0){await wait(signal,40_000);return new Response(JSON.stringify(payload([100])));}
     return new Promise<Response>((_resolve,reject)=>{
       const cancel=()=>reject(signal?.reason??new DOMException('Aborted','AbortError'));
       if(signal?.aborted)cancel();else signal?.addEventListener('abort',cancel,{once:true});
     });
   });
   const service=new CvdService({},event=>events.push(event),true,fetcher as any,Date.now);
   const acknowledge=(event:any)=>service.ack(event.ids[0],event.generation,event.batchId);
   try{
     service.subscribe('slow-history',request({sources:[source]}));
     await vi.advanceTimersByTimeAsync(39_999);
     expect(fetcher).toHaveBeenCalledTimes(1);expect(events).toHaveLength(0);expect(timeouts).toEqual([60_000]);
     await vi.advanceTimersByTimeAsync(1);
     expect(events.at(-1)?.series[0]).toMatchObject({status:'live'});acknowledge(events.at(-1));

     await vi.advanceTimersByTimeAsync(1_000);
     expect(fetcher).toHaveBeenCalledTimes(2);expect(timeouts).toEqual([60_000,25_000]);
     const timedDelta=signals.at(-1)!;
     await vi.advanceTimersByTimeAsync(25_000);
     expect(timedDelta.aborted).toBe(true);expect(events.at(-1)?.series[0].status).toBe('stale');acknowledge(events.at(-1));

     const beforeCancellation=events.length;
     await vi.advanceTimersByTimeAsync(5_000);
     expect(fetcher).toHaveBeenCalledTimes(3);expect(timeouts).toEqual([60_000,25_000,25_000]);
     const cancelledRetry=signals.at(-1)!;
     service.unsubscribe('slow-history');
     expect(cancelledRetry.aborted).toBe(true);await Promise.resolve();expect(events).toHaveLength(beforeCancellation);
   }finally{service.dispose();timeoutSpy.mockRestore();}
 });
});
it('replays the entire equal-end event suffix on a source correction',()=>{
 const plot=new CvdPlotModel(),settings=cvdSettings({sources:[source],anchor:'continuous',origin:day});
 const point=(i:number,n=i)=>({time:day+i*M,period:day,base:n,quote:n,baseText:String(n),quoteText:String(n),observed:true,available:true,partial:false,reset:false});
 const series={source,points:[point(1),point(2),point(3)],snapshot:true,removeBefore:day,coverage:{from:day,to:day+3*M,gaps:[]},status:'live' as const,message:'',asOf:day+3*M,stepMs:M};
 const ends=[1,1,2,2,3].map(i=>day+i*M),axes=ends.map((_,i)=>i);
 const candles=ends.map((end,i)=>({t:day,o:1,h:1,l:1,c:1,v:1,revision:1,closed:i!==4,aggregationId:String(i),aggregationOrdinal:i,aggregationCloseMs:end}));
 plot.update(series);plot.deriveEvent(settings,'btc',candles,M,day+3*M,ends,axes);
 const before=plot.work.pointsDerived;
 plot.update({...series,points:[point(2,12)],snapshot:false});
 plot.deriveEvent(settings,'btc',candles,M,day+3*M,ends,axes,day+2*M);
 expect(plot.work.pointsDerived-before).toBe(3);
 const full=new CvdPlotModel();full.update({...series,points:[point(1),point(2,12),point(3)]});
 full.deriveEvent(settings,'btc',candles,M,day+3*M,ends,axes);
 expect(plot.lines).toEqual(full.lines);

 // A quiet poll can move the confirmation boundary during a host patch.
 const delayed={...series,points:[point(1),point(2,12),point(3)],asOf:day+M};
 plot.update(delayed);
 plot.deriveEvent(settings,'btc',candles,M,day+3*M,ends,axes,-Infinity,4);
 const reference=new CvdPlotModel();reference.update(delayed);
 reference.deriveEvent(settings,'btc',candles,M,day+3*M,ends,axes);
 expect(plot.lines).toEqual(reference.lines);
});

describe('restored spot CVD',()=>{
 it('hands off the same signed quantities and coverage without another read or client',async()=>{
  vi.useFakeTimers();
  async function snapshot(prime:boolean){
   const events:any[]=[],read=vi.fn(async()=>new Response(JSON.stringify(payload([100,-40,20]))));
   const service=new CvdService({},event=>events.push(event),true,read,()=>day+3*M);
   try{
    if(prime){
     service.primeSpot('restore');service.primeSpot('other');
     await vi.advanceTimersByTimeAsync(20);
     expect(service.clientCount).toBe(0);expect(events).toHaveLength(0);
     expect(service.diagnostics().sources[0]?.buckets).toBe(3);
    }
    for(let i=0;i<8;i++)service.subscribe(String(i),request({sources:[source]}));
    service.unsubscribe('restore');
    await vi.advanceTimersByTimeAsync(20);
    expect(service.clientCount).toBe(8);expect(events).toHaveLength(8);
    expect(read).toHaveBeenCalledTimes(1);
    expect(events[0].series[0].points).toHaveLength(3);
    return events.map(event=>event.series);
   }finally{service.dispose();}
  }
  expect(await snapshot(true)).toEqual(await snapshot(false));
 });
 it('cancels abandoned reads but keeps an in-flight read for a real panel',async()=>{
  vi.useFakeTimers();
  const signals:AbortSignal[]=[];
  const service=new CvdService({},()=>{},true,(_,init)=>new Promise((_,reject)=>{
   const signal=init!.signal!;signals.push(signal);
   signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  }),()=>day+3*M);
  try{
   service.primeSpot('old');await vi.advanceTimersByTimeAsync(1);
   service.unsubscribe('old');expect(signals[0]?.aborted).toBe(true);
   await vi.advanceTimersByTimeAsync(1);
   service.primeSpot('new');await vi.advanceTimersByTimeAsync(1);
   service.subscribe('panel',request({sources:[source]}));service.unsubscribe('new');
   await vi.advanceTimersByTimeAsync(20);
   expect(signals).toHaveLength(2);expect(signals[1]?.aborted).toBe(false);
   service.unsubscribe('panel');expect(signals[1]?.aborted).toBe(true);
   expect(service.diagnostics().sources).toEqual([]);
  }finally{service.dispose();await vi.advanceTimersByTimeAsync(1);}
 });
});

it('seeks before a dirty suffix on uneven venue grids without carrying values across UTC resets',()=>{
 const plot=new CvdPlotModel(),settings=cvdSettings({sources:[source,'binance:perpetual'],anchor:'daily'});
 const make=(id:'binance:spot'|'binance:perpetual',data:number[][],snapshot=true)=>({
  source:id,snapshot,removeBefore:day-2*M,status:'live' as const,message:'',asOf:day+4*M,
  coverage:{from:day-2*M,to:day+4*M,gaps:[]},
  points:data.map(([i,base])=>({time:day+i*M,period:i>0?day:day-86400000,base,quote:base*100,available:true,observed:true,partial:false,reset:i===1}))});
 plot.update(make(source,[[0,90],[2,5],[4,9]]));
 plot.update(make('binance:perpetual',[[0,20],[1,-10],[3,-5]]));
 plot.derive(settings,'btc');
 const total=()=>plot.lines.get('total')!.points.map(p=>[p.value,p.partial]);
 expect(total()).toEqual([[110,false],[-10,true],[-5,true],[0,true],[4,true]]);
 expect(plot.lines.get(source)!.points.map(p=>p.value)).toEqual([90,5,null,9]);
 const work=plot.work.pointsDerived;
 plot.update(make('binance:perpetual',[[3,2]],false));plot.derive(settings,'btc');
 expect(plot.work.pointsDerived-work).toBe(2);
 expect(total()).toEqual([[110,false],[-10,true],[-5,true],[7,true],[11,true]]);
 plot.derive(settings,'usdt');
 expect(total().at(-1)).toEqual([1100,true]);
});
