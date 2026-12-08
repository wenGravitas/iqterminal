import {describe,expect,it} from 'vitest';
import {HistoryResponseFailure,readBoundedHistoryJson} from '../src/feed/history-json';

describe('bounded historical error responses',()=>{
 it('preserves short, plain upstream reasons with retryability',async()=>{
  const response=new Response(JSON.stringify({error:'Aggregation execution coverage is incomplete'}),{status:503,headers:{'content-type':'application/json'}});
  await expect(readBoundedHistoryJson(response,new AbortController().signal,1024,value=>value)).rejects.toMatchObject({
   reason:'network',retryable:true,upstreamMessage:'Aggregation execution coverage is incomplete',
  } satisfies Partial<HistoryResponseFailure>);
 });

 it('does not expose paths or unbounded error bodies',async()=>{
  const unsafe=new Response(JSON.stringify({error:'Unable to open /srv/private/checkpoint'}),{status:503});
  await expect(readBoundedHistoryJson(unsafe,new AbortController().signal,1024,value=>value)).rejects.toMatchObject({reason:'network',upstreamMessage:undefined});
  const oversized=new Response(JSON.stringify({error:'A'.repeat(5000)}),{status:503});
  await expect(readBoundedHistoryJson(oversized,new AbortController().signal,1024,value=>value)).rejects.toMatchObject({reason:'network',retryable:true,upstreamMessage:undefined});
 });
});
