import {aggregationKey} from './spec';
import {EXECUTION_AGGREGATION_LIMITS} from './wire';
import {decodeCertifiedResult,type CertifiedAggregationExpected} from './certified-wire-validation';
import {CANONICAL_HISTORY_ORIGIN} from './range-wire';
import type {AggregationRangeCatalogue,AggregationRangeScope,RangeAggregationAfter,RangeAggregationResponse} from './range-wire';
export type RangeAggregationExpected=Omit<CertifiedAggregationExpected,'after'>&{after?:RangeAggregationAfter;originId?:string};
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function shape(v:any,fields:string){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!==fields)throw Error('Invalid range transport fields');}
function integer(v:any){if(!Number.isSafeInteger(v)||v<0)throw Error('Invalid range integer');return Number(v);}
export function validateAggregationRangeScope(value:unknown):AggregationRangeScope {
 const v=value as AggregationRangeScope;if(v?.kind==='canonical'){shape(v,'kind');return v;}
 shape(v,'incarnation,kind,originId,revision');if(v.kind!=='origin'||!hash(v.incarnation)||!hash(v.originId))throw Error('Invalid range scope');integer(v.revision);return v;
}
function catalogue(value:unknown,source:string,epoch:string,anchor:number,key:string):AggregationRangeCatalogue {
 const c=value as AggregationRangeCatalogue;shape(c,'activeOrigin,gaps,historyBefore,incarnation,joins,origins,revision,suspendedFormingIds');integer(c.revision);
 if(!hash(c.incarnation)||!['pending','unavailable'].includes(c.historyBefore)||!Array.isArray(c.origins)||!c.origins.length||c.origins.length>4||!Array.isArray(c.gaps)||!Array.isArray(c.joins)||c.gaps.length+c.joins.length!==c.origins.length-1||!Array.isArray(c.suspendedFormingIds)||c.suspendedFormingIds.length>4)throw Error('Invalid range catalogue capacity');
 const sequence=(v:any)=>{const prefix=source+':agg:';if(typeof v!=='string'||!v.startsWith(prefix)||! /^[1-9]\d{0,15}$/.test(v.slice(prefix.length)))throw Error('Invalid range execution');const n=integer(Number(v.slice(prefix.length)));if(!n)throw Error('Invalid range execution');return n;};
 const ids=new Set<string>();let previous=0;
 for(const o of c.origins){shape(o,'firstExecution,id,retainedFirstExecution,throughExecution');const first=sequence(o.firstExecution),retained=sequence(o.retainedFirstExecution),through=sequence(o.throughExecution);if(!hash(o.id)||ids.has(o.id)||first<=previous||retained<first||through<retained)throw Error('Invalid range origin ordering');ids.add(o.id);previous=first;}
 if(c.activeOrigin!==c.origins.at(-1)!.id)throw Error('Invalid active range');
 const edges=new Set<string>(),positions=new Map(c.origins.map((o,i)=>[o.id,i]));
 function edge(left:string,right:string){const index=positions.get(left);if(index===undefined||positions.get(right)!==index+1||edges.has(left))throw Error('Invalid range edge');edges.add(left);}
 for(const g of c.gaps){shape(g,'left,right,state');edge(g.left,g.right);if(!['pending','unavailable'].includes(g.state))throw Error('Invalid range gap');}
 for(const j of c.joins){shape(j,'left,ordinalOffset,right');edge(j.left,j.right);integer(j.ordinalOffset);}
 const suspended=new Set<string>();for(const id of c.suspendedFormingIds){if(typeof id!=='string'||id.length>8192||suspended.has(id))throw Error('Invalid suspended range candle');let outer:any,raw:any;try{outer=JSON.parse(id);raw=JSON.parse(outer[2]);}catch{throw Error('Invalid suspended range candle');}if(!Array.isArray(outer)||outer.length!==3||outer[0]!==epoch||outer[1]!==anchor||!Array.isArray(raw)||raw.length!==3||raw[0]!==source||raw[1]!==key||sequence(raw[2])>=sequence(c.origins.at(-1)!.firstExecution))throw Error('Invalid suspended range candle');suspended.add(id);}
 return c;
}
export function decodeRangeAggregation(value:unknown,expected:RangeAggregationExpected):RangeAggregationResponse {
 if(JSON.stringify(value)?.length>EXECUTION_AGGREGATION_LIMITS.responseBytes)throw Error('Range response capacity');
 const v=value as RangeAggregationResponse;shape(v,'catalogue,frame,scope,version');if(v.version!==6)throw Error('Invalid range version');
 const scope=v.scope===null?null:validateAggregationRangeScope(v.scope),after=expected.after;
 const sameScope=scope&&after&&(scope.kind==='canonical'?after.scope.kind==='canonical':after.scope.kind==='origin'&&scope.incarnation===after.scope.incarnation&&scope.originId===after.scope.originId);
 if(scope?.kind==='origin'&&after?.scope.kind==='origin'&&scope.incarnation===after.scope.incarnation&&scope.revision<after.scope.revision)throw Error('Range revision regressed');
 const frame=decodeCertifiedResult(v.frame,{...expected,after:sameScope?after:undefined});
 if('kind' in frame){if(scope!==null||v.catalogue!==null)throw Error('Pending range cannot acknowledge a scope');return {...v,frame};}
 if(!scope)throw Error('Financial range requires scope');
 if(scope.kind==='canonical'){
  const history=expected.originId===CANONICAL_HISTORY_ORIGIN&&expected.beforeFirstExecution!==undefined&&after===undefined;
  if(frame.origin.kind!=='canonical'||expected.originId!==undefined&&!history||v.catalogue!==null&&!history||history&&frame.mode!=='snapshot')throw Error('Invalid canonical range fallback');
  const c=v.catalogue===null?null:catalogue(v.catalogue,frame.source,frame.epoch,frame.anchorFrom,aggregationKey(frame.aggregation));
  return {...v,catalogue:c,scope,frame};
 }
 const c=catalogue(v.catalogue,frame.source,frame.epoch,frame.anchorFrom,aggregationKey(frame.aggregation)),origin=c.origins.find(o=>o.id===scope.originId);
 if(scope.incarnation!==c.incarnation||scope.revision!==c.revision||!origin||expected.originId!==undefined&&expected.originId!==origin.id||frame.origin.kind==='canonical'||frame.origin.firstExecution!==origin.firstExecution||frame.progress.cursor!==Number(origin.throughExecution.slice(origin.throughExecution.lastIndexOf(':')+1)))throw Error('Range financial scope binding mismatch');
 return {...v,catalogue:c,scope,frame};
}
