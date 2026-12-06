import type {CertifiedAggregationResponse} from '../aggregation/certified-wire';
/** Explicit development input only; never a data-provider fallback. */
export function certifiedAggregationFixture(response:CertifiedAggregationResponse,input:RequestInfo|URL):Response {
 const value=structuredClone(response),url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,'http://fixture.invalid'),p=url.searchParams;
 if(p.get('wireVersion')!=='5'||p.get('detail')==='session-vwap')return Response.json({error:'Certified fixture does not supply this protocol/detail'},{status:422});
 const detail=p.get('detail');if(detail==='candles'){value.detail='candles';value.candles=value.candles.map(({cells,utcDays,tradeSizes,...bar})=>bar);}else if(detail==='trade-size'){value.detail='trade-size';value.candles=value.candles.map(({cells,utcDays,...bar})=>bar);}else if(detail==='footprint'){value.detail='footprint';value.candles=value.candles.map(({tradeSizes,...bar})=>bar);}
 value.coverage.from=Number(p.get('from'));value.coverage.to=Number(p.get('to'));
 const after=p.get('afterCursor'),before=p.get('beforeFirstExecution');value.mode=after!==null&&p.get('afterEpoch')===value.epoch&&Number(p.get('afterAnchor'))===value.anchorFrom&&Number(after)<=value.progress.cursor?'patch':'snapshot';
 const sequence=(id:string)=>Number(id.slice(id.lastIndexOf(':')+1)),metadataChanged=p.get('afterPrefixRevision')!==value.prefixRevision;
 value.candles=value.candles.filter(bar=>bar.openTimeMs<value.coverage.to&&bar.closeTimeMs>=value.coverage.from&&(value.mode==='snapshot'||metadataChanged||sequence(bar.lastExecution)>Number(after)));
 if(before!==null){if(p.get('historyDomain')!==value.identity)return Response.json({error:'Fixture history domain changed'},{status:409});value.mode='snapshot';value.candles=value.candles.filter(bar=>sequence(bar.firstExecution)<sequence(before));}
 value.candles=value.candles.slice(-500);return Response.json(value);
}
