/** Assigned by the sorted candle merge. A consumer that missed a merge must
 * rebase from the bounded host snapshot before accepting another suffix. */
export interface DataChange {
 domain:number;
 fromRevision:number;
 toRevision:number;
 kind:'append'|'replace'|'repair'|'prepend'|'truncate'|'reset';
 firstChangedIndex:number;
 removedPrefix:number;
 retainedLength:number;
 firstChangedId?:string;
 sourceThroughMs:number;
}

export function acceptsSuffix(change:DataChange,domain:number,revision:number,length:number,next:number){
 return change.domain===domain&&change.fromRevision===revision&&change.toRevision===revision+1&&
  change.removedPrefix===0&&change.retainedLength===next&&next>=length&&next<=5000&&
  change.firstChangedIndex>=0&&change.firstChangedIndex<=length&&Number.isInteger(change.firstChangedIndex)&&
  (change.kind==='append'||change.kind==='replace'||change.kind==='repair');
}
