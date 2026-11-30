import {it,expect,vi,afterEach} from 'vitest';
import {FeedClient} from '../src/feed/client';
import {tickerConfig} from '../src/ticker/model';
class WorkerMock {static instance:WorkerMock;onmessage:any;messages:any[]=[];constructor(){WorkerMock.instance=this;}postMessage(command:unknown){this.messages.push(command);}terminate(){} }
afterEach(()=>vi.unstubAllGlobals());
it('targets Retry at the current ticker token after reopen and ignores an old release',()=>{
 vi.stubGlobal('Worker',WorkerMock);const client=new FeedClient(),worker=WorkerMock.instance,config=tickerConfig({});const release=client.subscribeTicker('panel',config,()=>{}),first=worker.messages.at(-1).id;const stop=client.subscribeTicker('panel',config,()=>{}),second=worker.messages.at(-1).id;expect(second).not.toBe(first);release();client.retryTicker('panel');expect(worker.messages.at(-1)).toEqual({type:'ticker-retry',id:second});stop();const count=worker.messages.length;client.retryTicker('panel');expect(worker.messages).toHaveLength(count);client.dispose();
});

it('monitors a native ticker as Lighter rather than the legacy Bybit default',()=>{
 vi.stubGlobal('Worker',WorkerMock);const client=new FeedClient();const config=tickerConfig({instrument:{id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Other'}});client.subscribeTicker('panel',config,()=>{});expect(client.feedStatusSnapshot()[0].source).toContain('Lighter');expect(client.feedStatusSnapshot()[0].source).not.toContain('Bybit');client.dispose();
});
