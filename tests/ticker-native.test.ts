import {histogramScale,histogramWidth} from '../src/ticker/histogram';
import {expect,it} from 'vitest';
import {tickerConfig,defaultTiers,validateTiers,tradeSize,classify,displayed,TickerPipeline,TickerTape,tickerUnits} from '../src/ticker/model';
import {listingId,type Listing} from '../src/market-identity';
import type {NormalizedExecution} from '../src/feed/footprint';
const instrument:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Other'};
const now=1796016581307;
const execution:NormalizedExecution={venue:'lighter',market:'perpetual',nativeSymbol:'0',instrumentId:instrument.id,base:'ETH',quote:'USD',settlement:'USDC',granularity:'individual-trade',executionId:`${instrument.id}:trade:1`,timeMs:now,eventTimeMs:now,price:100.01,quantity:2.5,priceText:'100.01',quantityText:'2.5',quoteNotionalText:'250.025',side:'buy'};
it('persists exact native identity and validates ladders in native base or quote units',()=>{
 const config=tickerConfig({instrument,displayUnit:'ETH',tiers:defaultTiers('USD')});expect(config.markets).toEqual([instrument.id]);expect(config.scope).toEqual([instrument.id]);expect(config.displayUnit).toBe('ETH');expect(config.tiers[0].unit).toBe('USD');expect(tickerConfig(JSON.parse(JSON.stringify(config)))).toEqual(config);
 expect(tickerUnits(instrument)).toEqual({base:'ETH',quote:'USD'});expect(()=>validateTiers(defaultTiers('USDT'),instrument)).toThrow('ETH or USD');expect(()=>validateTiers(defaultTiers('USD'))).toThrow('BTC or USDT');
 expect(validateTiers(defaultTiers('ETH'),instrument)[0].unit).toBe('ETH');
});
it('does not convert BTC quantities or USDT/USDC amounts into the selected market denominations',()=>{
 expect(tradeSize(execution,'ETH')).toBe(2.5);expect(tradeSize(execution,'USD')).toBe(250.025);expect(tradeSize(execution,'BTC')).toBeNaN();expect(tradeSize(execution,'USDT')).toBeNaN();expect(tradeSize(execution,'USDC')).toBeNaN();
 const config=tickerConfig({instrument,tiers:[{...defaultTiers('USD')[0],minimum:250.025}]});expect(classify(execution,config)?.minimum).toBe(250.025);expect(displayed(execution,{...config,displayUnit:'ETH',displayMinimum:3})).toBe(false);
});
it('rejects identity collisions before deduplication or notification eligibility',()=>{
 const config=tickerConfig({instrument});const spot={...instrument,product:'spot' as const,native:'2048',quote:'USDC',settlement:undefined};spot.id=listingId(spot);
 for(const patch of [{nativeSymbol:'1'},{base:'BTC'},{quote:'USDT'},{settlement:'USDT'},{market:'spot' as const},{instrumentId:spot.id},{executionId:'binance:perpetual:BTCUSDT:agg:1'},{granularity:'aggregate-trade' as const}]){
  const wrong={...execution,...patch},pipeline=new TickerPipeline(config,now-1);expect(classify(wrong,config)).toBeNull();expect(displayed(wrong,config)).toBe(false);expect(pipeline.accept(wrong,now,now-1)).toBeNull();expect(pipeline.accept(execution,now,now-1)?.notify).toBe(true);
 }
});
it('keeps spot and perpetual source scope separate and respects explicit alert scope',()=>{
 const spot={...instrument,product:'spot' as const,native:'2048',quote:'USDC',settlement:undefined};spot.id=listingId(spot);const config=tickerConfig({instrument:spot,scope:[]});const print={...execution,market:'spot' as const,nativeSymbol:'2048',instrumentId:spot.id,quote:'USDC',settlement:undefined,executionId:`${spot.id}:trade:1`};
 expect(displayed(print,config)).toBe(true);expect(classify(print,config)).toBeNull();expect(displayed(execution,config)).toBe(false);expect(classify(print,tickerConfig({instrument:spot}))?.unit).toBe('USDC');
});
it('retains unavailable saved identity without selecting BTC and mutes incompatible native preferences',()=>{
 const saved={...instrument,status:'delisted'},config=tickerConfig({instrument:saved});expect(config.instrument).toEqual(saved);expect(config.markets).toEqual([saved.id]);expect(new TickerPipeline(config,now).accept(execution,now,now)).toBeNull();
 expect(tickerConfig({instrument:{...instrument,id:'corrupt'}}).markets).toEqual([]);
 const old=tickerConfig({instrument,displayUnit:'USDT',displayMinimum:123,tiers:defaultTiers()});expect(old).toMatchObject({muted:true,displayUnit:'USD',displayMinimum:0});expect(old.tiers.every(t=>t.unit==='USD')).toBe(true);
 const original={...instrument};const copied=tickerConfig({instrument:original});original.base='BTC';expect(copied.instrument?.base).toBe('ETH');
});
it('rebuilds bounded matching rows on native source changes without relabelling old observations',()=>{
 const config=tickerConfig({instrument}),pipeline=new TickerPipeline(config,now-1),tape=new TickerTape();tape.configure(config);tape.ingest([pipeline.accept(execution,now,now-1)!]);expect(tape.visible(config)).toHaveLength(1);
 const unavailable=tickerConfig({instrument:{...instrument,status:'delisted'}});expect(tape.visible(unavailable)).toHaveLength(1);expect(new TickerPipeline(unavailable,now).accept(execution,now,now)).toBeNull();
 const btc={...instrument,native:'1',base:'BTC',name:'BTC'};btc.id=listingId(btc);expect(tape.visible(tickerConfig({instrument:btc}))).toEqual([]);expect(tape.rows[0].execution.base).toBe('ETH');expect(tape.visible(config)).toHaveLength(1);
});

