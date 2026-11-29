import {LighterQuoteStream} from './lighter-quote-stream';
import type { BaseAsset, ExecutionAccount, Environment } from './domain.ts';
import { PublicTradingAdapter } from './public-adapters.ts';

import { discoverLighterAccounts } from './lighter-discovery.ts';

const streams=new Map<Environment,LighterQuoteStream>();
const quotes=new Map<number,()=>void>();
const jobs = new Map<number, AbortController>();
const adapters = new Map<string, { signature: string; adapter: PublicTradingAdapter }>();
const worker = self as unknown as DedicatedWorkerGlobalScope;
worker.onmessage = async (event: MessageEvent<{ id: number; type: 'read' | 'dispose' | 'cancel' | 'discover-lighter' | 'watch-quote' | 'unwatch-quote'; marketId?:number; account?: ExecutionAccount; base?: BaseAsset; owner?: string; environment?: Environment }>) => {
  const request = event.data;
  if(request.type==='unwatch-quote'){quotes.get(request.id)?.();quotes.delete(request.id);return;}
  if(request.type==='watch-quote'){
    try{
      if(quotes.size>=32||quotes.has(request.id))throw Error('Quote consumer limit reached');
      if(!['mainnet','testnet'].includes(request.environment??'')||request.marketId===undefined)throw Error('Quote environment and native market required');
      const environment=request.environment!;let stream=streams.get(environment);
      if(!stream){stream=new LighterQuoteStream(environment);streams.set(environment,stream);}
      quotes.set(request.id,stream.subscribe(request.marketId,value=>worker.postMessage({type:'quote',id:request.id,value})));
    }catch(error){worker.postMessage({type:'quote',id:request.id,value:{environment:request.environment,marketId:request.marketId,quote:null,error:error instanceof Error?error.message:'Quote subscription unavailable'}});}
    return;
  }
  if (request.type === 'cancel') { jobs.get(request.id)?.abort(); return; }
  if (request.type === 'dispose') { for(const release of quotes.values())release();quotes.clear();for(const stream of streams.values())stream.dispose();streams.clear(); for (const job of jobs.values()) job.abort(); jobs.clear(); for (const a of adapters.values()) a.adapter.dispose(); adapters.clear(); worker.close(); return; }
  if (jobs.size >= 32 || jobs.has(request.id)) { worker.postMessage({id: request.id, error: 'Account request limit reached'}); return; }
  const job = new AbortController(); jobs.set(request.id, job);
  try {
    if (request.type === 'discover-lighter') {
      if (!request.owner || !request.environment) throw Error('Wallet and environment required');
      const value = await discoverLighterAccounts(request.owner, request.environment, job.signal);
      if (!job.signal.aborted) worker.postMessage({id: request.id, value});
      return;
    }
    if (!request.account || !request.base) throw Error('Missing execution account or instrument');
    const signature = JSON.stringify(request.account);
    let entry = adapters.get(request.account.id);
    if (entry?.signature !== signature) { entry?.adapter.dispose(); adapters.delete(request.account.id); entry = undefined; }
    if (!entry) {
      if (adapters.size >= 32) throw Error('Account connection limit reached');
      entry = { signature, adapter: new PublicTradingAdapter(request.account) }; adapters.set(request.account.id, entry);
    }
    const [snapshot, market] = await Promise.all([entry.adapter.readAccount(job.signal), entry.adapter.readMarket(request.base, job.signal)]);
    if (!job.signal.aborted) worker.postMessage({ id: request.id, value: { snapshot, ...market } });
  } catch (error) { if (!job.signal.aborted) worker.postMessage({ id: request.id, error: error instanceof Error ? error.message : 'Account read failed' }); } finally { jobs.delete(request.id); }
};
