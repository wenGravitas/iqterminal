import {afterEach,expect,it,vi} from 'vitest';
import {LighterDepthRoute} from '../src/feed/lighter-depth-route';
import {LighterDepthService} from '../src/feed/lighter-depth-service';
import {depthMatrixSettings,type DepthMatrixColumn} from '../src/feed/depth-matrix';
import type {Listing} from '../src/market-identity';
const instrument:Listing={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Other'};
afterEach(()=>vi.useRealTimers());
function setup(){vi.useFakeTimers();let valid=false,publish!:(id:string,column:DepthMatrixColumn)=>void;const load=vi.fn(),emit=vi.fn(),owner={subscribe:vi.fn(),unsubscribe:vi.fn(),viewport:vi.fn(),dispose:vi.fn()};const route=new LighterDepthRoute({load,resolve:()=>valid?instrument:null},emit,(_resolve,send)=>{publish=send;return owner as unknown as LighterDepthService});return {route,load,emit,owner,publish,validate:()=>{valid=true},invalidate:()=>{valid=false}};}
it('waits for catalogue proof, targets only Lighter discovery, and retains exact restored identity',()=>{
 const s=setup(),settings=depthMatrixSettings({instrument,sources:['binance-spot'],referenceSourceId:instrument.id,bucketWidth:'1'});
 expect(settings.sources).toEqual([instrument.id]);s.route.command({type:'depth-matrix-subscribe',id:'a',settings});expect(s.owner.subscribe).not.toHaveBeenCalled();expect(s.load).toHaveBeenCalledExactlyOnceWith('lighter:all');expect(s.emit.mock.lastCall?.[0].columns[0].state).toBe('unavailable');
 s.validate();s.route.catalogueUpdated();expect(s.owner.subscribe).toHaveBeenCalledExactlyOnceWith('a',instrument,{low:'0',high:'160'},'1');
 s.route.command({type:'depth-matrix-viewport',id:'a',viewport:{low:'1400',high:'1560'}});expect(s.owner.viewport).toHaveBeenCalledWith('a',{low:'1400',high:'1560'});
 s.route.command({type:'depth-matrix-settings',id:'a',settings:{...settings,referenceAnchor:{source:instrument.id,price:'1500',epoch:1,cursor:1,at:1000}}});expect(s.owner.subscribe).toHaveBeenCalledTimes(1);expect(s.owner.viewport.mock.lastCall).toEqual(['a',{low:'1400',high:'1560'},'1']);
 s.route.dispose();expect(vi.getTimerCount()).toBe(0);
});
it('publishes native-unit projections and revokes unavailable identities without source substitution',()=>{
 const s=setup();s.validate();const settings=depthMatrixSettings({instrument,referenceSourceId:instrument.id,bucketWidth:'1'});s.route.command({type:'depth-matrix-subscribe',id:'a',settings});
 s.publish('a',{source:instrument.id,label:'ETH',state:'live',message:'Native depth',rows:[{index:'99',low:'99',high:'100',bidQuantity:2,askQuantity:0,bidNotional:198,askNotional:0,bidCoverage:'observed',askCoverage:'unknown'}],bestBid:'99',bestAsk:'101',mid:'100',quantityUnit:'ETH',notionalUnit:'USD',lastAt:Date.now(),ageMs:0,cursor:10,epoch:1});
 expect(s.emit.mock.lastCall?.[0].orderBook).toMatchObject({quantityUnit:'ETH',notionalUnit:'USD',liveSources:[instrument.id]});
 vi.advanceTimersByTime(10*60_000);expect(s.load).toHaveBeenCalledWith('lighter:all',true);
 s.invalidate();s.route.catalogueUpdated();expect(s.owner.unsubscribe).toHaveBeenCalledWith('a');expect(s.emit.mock.lastCall?.[0].columns[0].state).toBe('unavailable');expect(s.emit.mock.lastCall?.[0].orderBook.liveSources).toEqual([]);expect(s.emit.mock.lastCall?.[0].orderBook.rows[0].bid).toMatchObject({quantity:0,notional:0,coverage:'unknown',contributions:[{quantity:2,live:false}]});
 s.route.command({type:'depth-matrix-unsubscribe',id:'a'});expect(s.route.has('a')).toBe(false);const calls=s.emit.mock.calls.length;s.publish('a',{} as DepthMatrixColumn);expect(s.emit).toHaveBeenCalledTimes(calls);expect(vi.getTimerCount()).toBe(0);s.route.dispose();
});

it('coalesces rapid explicit Retry without removing independent owners',()=>{
 const s=setup();s.validate();const settings=depthMatrixSettings({instrument,referenceSourceId:instrument.id,bucketWidth:'1'});
 s.route.command({type:'depth-matrix-subscribe',id:'a',settings});s.route.command({type:'depth-matrix-subscribe',id:'b',settings});
 s.owner.subscribe.mockClear();s.owner.unsubscribe.mockClear();for(let n=0;n<20;n++)s.route.command({type:'depth-matrix-retry',id:'a'});
 expect(s.owner.subscribe).toHaveBeenCalledTimes(1);expect(s.owner.unsubscribe).toHaveBeenCalledExactlyOnceWith('a');expect(s.route.has('b')).toBe(true);
 vi.advanceTimersByTime(1000);s.route.command({type:'depth-matrix-retry',id:'a'});expect(s.owner.subscribe).toHaveBeenCalledTimes(2);s.route.dispose();expect(vi.getTimerCount()).toBe(0);
});

it('reports the eight-widget limit and admits an explicitly retried owner after capacity is released',()=>{
 const s=setup();s.validate();const settings=depthMatrixSettings({instrument,referenceSourceId:instrument.id,bucketWidth:'1'});
 for(let n=0;n<8;n++)s.route.command({type:'depth-matrix-subscribe',id:String(n),settings});
 s.route.command({type:'depth-matrix-subscribe',id:'overflow',settings});expect(s.owner.subscribe).toHaveBeenCalledTimes(8);expect(s.route.has('overflow')).toBe(false);
 expect(s.emit.mock.lastCall?.[0].columns[0]).toMatchObject({state:'unavailable',message:expect.stringContaining('limit reached')});
 s.route.command({type:'depth-matrix-unsubscribe',id:'0'});s.route.command({type:'depth-matrix-retry',id:'overflow',settings,viewport:{low:'99',high:'102'}});
 expect(s.route.has('overflow')).toBe(true);expect(s.owner.subscribe.mock.lastCall).toEqual(['overflow',instrument,{low:'99',high:'102'},'1']);s.route.dispose();expect(vi.getTimerCount()).toBe(0);
});
