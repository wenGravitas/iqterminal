/** Presence is independent of a numeric loss estimate. Legacy protected roots remain valid. */
export function hasEntryReservation(record){
 if(!record||record.status==='rejected'||record.reconciledFlat===true||record.reservationRootId!==null)return false;
 if(record.reservationKind==='unprotected-exclusive')return true;
 return typeof record.risk==='string'&&record.risk.length>0;
}
export function hasExclusiveReservation(record){return hasEntryReservation(record)&&record.reservationKind==='unprotected-exclusive';}
