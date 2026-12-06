import {expect,it} from 'vitest';
import {getDrawingTool,registerBuiltinDrawingTools,setDrawingTimeProjection,type DrawContext} from 'openalgo-charts/draw';
registerBuiltinDrawingTools();
function renderer(){
 const labels:string[]=[],dataLayer={timeToIndexFloat:(time:number)=>time-1};
 const ctx=new Proxy({globalAlpha:1,measureText:(text:string)=>({width:text.length*7}),fillText:(text:string)=>labels.push(text)},{get:(target,key)=>key in target?(target as any)[key]:()=>{}});
 const context={ctx,rc:{dataLayer,dpr:1,plotWidth:800,plotHeight:400,theme:{upColor:'#00aa66',downColor:'#aa3344',textColor:'#aaaaaa',fontFamily:'monospace',fontSize:12}},pts:[{x:10,y:20},{x:100,y:50}],drawing:{id:'line',tool:'forecast',points:[{time:1,price:100},{time:3,price:110}],style:{}},style:{color:'#00aa66',lineWidth:1,showLabels:true},selected:false,formatPrice:(price:number)=>String(price)} as unknown as DrawContext;
 return {labels,dataLayer,context,draw:(tool:string)=>{labels.length=0;getDrawingTool(tool).draw(context);return [...labels];}};
}
it('projects forecast dates and measurement durations without changing geometry or candle counts',()=>{
 const f=renderer(),from=Date.UTC(2026,11,6)/1000,points=structuredClone(f.context.drawing.points);
 const release=setDrawingTimeProjection(f.dataLayer as any,(_,index)=>from+index*3600);
 expect(f.draw('forecast')).toContain('2026-12-06');expect(f.labels.some(label=>label.includes('in 1h 0m'))).toBe(true);
 expect(f.draw('measure')).toContain('2 bars, 1h 0m');expect(f.context.drawing.points).toEqual(points);
 release();expect(f.draw('forecast')).toContain('1970-01-01');
});
it('preserves zero elapsed time and shows unavailable future clocks independently for each chart',()=>{
 const first=renderer(),second=renderer(),from=Date.UTC(2026,11,6)/1000;
 const a=setDrawingTimeProjection(first.dataLayer as any,()=>from),b=setDrawingTimeProjection(second.dataLayer as any,(_,index)=>index===0?from:null);
 expect(first.draw('measure')).toContain('2 bars, 0m');expect(second.draw('measure')).toContain('2 bars, —');
 const labels=second.draw('forecast');expect(labels).toContain('2026-12-06');expect(labels.some(label=>label.endsWith(', —'))).toBe(true);expect(labels.some(label=>label.includes('1970'))).toBe(false);a();b();
});
