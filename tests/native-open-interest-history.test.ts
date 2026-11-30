import {expect,it} from 'vitest';
import {RawOpenInterestHistory,validateRawOpenInterestPayload} from '../src/feed/raw-open-interest';
import type {LighterOpenInterestObservation} from '../src/feed/lighter-market-stats';
const now=1796038102896;
const row=(patch:Partial<LighterOpenInterestObservation>={}):LighterOpenInterestObservation=>({instrumentId:'lighter:perpetual:0:USDC',profileKey:'ETH-USD-perpetual-0',venue:'lighter',market:'perpetual',nativeSymbol:'0',base:'ETH',quote:'USD',settlement:'USDC',units:'USD',measurement:'reported-usd-notional',source:'lighter:market_stats:open_interest_usd',sourceTimeMs:now,observedAtMs:now+100,sourceTimeQuality:'api-frame-generation-ms',epoch:1,value:1,valueDecimal:'1.00000000000000000001',quality:'valid',gapBefore:true,...patch});
it('reuses the incumbent exact observation cache without rewriting native notional as BTC',()=>{
 const history=new RawOpenInterestHistory<LighterOpenInterestObservation>(),observation=row();history.merge({to:now+200,observations:[observation]});observation.valueDecimal='99';
 expect(history.observations(['lighter'],now,now+200)).toMatchObject([{instrumentId:'lighter:perpetual:0:USDC',units:'USD',valueDecimal:'1.00000000000000000001'}]);
 expect(()=>validateRawOpenInterestPayload({version:1,market:'perpetual',nativeSymbol:'0',semantics:'observed-open-interest-level',units:'USD'},['binance'],now,now+200)).toThrow('version 1');
});
it('preserves native market/epoch identity and incumbent duplicate/conflict/version precedence',()=>{
 const history=new RawOpenInterestHistory<LighterOpenInterestObservation>(),a=row();history.merge({to:now+200,observations:[a,a,row({nativeSymbol:'1',instrumentId:'lighter:perpetual:1:USDC',base:'BTC'})]});
 expect(history.observations(['lighter'],now,now+200)).toHaveLength(2);
 history.merge({to:now+200,observations:[row({valueDecimal:'2',value:2})]});expect(history.conflicts(['lighter'],now,now+200)).toHaveLength(1);expect(history.observations(['lighter'],now,now+200)).toHaveLength(1);
 history.merge({to:now+200,observations:[row({observedAtMs:now+101,valueDecimal:'3',value:3})]});expect(history.conflicts(['lighter'],now,now+200)).toHaveLength(0);expect(history.observations(['lighter'],now,now+200).find(r=>r.nativeSymbol==='0')?.valueDecimal).toBe('3');
 history.merge({to:now+200,observations:[row({observedAtMs:now+99,valueDecimal:'9',value:9})]});expect(history.observations(['lighter'],now,now+200).find(r=>r.nativeSymbol==='0')?.valueDecimal).toBe('3');
});
it('keeps the same four-hour live horizon and explicit row-cap eviction for native data',()=>{
 const history=new RawOpenInterestHistory<LighterOpenInterestObservation>({maxObservations:2});history.merge({to:now+300,observations:[row(),row({sourceTimeMs:now+1}),row({sourceTimeMs:now+2})]});expect(history.observations(['lighter'],now,now+300)).toHaveLength(2);expect(history.diagnostics().evictions).toBe(1);
 history.merge({to:now+4*3600000+400,observations:[]});expect(history.observations(['lighter'],now,now+300)).toEqual([]);expect(history.diagnostics()).toMatchObject({maxObservations:2,maxWindows:0});
});
it('separates changed financial profiles even when native market ID and publication timestamp collide',()=>{
 const history=new RawOpenInterestHistory<LighterOpenInterestObservation>();history.merge({to:now+200,observations:[row(),row({profileKey:'different-settlement-profile',value:2,valueDecimal:'2'})]});expect(history.observations(['lighter'],now,now+200)).toHaveLength(2);
 history.merge({to:now+200,observations:[row({value:3,valueDecimal:'3'})]});expect(history.conflicts(['lighter'],now,now+200)).toMatchObject([{profileKey:'ETH-USD-perpetual-0'}]);expect(history.observations(['lighter'],now,now+200)).toMatchObject([{profileKey:'different-settlement-profile',valueDecimal:'2'}]);
});
it('shares one resident bound across legacy BTC and native USD observations and scopes legacy clearing',()=>{
 const history=new RawOpenInterestHistory<import('../src/feed/native-open-interest-service').SharedOiObservation>({maxObservations:2});
 const btc:import('../src/feed/raw-open-interest').RawOpenInterestObservation={venue:'binance',market:'perpetual',nativeSymbol:'BTCUSDT',sourceTimeMs:now,observedAtMs:now+100,epoch:1,value:2,valueDecimal:'2',units:'BTC',source:'binance-recorder',sourceTimeQuality:'collector-sampled',quality:'valid',gapBefore:true};
 history.merge({to:now+200,observations:[btc,row({sourceTimeMs:now+1}),row({sourceTimeMs:now+2})]});expect(history.diagnostics()).toMatchObject({tracked:2,evictions:1});history.clear(['binance','bybit','hyperliquid']);expect(history.observations(['lighter'],now,now+200)).toHaveLength(2);
});
