import {test,expect,type Page} from '@playwright/test';
import {setSettingColor,chooseSetting} from './settings-actions';
async function ready(page:Page){await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);}
async function drawing(page:Page,tool='horizontal-line'){
  return page.evaluate(async tool=>{const p=[...(window as any).__terminal.panels.values()][0] as any,b=p.candles.at(-1),d=p.engine.drawings.add({tool,points:[{time:b.t/1000,price:b.c},{time:b.t/1000+60,price:b.c+40}],style:{color:'#12345680',lineWidth:2.5},text:{value:'Support'}});await p.openSharedDrawingSettings(d);return d;},tool);
}
test('visual colour, alpha, recent/custom colours, stroke menus and popover keyboard keep one transaction',async({page})=>{
  await ready(page);const before=await drawing(page);const dialog=page.locator('dialog.chart-object-settings[open]');const color=dialog.locator('[data-setting-path="style.color"]');
  await expect(color).toHaveAttribute('data-value','#12345680');await expect(color.locator('input[type=text]')).not.toBeVisible();
  await color.locator('.chart-color-swatch').click();const palette=color.locator('.chart-color-palette');await expect(palette).toBeVisible();
  await page.screenshot({path:'artifacts/chart-settings-r6/after-colour-palette.png'});
  await palette.getByRole('button',{name:'Colour #58a65c',exact:true}).click();await expect(color).toHaveAttribute('data-value','#58a65c80');
  await palette.press('Escape');await expect(palette).not.toBeVisible();await expect(dialog).toBeVisible();
  await setSettingColor(color,'#abcdef80');await color.locator('.chart-color-swatch').click();
  await palette.getByRole('button',{name:'Save custom colour',exact:true}).click();
  // Names are inherited from the native tool schema; keyboard exercise uses the explicit range.
  const alpha=palette.locator('input[type=range]');await alpha.press('Home');await alpha.press('ArrowRight');await expect(color).toHaveAttribute('data-value','#abcdef03');
  await alpha.press('Escape');await color.locator('.chart-color-swatch').click();
  await expect(palette.getByRole('button',{name:'Recent #abcdef03',exact:true})).toBeVisible();
  await expect(palette.getByRole('button',{name:'Custom #abcdef80',exact:true})).toBeVisible();
  await palette.press('Escape');
  const width=dialog.locator('[data-setting-path="style.lineWidth"]');await width.locator(':scope > button').click();await page.screenshot({path:'artifacts/chart-settings-r6/after-thickness-menu.png'});await width.locator('.chart-choice-menu').getByRole('button',{name:'3 px',exact:true}).click();
  const pattern=dialog.locator('[data-setting-path="style.lineStyle"]');await pattern.locator(':scope > button').click();await page.screenshot({path:'artifacts/chart-settings-r6/after-pattern-menu.png'});await pattern.locator('.chart-choice-menu').getByRole('button',{name:'Dotted',exact:true}).click();
  expect(await page.evaluate(id=>([...(window as any).__terminal.panels.values()][0] as any).engine.drawings.get(id),before.id)).toEqual(before);
  await dialog.getByRole('button',{name:'OK',exact:true}).click();
  const after=await page.evaluate(id=>([...(window as any).__terminal.panels.values()][0] as any).engine.drawings.get(id),before.id);expect(after.style).toMatchObject({color:'#abcdef03',lineWidth:3,lineStyle:'dotted'});
  await page.evaluate(()=>{([...(window as any).__terminal.panels.values()][0] as any).engine.drawings.undo();});
  expect(await page.evaluate(id=>([...(window as any).__terminal.panels.values()][0] as any).engine.drawings.get(id),before.id)).toEqual(before);
});
test('text formatting, conditional background and opacity preserve drafts across tabs',async({page})=>{
  await ready(page);const before=await drawing(page,'text');const dialog=page.locator('dialog.chart-object-settings[open]');await dialog.getByRole('tab',{name:'Text',exact:true}).click();
  await chooseSetting(dialog.locator('[data-setting-path="text.fontSize"]'),'14');await dialog.getByRole('button',{name:'Bold',exact:true}).click();await dialog.getByRole('button',{name:'Italic',exact:true}).click();
  await expect(dialog.locator('[data-setting-path="text.backgroundColor"]')).not.toBeVisible();await dialog.getByLabel('Background',{exact:true}).check();await expect(dialog.locator('[data-setting-path="text.backgroundColor"]')).toBeVisible();
  const slider=dialog.locator('[data-setting-path="text.backgroundOpacity"] input[type=range]');await slider.press('Home');await slider.press('ArrowRight');await expect(slider).toHaveAttribute('aria-valuetext','1%');
  await page.screenshot({path:'artifacts/chart-settings-r6/after-text-formatting.png'});
  await dialog.getByRole('tab',{name:'Visibility',exact:true}).click();await page.screenshot({path:'artifacts/chart-settings-r6/after-timeframe-visibility.png'});
  await dialog.getByRole('tab',{name:'Text',exact:true}).click();await expect(dialog.getByRole('button',{name:'Bold',exact:true})).toHaveAttribute('aria-pressed','true');
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();expect(await page.evaluate(id=>([...(window as any).__terminal.panels.values()][0] as any).engine.drawings.get(id),before.id)).toEqual(before);
});
test('advanced controls disclose analysis and retain the template actions',async({page})=>{
  await ready(page);await page.evaluate(async()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.addNativeIndicator('native.effort-result');await p.openIndicatorSettings(p.selection.indicators.find((i:any)=>i.definitionId==='native.effort-result'));});
  const dialog=page.locator('dialog.chart-object-settings[open]');const advanced=dialog.locator('.chart-settings-advanced');await expect(advanced).not.toHaveAttribute('open','');await advanced.locator('summary').click();await expect(advanced).toHaveAttribute('open','');
  await page.screenshot({path:'artifacts/chart-settings-r6/after-advanced.png'});
  await expect(dialog.getByLabel('Template',{exact:true})).toContainText('Reset to factory defaults');await expect(dialog.getByLabel('Template',{exact:true})).toContainText('Save as user default');
  await page.screenshot({path:'artifacts/chart-settings-r6/after-template-dropdown.png'});await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
});
test('palette remains within a small viewport and Escape leaves the settings open',async({page})=>{
  await page.setViewportSize({width:460,height:700});await ready(page);await drawing(page);const dialog=page.locator('dialog.chart-object-settings[open]'),color=dialog.locator('[data-setting-path="style.color"]');await color.locator('.chart-color-swatch').click();const palette=color.locator('.chart-color-palette');const bounds=await palette.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(460);expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(700);
  await page.screenshot({path:'artifacts/chart-settings-r6/after-palette-small.png'});await palette.press('Escape');await expect(dialog).toBeVisible();await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
});
test('slider bursts coalesce live preview and pending work cannot outlive Cancel',async({page})=>{
  await ready(page);await page.evaluate(async()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.addNativeIndicator('native.daily-vwap');await p.openSharedIndicatorSettings(p.selection.indicators.find((i:any)=>i.definitionId==='native.daily-vwap'));const session=p.sharedSettings.session,original=session.preview;(window as any).__r6PreviewCount=0;session.preview=(values:any)=>{(window as any).__r6PreviewCount++;original(values);};});
  const dialog=page.locator('dialog.chart-object-settings[open]');await dialog.getByRole('tab',{name:'Style',exact:true}).click();
  const dispatchMs=await dialog.locator('[data-setting-path="fillOpacity"] input').evaluate(input=>{const started=performance.now();for(let i=0;i<80;i++){(input as HTMLInputElement).value=String(i%31);input.dispatchEvent(new Event('input',{bubbles:true}));}return performance.now()-started;});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));expect(await page.evaluate(()=>(window as any).__r6PreviewCount)).toBe(1);await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));expect(await page.evaluate(()=>(window as any).__r6PreviewCount)).toBe(1);
  await import('node:fs/promises').then(({writeFile})=>writeFile('artifacts/chart-settings-r6/slider-coalescing.json',JSON.stringify({platform:'Raspberry Pi 5; Chromium headless SwiftShader',events:80,previews:1,dispatchMs,scope:'Synchronous input dispatch, not paint latency or FPS'},null,2)));
});
test('financial thresholds format for scanning and retain exact numerical settings',async({page})=>{
  await ready(page);const original=await page.evaluate(async()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.addNativeIndicator('native.trade-bubbles');const i=p.selection.indicators.find((i:any)=>i.definitionId==='native.trade-bubbles');await p.openIndicatorSettings(i);return structuredClone(i);});
  const dialog=page.locator('dialog.chart-object-settings[open]'),amount=dialog.getByLabel('Minimum trade size (USDT)',{exact:true});await expect(amount).toHaveValue('100,000');await amount.focus();await expect(amount).toHaveValue('100000');await amount.fill('99,000');await dialog.getByRole('button',{name:'OK',exact:true}).click();await expect(dialog).toBeVisible();await expect(dialog.getByRole('status')).toContainText('allowed range');await amount.fill('123,456.789123');await dialog.getByRole('tab',{name:'Inputs',exact:true}).click();await expect(amount).toHaveValue('123,456.789123');await page.screenshot({path:'artifacts/chart-settings-r6/after-amount-threshold.png'});await dialog.getByRole('button',{name:'OK',exact:true}).click();await expect(dialog).not.toBeVisible();const saved=await page.evaluate(id=>([...(window as any).__terminal.panels.values()][0] as any).selection.indicators.find((i:any)=>i.instanceId===id),original.instanceId);expect(saved.instanceId).toBe(original.instanceId);expect(saved.settings.minimumNotionalUsdt).toBe(123456.789123);expect(saved.settings.tiers).toEqual(original.settings.tiers);
});
