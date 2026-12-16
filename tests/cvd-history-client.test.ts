import {it,expect,vi,afterEach} from 'vitest';
import {FeedClient} from '../src/feed/client';
import type {CvdHistoryRead} from '../src/feed/cvd-history-owner';
class WorkerMock {static instance:WorkerMock;onmessage:((event:any)=>void)|null=null;messages:any[]=[];constructor(){WorkerMock.instance=this;}postMessage(command:unknown){this.messages.push(command);}terminate(){} }
const request:CvdHistoryRead={source:'binance:perpetual',kind:'native',from:60000,to:120000};
it('routes native Retry without enabling legacy archive features and fences replacement/unsubscribe tokens',()=>{
 vi.stubEnv('VITE_CVD_TIERED_HISTORY','0');vi.stubGlobal('Worker',WorkerMock);const client=new FeedClient(),worker=WorkerMock.instance;
 const r={sources:[],anchor:'daily' as const,origin:60000,custom:60000,nativeInstruments:[{id:'lighter:perpetual:0:USDC',venue:'lighter' as const,product:'perpetual' as const,native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Crypto' as const}]};
 const old=client.subscribeCvd('panel',r,()=>{}),first=worker.messages.at(-1).id;client.retryCvd('panel');expect(worker.messages.at(-1)).toEqual({type:'cvd-retry',id:first});
 const release=client.subscribeCvd('panel',r,()=>{}),next=worker.messages.at(-1).id;old();client.retryCvd('panel');expect(worker.messages.at(-1)).toEqual({type:'cvd-retry',id:next});release();const count=worker.messages.length;client.retryCvd('panel');expect(worker.messages).toHaveLength(count);
 client.subscribeCvd('legacy',{...r,nativeInstruments:[],sources:['binance:spot']},()=>{});const before=worker.messages.length;client.retryCvd('legacy');expect(worker.messages).toHaveLength(before);client.dispose();
 const fixture=new FeedClient(true),mock=WorkerMock.instance;fixture.subscribeCvd('panel',r,()=>{});const fixtureCount=mock.messages.length;fixture.retryCvd('panel');expect(mock.messages).toHaveLength(fixtureCount);fixture.dispose();
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});
it('routes opt-in chart viewports to the current subscription and keeps fixture mode separate',()=>{
 vi.stubEnv('VITE_DATA_MODE','staging');vi.stubEnv('VITE_CVD_TIERED_HISTORY','1');vi.stubGlobal('Worker',WorkerMock);const client=new FeedClient(),worker=WorkerMock.instance,r={sources:['binance:perpetual'],anchor:'daily',origin:60000,custom:60000} as const;
 client.subscribeCvd('panel',{...r,sources:[...r.sources]},()=>{});const token=worker.messages.at(-1).id;client.setCvdViewport('panel',{from:60000,to:120000,stepMs:60000});expect(worker.messages.at(-1)).toEqual({type:'cvd-viewport',id:token,from:60000,to:120000,stepMs:60000});client.retryCvd('panel');expect(worker.messages.at(-1)).toEqual({type:'cvd-retry',id:token});client.dispose();
 const fixture=new FeedClient(true),mock=WorkerMock.instance;fixture.subscribeCvd('panel',{...r,sources:[...r.sources]},()=>{});const count=mock.messages.length;fixture.setCvdViewport('panel',{from:60000,to:120000,stepMs:60000});expect(mock.messages).toHaveLength(count);fixture.dispose();
});
it('routes finite viewport and staged restore receipts through cancellable worker requests',async()=>{
 vi.stubGlobal('Worker',WorkerMock);const client=new FeedClient(),worker=WorkerMock.instance,s=new AbortController().signal;
 const viewport=client.acquireCvdHistoryWindow({projection:{source:request.source,anchor:0,from:60000,to:120000,stepMs:60000}},s),command=worker.messages.at(-1);expect(command.type).toBe('cvd-history-window');worker.onmessage?.({data:{type:'cvd-history-result',ids:[command.id],window:{state:'loading',nextBefore:60000}}});expect(await viewport).toEqual({state:'loading',nextBefore:60000});
 const restore=client.restoreCvdHistoryPage({source:request.source,day:0,from:0,to:3600000},s),r=worker.messages.at(-1);expect(r.type).toBe('cvd-history-restore');worker.onmessage?.({data:{type:'cvd-history-result',ids:[r.id],restoration:{complete:false,missingRecords:2}}});expect(await restore).toEqual({complete:false,missingRecords:2});client.dispose();
});
it('routes cache-only projections through the same bounded request lifecycle',async()=>{
 vi.stubGlobal('Worker',WorkerMock);const client=new FeedClient(),worker=WorkerMock.instance;
 const r={source:request.source,anchor:0,from:60000,to:120000,stepMs:60000};
 const projection=client.projectCvdHistory(r,new AbortController().signal);const command=worker.messages.at(-1);expect(command).toMatchObject({type:'cvd-history-project',request:r});
 worker.onmessage?.({data:{type:'cvd-history-result',ids:[command.id],projection:{version:1,points:[]}}});expect(await projection).toEqual({version:1,points:[]});
 const failed=client.projectCvdHistory(r,new AbortController().signal);worker.onmessage?.({data:{type:'cvd-history-result',ids:[worker.messages.at(-1).id],reason:'restore'}});await expect(failed).rejects.toMatchObject({reason:'restore'});client.dispose();
});
it('routes a receipt to its caller and ignores late replies after cancellation',async()=>{
 vi.stubGlobal('Worker',WorkerMock);const client=new FeedClient(),worker=WorkerMock.instance,first=new AbortController();
 const a=client.readCvdHistory(request,first.signal).catch(error=>error),old=worker.messages.at(-1).id;
 first.abort();expect(await a).toBeInstanceOf(Error);expect(worker.messages.at(-1)).toEqual({type:'cvd-history-cancel',id:old});
 const b=client.readCvdHistory(request,new AbortController().signal),id=worker.messages.at(-1).id;
 worker.onmessage?.({data:{type:'cvd-history-result',ids:[old],receipt:{version:99}}});worker.onmessage?.({data:{type:'cvd-history-result',ids:[id],receipt:{version:2}}});expect(await b).toEqual({version:2});client.dispose();
});
it('bounds demand and cancels pending worker requests on timeout or disposal',async()=>{
 vi.useFakeTimers();vi.stubGlobal('Worker',WorkerMock);const client=new FeedClient(),worker=WorkerMock.instance;
 const pending=Array.from({length:24},()=>client.readCvdHistory(request,new AbortController().signal).catch(error=>error));
 await expect(client.readCvdHistory(request,new AbortController().signal)).rejects.toThrow('capacity');expect(worker.messages).toHaveLength(24);
 await vi.advanceTimersByTimeAsync(20000);for(const p of pending)expect(await p).toBeInstanceOf(Error);expect(worker.messages.filter(m=>m.type==='cvd-history-cancel')).toHaveLength(24);
 const final=client.readCvdHistory(request,new AbortController().signal).catch(error=>error);client.dispose();expect(await final).toBeInstanceOf(Error);const count=worker.messages.length;await expect(client.readCvdHistory(request,new AbortController().signal)).rejects.toThrow('cancelled');expect(worker.messages).toHaveLength(count);expect(vi.getTimerCount()).toBe(0);
});

it('binds the scoped viewport and retry capability to the current token only',()=>{
 vi.stubEnv('VITE_DATA_MODE','staging');vi.stubEnv('VITE_CVD_TIERED_HISTORY','binance:perpetual');
 vi.stubGlobal('Worker',WorkerMock);
 const client=new FeedClient(),worker=WorkerMock.instance;
 const r={anchor:'daily' as const,origin:60000,custom:60000};
 const viewport={from:60000,to:120000,stepMs:60000};
 const subscribe=(sources:import('../src/feed/cvd').CvdSource[])=>client.subscribeCvd('panel',{...r,sources},()=>{});
 const first=subscribe(['binance:perpetual']);
 expect(client.tieredCvdEnabled('panel')).toBe(true);
 for(const sources of [['binance:spot'],['bybit:perpetual'],['binance:perpetual','binance:spot']] as const){
  subscribe([...sources]);expect(client.tieredCvdEnabled('panel')).toBe(false);
  const count=worker.messages.length;
  client.retryCvd('panel');client.setCvdViewport('panel',viewport);
  expect(worker.messages).toHaveLength(count);
 }
 const release=subscribe(['binance:perpetual']),token=worker.messages.at(-1).id;
 first();client.setCvdViewport('panel',viewport);client.retryCvd('panel');
 expect(worker.messages.slice(-2)).toEqual([{type:'cvd-viewport',id:token,...viewport},{type:'cvd-retry',id:token}]);
 release();expect(client.tieredCvdEnabled('panel')).toBe(false);client.dispose();
});
