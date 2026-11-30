import {it,expect,vi,afterEach} from 'vitest';
import {FeedClient} from '../src/feed/client';
class WorkerMock {static instance:WorkerMock;onmessage:((event:unknown)=>void)|null=null;messages:any[]=[];constructor(){WorkerMock.instance=this;}postMessage(c:unknown){this.messages.push(c);}terminate(){} }
afterEach(()=>vi.unstubAllGlobals());
it('subscription tokens reject queued old updates after switching away and back',()=>{
  vi.stubGlobal('Worker',WorkerMock);const client=new FeedClient();const callback=vi.fn();const s={venue:'binance',interval:'1m'} as const;
  client.subscribe('panel',s,callback);const first=WorkerMock.instance.messages.at(-1).id;
  client.subscribe('panel',{venue:'hyperliquid',interval:'1m'},callback);client.subscribe('panel',s,callback);const latest=WorkerMock.instance.messages.at(-1).id;
  WorkerMock.instance.onmessage?.({data:{type:'patch',key:'binance:perpetual:BTCUSDT:1m',ids:[first],candles:[]}});expect(callback).not.toHaveBeenCalled();
  WorkerMock.instance.onmessage?.({data:{type:'patch',key:'binance:perpetual:BTCUSDT:1m',ids:[latest],candles:[]}});expect(callback).toHaveBeenCalledOnce();client.dispose();
});

it('routes Order Walls history retry only to the active panel subscription',()=>{
  vi.stubGlobal('Worker',WorkerMock);const client=new FeedClient(),callback=vi.fn(),request={market:'binance-spot'} as any;
  const releaseOld=client.subscribeOrderWalls('panel',request,callback),worker=WorkerMock.instance,oldId=worker.messages.at(-1).id;
  client.retryOrderWallsHistory('panel');
  expect(worker.messages.at(-1)).toEqual({type:'order-wall-retry',id:oldId});
  client.subscribeOrderWalls('panel',request,callback);
  const newId=worker.messages.at(-1).id;
  releaseOld();
  client.retryOrderWallsHistory('panel');
  expect(worker.messages.at(-1)).toEqual({type:'order-wall-retry',id:newId});
  client.dispose();
  const count=worker.messages.length;
  client.retryOrderWallsHistory('panel');
  expect(worker.messages).toHaveLength(count);
});

it('targets Order Book Retry at the current widget token and ignores departed owners',()=>{
 vi.stubGlobal('Worker',WorkerMock);const client=new FeedClient(),worker=WorkerMock.instance;
 const instrument={id:'lighter:perpetual:0:USDC',venue:'lighter',product:'perpetual',native:'0',base:'ETH',quote:'USD',settlement:'USDC',name:'ETH',status:'active',sector:'Other'} as const;
 const settings={instrument,sources:[instrument.id],bucketWidth:'1',referenceSourceId:instrument.id,columnWidth:95,unit:'btc',scale:'per-source',wallMode:'off',wallThreshold:2} as const;
 const release=client.subscribeDepthMatrix('book',{...settings,sources:[instrument.id]},()=>{}),old=worker.messages.at(-1).id;
 client.subscribeDepthMatrix('book',{...settings,sources:[instrument.id]},()=>{});const current=worker.messages.at(-1).id;expect(current).not.toBe(old);release();
 client.retryDepthMatrix('book',{...settings,sources:[instrument.id]},{low:'99',high:'102'});
 expect(worker.messages.at(-1)).toMatchObject({type:'depth-matrix-retry',id:current,settings:{instrument},viewport:{low:'99',high:'102'}});
 client.dispose();const count=worker.messages.length;client.retryDepthMatrix('book');expect(worker.messages).toHaveLength(count);
});
