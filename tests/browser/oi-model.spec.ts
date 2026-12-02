import {test,expect} from '@playwright/test';
import {addIndicator} from './indicator-actions';
test('explicit OI fixture tooltip sums disjoint leverage and labels reconstruction',async({page})=>{
 await page.goto('/?fixture=1');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
 const panel=page.locator('.candle-panel').first();await addIndicator(panel,'Liquidation Map');
 const target=await page.evaluate(()=>{
  const p=[...(window as any).__terminal.panels.values()][0] as any,v=p.liquidationMapView,c=p.engine.chart;
  clearTimeout(v.timer);v.subscription?.dispose();v.subscription=undefined;
  const plot=c.plotRect(c.primaryPaneIndex()),scale=c.panes()[c.primaryPaneIndex()].priceScale,range=scale.priceRange(),low=Math.floor((range.min+(range.max-range.min)*.3)/100)*100,at=Date.now();
  const base={freshUntil:at+120000,low,high:low+100,quantity:3,side:'long',venue:'binance',kind:'estimated',scenario:'oi-L5',leverage:5,quote:'USDT',quoteVerified:true,nativePrice:low+50,modelVersion:'estimated-oi-v1:'+'a'.repeat(64),riskVersion:'approximation-M0.005',retirementState:'EXPLICIT TEST FIXTURE'};
  v.settings={...v.settings,venues:['binance'],minimum:0,leverage:[5,75],profile:true,profileCrosshair:false};v.primitive.settings=v.settings;
  v.primitive.profile={at,availableAt:at,revision:1,cells:[base,{...base,leverage:75,scenario:'oi-L75',quantity:7}],quality:['fixture-only']};v.status.textContent='EXPLICIT OI TEST FIXTURE · not historical or live data';v.primitive.update();
  return{x:plot.left+plot.width-10,y:plot.top+scale.priceToY(low+50)};
 });
 const bounds=(await panel.locator('.chart-stage').boundingBox())!;await page.mouse.move(bounds.x+target.x,bounds.y+target.y);
 const tooltip=panel.getByRole('tooltip');await expect(tooltip).toBeVisible();await expect(tooltip).toContainText('Total 10.0 BTC');await expect(tooltip).toContainText('5x · 3 BTC');await expect(tooltip).toContainText('75x · 7 BTC');await expect(tooltip).toContainText('Historical reconstruction is not evidence of real-time publication.');
 await page.screenshot({path:'artifacts/liquidation-heatmap-r2/fixture-tooltip.png'});
});
