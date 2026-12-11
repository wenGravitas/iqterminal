import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
export const CACHE_CLASSES=['resident-warm','reopened-client','empty-client-prepared-server','absent-derivative','expired-source','corrected-generation'];
/** Pure gate over read-only inventory. Never fetches a chart, capabilities or payload. */
export function preflight(manifest,snapshot){
 const errors=[],inventory=snapshot?.inventory,pins=manifest?.pins,target=manifest?.target;
 if(manifest?.version!==1||!pins||!target||!CACHE_CLASSES.includes(manifest.cacheClass))return {eligible:false,classification:'unqualified',errors:['Invalid pinned benchmark manifest']};
 for(const field of ['frontend','backend','aggregationContract','traceContract','sourceEpoch'])if(typeof pins[field]!=='string'||!(/^[a-f0-9]{40}$|^[a-f0-9]{64}$/).test(pins[field]))errors.push(`Missing exact pin: ${field}`);
 if(!Number.isSafeInteger(pins.sourceCut)||!Number.isSafeInteger(target.from)||!Number.isSafeInteger(target.to)||target.from>=target.to)errors.push('Invalid source cut/range');
 if(inventory?.version!==1||inventory.release!==pins.backend)errors.push('Backend release mismatch or missing nonmaterializing inventory');
 if(inventory?.sourceEpoch!==pins.sourceEpoch)return {eligible:false,classification:'corrected-generation',errors:[...errors,'Source epoch changed']};
 const source=inventory.liveSource,product=inventory.products?.find(p=>p.productId===target.productId);
 const retainedFrom=source?Math.max(source.retentionStart??0,source.coverageStart??0):null;
 const expired=retainedFrom!==null&&target.from<retainedFrom;
 let classification=product?manifest.cacheClass==='absent-derivative'?'empty-client-prepared-server':manifest.cacheClass:'absent-derivative';
 if(expired&&!product)classification='expired-source';
 if(!source)errors.push('Live retention checkpoint unavailable');
 if(source?.last?.id<pins.sourceCut||source?.last?.timeMs<target.to)errors.push('Source cut not yet retained');
 if(source?.gaps?.some(g=>g.from<target.to&&g.to>target.from))errors.push('Source gap intersects target');
 if(manifest.cacheClass==='absent-derivative'){
  if(!Number.isInteger(inventory.limits?.jobs)||inventory.products.length>=inventory.limits.jobs)errors.push('No free derivative slot; cold creation would evict an existing product');
  const key=target.identityKey;try{const fields=JSON.parse(key),expectedSpec=target.spec?.kind==='trend-reversal'?`agg:1:trev:${target.spec.distanceUnit}:${target.spec.continuation}:${target.spec.reversal}`:null;if(!expectedSpec||fields.length!==8||fields[0]!==4||fields[1]!==pins.sourceEpoch||fields[2]!==manifest.market||fields[3]!==expectedSpec||fields[4]!==target.geometry?.rowPrice||fields[5]!==null||fields[6]!=='tick'||fields[7]!==target.geometry?.tickSize||createHash('sha256').update(key).digest('hex')!==target.productId)throw Error();}catch{errors.push('Cold identity does not match the incumbent candle-only TRev key recipe');}
  if(product)errors.push('Disposable cold product already exists; choose another approved identity, never evict');
  if(!manifest.disposable||!manifest.limits?.maxNewProducts||manifest.limits.maxNewProducts!==1)errors.push('Cold product requires one explicitly disposable identity');
  if(expired)errors.push('Source prefix expired; no cold materialization');
 }else if(!product)errors.push('Exact prepared product absent');
 if(product){
  if(JSON.stringify(product.spec)!==JSON.stringify(target.spec)||product.geometry.tickSize!==target.geometry?.tickSize||product.geometry.rowPrice!==target.geometry?.rowPrice)errors.push('Product spec/geometry mismatch');
  if(product.requested.from>target.from||product.requested.to<target.to)errors.push('Range exceeds product descriptor');
  if(!product.canonical?.complete&&!product.rangeCatalogue?.origins?.length)errors.push('Product has no prepared serving range');
  if(product.descriptorPresence!=='present-metadata'||product.rangeCatalogue&&product.rangeCataloguePresence!=='present-metadata'||product.objects.some(o=>o.presence!=='present-size-matched'))errors.push('Exact derivative object missing, mismatched or unobserved');
  if(product.sourceCut<pins.sourceCut)errors.push('Prepared product has not reached pinned cut');
 }
 if(['expired-source','corrected-generation'].includes(manifest.cacheClass))errors.push('This cache class is observational, not eligible for a chart baseline');
 if(classification!==manifest.cacheClass)errors.push(`Requested cache class differs: ${classification}`);
 if(!manifest.platform?.browser||!manifest.platform?.display||!manifest.route||!manifest.images?.web||!manifest.images?.backend)errors.push('Missing platform/route/image pins');
 return {version:1,eligible:errors.length===0,classification,errors,sourceEpoch:inventory.sourceEpoch,sourceCut:pins.sourceCut,retainedFrom,presenceSemantics:inventory.presenceSemantics,materializingCalls:0,payloadReads:0};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const [manifestPath,inventoryPath]=process.argv.slice(2);if(!manifestPath||!inventoryPath)throw Error('Usage: preflight.mjs MANIFEST.json READONLY-SNAPSHOT.json');const result=preflight(JSON.parse(await readFile(manifestPath)),JSON.parse(await readFile(inventoryPath)));console.log(JSON.stringify(result,null,2));if(!result.eligible)process.exitCode=2;}

