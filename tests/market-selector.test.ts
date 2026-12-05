import { afterEach, describe, expect, it, vi } from 'vitest';
import { listingId, type Listing } from '../src/market-identity';
import { canonicalSeries, instrumentKey, instrumentOf, keyOf, seriesForListing, supportsDepth, supportsScriptDepth, type Candle, type Event } from '../src/feed/protocol';
import { history, parseLive, subscription, supportedIntervals } from '../src/feed/adapters';
import { MarketService } from '../src/feed/service';
import { stagingMarket } from '../src/feed/staging-service';
import { canonicalMarket, marketSeries } from '../src/journal/model';
const listing=(overrides:Partial<Listing>={}):Listing=>{const row:Listing={id:'',venue:'binance',product:'perpetual',native:'ETHUSDT',base:'ETH',quote:'USDT',settlement:'USDT',name:'ETH/USDT',status:'active',sector:'Crypto',...overrides};return {...row,id:listingId(row)};};
const candle:Candle={t:1795941000000,o:10,h:12,l:9,c:11,v:20,revision:0,closed:false};
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
describe('exact chart market identities',()=>{
 it('separates venue, product, native namespace, numeric IDs and settlement',()=>{
  const rows=[listing(),listing({venue:'bybit'}),listing({product:'spot',settlement:undefined}),listing({settlement:'USDC'}),listing({venue:'hyperliquid',native:'xyz:ETH'}),listing({venue:'hyperliquid',native:'ETH'}),listing({venue:'lighter',native:'0'}),listing({venue:'lighter',native:'1'})];
  expect(new Set(rows.map(r=>keyOf(seriesForListing(r,'1m')))).size).toBe(rows.length);
 });
 it('restores every legacy BTC key and exact product without discovery',()=>{
  for(const [venue,market,native] of [['binance','spot','BTCUSDT'],['binance','perpetual','BTCUSDT'],['hyperliquid','perpetual','BTC'],['bybit','perpetual','BTCUSDT']] as const){const series=canonicalSeries({venue,market,interval:'1m'})!;expect(instrumentOf(series).native).toBe(native);expect(instrumentKey(series)).toBe(`${venue}:${market}`);}
  expect(canonicalSeries({venue:'binance',interval:'1m'})?.market).toBe('perpetual');
 });
 it('roundtrips saved dynamic charts and journal markets without metadata discovery',()=>{
  const series=seriesForListing(listing({venue:'hyperliquid',native:'xyz:GOLD',base:'GOLD',quote:'USD',settlement:'USDC'}),'4h');
  expect(canonicalSeries(JSON.parse(JSON.stringify(series)))).toEqual(series);
  expect(marketSeries(canonicalMarket(series),'4h')).toEqual(series);
  expect(canonicalSeries({...series,instrument:{...series.instrument,native:'BTC'}})).toBeNull();
 });
 it('keeps durable BTC sources and depth off unrelated markets',()=>{
  const series=seriesForListing(listing(),'1m');expect(supportsDepth(series)).toBe(false);expect(supportsScriptDepth(series)).toBe(false);expect(stagingMarket(series)).toBe(false);
  expect(supportsDepth({venue:'binance',market:'spot',interval:'1m'})).toBe(true);
 });
});
describe('public candle adapters',()=>{
 it('uses the selected native symbol in live requests and rejects BTC updates',()=>{
  const s=seriesForListing(listing(),'1m');expect(subscription(s,true,1)).toMatchObject({params:['ethusdt@kline_1m']});
  const raw={e:'kline',E:20,k:{s:'BTCUSDT',i:'1m',t:candle.t,o:10,h:12,l:9,c:11,v:20,x:false}};
  expect(parseLive(raw,s)).toEqual([]);expect(parseLive({...raw,k:{...raw.k,s:'ETHUSDT'}},s)).toHaveLength(1);
  const hyper=seriesForListing(listing({venue:'hyperliquid',native:'@107',product:'spot',settlement:undefined}),'1m');expect(subscription(hyper,true,1)).toMatchObject({subscription:{coin:'@107'}});
 });
 it('requests selected Binance and Bybit markets and parses native history',async()=>{
  const request=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>new Response(JSON.stringify([[candle.t,10,12,9,11,20,candle.t+59999]])));vi.stubGlobal('fetch',request);
  const series=seriesForListing(listing(),'1m');expect(await history(series,new AbortController().signal,candle.t,candle.t+60000)).toHaveLength(1);expect(String(request.mock.calls[0][0])).toContain('symbol=ETHUSDT');
  request.mockImplementation(async()=>new Response(JSON.stringify({retCode:0,result:{list:[[candle.t,10,12,9,11,20]]}})));
  expect(await history({...series,venue:'bybit',instrument:listing({venue:'bybit'})},new AbortController().signal,candle.t,candle.t+60000)).toHaveLength(1);
 });
 it('parses Lighter abbreviated native candles and Coinbase low/high/open order',async()=>{
  const request=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>new Response(JSON.stringify({code:200,c:[{t:candle.t,o:10,h:12,l:9,c:11,v:20}]})));vi.stubGlobal('fetch',request);
  const lighter=seriesForListing(listing({venue:'lighter',native:'0'}),'1m');expect((await history(lighter,new AbortController().signal,candle.t,candle.t+60000))[0]).toMatchObject({o:10,v:20});expect(String(request.mock.calls[0][0])).toContain('market_id=0');
  request.mockImplementation(async()=>new Response(JSON.stringify([[candle.t/1000,9,12,10,11,20]])));
  const coinbase=seriesForListing(listing({venue:'coinbase',native:'ETH-USD',product:'spot',settlement:undefined}),'1m');expect((await history(coinbase,new AbortController().signal,candle.t,candle.t+60000))[0]).toMatchObject({o:10,l:9,h:12});expect(supportedIntervals(coinbase)).not.toContain('4h');
 });
});
it('late A and B histories cannot paint C; symbols share a socket without sharing cache',async()=>{
 vi.useFakeTimers();const events:Event[]=[],resolvers=new Map<string,(rows:Candle[])=>void>();const socket={readyState:0,close(){},send(){}} as unknown as WebSocket;
 const service=new MarketService(e=>events.push(e),{history:s=>new Promise(resolve=>resolvers.set(instrumentOf(s).native,resolve)),socket:()=>socket,now:Date.now,random:()=>.5});
 try{for(const symbol of ['ETHUSDT','SOLUSDT','XRPUSDT'])service.subscribe('chart',seriesForListing(listing({native:symbol}),'1m'));
  resolvers.get('ETHUSDT')!([{...candle,c:10}]);resolvers.get('SOLUSDT')!([{...candle,c:12}]);resolvers.get('XRPUSDT')!([candle]);await vi.advanceTimersByTimeAsync(100);
  const snapshots=events.filter(e=>e.type==='snapshot');expect(snapshots).toHaveLength(1);expect(snapshots[0]).toMatchObject({key:expect.stringContaining('XRPUSDT')});expect(service.diagnostics()).toMatchObject({series:1,subscriptions:1});
 }finally{service.dispose();}
});
it('favourites persist globally by exact identity and pair search ranks exact matches',async()=>{
 const map=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(key:string)=>map.get(key)??null,setItem:(key:string,value:string)=>map.set(key,value)});
 const {toggleFavourite,readFavourites,searchMarkets}=await import('../src/market-catalogue');
 const a=listing(),b=listing({venue:'bybit'});toggleFavourite(a);toggleFavourite(b);expect(readFavourites().map(r=>r.id)).toEqual([a.id,b.id]);toggleFavourite(a);expect(readFavourites()).toEqual([b]);
 const partial=listing({native:'ETHFIUSDT',base:'ETHFI',name:'ETHFI/USDT'});for(const query of ['ETHUSDT','ETH/USDT','ETH'])expect(searchMarkets([partial,a],query)[0].id).toBe(a.id);
});
it('a live candle during failed bootstrap cannot replace the initial historical range or claim history ready',async()=>{
 vi.useFakeTimers();let rejectFirst!:(error:Error)=>void;let calls=0;const starts:Array<number|undefined>=[];
 const service=new MarketService(()=>{}, {history:(_s,_signal,start)=>{starts.push(start);return ++calls===1?new Promise((_resolve,reject)=>{rejectFirst=reject;}):Promise.resolve([{...candle,t:candle.t-60000},candle]);},socket:()=>({readyState:0,close(){},send(){}} as unknown as WebSocket),now:Date.now,random:()=>.5});
 try{service.subscribe('chart',seriesForListing(listing(),'1m'));const entry=service.entries.values().next().value!;
  service.ingest(entry,[{...candle,revision:10}]);rejectFirst(Error('Transient history failure'));await vi.advanceTimersByTimeAsync(10);service.ingest(entry,[{...candle,revision:11}]);expect(entry.status.state).not.toBe('live');expect(entry.status.nativeHistory?.loadedBars).toBe(0);
  await vi.advanceTimersByTimeAsync(3500);expect(starts).toEqual([undefined,undefined]);expect(entry.status.nativeHistory).toMatchObject({state:'ready',loadedBars:2});
 }finally{service.dispose();}
});
it('restore prewarming retains a non-BTC candle identity and never starts retained BTC-only order-flow sources',async()=>{
 const {startVisibleChartFeeds,restoreFeedPlan}=await import('../src/feed/restore-bootstrap');
 const series={...seriesForListing(listing(),'1m'),type:'candle' as const,rowPrice:25,indicators:[{definitionId:'native.footprint-totals',visible:true,settings:{}},{definitionId:'native.order-walls',visible:true,settings:{enabled:true,mode:'top-levels'}}]};
 const layout={panels:{a:{contentComponent:'candle',params:series}},grid:{root:{type:'leaf',data:{views:['a'],activeView:'a'}}}} as any;
 const feed={subscribe:vi.fn(()=>()=>{}),subscribeFootprint:vi.fn(()=>()=>{}),subscribeOrderWalls:vi.fn(()=>()=>{})};
 const release=startVisibleChartFeeds(feed,layout,value=>value as typeof series);expect(feed.subscribe).toHaveBeenCalledWith(expect.any(String),series,expect.any(Function));expect(feed.subscribeFootprint).not.toHaveBeenCalled();expect(feed.subscribeOrderWalls).not.toHaveBeenCalled();expect(restoreFeedPlan(layout,value=>value as typeof series)).not.toContain('walls:');release();
});
it('workspace duplication preserves exact dynamic market metadata while remapping chart ownership',async()=>{
 const {startingLayout,newWorkspace,duplicateWorkspace}=await import('../src/workspaces/model');
 const layout=startingLayout(),panel=Object.values(layout.panels)[0];panel.params={...seriesForListing(listing({venue:'hyperliquid',native:'xyz:GOLD',base:'GOLD',settlement:'USDC'}),'1m'),type:'candle'};
 const copy=duplicateWorkspace(newWorkspace('Source',layout),'Copy'),next=Object.values(copy.layout.panels)[0];expect(next.id).not.toBe(panel.id);expect(canonicalSeries(next.params)).toEqual(canonicalSeries(panel.params));
});
it('successful empty discovery marks old listings unavailable and Lighter all-product absence is explicit',async()=>{
 const {updateCatalogue,catalogueRows,listingAvailability}=await import('../src/market-catalogue');
 const old=listing();updateCatalogue({source:'binance:perpetual',rows:[old],state:'ready',at:1});updateCatalogue({source:'binance:perpetual',rows:[],state:'ready',at:2});expect(catalogueRows().find(row=>row.id===old.id)?.status).toBe('unavailable');
 const lighter=listing({venue:'lighter',native:'99999999'});updateCatalogue({source:'lighter:all',rows:[],state:'ready',at:2});expect(listingAvailability(lighter)).toBe('unavailable');
 updateCatalogue({source:'binance:perpetual',rows:[old],state:'ready',at:3});updateCatalogue({source:'binance:perpetual',rows:[],state:'failed',at:3,error:'Transient'});expect(listingAvailability(old)).toBe('active');
});
it('HIP-3 discovery publishes working deployers independently of a failing deployer',async()=>{
 const {discover}=await import('../src/feed/catalogue'),published:Listing[][]=[];
 vi.stubGlobal('fetch',async(_url:RequestInfo|URL,init?:RequestInit)=>{const body=JSON.parse(String(init?.body));let data:unknown;
  if(body.type==='spotMeta')data={tokens:[{index:0,name:'USDC'}]};
  else if(body.type==='perpDexs')data=[null,{name:'working'},{name:'failing'}];
  else if(body.dex==='failing')return new Response('{}',{status:503});
  else data={collateralToken:0,universe:[{name:body.dex?'working:GOLD':'ETH',szDecimals:3}]};
  return new Response(JSON.stringify(data));});
 await expect(discover('hyperliquid:perpetual',new AbortController().signal,rows=>published.push(rows))).rejects.toThrow(/failing/);
 expect(published.at(-1)?.map(row=>row.native)).toEqual(['ETH','working:GOLD']);
});
it('partial catalogue refreshes retain missing last-successful identities',async()=>{
 const {updateCatalogue,catalogueRows}=await import('../src/market-catalogue');const a=listing(),b=listing({native:'SOLUSDT',base:'SOL'});
 updateCatalogue({source:'binance:perpetual',rows:[a,b],state:'ready',at:10});updateCatalogue({source:'binance:perpetual',rows:[a],state:'stale',at:10,error:'Partial'});
 expect(catalogueRows().filter(row=>[a.id,b.id].includes(row.id)).map(row=>row.status)).toEqual(['active','active']);
});
it('Bybit inverse perps isolate their socket namespace and normalize turnover into base candle volume',async()=>{
 const {connectionKey}=await import('../src/feed/protocol'),{socketURL}=await import('../src/feed/adapters');
 const inverse=seriesForListing(listing({venue:'bybit',native:'ETHUSD',base:'ETH',quote:'USD',settlement:'ETH',namespace:'inverse',quantityUnit:'contracts'}),'1m');
 expect(connectionKey(inverse)).not.toBe(connectionKey(seriesForListing(listing({venue:'bybit'}),'1m')));expect(socketURL(inverse)).toContain('/inverse');
 const request=vi.fn(async()=>new Response(JSON.stringify({retCode:0,result:{list:[[candle.t,10,12,9,11,200,20]]}})));vi.stubGlobal('fetch',request);
 expect((await history(inverse,new AbortController().signal,candle.t,candle.t+60000))[0].v).toBe(20);
 expect(parseLive({topic:'kline.1.ETHUSD',ts:100,data:[{start:candle.t,open:10,high:12,low:9,close:11,volume:200,turnover:20,timestamp:100,confirm:false}]},inverse)[0].v).toBe(20);
});
it('rebases chained Volume SMAs without changing explicitly configured BTC source units',async()=>{
 const {chartFollowingOutputUnits,rebaseChartInput,numericOutputContextId,numericOutputSchemaId}=await import('../src/scripts/composition');const s=seriesForListing(listing(),'1m');
 const ref=(id:string)=>({kind:'indicator-output' as const,version:1 as const,instanceId:id,outputId:`output:${id}:p0`,plotKey:'p0',schemaId:numericOutputSchemaId('p0','BTC'),domain:'chart-candles-v1' as const,contextId:'binance:perpetual:BTCUSDT',unit:'BTC'});
 const units=chartFollowingOutputUnits([{instanceId:'volume',script:{scriptId:'builtin.volume-histogram'}},{instanceId:'sma1',definitionId:'native.composition-sma',numericInputs:{source:ref('volume')}},{instanceId:'sma2',definitionId:'native.composition-sma',numericInputs:{source:ref('sma1')}}],s);
 expect([...units.keys()]).toHaveLength(3);expect(rebaseChartInput(ref('sma1'),numericOutputContextId(s),units).unit).toBe('ETH');expect(rebaseChartInput(ref('cvd'),numericOutputContextId(s),units).unit).toBe('BTC');
});
it('polled native candles obey venue Retry-After without replacing retained history',async()=>{
 vi.useFakeTimers();const {PublicDataError}=await import('../src/feed/public-request');let calls=0;
 const service=new MarketService(()=>{},{history:async()=>{if(++calls===2)throw new PublicDataError('Rate limited',60000);return[candle];},socket:()=>{throw Error('Polling must not open a socket');},now:Date.now,random:()=>.5});
 try{service.subscribe('chart',seriesForListing(listing({venue:'coinbase',native:'ETH-USD',product:'spot',settlement:undefined}),'1m'));await vi.advanceTimersByTimeAsync(12000);expect(calls).toBe(2);expect(service.entries.values().next().value!.data.bars.size).toBe(1);await vi.advanceTimersByTimeAsync(52000);expect(calls).toBeGreaterThan(2);}finally{service.dispose();}
});
it('approaching the loaded left edge pages older native history before the chart clamps at its boundary',async()=>{
 vi.useFakeTimers();const calls:Array<{start?:number;end?:number}>=[],series=seriesForListing(listing(),'1m');const first=candle.t;
 const service=new MarketService(()=>{},{history:async(_s,_signal,start,end)=>{calls.push({start,end});return start===undefined?[candle,{...candle,t:first+60000}]:[{...candle,t:first-60000}];},socket:()=>({readyState:0,close(){},send(){}} as unknown as WebSocket),now:Date.now,random:()=>.5});
 try{service.subscribe('chart',series);await vi.advanceTimersByTimeAsync(1);service.command({type:'candle-viewport',id:'chart',from:first+60000,to:first+120000,known:[]});await vi.advanceTimersByTimeAsync(1);expect(calls[1]).toEqual({start:first-1000*60000,end:first});expect(service.entries.values().next().value!.data.snapshot()[0].t).toBe(first-60000);}finally{service.dispose();}
});
it('native candle viewport demand extrapolates outside retained bars without inventing price data',async()=>{
 const {OpenAlgoCandleChart}=await import('../src/chart/openalgo');const {CandleDomain}=await import('../src/aggregation/candle-domain');const chart=Object.create(OpenAlgoCandleChart.prototype) as any,first=1795941000;chart.candleDomain=new CandleDomain('time');chart.aggregation={version:1,kind:'time',period:1,unit:'minute'};chart.candleTimerInterval=60;
 chart.chart={getVisibleLogicalRange:()=>({from:-5,to:10}),dataLayer:{length:1000,indexToTimeFloat:(i:number)=>i<0||i>999?NaN:first+i*60}};
 expect(chart.visibleTimeRange()).toEqual({from:first-300,to:first+600});
});
