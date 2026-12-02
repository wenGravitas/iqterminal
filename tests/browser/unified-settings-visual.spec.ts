import { test, expect } from '@playwright/test';
test('finished settings and template management fit desktop and narrow dark and light views',async({page})=>{
  await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
  await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.addNativeIndicator('native.tpo');p.addNativeIndicator('native.daily-vwap');const repo=p.indicatorTemplates();const id=repo.save('Auction setup',{collection:p.captureIndicatorTemplate()});repo.edit(id,{favorite:true});p.addNativeIndicator('native.footprint-totals');repo.save('Auction with totals',{collection:p.captureIndicatorTemplate()});});
  for(const theme of ['dark','light']){
    await page.evaluate(theme=>localStorage.setItem('basis.theme.v1',theme),theme);await page.reload();await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
    for(const width of [1366,390]){
      await page.setViewportSize({width,height:width===390?844:900});
      await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.openIndicatorSettings(p.selection.indicators.find((i:any)=>i.definitionId==='native.tpo'));});
      const dialog=page.locator('dialog.chart-object-settings[open]');await dialog.getByRole('tab',{name:'Style',exact:true}).click();
      const bounds=await dialog.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(width+1);
      expect(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
      await page.screenshot({path:`artifacts/unified-chart-settings/r5-${theme}-${width}-settings.png`});await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
      await page.locator('.candle-panel').first().getByRole('button',{name:'Indicator templates',exact:true}).click();await page.getByRole('button',{name:'Manage templates…',exact:true}).click();
      const manager=page.getByRole('dialog',{name:'Manage indicator templates',exact:true});await expect(manager).toBeVisible();
      expect(await manager.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);await page.screenshot({path:`artifacts/unified-chart-settings/r5-${theme}-${width}-templates.png`});
      await manager.getByLabel('Search templates',{exact:true}).fill('with totals');await expect(manager.locator('.indicator-template-row')).toHaveCount(1);await page.keyboard.press('Escape');await expect(manager).not.toBeVisible();
    }
  }
});
