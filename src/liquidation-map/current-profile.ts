import{MAP_VENUES,type MapColumn,type MapSourceStatus}from'./model';
export interface HeatmapCurrentProfile {version:1;modelVersion:string;asOf:number;profile?:MapColumn;sources:MapSourceStatus[]}
/** Current data has an independent freshness clock and never extends historical
 * stock runs. Native prices and source freshness remain unrounded. */
export function validateHeatmapProfile(value:unknown):HeatmapCurrentProfile{
 let p=value as HeatmapCurrentProfile;
 const wire=value as any;
 if(wire?.profileFormat==='dictionary-v1'){
  const profile=wire.profile,rows=profile?.values,dictionary=profile?.dictionary;
  if(!Array.isArray(rows)||rows.length%5||rows.length>163840||!Array.isArray(dictionary)||dictionary.length>128)throw Error('Invalid packed profile bounds');
  const cells=[];
  for(let i=0;i<rows.length;i+=5){const id=rows[i+4];if(!Number.isSafeInteger(id)||id<0||!dictionary[id]||typeof dictionary[id]!=='object'||Array.isArray(dictionary[id]))throw Error('Invalid packed profile layer');cells.push({...dictionary[id],low:rows[i],high:rows[i+1],quantity:rows[i+2],nativePrice:rows[i+3]});}
  const {dictionary:discardedDictionary,values:discardedValues,...metadata}=profile;
  p={...wire,profile:{...metadata,cells}};
 }

 if(!p||p.version!==1||typeof p.modelVersion!=='string'||!Number.isSafeInteger(p.asOf)||p.asOf<0||!Array.isArray(p.sources)||p.sources.length>16)throw Error('Invalid current heatmap profile');
 for(const s of p.sources){if(!s||!MAP_VENUES.includes(s.venue)||typeof s.state!=='string'||typeof s.message!=='string'||!Number.isSafeInteger(s.accounts)||s.accounts<0||s.asOf!==null&&(!Number.isSafeInteger(s.asOf)||s.asOf<0)||![s.freshQuantity,s.staleQuantity,s.locatedQuantity,s.unknownQuantity].every(n=>Number.isFinite(n)&&n>=0)||s.coverageProxy!==null&&!Number.isFinite(s.coverageProxy))throw Error('Invalid current heatmap sources');}
 if(p.profile){const c=p.profile;if(!Number.isSafeInteger(c.at)||!Number.isSafeInteger(c.availableAt)||c.availableAt>p.asOf||!Number.isSafeInteger(c.revision)||!Array.isArray(c.cells)||c.cells.length>32768||!Array.isArray(c.quality)||c.quality.length>64||c.quality.some(q=>typeof q!=='string')||!Array.isArray(c.scenarioCatalog)||c.scenarioCatalog.length>128)throw Error('Invalid current heatmap stock');
  for(const s of c.scenarioCatalog)if(!MAP_VENUES.includes(s.venue)||typeof s.id!=='string'||!Number.isFinite(s.leverage)||s.leverage<=0)throw Error('Invalid current heatmap scenario');
  for(const cell of c.cells){if(!MAP_VENUES.includes(cell.venue)||!['long','short'].includes(cell.side)||!['observed','estimated'].includes(cell.kind)||!['scenario','quote','modelVersion','riskVersion'].every(k=>typeof (cell as any)[k]==='string')||![cell.low,cell.high,cell.quantity,cell.nativePrice].every(Number.isFinite)||cell.low<0||cell.high<cell.low||cell.quantity<0||cell.nativePrice<=0||cell.leverage!==null&&(!Number.isFinite(cell.leverage)||cell.leverage<=0)||'exposureId'in cell)throw Error('Invalid current heatmap cell');
   for(const field of['freshUntil','sourceTime','receivedAt','markSourceTime','markReceivedAt'] as const)if(cell[field]!==undefined&&(!Number.isSafeInteger(cell[field])||cell[field]!<0))throw Error('Invalid current heatmap freshness');
  }
 }
 return p;
}
