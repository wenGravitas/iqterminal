import {discoverLighterAccounts} from '../../src/trading/foundation/lighter-discovery.ts';
import {PublicTradingAdapter,ReadBudget,VENUE_ENDPOINTS} from '../../src/trading/foundation/public-adapters.ts';
import {readHistoryJson} from '../../src/feed/history-json.ts';
/** Fixed public venue endpoints only. Never accepts a URL or credential. */
export class LighterOnboardingProvider {
 #abort=new AbortController();#adapters=new Map();#budget=new ReadBudget();#pending=0;
 constructor(fetcher=fetch){this.fetcher=fetcher;}
 #source(s){if(!s||!['mainnet','testnet'].includes(s.environment)||!/^0x[0-9a-f]{40}$/.test(s.owner)||!Number.isSafeInteger(s.accountIndex)||s.accountIndex<0)throw Error('Verified native account required');if(this.#abort.signal.aborted)throw Error('Account discovery is closed');return VENUE_ENDPOINTS.lighter[s.environment];}
 async #bounded(work){if(this.#abort.signal.aborted||this.#pending>=2)throw Error('Account discovery is busy or closed');this.#pending++;try{return await work();}finally{this.#pending--;}}
 discover(owner,environment){return this.#bounded(()=>discoverLighterAccounts(owner,environment,this.#abort.signal,this.fetcher));}
 allKeys(s){return this.#bounded(async()=>{const endpoint=this.#source(s);this.#budget.take();const signal=AbortSignal.any([this.#abort.signal,AbortSignal.timeout(12000)]),response=await this.fetcher(`${endpoint}/api/v1/apikeys?account_index=${s.accountIndex}&api_key_index=255`,{signal,cache:'no-store',redirect:'error'}),status=response.status;const {payload}=await readHistoryJson(response,signal,128*1024,v=>v);return{environment:s.environment,accountIndex:s.accountIndex,queriedIndex:255,status,payload};});}
 markets(s){return this.#bounded(async()=>{this.#source(s);let adapter=this.#adapters.get(s.environment);if(!adapter){adapter=new PublicTradingAdapter({id:`onboarding-${s.environment}`,name:'Public authorization metadata',environment:s.environment,mode:'read-only',identity:{venue:'lighter',owner:s.owner,accountIndex:s.accountIndex,apiKeyIndex:null,authorization:'watch'},policy:{maxRiskCash:'1',maxGrossNotional:'1',maxLeverage:'1'}},this.fetcher,this.#budget);this.#adapters.set(s.environment,adapter);}return adapter.lighterAuthorizationMarkets(this.#abort.signal);});}
 close(){this.#abort.abort();for(const adapter of this.#adapters.values())adapter.dispose();this.#adapters.clear();}
}
