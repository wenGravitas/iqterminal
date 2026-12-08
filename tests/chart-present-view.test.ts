import {test,expect,vi} from 'vitest';
import {OpenAlgoCandleChart} from '../src/chart/openalgo';
import {CandleDomain} from '../src/aggregation/candle-domain';

function harness(mode:'candle'|'footprint',width=800){
 const timeScale={width,spacing:7,offset:0,get barSpacing(){return this.spacing;},setBarSpacing(value:number){this.spacing=value;},setRightOffset(value:number){this.offset=value;}};
 const engine=Object.create(OpenAlgoCandleChart.prototype) as any;
 Object.assign(engine,{mode,candleDomain:new CandleDomain('time'),chart:{timeScale,resetScale(){}},footprintIndexSeries:{},footprintTimes:[1]});
 return{engine,timeScale};
}

test('Return to Present leaves a 112px candle gutter after resetting the chart',()=>{
 const{engine,timeScale}=harness('candle');engine.resetView();
 expect(timeScale.offset*timeScale.barSpacing).toBeCloseTo(112,8);
});

test('Return to Present keeps the readable footprint spacing and matching gutter',()=>{
 const{engine,timeScale}=harness('footprint');timeScale.spacing=112;engine.resetView();
 expect(timeScale.barSpacing).toBe(112);expect(timeScale.offset*timeScale.barSpacing).toBeCloseTo(112,8);
});

test.each(['candle','footprint'] as const)('Return to Present keeps the latest %s inside a narrow plot',mode=>{
 const {engine,timeScale}=harness(mode,86.328125);engine.resetView();const gutter=timeScale.offset*timeScale.barSpacing;expect(gutter).toBeLessThan(timeScale.width/2);expect(timeScale.width-gutter).toBeGreaterThan(timeScale.width/2);
});

test.each([64, 180, 280])('Return to Present preserves footprint spacing %s across a scale reset', spacing => {
 const {engine,timeScale}=harness('footprint');timeScale.spacing=spacing;
 engine.chart.resetScale=()=>{timeScale.spacing=7;timeScale.offset=0;};
 engine.resetView();
 expect(timeScale.barSpacing).toBe(spacing);
 expect(timeScale.offset*spacing).toBeCloseTo(112,8);
});

test('event candle and footprint history demands ignore repeated paints but follow a changed visible range',()=>{
 vi.stubGlobal('document',{hidden:false});
 try{
  const range={from:0,to:1},events=[0,1,2].map(ordinal=>({t:1_000+ordinal*1_000,o:100,h:110,l:90,c:101,v:1,revision:1,closed:true,aggregationId:`event:${ordinal}`,aggregationOrdinal:ordinal,aggregationCloseMs:1_000+ordinal*1_000}));
  const domain=new CandleDomain('event');domain.setSnapshot(events);
  const onEventCandleViewport=vi.fn(),onFootprintViewport=vi.fn(),engine=Object.create(OpenAlgoCandleChart.prototype) as any;
  Object.assign(engine,{visible:true,disposed:false,mode:'footprint',candleDomain:domain,candleTimes:events.map(event=>event.t/1000),footprintTimes:[],footprintBars:[],footprintTotalsPanes:new Map(),callbacks:new Map(),visibleCallbacks:new Map(),stats:{draws:0},footprintActivity:{needsFrame:false},baseContextKey:'binance:perpetual:BTCUSDT:trev',eventContextKey:'event-domain',lastEventViewportDemandKey:'',lastFootprintViewportDemandKey:'',applyFootprintAnalysisSummaries:()=>{},onEventCandleViewport,onFootprintViewport,
   chart:{getVisibleLogicalRange:()=>range,dataLayer:{length:events.length,indexToTimeFloat:(index:number)=>index+1},maximizedPane:()=>null,paneCollapsed:()=>false}});
  engine.draw();engine.draw();
  expect(onEventCandleViewport).toHaveBeenCalledOnce();expect(onFootprintViewport).toHaveBeenCalledOnce();
  range.from=1;range.to=2;engine.draw();
  expect(onEventCandleViewport).toHaveBeenCalledTimes(2);expect(onFootprintViewport).toHaveBeenCalledTimes(2);
 }finally{vi.unstubAllGlobals();}
});
