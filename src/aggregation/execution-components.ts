import {executionPosition,EVENT_POSITION_MAX} from './execution-key';
import type {AggregationOriginPosition,AggregationRangeCatalogue} from './range-wire';
export interface ExecutionComponentPoint {id:string;key:number;origin?:AggregationOriginPosition;canonicalOrdinal?:number;lastExecution?:string;closed?:boolean}
export type ExecutionHistoryBoundary='none'|'pending'|'unavailable'|'not-loaded';
export interface ExecutionComponent {first:number;last:number;keys:number[];ids:string[];origins:string[];active:boolean;before:ExecutionHistoryBoundary;after:ExecutionHistoryBoundary}
interface Ranked extends ExecutionComponentPoint {root:string;rank:number;originId?:string}
const integer=(n:number)=>Number.isSafeInteger(n)&&n>=0;
/** Counts are used only to prove cache continuity. Execution keys remain the
 * renderer/drawing identity and no local count is promoted to canonical data. */
export function executionComponents(points:readonly ExecutionComponentPoint[],catalogue:AggregationRangeCatalogue|null):ExecutionComponent[]{
 if(points.length>5000)throw Error('Execution component capacity');
 const nodes=new Map<string,{id:string;root:string;offset:number}>();
 if(catalogue)for(let i=0;i<catalogue.origins.length;i++){
  const origin=catalogue.origins[i]!,previous=catalogue.origins[i-1],join=previous&&catalogue.joins.find(j=>j.left===previous.id&&j.right===origin.id),parent=previous&&nodes.get(previous.firstExecution);
  const offset=join&&parent?parent.offset+join.ordinalOffset:0;if(!integer(offset))throw Error('Unsafe execution component offset');
  nodes.set(origin.firstExecution,{id:origin.id,root:join&&parent?parent.root:origin.id,offset});
 }
 const ordered=[...points].sort((a,b)=>a.key-b.key),ids=new Set<string>(),anchors=new Map<string,number>(),ranked:Ranked[]=[];
 const anchor=(root:string,offset:number)=>{if(!integer(offset))throw Error('Invalid canonical component alignment');const old=anchors.get(root);if(old!==undefined&&old!==offset)throw Error('Conflicting canonical component alignment');anchors.set(root,offset);};
 for(const point of ordered){
  if(typeof point.id!=='string'||!point.id||ids.has(point.id)||!Number.isSafeInteger(point.key)||point.key<1||point.key>EVENT_POSITION_MAX||ranked.at(-1)?.key===point.key||point.canonicalOrdinal!==undefined&&!integer(point.canonicalOrdinal))throw Error('Invalid execution component point');ids.add(point.id);
  let root='unresolved:'+point.id,rank=0,originId:string|undefined;
  if(point.origin){const position=executionPosition(point.origin.firstExecution);if(!integer(point.origin.ordinal)||position>point.key)throw Error('Invalid execution component origin');const node=nodes.get(point.origin.firstExecution);root=node?.root??'retained:'+point.origin.firstExecution;rank=(node?.offset??0)+point.origin.ordinal;originId=node?.id;if(!integer(rank))throw Error('Unsafe execution component count');
   if(point.canonicalOrdinal!==undefined){anchor(root,point.canonicalOrdinal-rank);}
  }else if(point.canonicalOrdinal!==undefined){
   root='canonical';rank=point.canonicalOrdinal;
   const origin=catalogue&&[...catalogue.origins].reverse().find(o=>executionPosition(o.firstExecution)<=point.key);originId=origin?.id;
   const start=catalogue?.origins.find(o=>executionPosition(o.firstExecution)===point.key),node=start&&nodes.get(start.firstExecution);
   if(node){anchor(node.root,point.canonicalOrdinal-node.offset);}
  }
  ranked.push({...point,root,rank,originId});
 }
 for(const point of ranked){const offset=anchors.get(point.root);if(offset!==undefined){point.rank+=offset;point.root='canonical';if(!integer(point.rank))throw Error('Invalid canonical component count');}}
 const runs:Array<{rows:Ranked[];root:string}>=[];
 for(const point of ranked){const run=runs.at(-1),previous=run?.rows.at(-1);if(previous&&run!.root===point.root&&point.rank<=previous.rank)throw Error('Execution component counts regressed');if(previous&&previous.closed!==false&&run!.root===point.root&&point.rank===previous.rank+1)run!.rows.push(point);else runs.push({rows:[point],root:point.root});}
 function boundary(left:Ranked|undefined,right:Ranked|undefined):ExecutionHistoryBoundary {
  if(!left){if(right?.root==='canonical'&&right.rank===0)return 'none';if(right?.origin&&right.origin.ordinal>0)return 'not-loaded';return catalogue?.historyBefore??'not-loaded';}
  if(!right){const active=catalogue?.origins.at(-1);return !active||left.originId===active.id&&left.lastExecution===active.throughExecution?'none':'not-loaded';}
  if(left.root===right.root)return 'not-loaded';
  if(catalogue){const a=catalogue.origins.findIndex(o=>o.id===left.originId),b=catalogue.origins.findIndex(o=>o.id===right.originId);const gaps=catalogue.gaps.filter(g=>{const at=catalogue.origins.findIndex(o=>o.id===g.right);return at>a&&at<=b;});if(gaps.some(g=>g.state==='unavailable'))return 'unavailable';if(gaps.length)return 'pending';return catalogue.historyBefore;}
  return 'not-loaded';
 }
 return runs.map((run,i)=>{const first=run.rows[0]!,last=run.rows.at(-1)!;return {first:first.key,last:last.key,keys:run.rows.map(p=>p.key),ids:run.rows.map(p=>p.id),origins:[...new Set(run.rows.flatMap(p=>p.originId?[p.originId]:[]))],active:catalogue?run.rows.some(p=>p.originId===catalogue.activeOrigin):run.root==='canonical',before:boundary(runs[i-1]?.rows.at(-1),first),after:boundary(last,runs[i+1]?.rows[0])};});
}
/** A historical pin survives new live origins and prepended history. Follow mode
 * chooses the latest available active run, without switching to an empty range. */
export class ExecutionComponentSelection {
 private anchor?:number;
 pin(key:number){if(!Number.isSafeInteger(key)||key<1||key>EVENT_POSITION_MAX)throw Error('Invalid execution component pin');this.anchor=key;}
 clear(){this.anchor=undefined;}
 choose(components:readonly ExecutionComponent[],followLatest:boolean):ExecutionComponent|null {
  if(!components.length)return null;
  if(followLatest){this.anchor=undefined;return components.filter(c=>c.active).at(-1)??components.at(-1)!;}
  if(this.anchor===undefined){const selected=components.filter(c=>c.active).at(-1)??components.at(-1)!;this.anchor=selected.last;return selected;}
  return components.find(c=>c.first<=this.anchor!&&c.last>=this.anchor!)??[...components].sort((a,b)=>Math.min(Math.abs(a.first-this.anchor!),Math.abs(a.last-this.anchor!))-Math.min(Math.abs(b.first-this.anchor!),Math.abs(b.last-this.anchor!)))[0]!;
 }
}
