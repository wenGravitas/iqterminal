import{test,expect}from'@playwright/test';
for(const theme of ['dark','light'])test(`shared visual controls remain stable in ${theme}`,async({page})=>{
 await page.addInitScript(theme=>localStorage.setItem('basis.theme.v1',theme),theme);await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
 await page.evaluate(async()=>{const p=[...(window as any).__terminal.panels.values()][0] as any,b=p.candles.at(-1),d=p.engine.drawings.add({tool:'horizontal-line',points:[{time:b.t/1000,price:b.c}],style:{color:'#12345680',lineWidth:2.5,lineStyle:'dashed'},text:{value:'Support'}});await p.openSharedDrawingSettings(d);});
 const dialog=page.locator('dialog.chart-object-settings[open]');await dialog.getByRole('tab',{name:'Style',exact:true}).click();await expect(dialog).toHaveScreenshot(`stroke-${theme}.png`,{animations:'disabled',maxDiffPixelRatio:.001});
 await dialog.getByRole('tab',{name:'Text',exact:true}).click();await expect(dialog).toHaveScreenshot(`text-${theme}.png`,{animations:'disabled',maxDiffPixelRatio:.001});
 await dialog.getByRole('tab',{name:'Style',exact:true}).click();const field=dialog.locator('[data-setting-path="style.color"]');await field.locator('.chart-color-swatch').click();await expect(field.locator('.chart-color-palette')).toHaveScreenshot(`palette-${theme}.png`,{animations:'disabled',maxDiffPixelRatio:.001});
 await field.locator('.chart-color-palette').press('Escape');await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
});
