import {aggregationKey} from '../../src/aggregation/spec.ts';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const positiveInteger=value=>Number.isSafeInteger(value)&&value>0;
const sha=(value,length)=>typeof value==='string'&&new RegExp(`^[a-f0-9]{${length}}$`).test(value);
const imageDigest=value=>typeof value==='string'&&/^sha256:[a-f0-9]{64}$/.test(value);
export const CACHE_CLASSES=['resident-warm','reopened-client','empty-client-prepared-server','absent-derivative','expired-source','corrected-generation'];
/** Pure gate over read-only inventory. Never fetches a chart, capabilities or payload. */
export function preflight(manifest,snapshot){
 const errors=[],inventory=snapshot?.inventory,pins=manifest?.pins,target=manifest?.target;let targetKey;
 if(manifest?.version!==1||!pins||!target||!CACHE_CLASSES.includes(manifest.cacheClass))return {eligible:false,classification:'unqualified',errors:['Invalid pinned benchmark manifest']};
 try{targetKey=aggregationKey(target.spec);}catch{errors.push('Invalid target aggregation specification');}
 if(typeof target.geometry?.tickSize!=='string'||typeof target.geometry?.rowPrice!=='string')errors.push('Target geometry unavailable');
 for(const field of ['frontend','backend','aggregationContract','traceContract','sourceEpoch'])if(!sha(pins[field],['frontend','backend'].includes(field)?40:64))errors.push(`Missing exact pin: ${field}`);
 if(!positiveInteger(pins.sourceCut)||!positiveInteger(target.from)||!positiveInteger(target.to)||target.from>=target.to)errors.push('Invalid source cut/range');
 if(inventory?.version!==1||!Array.isArray(inventory.products))return {eligible:false,classification:'unqualified',errors:[...errors,'Missing nonmaterializing inventory']};
 if(inventory.release!==pins.backend||snapshot.trace?.release!==pins.backend)errors.push('Backend release mismatch');
 if(snapshot.trace?.contracts?.trace!==pins.traceContract||snapshot.trace?.contracts?.aggregation!==pins.aggregationContract)errors.push('Observed shared-contract pins are missing or differ');
 if(['resident-warm','reopened-client'].includes(manifest.cacheClass))errors.push('Server inventory cannot prove client cache class; separate client evidence is required');
 if(inventory?.sourceEpoch!==pins.sourceEpoch)return {eligible:false,classification:'corrected-generation',errors:[...errors,'Source epoch changed']};
 let preparedOrigin;
 const source=inventory.liveSource,product=inventory.products?.find(p=>p.productId===target.productId);
 const retainedFrom=positiveInteger(source?.retentionStart)&&positiveInteger(source?.coverageStart)?Math.max(source.retentionStart,source.coverageStart):null;
 const expired=retainedFrom!==null&&target.from<retainedFrom;
 let classification=product?manifest.cacheClass==='absent-derivative'?'empty-client-prepared-server':manifest.cacheClass:'absent-derivative';
 if(expired&&!product)classification='expired-source';
 if(!source)errors.push('Live retention checkpoint unavailable');
 if(!positiveInteger(source?.last?.id)||!positiveInteger(source?.last?.timeMs)||source.last.id<pins.sourceCut||source.last.timeMs<target.to)errors.push('Source cut unavailable or not yet retained');
 if(!Array.isArray(source?.gaps)||source.gaps.some(g=>!positiveInteger(g?.from)||!positiveInteger(g?.to)||g.to<=g.from))errors.push('Source continuity metadata unavailable or invalid');
 if(Array.isArray(source?.gaps)&&source.gaps.some(g=>g.from<target.to&&g.to>target.from))errors.push('Source gap intersects target');
 if(manifest.cacheClass==='absent-derivative'){
  if(retainedFrom===null)errors.push('Cold source retention is unknown');
  if(!Number.isInteger(inventory.limits?.jobs)||inventory.products.length>=inventory.limits.jobs)errors.push('No free derivative slot; cold creation would evict an existing product');
  const key=target.identityKey;try{const fields=JSON.parse(key),expectedSpec=target.spec?.kind==='trend-reversal'?targetKey:null;if(!expectedSpec||fields.length!==8||fields[0]!==4||fields[1]!==pins.sourceEpoch||fields[2]!==manifest.market||fields[3]!==expectedSpec||fields[4]!==target.geometry?.rowPrice||fields[5]!==null||fields[6]!=='tick'||fields[7]!==target.geometry?.tickSize||createHash('sha256').update(key).digest('hex')!==target.productId)throw Error();}catch{errors.push('Cold identity does not match the incumbent candle-only TRev key recipe');}
  if(product)errors.push('Disposable cold product already exists; choose another approved identity, never evict');
  if(!manifest.disposable||!manifest.limits?.maxNewProducts||manifest.limits.maxNewProducts!==1)errors.push('Cold product requires one explicitly disposable identity');
  if(expired)errors.push('Source prefix expired; no cold materialization');
 }else if(!product)errors.push('Exact prepared product absent');
 if(product&&manifest.cacheClass==='empty-client-prepared-server'&&manifest.action==='navigate'&&positiveInteger(source?.last?.timeMs)&&target.to<=source.last.timeMs-900000)errors.push('Prepared range is outside the initial live fifteen-minute request; do not qualify an unrelated old catalogue as warm');
 if(product){
  let productKey;try{productKey=aggregationKey(product.spec);}catch{errors.push('Invalid product aggregation specification');}
  if(!productKey||productKey!==targetKey||product.geometry?.tickSize!==target.geometry?.tickSize||product.geometry?.rowPrice!==target.geometry?.rowPrice)errors.push('Product spec/geometry mismatch');
  if(!positiveInteger(product.requested?.from)||!positiveInteger(product.requested?.to))errors.push('Product descriptor range unavailable');
  const canonicalPrepared=product.canonical?.complete===true&&product.requested?.from<=target.from&&product.requested?.to>=target.to&&positiveInteger(product.sourceCut)&&product.sourceCut>=pins.sourceCut;
  preparedOrigin=product.rangeCatalogue?.origins?.find(o=>positiveInteger(o.from)&&positiveInteger(o.observedThrough)&&o.from<=target.from&&o.observedThrough>=target.to&&(!target.originId||target.originId===o.id)&&positiveInteger(Number(o.throughExecution?.split(':').at(-1)))&&Number(o.throughExecution.split(':').at(-1))>=pins.sourceCut);
  if(!canonicalPrepared&&!preparedOrigin)errors.push('Exact admitted range and source cut are not prepared');
  if(product.descriptorPresence!=='present-metadata'||product.rangeCatalogue&&product.rangeCataloguePresence!=='present-metadata'||!Array.isArray(product.objects)||product.objects.some(o=>o.presence!=='present-size-matched'))errors.push('Exact derivative object missing, mismatched or unobserved');

 }
 if(['expired-source','corrected-generation'].includes(manifest.cacheClass))errors.push('This cache class is observational, not eligible for a chart baseline');
 if(classification!==manifest.cacheClass)errors.push(`Requested cache class differs: ${classification}`);
 if(!manifest.platform?.browser||!manifest.platform?.display||!manifest.route||!imageDigest(manifest.images?.web)||!imageDigest(manifest.images?.backend))errors.push('Missing platform/route/image pins');
 return {version:1,eligible:errors.length===0,classification,errors,sourceEpoch:inventory.sourceEpoch,sourceCut:pins.sourceCut,retainedFrom,preparedOrigin:preparedOrigin?{id:preparedOrigin.id,from:preparedOrigin.from,through:preparedOrigin.observedThrough,sourceCut:Number(preparedOrigin.throughExecution.split(':').at(-1))}:null,presenceSemantics:inventory.presenceSemantics,materializingCalls:0,payloadReads:0};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const [manifestPath,inventoryPath]=process.argv.slice(2);if(!manifestPath||!inventoryPath)throw Error('Usage: preflight.mjs MANIFEST.json READONLY-SNAPSHOT.json');const result=preflight(JSON.parse(await readFile(manifestPath)),JSON.parse(await readFile(inventoryPath)));console.log(JSON.stringify(result,null,2));if(!result.eligible)process.exitCode=2;}

