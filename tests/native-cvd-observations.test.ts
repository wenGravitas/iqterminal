import {expect,it} from 'vitest';
import {NativeCvdObservations} from '../src/feed/native-cvd-observations';
import {CvdCalculation,CVD_MAX_POINTS,CVD_STEP} from '../src/feed/cvd';
import type {Listing} from '../src/market-identity';
import type {NormalizedExecution} from '../src/feed/footprint';
const market:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Crypto'};
const now=1800000001000;
const trade=(id=1,patch:Partial<NormalizedExecution>={}):NormalizedExecution=>({instrumentId:market.id,venue:'lighter',market:'perpetual',nativeSymbol:'0',base:'ETH',quote:'USD',settlement:'USDC',granularity:'individual-trade',executionId:`${market.id}:trade:${id}`,timeMs:now,eventTimeMs:now,price:10,quantity:.1,priceText:'10',quantityText:'0.1',quoteNotionalText:'1',side:'buy',...patch});
const calc=()=>new CvdCalculation({sources:[],anchor:'continuous',origin:now-1000,custom:0},true);
it('preserves exact native base/quote deltas and excludes duplicate executions',()=>{
 const source=new NativeCvdObservations(market,now);source.ingest([trade(1,{quantityText:'0.10000000000000000001',quoteNotionalText:'1.0000000000000000001'}),trade(2,{side:'sell'})],now);
 source.ingest([trade(2,{side:'sell'})],now);const c=calc();c.apply(source.input(now));expect(c.snapshot()[0]).toMatchObject({baseText:'0.00000000000000000001',quoteText:'0.0000000000000000001',partial:true});expect(source.diagnostics().recent).toBe(2);
});
it('keeps spot USDC notional distinct from perpetual USD notional and settlement',()=>{
 const spot:Listing={...market,product:'spot',native:'2048',id:'lighter:spot:2048:',quote:'USDC',settlement:undefined};
 const source=new NativeCvdObservations(spot,now);source.ingest([trade(1,{market:'spot',nativeSymbol:spot.native,instrumentId:spot.id,executionId:`${spot.id}:trade:1`,quote:'USDC',settlement:undefined})],now);
 expect(source.input(now).buckets[0]).toMatchObject({baseText:'0.1',quoteText:'1'});expect(()=>source.ingest([trade(2)],now)).toThrow('identity');
});
it('validates a full batch atomically and retains an integrity barrier after conflicts',()=>{
 const source=new NativeCvdObservations(market,now);source.ingest([trade()],now);const before=source.input(now);
 expect(()=>source.ingest([trade(2),trade(1,{side:'sell'})],now)).toThrow('Conflicting');expect(source.input(now)).toEqual(before);
 expect(()=>source.ingest([trade(3)],now)).toThrow('Conflicting');expect(source.diagnostics().recent).toBe(1);
});
it('rejects product/unit/native identity collisions and inconsistent exact economics',()=>{
 for(const patch of [{market:'spot' as const},{nativeSymbol:'1'},{settlement:undefined},{base:'BTC'},{quote:'USDC'},{granularity:'aggregate-trade' as const},{executionId:'123'},{side:'unknown' as const},{priceText:'1e1'},{quantityText:'0.2'},{quoteNotionalText:'2'},{timeMs:now+5001}]){
  const source=new NativeCvdObservations(market,now);expect(()=>source.ingest([trade(1,patch)],now)).toThrow();expect(source.diagnostics().buckets).toBe(0);
 }
});
it('supports out-of-order retained minutes and recalculates a corrected cumulative suffix',()=>{
 const source=new NativeCvdObservations(market,now),c=calc();source.ingest([trade(1),trade(2,{timeMs:now+2*CVD_STEP})],now+2*CVD_STEP);c.apply(source.input(now+2*CVD_STEP));
 source.ingest([trade(3,{timeMs:now+CVD_STEP,side:'sell'})],now+2*CVD_STEP);c.apply(source.input(now+2*CVD_STEP));expect(c.snapshot().map(p=>p.baseText)).toEqual(['0.1','0','0.1']);
});
it('bounds rows and recent IDs and does not readmit retired executions as current flow',()=>{
 const source=new NativeCvdObservations(market,now);
 for(let batch=0;batch<6;batch++)source.ingest(Array.from({length:2048},(_,i)=>trade(batch*2048+i+1)),now);
 expect(source.diagnostics()).toMatchObject({buckets:1,recent:8192});
 const retained=source.input(now).buckets[0]!.baseText;source.ingest([trade(1)],now);expect(source.input(now).buckets[0]!.baseText).toBe(retained);expect(source.input(now).coverage.gaps[0]?.reason).toContain('identity');
 const later=now+(CVD_MAX_POINTS+2)*CVD_STEP;source.ingest([trade(20000,{timeMs:later})],later);expect(source.input(later).buckets).toHaveLength(1);
 source.ingest([trade(15000)],later);expect(source.input(later).buckets).toHaveLength(1);expect(source.input(later).coverage.gaps).toContainEqual(expect.objectContaining({from:now-1000,to:now-1000+CVD_STEP}));
});
it('compacts known gaps conservatively and owns returned rows and profiles',()=>{
 const saved={...market},source=new NativeCvdObservations(saved,now);saved.base='BTC';source.ingest([trade()],now);
 const returned=source.input(now);returned.buckets[0]!.baseText='9';expect(source.input(now).buckets[0]?.baseText).toBe('0.1');
 for(let i=0;i<600;i++)source.markGap(now+i*10,now+i*10+1);
 expect(source.diagnostics().gaps).toBe(512);expect(source.input(now).coverage.gaps[0]?.from).toBe(now);
});
it('rejects batches over the incumbent execution cap and unsupported contract profiles',()=>{
 const source=new NativeCvdObservations(market,now);expect(()=>source.ingest(Array.from({length:2049},(_,i)=>trade(i+1)),now)).toThrow('capacity');expect(source.diagnostics().recent).toBe(0);
 expect(()=>new NativeCvdObservations({...market,quantityUnit:'contracts'},now)).toThrow('profile');
});
it('keeps an empty window valid after a quiet source ages out of retention',()=>{
 const source=new NativeCvdObservations(market,now);source.ingest([trade()],now);
 const later=now+(CVD_MAX_POINTS+2)*CVD_STEP;source.ingest([],later);
 const c=calc();expect(()=>c.apply(source.input(later))).not.toThrow();expect(c.snapshot()).toEqual([]);
});
