import { afterEach, describe, expect, it, vi } from 'vitest';
import { NetPositioningHistory, positioningChartRow, netPositioningQuote, type NetPositioningObservation, type NetPositioningPayload, type NetPositioningVenue } from '../src/feed/net-positioning';
import { StagingNetPositioningService } from '../src/feed/staging-net-positioning';
import { timeBucket } from '../src/aggregation/spec';

const minute = 60_000;
const base = 1_800_000_000_000;

function observation(endTimeMs: number, patch: Partial<NetPositioningObservation> = {}): NetPositioningObservation {
  return {
    version: 1, method: 'price-oi', status: 'available', venue: 'binance', market: 'perpetual', nativeSymbol: 'BTCUSDT', units: 'BTC',
    startTimeMs: endTimeMs - 30_000, endTimeMs, attributionTimeMs: endTimeMs, resolutionMs: 30_000, direction: 1,
    oiDeltaBtcDecimal: '0.3', netLongsBtcDecimal: '0.1', netShortsBtcDecimal: '0.2', unclassifiedBtcDecimal: '0', qualityFlags: [],
    provenance: { openInterestStart: { openInterestBtcDecimal: '10' }, openInterestEnd: { openInterestBtcDecimal: '10.3' } }, ...patch,
  };
}

function payload(intervals: NetPositioningObservation[], to: number, venues: NetPositioningVenue[] = ['binance']): NetPositioningPayload {
  return { version: 1, method: 'price-oi', market: 'perpetual', nativeSymbol: 'BTC', units: 'BTC', unitVerification: {},
    from: to - 4 * 60 * minute, to, venues, intervals, truncated: false, feeds: {}, pendingIntervals: 0,
    history: 'Observed intervals only.', semantics: 'estimated-side-activity-from-observed-open-interest' };
}

describe('NetPositioningHistory event candles',()=>{
  it('attributes observations to the owning event candle and keeps the renderer axis separate from real time',()=>{
    const history=new NetPositioningHistory('price-oi',minute);
    history.replace(payload([observation(base+30_000),observation(base+minute+30_000),observation(base+2*minute+30_000)],base+4*minute),['binance']);
    const ranges=[{axisMs:1000,openMs:base,closeMs:base+minute},{axisMs:2000,openMs:base+minute,closeMs:base+2*minute},{axisMs:3000,openMs:base+2*minute,closeMs:base+3*minute}];
    const changed=history.setEventCandles(ranges);
    expect(changed).toHaveLength(3);
    expect(history.snapshot().map(candle=>[candle.timeMs,candle.actualTimeMs,candle.actualEndMs,candle.venues.binance?.availableIntervals])).toEqual([
      [1000,base,base+minute,1],[2000,base+minute,base+2*minute,1],[3000,base+2*minute,base+3*minute,1]]);
    expect(history.setEventCandles(ranges)).toEqual([]);
    expect(history.diagnostics()).toMatchObject({candleCount:3,historyIntervals:3});
  });

  it('keeps shared-close candle axes distinct and attributes newer observations to the forming candle',()=>{
    const history=new NetPositioningHistory('price-oi',minute);
    history.replace(payload([observation(base+10_000),observation(base+20_000)],base+2*minute),['binance']);
    history.setEventCandles([{axisMs:1000,openMs:base,closeMs:base+minute},{axisMs:2000,openMs:base,closeMs:base+minute}]);
    expect(history.snapshot().map(candle=>candle.timeMs)).toEqual([1000]);
    const late=observation(base+minute+1);
    history.apply(payload([],base+2*minute),[late],['binance']);
    expect(history.snapshot().map(candle=>candle.timeMs)).toEqual([1000,2000]);
    expect(history.get(2000)).toMatchObject({actualTimeMs:base,actualEndMs:base+minute});
  });
});