/** A native resident case pins already accepted closed client objects, not raw-trade retention. */
export function preflightNative(manifest,snapshot){
 const errors=[],inventory=snapshot?.inventory,target=manifest?.target;
 if(!manifest.pins||snapshot?.frontendRevision!==manifest.pins.frontend||!imageDigest(manifest.images?.web)||!imageDigest(manifest.images?.backend)||!manifest.platform?.browser||!manifest.platform?.display||!manifest.route)errors.push('Missing native release/image/platform pins');
 if(snapshot?.fixture!==false||inventory?.version!==1||inventory.kind!=='native-client-resident'||manifest.cacheClass!=='resident-warm')return {eligible:false,classification:'unqualified',errors:['An explicitly real, resident native source is required'],materializingCalls:0};
 if(!target||!Array.isArray(inventory.objects)||!positiveInteger(target.from)||!positiveInteger(target.to))return {eligible:false,classification:'unqualified',errors:[...errors,'Missing native range/object inventory'],materializingCalls:0};
 if(target.nativeGeneration!==inventory.generation||JSON.stringify(target.nativeSource)!==JSON.stringify(inventory.source))errors.push('Native source/generation mismatch');
 const objects=inventory.objects.filter(o=>o.closed&&o.id>=target.from&&o.id<target.to),digest=createHash('sha256').update(JSON.stringify(objects)).digest('hex');
 if(target.nativeSource?.interval!=='1m'||target.from%60000||target.to%60000||target.to<=target.from||objects.length!==(target.to-target.from)/60000||objects.some((o,i)=>o.id!==target.from+i*60000))errors.push('Native prepared window must be exact contiguous one-minute closed objects');
 if(objects.length<1||objects.length>1000||digest!==target.nativeObjectsSha256||!inventory.nativeVersionEntries)errors.push('Exact accepted native object presence is unproved');
 if(!inventory.coverage||target.from<inventory.coverage.from||target.to>inventory.coverage.to||inventory.coverage.state!=='ready'||inventory.coverage.unloaded.length||inventory.coverage.unloadedTruncated||inventory.coverage.capacityLimited||inventory.state!=='live')errors.push('Native prepared coverage is partial, stale or unknown');
 return {version:1,eligible:errors.length===0,classification:'resident-warm',errors,objects:objects.length,nativeObjectsSha256:digest,generation:inventory.generation,source:inventory.source,sourceTimestamp:inventory.sourceTimestamp,sourceClockUncertaintyMs:null,serverObjectPresence:'not-required-for-resident-client-case',rawExecutionEpoch:'not-applicable-to-native-venue-candles',materializingCalls:0};
}
