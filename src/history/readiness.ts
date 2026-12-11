export interface RenderCandidate {generation:number;ids:string[];coverage:'complete'|'partial'|'unknown';stale:boolean;current:boolean;history:boolean;indicatorReady:boolean|null}
type Mark='first-current'|'first-history'|'viewport-complete'|'indicator-ready';
/** A draw submission is only a candidate. The external compositor harness must
 * confirm a stable candidate and retain its screenshot/trace digest. */
export class HistoryReadiness {
 private views=new Map<string,{started:number;candidate?:RenderCandidate;marks:Partial<Record<Mark,{elapsedMs:number;generation:number;ids:string[];coverage:RenderCandidate['coverage'];stale:boolean;current:boolean;evidenceSha256:string}>>}>();
 constructor(private clock=()=>performance.now()){}
 begin(owner:string,startedAt?:number){if(!/^[a-zA-Z0-9_:.-]{1,128}$/.test(owner)||!this.views.has(owner)&&this.views.size>=16)return false;const now=this.clock();if(startedAt!==undefined&&(!Number.isFinite(startedAt)||startedAt<0||startedAt>now))return false;this.views.set(owner,{started:startedAt??now,marks:{}});return true;}
 candidate(owner:string,value:RenderCandidate){const view=this.views.get(owner);if(!view||!Number.isSafeInteger(value.generation)||value.generation<0||!value.ids.length||value.ids.length>5000||value.ids.some(id=>typeof id!=='string'||id.length<1||id.length>2048)||!['complete','partial','unknown'].includes(value.coverage))return false;view.candidate={generation:value.generation,ids:[...value.ids],coverage:value.coverage,stale:value.stale,current:value.current,history:value.history,indicatorReady:value.indicatorReady};return true;}
 presented(owner:string,generation:number,ids:readonly string[],evidenceSha256:string){const view=this.views.get(owner),c=view?.candidate;if(!view||!c||generation!==c.generation||ids.length!==c.ids.length||ids.some((id,i)=>id!==c.ids[i])||!/^[a-f0-9]{64}$/.test(evidenceSha256))return false;
  const mark=(name:Mark)=>{view.marks[name]??={elapsedMs:this.clock()-view.started,generation,ids:[...ids],coverage:c.coverage,stale:c.stale,current:c.current,evidenceSha256};};
  if(c.history)mark('first-history');if(c.current&&!c.stale)mark('first-current');if(c.coverage==='complete'&&!c.stale)mark('viewport-complete');if(c.indicatorReady===true&&!c.stale)mark('indicator-ready');return true;
 }
 snapshot(){return [...this.views].map(([owner,v])=>({owner,candidate:v.candidate?{...v.candidate,ids:[...v.candidate.ids]}:null,marks:structuredClone(v.marks),presentationEvidence:'external-compositor-required'}));}
 dispose(owner?:string){if(owner===undefined)this.views.clear();else this.views.delete(owner);}
}
export const historyReadiness=new HistoryReadiness();
