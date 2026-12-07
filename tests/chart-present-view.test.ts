import {test,expect} from 'vitest';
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
