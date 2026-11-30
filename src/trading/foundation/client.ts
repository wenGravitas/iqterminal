import type {LighterQuoteUpdate} from './lighter-quote-stream';
import type { LighterAccountChoice } from './lighter-discovery.ts';
import type { Environment, BaseAsset, ExecutionAccount, ExecutionQuote, ExecutionSnapshot, InstrumentSpec } from './domain.ts';

export interface AccountRead { snapshot: ExecutionSnapshot; spec: InstrumentSpec; quote: ExecutionQuote }
export class FoundationAccountClient {
  private worker: Worker | null = null;
  private dead=false;
  private sequence = 0;
  private quotes=new Map<number,{environment:Environment;marketId:number;listener:(update:LighterQuoteUpdate)=>void}>();
  watchLighterQuote(environment:Environment,marketId:number,listener:(update:LighterQuoteUpdate)=>void){
    if(this.quotes.size>=32)throw Error('Quote consumer limit reached');
    this.ensureWorker();const id=++this.sequence;this.quotes.set(id,{environment,marketId,listener});
    this.worker!.postMessage({id,type:'watch-quote',environment,marketId});
    return()=>{if(this.quotes.delete(id))this.worker?.postMessage({id,type:'unwatch-quote'});};
  }
  private pending = new Map<number, { resolve(value: any): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout>;releaseAbort?:()=>void }>();
  read(account: ExecutionAccount, base: BaseAsset): Promise<AccountRead> {
    return this.request({type: 'read', account, base});
  }
  discover(owner: string, environment: Environment,signal?:AbortSignal): Promise<LighterAccountChoice[]> {
    return this.request({type: 'discover-lighter', owner, environment},signal);
  }
  private ensureWorker(){
    if(this.dead)throw Error('Account client is disposed');
    if (!this.worker) {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'trading-account-reads' });
      const worker=this.worker;
      this.worker.onmessage = event => {
        if(this.worker!==worker)return;
        const {id,type,value:quote}=event.data;
        if(type==='quote'){const consumer=this.quotes.get(id);if(consumer&&quote.environment===consumer.environment&&quote.marketId===consumer.marketId)consumer.listener(quote);return;}
        const { error, value } = event.data, pending = this.pending.get(id);
        if (!pending) return;
        this.pending.delete(id); clearTimeout(pending.timer);pending.releaseAbort?.();
        if (error) pending.reject(Error(error)); else pending.resolve(value);
      };
      this.worker.onerror = () => { if(this.worker!==worker)return; for(const consumer of this.quotes.values())consumer.listener({environment:consumer.environment,marketId:consumer.marketId,quote:null,error:'Quote worker failed; waiting for account refresh',terminal:true});this.quotes.clear(); for (const p of this.pending.values()) { clearTimeout(p.timer);p.releaseAbort?.(); p.reject(Error('Account worker failed; refresh to reconnect')); } this.pending.clear(); this.worker?.terminate(); this.worker = null; };
    }
  }
  private request<T>(message:object,signal?:AbortSignal):Promise<T>{
    if(this.dead)return Promise.reject(Error('Account client is disposed'));
    if(signal?.aborted)return Promise.reject(Error('Account request cancelled'));
    if(this.pending.size>=32)return Promise.reject(Error('Account request capacity reached'));
    this.ensureWorker();const worker=this.worker!,id=++this.sequence;
    return new Promise((resolve,reject)=>{
      const cancel=(message:string)=>{const pending=this.pending.get(id);if(!pending)return;this.pending.delete(id);clearTimeout(pending.timer);pending.releaseAbort?.();worker.postMessage({id,type:'cancel'});reject(Error(message));};
      const onAbort=()=>cancel('Account request cancelled');
      const timer=setTimeout(()=>cancel('Account read timed out; no fixture fallback'),20000);
      this.pending.set(id,{resolve,reject,timer,releaseAbort:()=>signal?.removeEventListener('abort',onAbort)});
      signal?.addEventListener('abort',onAbort,{once:true});
      try{worker.postMessage({id,...message});}catch(error){cancel('Account worker request failed');}
    });
  }
  dispose() {
    this.dead=true;
    for (const p of this.pending.values()) { clearTimeout(p.timer);p.releaseAbort?.(); p.reject(Error('Account panel disposed')); }
    this.pending.clear();this.quotes.clear(); this.worker?.postMessage({ id: 0, type: 'dispose' }); this.worker?.terminate(); this.worker = null;
  }
}
