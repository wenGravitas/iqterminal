import {certifiedAggregationFixture} from './certified-aggregation-fixture';
import type {ExecutionAggregationResponse} from '../aggregation/wire';
/** Explicit development protocol fixture. Never selected by a transport error. */
export function executionAggregationFixture(response:unknown,input:RequestInfo|URL):Response|Promise<Response> {
 if((response as {version?:number}|null)?.version===6)return rangeAggregationFixture(response as import('../aggregation/range-wire').RangeAggregationResponse,input);
 if((response as {version?:number}|null)?.version===5)return certifiedAggregationFixture(response as import('../aggregation/certified-wire').CertifiedAggregationResponse,input);
 const value=structuredClone(response) as ExecutionAggregationResponse,url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,'http://fixture.invalid');
 if(url.searchParams.get('detail')==='session-vwap'){value.detail='session-vwap';value.candles=value.candles.map(({cells,tradeSizes,...bar})=>bar);}
 else if(url.searchParams.get('detail')==='trade-size'){delete value.sessionVwap;value.detail='trade-size';value.candles=value.candles.map(({cells,utcDays,sessionVwap,...bar})=>bar);}
 else if(url.searchParams.get('detail')==='candles'){delete value.sessionVwap;value.detail='candles';value.candles=value.candles.map(({cells,utcDays,tradeSizes,sessionVwap,...bar})=>bar);}
 else{delete value.sessionVwap;value.candles=value.candles.map(({tradeSizes,sessionVwap,...bar})=>bar);}
 value.coverage.from=Number(url.searchParams.get('from'));value.coverage.to=Number(url.searchParams.get('to'));
 const after=url.searchParams.get('afterCursor'),ordinal=Number(url.searchParams.get('afterOrdinal'));
 value.mode=after!==null&&url.searchParams.get('afterEpoch')===value.epoch&&Number(url.searchParams.get('afterAnchor'))===value.anchorFrom&&Number(after)<=value.progress.cursor&&ordinal>=value.coverage.firstRetainedOrdinal-1?'patch':'snapshot';
 value.candles=value.candles.filter(bar=>bar.openTimeMs<value.coverage.to&&bar.closeTimeMs>=value.coverage.from&&(value.mode==='snapshot'||!bar.closed||Number(bar.lastExecution.slice(bar.lastExecution.lastIndexOf(':')+1))>Number(after)));
 const before=url.searchParams.get('beforeOrdinal');if(before!==null){value.mode='snapshot';value.candles=value.candles.filter(bar=>bar.ordinal<Number(before));}
 const beforeExecution=url.searchParams.get('beforeFirstExecution');if(beforeExecution!==null){if(url.searchParams.get('historyDomain')!==value.identity)throw Error('Fixture history domain changed');value.mode='snapshot';const boundary=Number(beforeExecution.slice(beforeExecution.lastIndexOf(':')+1));value.candles=value.candles.filter(bar=>Number(bar.firstExecution.slice(bar.firstExecution.lastIndexOf(':')+1))<boundary);}
 value.candles=value.candles.slice(-500);
 value.coverage.complete=false;
 return new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
}

/** A single explicitly supplied scoped frame. Unknown origins are unavailable,
 * never populated using another origin's financial observations. */
export type RangeAggregationFixture=import('../aggregation/range-wire').RangeAggregationResponse&{historyFrames?:import('../aggregation/range-wire').RangeAggregationResponse[]};
async function rangeAggregationFixture(supplied:RangeAggregationFixture,input:RequestInfo|URL):Promise<Response> {
 const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,'http://fixture.invalid'),p=url.searchParams;
 if(p.get('wireVersion')!=='6')return Response.json({error:'Range fixture requires version 6'},{status:422});
 const selected=p.get('originId'),available=[supplied,...(supplied.historyFrames??[]).slice(0,4)];
 const response=selected===null?supplied:available.find(value=>value.scope?.kind==='origin'?value.scope.originId===selected:selected==='canonical'&&value.scope?.kind==='canonical');
 if(!response)return Response.json({error:'Requested fixture origin unavailable'},{status:404});
 const scope=response.scope;
 if(selected!==null&&(scope?.kind==='origin'?selected!==scope.originId:selected!=='canonical'))return Response.json({error:'Requested fixture origin unavailable'},{status:404});
 if('kind' in response.frame)return Response.json({version:6,catalogue:response.catalogue,scope:response.scope,frame:response.frame});
 const inner=new URL(url);inner.searchParams.set('wireVersion','5');
 const sameScope=scope?.kind==='origin'?p.get('afterIncarnation')===scope.incarnation&&p.get('afterOrigin')===scope.originId:p.get('afterScope')==='canonical';
 if(!sameScope)for(const key of [...inner.searchParams.keys()])if(key.startsWith('after'))inner.searchParams.delete(key);
 const projected=certifiedAggregationFixture(response.frame,inner);
 if(!projected.ok)return projected;
 const frame=await projected.json();if(p.has('beforeFirstExecution'))frame.candles=frame.candles.filter((bar:{closed:boolean})=>bar.closed);
 return Response.json({version:6,catalogue:structuredClone(response.catalogue),scope:structuredClone(response.scope),frame});
}
