import {EVENT_POSITION_MAX} from './execution-key';

export interface OrderedRetentionWindow {from:number;to:number;focus?:number}
function validOrderedWindow(value:OrderedRetentionWindow){return Number.isSafeInteger(value.from)&&value.from>=0&&Number.isSafeInteger(value.to)&&value.to>=value.from&&value.to<Number.MAX_SAFE_INTEGER&&(value.focus===undefined||Number.isSafeInteger(value.focus)&&value.focus>=value.from&&value.focus<=value.to);}

/** Inclusive source execution keys, never UTC or inferred candle ordinals. */
export interface ExecutionRetentionWindow {from:number;to:number;focus?:number}
export function validExecutionRetentionWindow(value:ExecutionRetentionWindow){return Number.isSafeInteger(value.from)&&value.from>0&&Number.isSafeInteger(value.to)&&value.to>=value.from&&value.to<=EVENT_POSITION_MAX&&(value.focus===undefined||Number.isSafeInteger(value.focus)&&value.focus>=value.from&&value.focus<=value.to);}

/** Select within the existing producer budgets. Each subscribed viewport/page
 * gets one candidate per round, so a wide historical chart cannot monopolize a
 * shared producer. A bounded live tail competes as a small extra
 * window. Source rows remain sorted and are never synthesized or renumbered.
 * Runs only on overflow; cursors traverse the input without per-window copies.
 */
export function retainOrderedWindows<T>(rows:readonly T[],key:(row:T)=>number,windows:readonly OrderedRetentionWindow[],budget:number,resource?:{limits:readonly number[];cost:(row:T)=>readonly number[]}){
 if(!Number.isSafeInteger(budget)||budget<2||windows.length>64||windows.some(w=>!validOrderedWindow(w)))throw Error('Invalid execution retention demand');
 const costs=resource?rows.map(resource.cost):undefined,totals=resource?.limits.map(()=>0)??[];
 if(resource&&(resource.limits.some(v=>!Number.isFinite(v)||v<0)||costs!.some(c=>c.length!==totals.length||c.some(v=>!Number.isFinite(v)||v<0))))throw Error('Invalid execution retention resources');
 const fits=(index:number)=>!resource||totals.every((v,i)=>v+costs![index]![i]!<=resource.limits[i]!);
 const sum=resource?.limits.map((_,i)=>costs!.reduce((n,c)=>n+c[i]!,0))??[];
 if(rows.length<=budget&&(!resource||sum.every((v,i)=>v<=resource.limits[i]!)))return {rows:[...rows],dropped:0,capacityLimited:false};
 const lower=(value:number)=>{let lo=0,hi=rows.length;while(lo<hi){const mid=(lo+hi)>>>1;if(key(rows[mid]!)<value)lo=mid+1;else hi=mid;}return lo;};
 const cursor=(window:OrderedRetentionWindow)=>{const first=lower(window.from),end=lower(window.to+1),focus=window.focus??window.from+(window.to-window.from)/2;let right=Math.max(first,Math.min(end,lower(focus))),left=right-1;
  return ()=>{if(left<first&&right>=end)return -1;if(left<first)return right++;if(right>=end)return left--;return focus-key(rows[left]!)<=key(rows[right]!)-focus?left--:right++;};};
 const cursors=windows.map(cursor);if(rows.length)cursors.push(cursor({from:key(rows[Math.max(0,rows.length-Math.min(500,Math.max(2,Math.floor(budget/4))))]!),to:key(rows.at(-1)!),focus:key(rows.at(-1)!)}));
 const keep=new Set<number>(),add=(index:number)=>{if(!keep.has(index)&&keep.size<budget&&fits(index)){keep.add(index);for(let i=0;i<totals.length;i++)totals[i]!+=costs![index]![i]!;}};
 let remaining=true;while(remaining&&keep.size<budget){remaining=false;for(const next of cursors){const index=next();if(index>=0){remaining=true;add(index);}}}
 // Fill nearest cached neighbours before unrelated recent observations.
 const neighbours=windows.map(w=>cursor({from:key(rows[0]!),to:key(rows.at(-1)!),focus:w.focus??Math.floor(w.from+(w.to-w.from)/2)}));
 remaining=true;while(remaining&&keep.size<budget){remaining=false;for(const next of neighbours){const index=next();if(index>=0){remaining=true;add(index);}}}
 for(let i=rows.length-1;i>=0&&keep.size<budget;i--)add(i);
 const capacityLimited=rows.some((row,index)=>!keep.has(index)&&windows.some(w=>key(row)>=w.from&&key(row)<=w.to));
 return {rows:rows.filter((_,i)=>keep.has(i)),dropped:rows.length-keep.size,capacityLimited};
}

/** Execution callers retain the stricter renderer-key capacity contract. */
export function retainExecutionWindows<T>(rows:readonly T[],key:(row:T)=>number,windows:readonly ExecutionRetentionWindow[],budget:number,resource?:{limits:readonly number[];cost:(row:T)=>readonly number[]}){
 if(windows.some(w=>!validExecutionRetentionWindow(w)))throw Error('Invalid execution retention demand');
 return retainOrderedWindows(rows,key,windows,budget,resource);
}
