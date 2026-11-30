import {it,expect,vi,afterEach} from 'vitest';
import {FeedClient} from '../src/feed/client';
import {footprintKeyOf} from '../src/feed/protocol';
const instrument={id:'lighter:perpetual:0:USDC',venue:'lighter' as const,product:'perpetual' as const,native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Other' as const,tickSize:.01};
class WorkerMock{static current:WorkerMock;messages:any[]=[];onmessage:any;constructor(){WorkerMock.current=this;}postMessage(c:unknown){this.messages.push(c);}terminate(){}}
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
it('uses current native tokens, isolated keys and saved request identity for capacity Retry',()=>{
 vi.stubGlobal('Worker',WorkerMock);vi.stubEnv('VITE_DATA_MODE','staging');const client=new FeedClient(),worker=WorkerMock.current,callback=vi.fn(),series={venue:'lighter' as const,market:'perpetual' as const,interval:'1m' as const,instrument:{...instrument}};
 const oldRelease=client.subscribeFootprint('chart',series,1,callback),first=worker.messages.at(-1);expect(first.id).toMatch(/^native-footprint:/);series.instrument.base='MUTATED';client.retryFootprint('chart');expect(worker.messages.at(-1).series.instrument.base).toBe('ETH');
 const next={...series,instrument:{...instrument},interval:'5m' as const};const release=client.subscribeFootprint('chart',next,2,callback),latest=worker.messages.at(-1);oldRelease();client.retryFootprint('chart');expect(worker.messages.at(-1)).toEqual({type:'footprint-retry',id:latest.id,series:next,rowPrice:2});
 worker.onmessage({data:{type:'footprint-status',key:first.key??footprintKeyOf(first.series,1),ids:[first.id],generation:1,batchId:1,status:{state:'failed',message:'late',lastUpdate:0}}});expect(callback).not.toHaveBeenCalled();
 worker.onmessage({data:{type:'footprint-status',key:footprintKeyOf(next,2),ids:[latest.id],generation:2,batchId:2,status:{state:'live',message:'current',lastUpdate:1}}});expect(callback).toHaveBeenCalledTimes(1);
 client.requestFootprintViewport('chart',1,2);expect(worker.messages.at(-1).id).toBe(latest.id);release();const count=worker.messages.length;client.retryFootprint('chart');expect(worker.messages).toHaveLength(count);expect(()=>client.subscribeFootprint('invalid',next,0,callback)).toThrow('$10,000 USD');expect(worker.messages).toHaveLength(count);client.dispose();
});
