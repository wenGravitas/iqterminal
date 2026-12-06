import {certifiedAggregationFixture} from './certified-aggregation-fixture';
import type {ExecutionAggregationResponse} from '../aggregation/wire';
/** Explicit development protocol fixture. Never selected by a transport error. */
export function executionAggregationFixture(response:unknown,input:RequestInfo|URL):Response {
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
