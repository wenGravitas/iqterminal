// EventLatency IDs are process-local and reused. Pair chronologically, even
// when trace packets from different threads arrived out of order.
export function presentedPresses(trace){
 const pending=new Map(),values=[];
 let presses=0;
 for(const e of trace.slice().sort((a,b)=>a.ts-b.ts)){
  const id=e.id2?.local;
  if(e.name!=='EventLatency'||id===undefined)continue;
  const key=e.pid+'/'+id;
  if(e.ph==='b'){
   const data=e.args?.event_latency;
   pending.delete(key);
   if(data?.event_type!=='MOUSE_PRESSED')continue;
   presses++;
   if(data.display_trace_id&&data.surface_frame_trace_id)pending.set(key,e.ts);
  }else if(e.ph==='e'){
   const start=pending.get(key);
   if(start!==undefined&&e.ts>start)values.push((e.ts-start)/1000);
   pending.delete(key);
  }
 }
 return {presses,values};
}
