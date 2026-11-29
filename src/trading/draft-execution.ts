import {projectDraft,type OrderDraft,type DraftData} from './order-draft';
import {previewAllocation,allocateUnprotectedEntry,protectedIocPrice,slippageLimitPrice} from './foundation/risk';
import {accountScope,credentialScope,type TradePlan} from './foundation/domain';
export interface TestnetEntryCommand {
 operation:'place';confirmation:'TESTNET';accountId:string;scope:string;credentialScope:string;idempotencyKey:string;nativeMarketId:number;productKind:'perp';
 kind:'ioc'|'limit'|'post-only';size:string;plan:TradePlan;protection:{stop:{triggerPrice:string;price:string};target?:{triggerPrice:string;price:string}};
}
export interface DraftExecutionReview {generation:number;revision:number;command:TestnetEntryCommand;notional:string;margin:string;estimatedRisk:string}
/** Resolve the shared draft once for review. No caller may reprice this command at submission. */
export function prepareDraftExecution(draft:OrderDraft,data:DraftData|null,id:string,now=Date.now()):DraftExecutionReview{
 if(!draft.account||draft.account.environment!=='testnet'||draft.account.identity.venue!=='lighter'||!data||data.snapshot.permission!=='testnet-authorized')throw Error('Connect an authenticated Lighter testnet account');
 if(draft.kind==='market'&&draft.postOnly)throw Error('Post-only requires a limit order');
 if(draft.entryMode!=='draft')throw Error('Choose New entry to prepare another order');
 if(!draft.stop.enabled)throw Error('This testnet entry policy requires a native stop; unprotected entry policy is not qualified');
 if(!/^ticket-[\w-]{1,90}$/.test(id))throw Error('Invalid ticket attempt identity');
 const indicative=projectDraft(draft,data,now);if(indicative.errors.length)throw Error(indicative.errors.join('; '));
 const kind=draft.kind==='market'?'ioc':draft.postOnly?'post-only':'limit';
 const entry=kind==='ioc'?protectedIocPrice(draft.side,draft.slippageBps,data.spec,data.quote,now):indicative.entry!;
 const preview=projectDraft({...draft,kind:'limit',price:entry},data,now);
 if(preview.errors.length||!preview.size||!preview.stop)throw Error(preview.errors.join('; ')||'Entry and stop are required');
 const riskBased=draft.sizing==='fixed-cash'||draft.sizing==='equity-percent';
 const plan:TradePlan={id,version:draft.revision,base:draft.base,side:draft.side,entry,stop:preview.stop,
  risk:riskBased?{mode:draft.sizing as 'fixed-cash'|'equity-percent',value:draft.size}:{mode:'fixed-cash',value:draft.account.policy.maxRiskCash},
  stopMode:'absolute',targets:preview.target?[{price:preview.target,percent:'100'}]:[],stopPercent:'100',slippageBps:draft.slippageBps,maxDriftBps:'1000',createdAt:now,maxDelayMs:30_000};
 const allocation=previewAllocation(draft.account,data.snapshot,data.spec,data.quote,plan,[],now,preview.size);
 if(allocation.status!=='ready')throw Error(allocation.reasons.join('; '));
 const exitSide=draft.side==='buy'?'sell':'buy';
 const protection:TestnetEntryCommand['protection']={stop:{triggerPrice:preview.stop,price:slippageLimitPrice(exitSide,preview.stop,draft.slippageBps,data.spec)}};
 if(preview.target)protection.target={triggerPrice:preview.target,price:slippageLimitPrice(exitSide,preview.target,draft.slippageBps,data.spec)};
 return {generation:draft.generation,revision:draft.revision,command:{operation:'place',confirmation:'TESTNET',accountId:draft.account.id,scope:accountScope(draft.account),credentialScope:credentialScope(draft.account),idempotencyKey:id,nativeMarketId:data.spec.marketId,productKind:'perp',kind,size:allocation.size,plan,protection},notional:allocation.notional,margin:allocation.margin,estimatedRisk:allocation.executableRisk};
}

export interface UnprotectedTestnetEntryCommand extends Omit<TestnetEntryCommand,'plan'|'protection'>{
 entryAuthorization:import('./foundation/domain').UnprotectedEntryAuthorization;
 protection?:{target:{triggerPrice:string;price:string}};
}
export interface UnprotectedDraftExecutionReview {generation:number;revision:number;command:UnprotectedTestnetEntryCommand;notional:string;margin:string;estimatedRisk:null}
/** Separate review branch; selecting this never manufactures a stop-based plan. */
export function prepareUnprotectedDraftExecution(draft:OrderDraft,data:DraftData|null,id:string,allow:boolean,now=Date.now()):UnprotectedDraftExecutionReview{
 if(!draft.account||!data||draft.stop.enabled||draft.entryMode!=='draft')throw Error('Unprotected review requires a selected entry draft without SL');
 if(draft.sizing!=='base'&&draft.sizing!=='notional')throw Error('Risk sizing requires a stop');
 if(!/^ticket-[\w-]{1,90}$/.test(id)||draft.kind==='market'&&draft.postOnly)throw Error('Invalid reviewed entry identity or kind');
 const indicative=projectDraft(draft,data,now);if(indicative.errors.length)throw Error(indicative.errors.join('; '));
 const kind=draft.kind==='market'?'ioc':draft.postOnly?'post-only':'limit';
 const entry=kind==='ioc'?protectedIocPrice(draft.side,draft.slippageBps,data.spec,data.quote,now):indicative.entry!;
 const preview=projectDraft({...draft,kind:'limit',price:entry},data,now);
 if(preview.errors.length||!preview.size)throw Error(preview.errors.join('; ')||'Enter an order size');
 const authorization:import('./foundation/domain').UnprotectedEntryAuthorization={authorizationKind:'unprotected-exclusive',acknowledgedUnknownLoss:true,id,version:draft.revision,base:draft.base,side:draft.side,entry,size:preview.size,targets:preview.target?[{price:preview.target,percent:'100'}]:[],slippageBps:draft.slippageBps,maxDriftBps:'1000',createdAt:now,maxDelayMs:30000};
 const allocation=allocateUnprotectedEntry(draft.account,data.snapshot,data.spec,data.quote,authorization,[],allow,now);
 const protection=preview.target?{target:{triggerPrice:preview.target,price:slippageLimitPrice(draft.side==='buy'?'sell':'buy',preview.target,draft.slippageBps,data.spec)}}:undefined;
 return {generation:draft.generation,revision:draft.revision,notional:allocation.notional,margin:allocation.margin,estimatedRisk:null,command:{operation:'place',confirmation:'TESTNET',accountId:draft.account.id,scope:accountScope(draft.account),credentialScope:credentialScope(draft.account),idempotencyKey:id,nativeMarketId:data.spec.marketId,productKind:'perp',kind,size:allocation.size,entryAuthorization:authorization,protection}};
}
