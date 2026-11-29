import Decimal from 'decimal.js';
import type {TradePlan} from './domain';

/** Retain only the reviewed public risk terms, never arbitrary command fields. */
export function retainedEntryPlan(value:unknown):TradePlan {
 const p=value as TradePlan;
 const decimal=(v:unknown,zero=false)=>typeof v==='string'&&v.length<=64&&/^(?:\d+\.?\d*|\.\d+)$/.test(v)&&new Decimal(v).isFinite()&&(zero?new Decimal(v).gte(0):new Decimal(v).gt(0));
 if(!p||typeof p!=='object'||typeof p.id!=='string'||!/^[-\w:]{1,100}$/.test(p.id)||!Number.isSafeInteger(p.version)||p.version<0||!['BTC','ETH'].includes(p.base)||!['buy','sell'].includes(p.side)
  ||!decimal(p.entry)||!decimal(p.stop)||!p.risk||!['fixed-cash','equity-percent'].includes(p.risk.mode)||!decimal(p.risk.value)||!['absolute','relative-distance'].includes(p.stopMode)
  ||!decimal(p.stopPercent,true)||new Decimal(p.stopPercent).gt(100)||!decimal(p.slippageBps,true)||new Decimal(p.slippageBps).gt(1000)||!decimal(p.maxDriftBps,true)||new Decimal(p.maxDriftBps).gt(1000)
  ||!Array.isArray(p.targets)||p.targets.length>8||p.targets.some(t=>!t||!decimal(t.price)||!decimal(t.percent))||!Number.isFinite(p.createdAt)||p.createdAt<0||!Number.isSafeInteger(p.maxDelayMs)||p.maxDelayMs<1||p.maxDelayMs>60000)throw Error('Invalid original entry risk plan');
 if((p.side==='buy'?new Decimal(p.stop).gte(p.entry):new Decimal(p.stop).lte(p.entry))||p.targets.some(t=>p.side==='buy'?new Decimal(t.price).lte(p.entry):new Decimal(t.price).gte(p.entry))||Decimal.sum(0,...p.targets.map(t=>t.percent)).gt(100))throw Error('Invalid original entry protection terms');
 return {id:p.id,version:p.version,base:p.base,side:p.side,entry:p.entry,stop:p.stop,risk:{mode:p.risk.mode,value:p.risk.value},stopMode:p.stopMode,targets:p.targets.map(t=>({price:t.price,percent:t.percent})),stopPercent:p.stopPercent,slippageBps:p.slippageBps,maxDriftBps:p.maxDriftBps,createdAt:p.createdAt,maxDelayMs:p.maxDelayMs};
}
/** Entry edits may change entry price/size and review time, not the claimed protection or authority. */
export function assertOriginalEntryPlan(original:unknown,proposed:unknown){
 const a=retainedEntryPlan(original),b=retainedEntryPlan(proposed);
 const terms=(p:TradePlan)=>[p.id,p.base,p.side,p.stop,p.risk,p.stopMode,p.targets,p.stopPercent,p.slippageBps,p.maxDriftBps];
 if(JSON.stringify(terms(a))!==JSON.stringify(terms(b)))throw Error('Entry edit must preserve the original risk plan and protection');
 return a;
}
