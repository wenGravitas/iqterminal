import{test,expect}from'@playwright/test';
import{addIndicator}from'./indicator-actions';
test('prepared history settings explain viewport coverage and preserve scenario controls',async({page})=>{
 test.skip(process.env.IQ_HEATMAP_SETTINGS!=='1','Explicit installed candidate UI check');
 await page.goto('/');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]].length>0);
 const panel=page.locator('.candle-panel').first();await addIndicator(panel,'Liquidation Map');
 const before=await page.evaluate(()=>([...(window as any).__terminal.panels.values()][0] as any).liquidationMapView.settings.lookback);
 for(const [width,height,name]of[[1920,1080,'desktop'],[390,844,'narrow']]as const){
  await page.setViewportSize({width,height});await panel.getByRole('button',{name:'Liquidation Map settings',exact:true}).click();
  const dialog=panel.getByRole('dialog',{name:'Liquidation Map settings'});await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Lookback (ms)',{exact:true})).toHaveCount(0);
  await expect(dialog.getByText(/History follows the visible chart range/)).toBeVisible();
  await expect(dialog.getByLabel('Colour maximum (0 = stable scale)',{exact:true})).toBeVisible();
  await dialog.getByRole('button',{name:'Scalping scenarios',exact:true}).click();
  for(const leverage of[3,5,10,25,50,100])await expect(dialog.getByLabel(`${leverage}x model scenario`,{exact:true})).toBeChecked({checked:leverage>=25});
  const bounds=await dialog.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width);
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await dialog.getByText(/History follows the visible chart range/).scrollIntoViewIfNeeded();await page.screenshot({path:`artifacts/liquidation-heatmap-r1/settings-${name}.png`});
  await dialog.getByRole('button',{name:'Apply',exact:true}).click();await expect(dialog).not.toBeVisible();
  const saved=await page.evaluate(()=>([...(window as any).__terminal.panels.values()][0] as any).liquidationMapView.settings);expect(saved.leverage).toEqual([25,50,100]);expect(saved.lookback).toBe(before);
 }
});
