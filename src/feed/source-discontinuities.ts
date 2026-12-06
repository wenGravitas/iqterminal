/** Small native-source diagnostics qualify correction freshness without turning
 * an unknown ID interval into fabricated candle-time coverage. */
export function unresolvedSourceDiscontinuities(value:unknown,source:string):boolean {
 if(value===undefined)return false;if(!Array.isArray(value)||value.length>4)throw Error('Invalid source discontinuity count');
 for(const item of value){
  const r=item?.replacement,p=item?.previousWindow,s=item?.skippedIds;
  if(!item||item.version!==1||! /^[a-f0-9]{64}$/.test(item.id)||item.source!==source||item.unresolved!==true||item.independentlyImported!==false||!Number.isSafeInteger(item.observedAtMs)||item.observedAtMs<1||!r||!p||!s)throw Error('Invalid source discontinuity');
  for(const n of [r.from,r.to,r.cursor,r.watermark,p.from,p.to,s.after,s.through])if(!Number.isSafeInteger(n)||n<0)throw Error('Invalid source discontinuity bounds');
  if(r.from<1||r.to<=r.from||p.from<1||p.to<=p.from||r.cursor>=r.watermark||s.after>=s.through||s.through!==r.cursor)throw Error('Invalid source discontinuity window');
 }
 return value.length>0;
}
