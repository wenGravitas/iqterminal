import { afterEach, describe, expect, it, vi } from 'vitest';
import { CvdDataController } from '../src/indicators/cvd-data';
import { OpenInterestDataController } from '../src/indicators/open-interest-data';
import { ChartNumericOutputRegistry } from '../src/scripts/output-registry';
import type { Candle, Series } from '../src/feed/protocol';

const series: Series = { venue: 'binance', market: 'perpetual', interval: '1m' };
const base = 1_800_000_000_000;
function candles(): Candle[] {
  return Array.from({ length: 4 }, (_, index) => ({ t: base + index * 60_000, o: 100, h: 102, l: 99, c: 101, v: 1,
    revision: 1, closed: index < 3 }));
}

afterEach(() => vi.unstubAllGlobals());

describe('native candle-aligned output projection', () => {
  it('sends opt-in CVD history viewports only when the host time grid changes',()=>{
    const feed={tieredCvdEnabled:()=>true,setCvdViewport:vi.fn(),subscribeCvd:vi.fn(()=>vi.fn())} as any,registry=new ChartNumericOutputRegistry('chart'),data=new CvdDataController('chart','cvd',feed,registry,{},series,()=>base+250000),bars=candles();
    data.setHostCandles(bars);data.setDataDemand(true);expect(feed.setCvdViewport).toHaveBeenLastCalledWith('cvd:chart:cvd',{from:base,to:base+4*60000,stepMs:60000});const count=feed.setCvdViewport.mock.calls.length;
    bars.at(-1)!.c+=1;data.setHostCandles(bars);data.setHostVisible(false);expect(feed.setCvdViewport).toHaveBeenCalledTimes(count);
    data.configure({}, {...series,interval:'5m'});expect(feed.setCvdViewport).toHaveBeenCalledTimes(count);data.setHostCandles(bars.map((c,i)=>({...c,t:base+i*300000})));expect(feed.setCvdViewport).toHaveBeenCalledTimes(count+1);expect(feed.subscribeCvd).toHaveBeenCalledOnce();data.dispose();
  });
  it('uses custom candle ends and a compatible bounded CVD history grid without resubscribing',()=>{
    const step=20*60_000,start=Math.floor(base/step)*step,selected:Series={...series,interval:'5m',aggregation:{version:1,kind:'time',period:20,unit:'minute'}};
    const feed={tieredCvdEnabled:()=>true,setCvdViewport:vi.fn(),subscribeCvd:vi.fn(()=>vi.fn())} as any,registry=new ChartNumericOutputRegistry('custom-cvd'),data=new CvdDataController('custom-cvd','cvd',feed,registry,{},selected,()=>start+step);
    const bars=[0,1].map(index=>({t:start+index*step,o:1,h:1,l:1,c:1,v:1,revision:1,closed:true,aggregationEndMs:start+(index+1)*step}));
    data.setHostCandles(bars);data.setDataDemand(true);
    expect(feed.setCvdViewport).toHaveBeenLastCalledWith('cvd:custom-cvd:cvd',{from:start,to:start+2*step,stepMs:step});
    const sevenMinute:Series={...selected,aggregation:{version:1,kind:'time',period:7,unit:'minute'}},sevenStart=Math.floor(start/(7*60_000))*7*60_000;
    data.configure({},sevenMinute);data.setHostCandles([{...bars[0]!,t:sevenStart,aggregationEndMs:sevenStart+7*60_000}]);
    expect(feed.setCvdViewport).toHaveBeenLastCalledWith('cvd:custom-cvd:cvd',{from:sevenStart,to:sevenStart+7*60_000,stepMs:60_000});
    const monthStart=Date.UTC(2026,0,1),monthEnd=Date.UTC(2026,1,1),monthly:Series={...selected,aggregation:{version:1,kind:'time',period:1,unit:'month'}};
    data.configure({},monthly);data.setHostCandles([{...bars[0]!,t:monthStart,aggregationEndMs:monthEnd}]);
    expect(feed.setCvdViewport).toHaveBeenLastCalledWith('cvd:custom-cvd:cvd',{from:monthStart,to:monthEnd,stepMs:86_400_000});
    expect(feed.subscribeCvd).toHaveBeenCalledOnce();data.dispose();registry.dispose();
  });
  it('projects TRev CVD on the event axis and withholds chart-candle outputs',()=>{
    const listeners:((event:import('../src/feed/cvd').CvdEvent)=>void)[]=[];
    const feed={tieredCvdEnabled:()=>false,subscribeCvd:vi.fn((_id:string,_request:unknown,cb:(event:import('../src/feed/cvd').CvdEvent)=>void)=>{listeners.push(cb);return vi.fn();})} as any;
    const registry=new ChartNumericOutputRegistry('event-cvd');
    const selected:Series={...series,aggregation:{version:1,kind:'trend-reversal',distanceUnit:'ticks',continuation:'50',reversal:'29'}};
    const data=new CvdDataController('event-cvd','cvd',feed,registry,{anchor:'continuous',origin:base},selected,()=>base+4*60_000);
    const bars=[0,1].map(ordinal=>({t:base,o:1,h:1,l:1,c:1,v:1,revision:1,closed:true,
      aggregationId:`event-${ordinal}`,aggregationOrdinal:ordinal,aggregationCloseMs:base+(ordinal+1)*60_000}));
    data.setHostCandles(bars);data.setDataDemand(true);
    listeners[0]!({type:'cvd-batch',ids:['cvd:event-cvd:cvd'],generation:1,batchId:1,series:[{source:'binance:spot',
      points:[1,2].map(index=>({time:base+index*60_000,period:base,base:10*index,quote:1_000*index,baseText:String(10*index),quoteText:String(1_000*index),observed:true,available:true,partial:false,reset:false})),
      snapshot:true,removeBefore:base,coverage:{from:base,to:base+2*60_000,gaps:[]},status:'live',message:'Recorded history',asOf:base+2*60_000,stepMs:60_000}]});
    expect(data.model.lines.get('total')!.points.map(point=>[point.axis,point.time,point.value])).toEqual([[1000,base,10],[2000,base,20]]);
    expect(data.readoutAt(2000).find(line=>line.id==='total')).toMatchObject({value:20,unit:'BTC'});
    expect(registry.outputsForOwner('cvd')).toEqual([]);
    data.dispose();registry.dispose();
  });
  it('skips full CVD and Open Interest projections for forming OHLC revisions and detects timeline, close, and context changes', () => {
    vi.stubGlobal('document', { hidden: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const registry = new ChartNumericOutputRegistry('chart'), feed = {} as any;
    const cvd = new CvdDataController('chart', 'cvd', feed, registry, {}, series, () => base + 250_000);
    const oi = new OpenInterestDataController('chart', 'oi', feed, registry, {}, series, () => base + 250_000);
    const projectCvd = vi.spyOn(cvd.model, 'projectNumericOutputs'), buildOi = vi.spyOn(oi as any, 'buildFrame');
    const bars = candles();
    cvd.setHostCandles(bars); oi.setHostCandles(bars);
    let cvdCalls = projectCvd.mock.calls.length, oiCalls = buildOi.mock.calls.length;
    const registryRevision = registry.latestRevision();
    const last = bars.at(-1)!;

    for (let revision = 2; revision <= 21; revision++) {
      last.c += 0.25; last.h = Math.max(last.h, last.c); last.revision = revision;
      cvd.setHostCandles(bars); oi.setHostCandles(bars);
    }
    expect(projectCvd).toHaveBeenCalledTimes(cvdCalls);
    expect(buildOi).toHaveBeenCalledTimes(oiCalls);
    expect(registry.latestRevision()).toBe(registryRevision);

    // A replacement snapshot with an interior timestamp correction keeps the
    // edge key stable, so the controller must inspect its timestamps.
    const corrected = bars.map(candle => ({ ...candle }));
    corrected[1]!.t += 15_000;
    cvd.setHostCandles(corrected); oi.setHostCandles(corrected);
    cvdCalls++; oiCalls++;
    expect(projectCvd).toHaveBeenCalledTimes(cvdCalls);
    expect(buildOi).toHaveBeenCalledTimes(oiCalls);
    expect(registry.get('output:oi:openInterestTotalBtc')?.times).toEqual(corrected.map(candle => candle.t));

    // Historical backfill inserts a candle without changing the first or last
    // time. The changed length must rebuild the output timeline.
    const backfilled = [...corrected.slice(0, 2), { ...corrected[1]!, t: corrected[1]!.t + 30_000 }, ...corrected.slice(2)];
    cvd.setHostCandles(backfilled); oi.setHostCandles(backfilled);
    cvdCalls++; oiCalls++;
    expect(projectCvd).toHaveBeenCalledTimes(cvdCalls);
    expect(buildOi).toHaveBeenCalledTimes(oiCalls);
    expect(registry.get('output:oi:openInterestTotalBtc')?.times).toEqual(backfilled.map(candle => candle.t));

    // Closing the forming candle and changing timeframe both rebuild the
    // native output projection even though candle OHLC is otherwise irrelevant.
    const closed = backfilled.map(candle => ({ ...candle })); closed.at(-1)!.closed = true;
    cvd.setHostCandles(closed); oi.setHostCandles(closed);
    cvdCalls++; oiCalls++;
    expect(projectCvd).toHaveBeenCalledTimes(cvdCalls);
    expect(buildOi).toHaveBeenCalledTimes(oiCalls);

    const fiveMinute: Series = { ...series, interval: '5m' };
    cvd.configure({}, fiveMinute); oi.configure({}, fiveMinute);
    cvdCalls++; // CVD publishes on configure; OI rebuilds on the new host grid below.
    cvd.setHostCandles(closed); oi.setHostCandles(closed);
    cvdCalls++; oiCalls++;
    expect(projectCvd).toHaveBeenCalledTimes(cvdCalls);
    expect(buildOi).toHaveBeenCalledTimes(oiCalls);
    expect(registry.get('output:oi:openInterestTotalBtc')?.times).toEqual(closed.map(candle => candle.t));

    cvd.dispose(); oi.dispose();
  });

  it('retains CVD collection and history across host/browser visibility changes, but releases actual demand', () => {
    const doc = { hidden: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }; vi.stubGlobal('document', doc);
    const release = vi.fn(); let receive: (event: any) => void = () => {};
    const feed = { subscribeCvd: vi.fn((_id, _request, listener) => { receive = listener; return release; }) } as any;
    const registry = new ChartNumericOutputRegistry('chart');
    const cvd = new CvdDataController('chart', 'cvd', feed, registry, {}, series, () => base + 60_000);
    cvd.setDataDemand(true); cvd.setHostCandles(candles());
    const point = { time: base + 60_000, period: Math.floor(base / 86_400_000) * 86_400_000, base: 12, quote: 100, observed: true, available: true, partial: false, reset: true };
    const event = (value: number) => ({ type: 'cvd-batch', ids: ['test'], generation: 1, batchId: 1, series: [{ source: 'binance:spot', points: [{ ...point, base: value }], snapshot: true, removeBefore: base,
      coverage: { from: base, to: base + 120_000, gaps: [] }, status: 'live', asOf: base + 120_000 }] });
    receive(event(12));
    cvd.setHostVisible(false); doc.hidden = true;
    expect(cvd.model.sources.size).toBe(1); expect(release).not.toHaveBeenCalled();
    receive(event(24));
    expect(cvd.model.sources.get('binance:spot')?.points[0]?.base).toBe(24);
    cvd.setHostVisible(true); doc.hidden = false;
    expect(feed.subscribeCvd).toHaveBeenCalledTimes(1);
    expect(cvd.demandDiagnostics()).toMatchObject({ subscriptionStarts: 1, subscriptionStops: 0, subscribed: true });
    const oldReceive = receive; cvd.setDataDemand(false);
    expect(release).toHaveBeenCalledTimes(1); expect(cvd.model.sources.size).toBe(0);
    oldReceive(event(99)); expect(cvd.model.sources.size).toBe(0);
    cvd.setDataDemand(true); expect(feed.subscribeCvd).toHaveBeenCalledTimes(2);
    cvd.dispose(); expect(release).toHaveBeenCalledTimes(2);
  });

  it('does not reproject or invalidate CVD for repeated failure/as-of-only polls', () => {
    vi.stubGlobal('document', { hidden: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    const registry = new ChartNumericOutputRegistry('chart'), feed = {} as any;
    const cvd = new CvdDataController('chart', 'cvd', feed, registry, {}, series, () => base + 60_000);
    cvd.setHostCandles(candles().slice(0, 1));
    const project = vi.spyOn(cvd.model, 'projectNumericOutputs'), listener = vi.fn();
    cvd.subscribe(listener);
    const coverage = { from: base, to: base + 60_000, gaps: [] };
    const update = (source: any) => (cvd as any).receive({ type: 'cvd-batch', ids: ['test'], generation: 1, batchId: 1, series: [source] });
    const unavailable = { source: 'binance:spot', points: [], snapshot: false, removeBefore: base, coverage,
      status: 'unavailable', message: 'Signed history unavailable: Incomplete JSON response', asOf: 0 };

    update(unavailable);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(cvd.model.sources.get('binance:spot')?.status).toBe('unavailable');
    const point = { time: base + 60_000, period: Math.floor(base / 86_400_000) * 86_400_000,
      base: 12, quote: 1_000_000, observed: true, available: true, partial: false, reset: true };
    update({ ...unavailable, points: [point], snapshot: true, status: 'live', message: 'Signed history available', asOf: base + 60_000 });
    const spotOutput = registry.get('output:cvd:cvdVenueBinanceSpotBtc');
    expect(spotOutput?.quality).toBe('complete');
    update({ ...unavailable, points: [], status: 'stale', message: 'Signed history unavailable: timeout', asOf: base + 60_000 });
    expect(registry.get('output:cvd:cvdVenueBinanceSpotBtc')?.quality).toBe('stale');
    expect(listener).toHaveBeenCalledTimes(3);

    const calls = project.mock.calls.length, revision = cvd.demandDiagnostics().dataRevision;
    const publications = cvd.demandDiagnostics().outputPublications;
    update({ ...unavailable, points: [], status: 'stale', message: 'Signed history unavailable: incomplete JSON response', asOf: base + 120_000 });
    expect(cvd.model.sources.get('binance:spot')?.message).toBe('Signed history unavailable: incomplete JSON response');
    expect(project).toHaveBeenCalledTimes(calls);
    expect(cvd.demandDiagnostics().dataRevision).toBe(revision);
    expect(cvd.demandDiagnostics().outputPublications).toBe(publications);
    expect(listener).toHaveBeenCalledTimes(3);
    cvd.dispose();
  });
});
it('reuses identified event suffixes, repairs equal-time interior closes and rebases skipped revisions',()=>{
 const selected:Series={...series,aggregation:{version:1,kind:'trend-reversal',distanceUnit:'ticks',continuation:'50',reversal:'29'}};
 const bars=Array.from({length:4999},(_,i)=>({...candles()[0]!,aggregationId:String(i),aggregationOrdinal:i,aggregationCloseMs:base+1000+i,closed:i<4998}));
 const make=()=>new CvdDataController('cvd-events','cvd',{} as any,new ChartNumericOutputRegistry('cvd-events'),{},selected,()=>base+10000);
 const data=make();
 const change=(fromRevision:number,firstChangedIndex:number)=>({domain:2,fromRevision,toRevision:fromRevision+1,firstChangedIndex,removedPrefix:0,kind:'repair' as const,retainedLength:bars.length,sourceThroughMs:base});
 try{
  data.setHostCandles(bars,change(0,0));
  const before=data.model.work.pointsDerived;
  bars[4998]!.aggregationCloseMs++;
  data.setHostCandles(bars,change(1,4998));
  expect(data.timelineWork.visited).toBe(5000);
  expect(data.model.work.pointsDerived-before).toBe(1);
  bars[4998]!.closed=true;
  bars.push({...bars[4998]!,aggregationId:'4999',aggregationOrdinal:4999,closed:false});
  data.setHostCandles(bars,{...change(2,4998),kind:'append'});
  expect(data.model.work.pointsDerived-before).toBe(3);
  bars[4590]!.aggregationCloseMs++;
  data.setHostCandles(bars,change(3,4590));
  expect(data.model.work.pointsDerived-before).toBe(413);
  bars[1]!.aggregationCloseMs++;
  data.setHostCandles(bars,change(5,4999));
  expect(data.timelineWork.rebases).toBe(2);
  const full=make();full.setHostCandles(bars);expect(data.model.lines).toEqual(full.model.lines);full.dispose();
 }finally{data.dispose();}
});
