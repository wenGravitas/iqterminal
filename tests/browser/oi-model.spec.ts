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

test('OI model selector persists its ladder and display controls',async({page})=>{
 await page.goto('/?fixture=1');await page.waitForFunction(()=>(window as any).__terminal?.panels.size>0);
 const panel=page.locator('.candle-panel').first();await addIndicator(panel,'Liquidation Map');
 await panel.getByRole('button',{name:'Liquidation Map settings',exact:true}).click();
 const dialog=panel.getByRole('dialog',{name:'Liquidation Map settings'});
 await dialog.getByLabel('Model type',{exact:true}).selectOption('estimated-oi');
 await expect(dialog.getByLabel('Lookback',{exact:true})).toBeHidden();
 await expect(dialog.getByLabel('Hyperliquid',{exact:true})).toBeDisabled();
 await dialog.getByRole('tab',{name:'Style',exact:true}).click();
 for(const label of ['Cumulative profile curves','Liquidation POC','Leverage totals','Stack profile by leverage']){const control=dialog.getByLabel(label,{exact:true});if(!(await control.isChecked()))await control.check();}
 await dialog.getByLabel('Project current inventory',{exact:true}).uncheck();
 await expect(dialog.getByLabel('Project current inventory',{exact:true})).not.toBeChecked();
 await page.screenshot({path:'artifacts/liquidation-heatmap-r2/settings-desktop.png'});
 await dialog.getByRole('button',{name:'OK',exact:true}).click();
 const settings=await page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].diagnostics().series.indicators.find((i:any)=>i.definitionId==='native.liquidation-map').settings);
 expect(settings.model).toBe('estimated-oi');expect(settings.leverage).toEqual([5,10,25,50,75,100]);expect(settings.projectionBars).toBe(6);expect(settings.cumulative).toBe(true);expect(settings.projected).toBe(false);
 await panel.getByRole('button',{name:'Liquidation Map settings',exact:true}).click();
 await expect(dialog.getByLabel('Hyperliquid',{exact:true})).toBeDisabled();
 await page.setViewportSize({width:600,height:720});await page.screenshot({path:'artifacts/liquidation-heatmap-r2/settings-narrow.png'});
 await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
});

test('Estimated OI template applies the grouped visible heat style to an existing map',async({page})=>{
 await page.goto('/?fixture=1');
 await page.waitForFunction(()=>(window as any).__terminal?.panels.size>0);
 const panel=page.locator('.candle-panel').first();
 await addIndicator(panel,'Liquidation Map');
 await panel.getByRole('button',{name:'Liquidation Map settings',exact:true}).click();
 const dialog=panel.getByRole('dialog',{name:'Liquidation Map settings'});
 await dialog.getByLabel('Template',{exact:true}).selectOption('estimated-oi-heat');
 await expect(dialog.getByLabel('Model type',{exact:true})).toHaveValue('estimated-oi');
 await expect(dialog.getByLabel('Price grouping (native quote)',{exact:true})).toHaveValue('50');
 await dialog.getByRole('button',{name:'OK',exact:true}).click();
 const settings=await page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].diagnostics().series.indicators.find((i:any)=>i.definitionId==='native.liquidation-map').settings);
 expect(settings).toMatchObject({model:'estimated-oi',priceWidth:50,palette:'heat',resolution:300000,units:'native-quote',opacity:.85,stackedProfile:true,cumulative:true});
});
