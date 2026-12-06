import {test,expect} from '@playwright/test';
import {mkdir,writeFile} from 'node:fs/promises';

test('chart edge loads equal-timestamp ordinal pages without moving drawing anchors',async({page})=>{
 test.setTimeout(120000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));await page.goto('/?fixture=1&fixtureTime=now');
 await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].some((p:any)=>p.selection.venue==='binance'&&p.candles.length>100));
 await page.evaluate(async()=>{
  const fixture=await import('../../tests/fixtures/execution-aggregation.ts'),t=(window as any).__terminal,p=[...t.panels.values()].find((p:any)=>p.selection.venue==='binance'),now=Date.now();
  const trades=Array.from({length:2004},(_,i)=>({id:`binance:perpetual:BTCUSDT:agg:${i+1}`,sequence:String(i+1),timeMs:now-1000,price:i%2?'106':'100',quantity:'0.1',quoteNotional:i%2?'10.6':'10',side:'buy' as const}));
  const response=fixture.executionFixtureResponse({from:now-900000,to:now+5000,now,trades,detail:'candles'});response.coverage.discardedBars=0;response.coverage.firstRetainedOrdinal=0;response.coverage.complete=false;
  (window as any).__ordinalHistory={p,commands:[]};const send=t.feed.send.bind(t.feed);t.feed.send=(command:any)=>{if(command.beforeOrdinal!==undefined)(window as any).__ordinalHistory.commands.push(command);return send(command);};
  t.feed.send({type:'execution-aggregation-fixture',response});p.select({...p.selection,venue:'binance',market:'perpetual',interval:'1m',aggregation:response.aggregation,type:'candle',indicators:[]});
 });
 await page.waitForFunction(()=>(window as any).__ordinalHistory.p.candles.length===500);
 const anchor=await page.evaluate(()=>{const p=(window as any).__ordinalHistory.p,last=p.candles.at(-1),time=last.aggregationOrdinal+1;p.engine.drawings.add({id:'history-anchor',tool:'trend-line',points:[{time,price:100},{time:time+.25,price:106}],style:{color:'#55aa66'}});return {id:last.aggregationId,points:p.engine.drawings.get('history-anchor').points};});
 await page.evaluate(()=>(window as any).__ordinalHistory.p.engine.setRange({from:-20,to:20}));await page.waitForFunction(()=>(window as any).__ordinalHistory.p.candles.length===1000,{},{timeout:30000});
 await page.evaluate(()=>(window as any).__ordinalHistory.p.engine.setRange({from:-20,to:20}));await page.waitForFunction(()=>(window as any).__ordinalHistory.p.candles.length===1002,{},{timeout:30000});
 const final=await page.evaluate(()=>{const s=(window as any).__ordinalHistory;return {ids:s.p.candles.map((c:any)=>c.aggregationId),points:s.p.engine.drawings.get('history-anchor').points,commands:s.commands.map((c:any)=>c.beforeOrdinal),times:new Set(s.p.candles.map((c:any)=>c.t)).size};});
 expect(new Set(final.ids).size).toBe(1002);expect(final.ids.at(-1)).toBe(anchor.id);expect(final.points).toEqual(anchor.points);expect(final.commands).toContain(502);expect(final.commands).toContain(2);expect(final.times).toBe(1);expect(errors).toEqual([]);
 await mkdir('artifacts/candle-aggregation-r1',{recursive:true});await writeFile('artifacts/candle-aggregation-r1/execution-ordinal-history-fixture.json',JSON.stringify({evidence:'Explicit development fixture through actual worker, chart viewport and drawing system; not real-source staging acceptance',candles:final.ids.length,uniqueIds:new Set(final.ids).size,timestampCount:final.times,requestedOrdinals:final.commands,drawingPointsStable:JSON.stringify(final.points)===JSON.stringify(anchor.points),errors},null,2));
});