describe('NetPositioningHistory', () => {
  it('projects each interval at its own recorded price, preserves signed BTC, and rejects missing prices', () => {
    const history = new NetPositioningHistory('price-oi', minute);
    const rows = [observation(base + 30_000, { netLongsBtcDecimal: '2', netShortsBtcDecimal: '-1', provenance: { priceEnd: { priceDecimal: '80000' } } }),
      observation(base + 45_000, { netLongsBtcDecimal: '-1', netShortsBtcDecimal: '2', provenance: { priceEnd: { price: 90000 } } })];
    history.replace(payload(rows, base + minute), ['binance']);
    const data = history.get(base)!.venues.binance!;
    expect(netPositioningQuote(data, 'longs')).toBe(70000);
    expect(netPositioningQuote(data, 'shorts')).toBe(100000);
    expect(data.netLongsBtc).toBe(1);
    const missing = { ...rows[1]!, version: 2, provenance: {} };
    history.apply(payload([], base + minute), [missing], ['binance']);
    expect(netPositioningQuote(history.get(base)!.venues.binance!, 'longs')).toBeNull();
    expect(netPositioningQuote(data, 'longs')).toBe(70000);
  });

  it('uses exact decimal aggregation and rebuilds only the candle touched by a versioned interval update', () => {
    const history = new NetPositioningHistory('price-oi', minute);
    const first = observation(base + 30_000, { netLongsBtcDecimal: '0.1', netShortsBtcDecimal: '0.2' });
    const close = observation(base + minute, { netLongsBtcDecimal: '0.2', netShortsBtcDecimal: '0.1' });
    const next = observation(base + minute + 30_000);
    history.replace(payload([first, close, next], base + 2 * minute), ['binance']);

    const before = history.diagnostics().candleRebuilds;
    expect(history.snapshot()).toHaveLength(2);
    expect(history.get(base)?.venues.binance).toMatchObject({ netLongsBtc: 0.1, netShortsBtc: 0.2, availableIntervals: 1 });
    expect(history.get(base + minute)?.venues.binance).toMatchObject({ netLongsBtc: 0.3, netShortsBtc: 0.3, availableIntervals: 2 });

    const revision = { ...first, version: 2, netLongsBtcDecimal: '0.4', provenance: { ...first.provenance, openInterestEnd: { openInterestBtcDecimal: '10.6' } } };
    const changed = history.apply(payload([], base + 2 * minute), [revision], ['binance']);
    expect(changed).toHaveLength(1);
    expect(changed[0]?.timeMs).toBe(base);
    expect(history.get(base)?.venues.binance?.netLongsBtc).toBe(0.4);
    expect(history.diagnostics().candleRebuilds - before).toBe(1);
    expect(history.diagnostics().intervalUpdates).toBe(4);
  });

  it('attributes by effective end time across candle boundaries and prunes by interval end', () => {
    const history = new NetPositioningHistory('price-oi', minute);
    const cutoff = base;
    const old = observation(base - 1, { netLongsBtcDecimal: '5' });
    const before = observation(base + minute - 1, { netLongsBtcDecimal: '0.1' });
    const atBoundary = observation(base + minute, { netLongsBtcDecimal: '0.2' });
    const retained = observation(base + minute + 20_000, { netLongsBtcDecimal: '0.25' });
    history.replace(payload([old, before, atBoundary, retained], cutoff + 7 * 86400000), ['binance']);

    expect(history.diagnostics().historyIntervals).toBe(3);
    expect(history.snapshot()).toHaveLength(2);
    expect(history.get(base)?.venues.binance).toMatchObject({ netLongsBtc: 0.1, availableIntervals: 1 });
    expect(history.get(base + minute)?.venues.binance).toMatchObject({ netLongsBtc: 0.45, availableIntervals: 2 });
  });

  it('reprojects retained intervals onto custom fixed and calendar time buckets', () => {
    const custom = { version: 1, kind: 'time', period: 20, unit: 'minute' } as const;
    const start = timeBucket(custom, base).from;
    const history = new NetPositioningHistory('price-oi', 5 * minute, custom);
    const rows = [observation(start + 30_000), observation(start + 20 * minute), observation(start + 20 * minute + 30_000)];
    history.replace(payload(rows, start + 40 * minute), ['binance']);
    expect(history.get(start)?.venues.binance).toMatchObject({ availableIntervals: 1, netLongsBtc: 0.1 });
    expect(history.get(start + 20 * minute)?.venues.binance).toMatchObject({ availableIntervals: 2, netLongsBtc: 0.2 });

    const date = new Date(base), nextMonth = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
    const month = { version: 1, kind: 'time', period: 1, unit: 'month' } as const;
    const monthOpen = timeBucket(month, nextMonth).from;
    const monthWidth = timeBucket(month, nextMonth).to - monthOpen;
    history.replace(payload([observation(nextMonth - 1), observation(nextMonth + 30_000)], nextMonth + 60_000), ['binance']);
    history.setCandleInterval(monthWidth, ['binance'], month);
    expect(history.snapshot().map(row => row.timeMs)).toEqual([timeBucket(month, nextMonth - 1).from, monthOpen]);
    expect(history.get(monthOpen)?.venues.binance).toMatchObject({ availableIntervals: 1, netLongsBtc: 0.1 });
    expect(history.diagnostics().aggregation).toBe(JSON.stringify([1, 'month']));
  });

  it('keeps unavailable intervals explicit and does not count them as observed zero values', () => {
    const history = new NetPositioningHistory('price-oi', minute);
    const unavailable = observation(base + 30_000, { status: 'unavailable', netLongsBtcDecimal: null, netShortsBtcDecimal: null, oiDeltaBtcDecimal: null, unclassifiedBtcDecimal: null, reason: 'source gap' });
    history.replace(payload([unavailable], base + minute), ['binance']);
    expect(history.get(base)?.venues.binance).toMatchObject({ availableIntervals: 0, unavailableIntervals: 1 });
  });

  it('includes OI-unavailable intervals in aggressor-flow coverage', () => {
    const history = new NetPositioningHistory('aggressor-flow-oi', minute);
    const unavailable = observation(base + 30_000, { method: 'aggressor-flow-oi', status: 'unavailable', netLongsBtcDecimal: null, netShortsBtcDecimal: null, oiDeltaBtcDecimal: null, unclassifiedBtcDecimal: null, reason: 'source gap' });
    history.replace({ ...payload([], base + minute), method: 'aggressor-flow-oi', intervals: [unavailable] }, ['binance']);
    expect(history.get(base)?.venues.binance).toMatchObject({ availableIntervals: 0, unavailableIntervals: 1, flowAvailableIntervals: 0, flowUnavailableIntervals: 1 });
  });
});