it('scales native histograms by exact source and denomination without combining other assets',()=>{
 const config=tickerConfig({instrument}),record={execution,receivedAt:now,tier:null,notify:false};
 const other={...record,execution:{...execution,nativeSymbol:'1',base:'BTC',instrumentId:'lighter:perpetual:1:USDC',executionId:'lighter:perpetual:1:USDC:trade:2',quantity:1000}};
 expect(histogramScale([record,other],config,now)).toMatchObject({maximum:250.025,count:1,buy:250.025});expect(histogramWidth(record,250.025,config)).toBe(45);expect(histogramWidth(other,250.025,config)).toBe(0);
 expect(histogramScale([record],{...config,displayUnit:'USDC'},now).maximum).toBe(0);expect(histogramWidth(record,250.025,{...config,displayUnit:'USDC'})).toBe(0);
});

it('rebinds native financial identity changes while retaining bindings for display and tier edits',async()=>{
 const {TickerService}=await import('../src/feed/ticker-service');let callback:Function|undefined;const release=()=>{releases++};let subscriptions=0,releases=0;
 const feed={subscribeExecutions(_id:string,next:Function){subscriptions++;callback=next;return release}},events:any[]=[];
 const service=new TickerService({[instrument.id]:feed},event=>events.push(event),()=>now);
 service.subscribe('native',{instrument});expect(subscriptions).toBe(1);const initial=events[0];callback!([execution],{state:'live',message:'native',lastUpdate:now},now-1);service.ack('native',initial.generation,initial.batchId);expect(events.at(-1).records[0].execution.instrumentId).toBe(instrument.id);expect(events.at(-1).status.message).toContain('Lighter');
 service.update('native',{instrument:{...instrument,name:'Ethereum',tickSize:.01},displayMinimum:123},1);expect(subscriptions).toBe(1);expect(releases).toBe(0);
 service.update('native',{instrument:{...instrument,base:'BTC',name:'BTC'}},2);expect(subscriptions).toBe(2);expect(releases).toBe(1);const count=service.diagnostics().publishedRecords;callback!([execution],{state:'live',message:'wrong old base',lastUpdate:now},now-1);service.flush();expect(service.diagnostics().publishedRecords).toBe(count);service.dispose();
});

it('labels native prints, columns and drawing rays in the actual base and quote currencies',async()=>{
 const {tradeText}=await import('../src/ticker/presentation');const {executionRayLabel}=await import('../src/ticker/execution-drawing');const {tickerColumns}=await import('../src/ticker/model');const {executionMatchesSeries}=await import('../src/ticker/hover');const record={execution,notify:false,receivedAt:now,tier:null};
 expect(tradeText(record)).toContain('Lighter');expect(tradeText(record)).toContain('2.5 ETH');expect(tradeText(record)).toContain('250.025 USD');expect(tradeText(record)).not.toContain('USDT');
 expect(executionRayLabel(execution)).toContain('2.5 ETH @ 100.01 USD');expect(JSON.stringify(tickerColumns(tickerConfig({instrument})))).toContain('ETH');
 const series={venue:'lighter' as const,market:'perpetual' as const,interval:'1m' as const,instrument};expect(executionMatchesSeries(execution,series)).toBe(true);expect(executionMatchesSeries(execution,{...series,instrument:{...instrument,base:'BTC'}})).toBe(false);expect(executionMatchesSeries(execution,{...series,market:'spot'})).toBe(false);
});