/** A native resident case pins already accepted closed client objects, not raw-trade retention. */
export function preflightNative(manifest,snapshot){
 const errors=[],inventory=snapshot?.inventory,target=manifest?.target;
 if(!manifest.pins||snapshot?.frontendRevision!==manifest.pins.frontend||!manifest.images?.web||!manifest.images?.backend||!manifest.platform?.browser||!manifest.platform?.display||!manifest.route)errors.push('Missing native release/image/platform pins');
 if(snapshot?.fixture||inventory?.version!==1||inventory.kind!=='native-client-resident'||manifest.cacheClass!=='resident-warm')return {eligible:false,classification:'unqualified',errors:['An explicitly real, resident native source is required'],materializingCalls:0};
 if(!target||target.nativeGeneration!==inventory.generation||JSON.stringify(target.nativeSource)!==JSON.stringify(inventory.source))errors.push('Native source/generation mismatch');
 const objects=inventory.objects.filter(o=>o.closed&&o.id>=target.from&&o.id<target.to),digest=createHash('sha256').update(JSON.stringify(objects)).digest('hex');
 if(target.nativeSource?.interval!=='1m'||target.from%60000||target.to%60000||target.to<=target.from||objects.length!==(target.to-target.from)/60000||objects.some((o,i)=>o.id!==target.from+i*60000))errors.push('Native prepared window must be exact contiguous one-minute closed objects');
 if(objects.length<1||objects.length>1000||digest!==target.nativeObjectsSha256||!inventory.nativeVersionEntries)errors.push('Exact accepted native object presence is unproved');
 if(!inventory.coverage||target.from<inventory.coverage.from||target.to>inventory.coverage.to||inventory.coverage.state!=='ready'||inventory.coverage.unloaded.length||inventory.coverage.unloadedTruncated||inventory.coverage.capacityLimited||inventory.state!=='live')errors.push('Native prepared coverage is partial, stale or unknown');
 return {version:1,eligible:errors.length===0,classification:'resident-warm',errors,objects:objects.length,nativeObjectsSha256:digest,generation:inventory.generation,source:inventory.source,sourceTimestamp:inventory.sourceTimestamp,sourceClockUncertaintyMs:null,serverObjectPresence:'not-required-for-resident-client-case',rawExecutionEpoch:'not-applicable-to-native-venue-candles',materializingCalls:0};
}