describe('StagingNetPositioningService', () => {
  afterEach(() => vi.useRealTimers());

  it('merges same-method pane subscriptions and polls only the advancing overlap after the first read', async () => {
    vi.useFakeTimers();
    let now = base;
    const queries: URL[] = [];
    const emit = vi.fn();
    const request = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      queries.push(url);
      const venues = (url.searchParams.get('venues') ?? '').split(',').filter(Boolean) as NetPositioningVenue[];
      return new Response(JSON.stringify(payload([], Number(url.searchParams.get('to')), venues)));
    });
    const service = new StagingNetPositioningService(emit, true, request as typeof fetch, () => now);
    service.subscribe('longs', { methods: ['price-oi'], venues: ['binance'] });
    service.subscribe('shorts', { methods: ['price-oi'], venues: ['binance', 'hyperliquid'] });
    await vi.advanceTimersByTimeAsync(0);
    expect(request).toHaveBeenCalledTimes(1);
    expect(queries[0]?.searchParams.get('venues')).toBe('binance,hyperliquid');
    expect(Number(queries[0]?.searchParams.get('from'))).toBe(base - 4 * 60 * minute);

    now += 5_000;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(request).toHaveBeenCalledTimes(2);
    expect(Number(queries[1]?.searchParams.get('from'))).toBe(base - 90_000);
    expect(queries[1]?.searchParams.get('venues')).toBe('binance,hyperliquid');
    service.dispose();
  });

  it('publishes full selected-venue metadata when cached and newly selected venues use separate ranges', async () => {
    vi.useFakeTimers();
    let now = base;
    const queries: URL[] = [];
    const events: import('../src/feed/net-positioning').NetPositioningEvent[] = [];
    const request = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      queries.push(url);
      const to = Number(url.searchParams.get('to'));
      const venues = (url.searchParams.get('venues') ?? '').split(',').filter(Boolean) as NetPositioningVenue[];
      const body = payload(venues.map((venue, index) => observation(to - index * 1_000, { venue, nativeSymbol: venue === 'binance' ? 'BTCUSDT' : 'BTC' })), to, venues);
      body.feeds = Object.fromEntries(venues.map(venue => [venue, { state: 'live', lastObservedAt: to, stale: false }])) as NetPositioningPayload['feeds'];
      body.unitVerification = Object.fromEntries(venues.map(venue => [venue, { status: 'verified', units: 'BTC' }])) as NetPositioningPayload['unitVerification'];
      return new Response(JSON.stringify(body));
    });
    const service = new StagingNetPositioningService(event => events.push(event), true, request as typeof fetch, () => now);
    service.subscribe('chart', { methods: ['price-oi'], venues: ['binance'] });
    await vi.advanceTimersByTimeAsync(0);
    expect(queries).toHaveLength(1);

    now += 5_000;
    service.subscribe('chart', { methods: ['price-oi'], venues: ['binance', 'hyperliquid'] });
    await vi.advanceTimersByTimeAsync(0);
    expect(queries.slice(1).map(query => query.searchParams.get('venues'))).toEqual(['binance', 'hyperliquid']);
    const latest = [...events].reverse().find((event): event is Extract<typeof event, { type: 'net-positioning-patch' }> => event.type === 'net-positioning-patch');
    expect(latest?.payload.venues).toEqual(['binance', 'hyperliquid']);
    expect(latest?.payload.feeds).toMatchObject({ binance: { state: 'live' }, hyperliquid: { state: 'live' } });
    expect(latest?.payload.unitVerification).toMatchObject({ binance: { status: 'verified', units: 'BTC' }, hyperliquid: { status: 'verified', units: 'BTC' } });
    expect(latest?.intervals.map(row => row.venue)).toEqual(['hyperliquid']);
    service.dispose();
  });
});

