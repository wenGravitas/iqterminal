import {test,expect} from 'vitest';
import {LiquidationMapRouter,OI_INSTRUMENT} from '../src/feed/liquidation-map-router';
import {mapSettings,type MapBatch} from '../src/liquidation-map/model';
const view={priceFrom:50000,priceTo:70000,width:800,height:600};
test('OI Follow chart refuses unsupported instruments without fetching a substitute',()=>{
 const events:MapBatch[]=[];let calls=0;const router=new LiquidationMapRouter(true,b=>events.push(b),async()=>{calls++;throw Error('Unexpected request');});
 try{router.subscribe('a',0,300000,mapSettings({model:'estimated-oi'}),view,'bybit:bybit-linear:linear-perpetual:BTCUSDT');expect(events[0].error).toContain('Follow chart');expect(calls).toBe(0);}finally{router.dispose();}
});
test('OI requests use an isolated route and never retry the incumbent model',async()=>{
 const paths:string[]=[],events:MapBatch[]=[];const router=new LiquidationMapRouter(true,b=>events.push(b),async(input)=>{paths.push(String(input));return new Response('{}',{status:503});});
 try{router.subscribe('a',0,300000,mapSettings({model:'estimated-oi'}),view,OI_INSTRUMENT);await new Promise(r=>setTimeout(r,20));expect(paths.length).toBe(1);expect(paths[0]).toContain('/liquidation-map/oi/manifest?');expect(events.some(b=>b.error)).toBe(true);}finally{router.dispose();}
});
