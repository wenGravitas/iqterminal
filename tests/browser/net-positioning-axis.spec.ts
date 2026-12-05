import {test,expect} from '@playwright/test';

test('cumulative positioning labels occupy the shared right axis column',async({page})=>{
 await page.goto('/?fixture=1&fixtureTime=now');
 await page.waitForFunction(()=>[...((window as any).__terminal?.panels.values()??[])].some((p:any)=>p.candles.length>100));
 await page.evaluate(()=>{
  const p=[...(window as any).__terminal.panels.values()][0],e=p.engine;
  e.addNetPositioningPane('axis-test','price-oi',['binance'],60000);
  const candles=p.candles.slice(-30).map((c:any,i:number)=>({timeMs:c.t,venues:{binance:{venue:'binance',netLongsBtc:i%3?10:-4,netShortsBtc:i%3?-6:3,netLongsBtcDecimal:String(i%3?10:-4),netShortsBtcDecimal:String(i%3?-6:3),availableIntervals:1,unavailableIntervals:0,observations:[],qualityFlags:[]}}}));
  e.setNetPositioningSnapshot('axis-test',candles,{}, {},0);
  e.chart.timeScale.setBarSpacing(24);e.chart.timeScale.setRightOffset(2);p.scheduler.invalidate(p);
 });
 const axis=page.locator('.net-positioning-axis');
 await expect.poll(()=>axis.locator('span').count()).toBeGreaterThan(0);
 const geometry=await axis.evaluate(element=>{
  const p=[...(window as any).__terminal.panels.values()][0],e=p.engine,plot=e.chart.plotRect(e.netPositioningPaneIndex('axis-test'));
  return {left:parseFloat((element as HTMLElement).style.left),plotRight:plot.left+plot.width,width:element.getBoundingClientRect().width,top:element.getBoundingClientRect().top,paneTop:element.parentElement!.getBoundingClientRect().top};
 });
 expect(Math.abs(geometry.top-geometry.paneTop)).toBeLessThanOrEqual(1);
 expect(geometry.left).toBeCloseTo(geometry.plotRight,2);expect(geometry.width).toBeGreaterThan(0);
 await page.screenshot({path:'/tmp/net-positioning-shared-axis.png'});
 await page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].engine.removeNetPositioningPane('axis-test'));
 await expect(axis).toHaveCount(0);
});
