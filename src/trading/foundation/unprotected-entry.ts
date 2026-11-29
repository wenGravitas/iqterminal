import Decimal from 'decimal.js';
import type {UnprotectedEntryAuthorization} from './domain';
/** Whitelisted durable public terms. No synthetic stop, cash risk or arbitrary payload. */
export function retainedUnprotectedEntry(value:unknown):UnprotectedEntryAuthorization{
 const p=value as UnprotectedEntryAuthorization;
 const keys=new Set(['authorizationKind','id','version','base','side','entry','size','targets','slippageBps','maxDriftBps','maxDelayMs','createdAt','acknowledgedUnknownLoss']);
 const decimal=(v:unknown,zero=false)=>typeof v==='string'&&v.length<=64&&/^(?:\d+\.?\d*|\.\d+)$/.test(v)&&new Decimal(v).isFinite()&&(zero?new Decimal(v).gte(0):new Decimal(v).gt(0));
 if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(key=>!keys.has(key))||p.authorizationKind!=='unprotected-exclusive'||p.acknowledgedUnknownLoss!==true
  ||typeof p.id!=='string'||!/^[-\w:]{1,100}$/.test(p.id)||!Number.isSafeInteger(p.version)||p.version<0||!['BTC','ETH'].includes(p.base)||!['buy','sell'].includes(p.side)
  ||!decimal(p.entry)||!decimal(p.size)||!decimal(p.slippageBps,true)||new Decimal(p.slippageBps).gt(1000)||!decimal(p.maxDriftBps,true)||new Decimal(p.maxDriftBps).gt(1000)
  ||!Number.isSafeInteger(p.maxDelayMs)||p.maxDelayMs<1||p.maxDelayMs>60000||!Number.isFinite(p.createdAt)||p.createdAt<0
  ||!Array.isArray(p.targets)||p.targets.length>1||p.targets.some(t=>!t||Object.keys(t).some(k=>!['price','percent'].includes(k))||!decimal(t.price)||t.percent!=='100'||(p.side==='buy'?new Decimal(t.price).lte(p.entry):new Decimal(t.price).gte(p.entry))))throw Error('Invalid exclusive unprotected entry authorization');
 return {authorizationKind:'unprotected-exclusive',acknowledgedUnknownLoss:true,id:p.id,version:p.version,base:p.base,side:p.side,entry:p.entry,size:p.size,targets:p.targets.map(t=>({price:t.price,percent:t.percent})),slippageBps:p.slippageBps,maxDriftBps:p.maxDriftBps,maxDelayMs:p.maxDelayMs,createdAt:p.createdAt};
}