describe('viewport positioning history',()=>{
 afterEach(()=>vi.useRealTimers());
 it('loads missing history pages from the newest visible interval back toward older data',async()=>{
  vi.useFakeTimers();const queries:URL[]=[];
  const request=vi.fn(async(input:any)=>{const u=new URL(String(input),'http://localhost');queries.push(u);const to=Number(u.searchParams.get('to'));return new Response(JSON.stringify(payload([observation(to-30000)],to,['binance'])));});
  const service=new StagingNetPositioningService(()=>{},true,request as typeof fetch,()=>base);
  service.subscribe('chart',{methods:['price-oi'],venues:['binance']});
  service.viewport('chart',base-20*60*minute,base-8*60*minute);
  await vi.advanceTimersByTimeAsync(6000);
  const history=queries.filter(query=>Number(query.searchParams.get('to'))<base-4*60*minute).map(query=>Number(query.searchParams.get('to')));
  expect(history.length).toBeGreaterThanOrEqual(3);
  expect(history).toEqual([...history].sort((a,b)=>b-a));
  service.dispose();expect(vi.getTimerCount()).toBe(0);
 });
 it('pages an older viewport once across matching consumers with bounded serialized reads',async()=>{
  vi.useFakeTimers();const queries:URL[]=[],events:any[]=[];let active=0,maximum=0;
  const request=vi.fn(async(input:any)=>{active++;maximum=Math.max(maximum,active);const u=new URL(String(input),'http://localhost');queries.push(u);await Promise.resolve();active--;return new Response(JSON.stringify(payload([observation(Number(u.searchParams.get('to'))-30000)],Number(u.searchParams.get('to')),['binance'])));});
  const service=new StagingNetPositioningService(e=>events.push(e),true,request as typeof fetch,()=>base);
  service.subscribe('a',{methods:['price-oi'],venues:['binance']});service.subscribe('b',{methods:['price-oi'],venues:['binance']});
  service.viewport('a',base-24*60*minute,base-23*60*minute);service.viewport('b',base-24*60*minute,base-23*60*minute);await vi.advanceTimersByTimeAsync(2500);
  const older=queries.filter(q=>Number(q.searchParams.get('to'))<base-4*60*minute);expect(older.length).toBeGreaterThan(0);expect(new Set(older.map(q=>q.href)).size).toBe(older.length);expect(maximum).toBe(1);
  for(const q of older)expect(Number(q.searchParams.get('to'))-Number(q.searchParams.get('from'))).toBeLessThanOrEqual(4*60*minute);
  expect(events.some(e=>e.type==='net-positioning-patch'&&e.ids.includes('a')&&e.payload.to<base-4*60*minute)).toBe(true);expect(events.some(e=>e.ids.includes('b')&&e.payload?.to<base-4*60*minute)).toBe(true);
  service.dispose();expect(vi.getTimerCount()).toBe(0);
 });
 it('retains older observations across live updates and refuses older revisions',()=>{
  const history=new NetPositioningHistory('price-oi',minute),old=observation(base-24*60*minute,{version:3});history.apply(payload([old],base-24*60*minute),[old],['binance']);history.apply(payload([],base),[],['binance']);expect(history.snapshot()).toHaveLength(1);
  history.apply(payload([],base),[{...old,version:1,netLongsBtcDecimal:'999'}],['binance']);expect(history.snapshot()[0].venues.binance!.netLongsBtc).toBe(.1);
 });
});

