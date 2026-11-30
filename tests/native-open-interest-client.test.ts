import {it,expect,vi,afterEach} from 'vitest';
import {FeedClient} from '../src/feed/client';
const instrument={id:'lighter:perpetual:0:USDC',venue:'lighter' as const,product:'perpetual' as const,native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Crypto' as const};
class WorkerMock{static current:WorkerMock;messages:any[]=[];onmessage:any;constructor(){WorkerMock.current=this;}postMessage(c:unknown){this.messages.push(c);}terminate(){}}
afterEach(()=>vi.unstubAllGlobals());
it('fences replaced OI consumers, ACKs released batches, scopes Retry and clears native status on disposal',()=>{
 vi.stubGlobal('Worker',WorkerMock);const client=new FeedClient(),worker=WorkerMock.current,callback=vi.fn();
 const oldRelease=client.subscribeRawOpenInterest('chart',{venues:[],instrument},callback),first=worker.messages.at(-1);
 const release=client.subscribeRawOpenInterest('chart',{venues:[],instrument},callback),latest=worker.messages.at(-1);oldRelease();client.retryRawOpenInterestHistory('chart');expect(worker.messages.at(-1).id).toBe(latest.id);
 const event=(id:string)=>({type:'raw-open-interest-native',ids:[id],generation:2,batchId:7,instrument,status:{state:'live',message:'Reported USD notional',lastUpdate:1},observations:[],conflicts:[],snapshot:true,removeBefore:1,to:2,truncated:false});
 worker.onmessage({data:event(first.id)});expect(callback).not.toHaveBeenCalled();expect(worker.messages.at(-1)).toEqual({type:'raw-open-interest-native-ack',id:first.id,generation:2,batchId:7});
 worker.onmessage({data:event(latest.id)});expect(callback).toHaveBeenCalledTimes(1);expect(client.feedStatusSnapshot()).toEqual(expect.arrayContaining([expect.objectContaining({kind:'open-interest',source:instrument.id,state:'live'})]));
 release();expect(client.feedStatusSnapshot()).toHaveLength(0);const count=worker.messages.length;client.retryRawOpenInterestHistory('chart');expect(worker.messages).toHaveLength(count);client.dispose();expect((client as any).nativeOiStatusMeta.size).toBe(0);expect((client as any).rawOpenInterestListeners.size).toBe(0);
});