it('keeps a shared history request useful after one consumer leaves and fences late old-view delivery',async()=>{
 vi.useFakeTimers();let finish:((r:Response)=>void)|undefined;const events:any[]=[];let historySignal:AbortSignal|undefined;
 const request=vi.fn((input:any,init:any)=>{const u=new URL(String(input),'http://localhost'),to=Number(u.searchParams.get('to'));if(to<base-4*60*minute){historySignal=init.signal;return new Promise<Response>(resolve=>finish=resolve);}return Promise.resolve(new Response(JSON.stringify(payload([],to))));});
 const service=new StagingNetPositioningService(e=>events.push(e),true,request as typeof fetch,()=>base);for(const id of ['a','b']){service.subscribe(id,{methods:['price-oi'],venues:['binance']});service.viewport(id,base-24*60*minute,base-23*60*minute);}await vi.advanceTimersByTimeAsync(0);expect(finish).toBeDefined();service.unsubscribe('a');expect(historySignal!.aborted).toBe(false);service.viewport('b',base-48*60*minute,base-47*60*minute);finish!(new Response(JSON.stringify(payload([observation(base-24*60*minute)],base-23*60*minute))));await vi.advanceTimersByTimeAsync(0);expect(events.some(e=>e.type==='net-positioning-patch'&&e.payload.to<base-4*60*minute)).toBe(false);service.dispose();expect(vi.getTimerCount()).toBe(0);vi.useRealTimers();
});
it('backs off capacity failures without discarding displayed data or issuing a request storm',async()=>{
 vi.useFakeTimers();let now=base;const request=vi.fn(async()=>new Response(JSON.stringify({error:'Too many simultaneous queries'}),{status:500}));const events:any[]=[];const service=new StagingNetPositioningService(e=>events.push(e),true,request as typeof fetch,()=>now);service.subscribe('a',{methods:['price-oi'],venues:['binance']});await vi.advanceTimersByTimeAsync(0);for(let n=0;n<20;n++)service.viewport('a',base-24*60*minute,base-23*60*minute);await vi.advanceTimersByTimeAsync(10000);expect(request).toHaveBeenCalledTimes(1);expect(events.some(e=>e.type==='net-positioning-error'&&e.message.includes('retaining'))).toBe(true);now+=30000;await vi.advanceTimersByTimeAsync(5000);expect(request).toHaveBeenCalledTimes(2);service.dispose();vi.useRealTimers();
});
it('retains more than the legacy 2000 observations within the new seven-day history budget',()=>{
 const history=new NetPositioningHistory('price-oi',minute),rows=Array.from({length:2100},(_,i)=>observation(base-i*30000));history.replace(payload(rows,base+1),['binance']);expect(history.diagnostics().historyIntervals).toBe(2100);expect(history.diagnostics().bytes).toBeLessThan(32*1024*1024);
});
it('does not admit viewport history in explicit fixture mode',async()=>{
 vi.useFakeTimers();const request=vi.fn();const service=new StagingNetPositioningService(()=>{},false,request,()=>base);service.subscribe('a',{methods:['price-oi'],venues:['binance']});service.viewport('a',base-24*60*minute,base-23*60*minute);await vi.advanceTimersByTimeAsync(20000);expect(request).not.toHaveBeenCalled();service.dispose();expect(vi.getTimerCount()).toBe(0);vi.useRealTimers();
});

it('projects historical positioning without losing interval quote prices, quality, flow or exact decimals',()=>{
 const rows=[observation(base+1,{provenance:{priceEnd:{priceDecimal:'86000'},openInterestEnd:{sourceTimeQuality:'exchange-event'},tradeCoverage:{complete:true},aggressorBuyBtcDecimal:'1.007',aggressorSellBtcDecimal:'0.3'}}),
  observation(base+2,{netLongsBtcDecimal:'-0.123456789',provenance:{priceEnd:{price:75000}}}),
  observation(base+3,{status:'unavailable',reason:'gap'})];
 const project=(values:NetPositioningObservation[])=>{
  const history=new NetPositioningHistory('price-oi',minute);
  history.replace(payload(values,base+minute),['binance']);
  const data=history.get(base)!.venues.binance!;
  const {observations,...totals}=data;
  return {totals,quote:netPositioningQuote(data,'longs'),reason:observations.at(-1)?.reason,quality:observations[0]?.provenance.openInterestEnd?.sourceTimeQuality};
 };
 expect(project(rows.map(positioningChartRow))).toEqual(project(rows));
});

it('recovers the identical live positioning window after collector admission refusal',async()=>{
 vi.useFakeTimers();
 const events:any[]=[];
 const request=vi.fn(async(url:RequestInfo|URL)=>new Response(JSON.stringify(payload([observation(base-1000)],base))));
 request.mockResolvedValueOnce(new Response('{}',{status:503,headers:{'Retry-After':'1'}}));
 request.mockResolvedValueOnce(new Response('{}',{status:503,headers:{'Retry-After':'1'}}));
 const service=new StagingNetPositioningService(e=>events.push(e),true,request,()=>base);
 try{
  service.subscribe('a',{methods:['price-oi'],venues:['binance']});
  await vi.advanceTimersByTimeAsync(999);
  expect(request).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await vi.advanceTimersByTimeAsync(2000);
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls[0][0]).toBe(request.mock.calls[2][0]);
  expect(events).toMatchObject([{type:'net-positioning-patch',ids:['a'],intervals:[{...observation(base-1000)}]}]);
  expect(events.map(e=>e.type)).not.toContain('net-positioning-error');
 }finally{service.dispose();vi.useRealTimers();}
});

it('cancels a deferred poll on final release and admits a replacement subscriber',async()=>{
 vi.useFakeTimers();
 const request=vi.fn(async()=>new Response('{}',{status:503,headers:{'Retry-After':'1'}}));
 const service=new StagingNetPositioningService(()=>{},true,request,()=>base);
 try{
  service.subscribe('old',{methods:['price-oi'],venues:['binance']});
  await vi.advanceTimersByTimeAsync(100);
  service.unsubscribe('old');
  service.subscribe('replacement',{methods:['price-oi'],venues:['bybit']});
  await vi.advanceTimersByTimeAsync(1);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenLastCalledWith(expect.stringContaining('venues=bybit'),expect.anything());
  service.unsubscribe('replacement');
  await vi.advanceTimersByTimeAsync(2000);
  expect(request).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
 }finally{service.dispose();vi.useRealTimers();}
});
