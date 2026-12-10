import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
test('R6 inventory and representative settings captures', async ({ page }) => {
  test.setTimeout(240000);
  const phase = process.env.IQ_R6_CAPTURE ?? 'before';
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20);
  const inventory: unknown[] = [];
  const nativeIds = ['native.daily-vwap','native.tpo','native.multi-venue-cvd','native.raw-open-interest','native.order-walls','native.orderbook-heatmap','native.liquidation-map','native.trade-bubbles','native.footprint','native.footprint-totals','native.liquidations','native.net-longs-shorts-estimated','native.effort-result','native.market-conditions','native.chart-journal'];
  for (const id of nativeIds) {
    await page.evaluate(id => { const p = [...(window as any).__terminal.panels.values()][0] as any; p.addNativeIndicator(id); p.openIndicatorSettings(p.selection.indicators.find((i: any) => i.definitionId === id)); }, id);
    const dialog = page.locator('dialog.chart-object-settings[open]'); await expect(dialog).toBeVisible();
    const tabs = await dialog.getByRole('tab').allTextContents();
    for (const tab of tabs) { await dialog.getByRole('tab', { name: tab, exact: true }).click(); inventory.push({ id, tab, labels: await dialog.locator('[role=tabpanel]:visible label').allTextContents() }); }
    if (tabs.includes('Style')) await dialog.getByRole('tab', { name: 'Style', exact: true }).click();
    await page.screenshot({ path: `artifacts/chart-settings-r6/${phase}-${id.replace('native.','')}.png` });
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  }
  await page.evaluate(() => { const p = [...(window as any).__terminal.panels.values()][0] as any; const f = p.selection.indicators.find((i: any) => i.definitionId === 'native.footprint'); if (f) p.changeIndicator(f.instanceId, { visible: false }); });
  for (const tool of ['horizontal-line','horizontal-ray','trend-line','rectangle','fib-retracement','text','callout','arrow','path','brush','long-position','short-position','date-range','price-range','fixed-range-volume-profile']) {
    const exists = await page.evaluate(async tool => { const p = [...(window as any).__terminal.panels.values()][0] as any; const bar = p.candles.at(-1); try { const d = p.engine.drawings.add({ tool, points: [{time:bar.t/1000-300,price:bar.c},{time:bar.t/1000,price:bar.c+100}], text:{value:'Support'}, style:{} }); await p.openSharedDrawingSettings(d); return true; } catch (error) { throw Error(tool + ': ' + String(error)); } }, tool);
    if (!exists) { inventory.push({ tool, unsupported: true }); continue; }
    const dialog = page.locator('dialog.chart-object-settings[open]'); await expect(dialog).toBeVisible();
    const tabs = await dialog.getByRole('tab').allTextContents();
    for (const tab of tabs) { await dialog.getByRole('tab',{name:tab,exact:true}).click(); inventory.push({tool,tab,labels:await dialog.locator('[role=tabpanel]:visible label').allTextContents()}); }
    await dialog.getByRole('tab',{name:tool==='text'?'Text':'Style',exact:true}).click();
    await page.screenshot({ path: `artifacts/chart-settings-r6/${phase}-${tool}.png` });
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  }
  await writeFile(`artifacts/chart-settings-r6/${phase}-inventory.json`,JSON.stringify(inventory,null,2));
});

test('R6 theme and viewport captures', async ({page}) => {
  const phase=process.env.IQ_R6_CAPTURE??'before';
  for(const theme of ['dark','light']) {
    await page.addInitScript(theme=>localStorage.setItem('basis.theme.v1',theme),theme);
    await page.setViewportSize({width:1366,height:900});
    await page.goto('/?fixture=1&fixtureTime=now');
    await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
    await page.evaluate(async()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.addNativeIndicator('native.tpo');await p.openIndicatorSettings(p.selection.indicators.find((i:any)=>i.definitionId==='native.tpo'));});
    const dialog=page.locator('dialog.chart-object-settings[open]');await expect(dialog).toBeVisible();await dialog.getByRole('tab',{name:'Style',exact:true}).click();
    await page.screenshot({path:`artifacts/chart-settings-r6/${phase}-tpo-${theme}-desktop.png`});
    await page.setViewportSize({width:460,height:700});await page.screenshot({path:`artifacts/chart-settings-r6/${phase}-tpo-${theme}-small.png`});
    const bounds=await dialog.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(0);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(461);
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  }
});

test('R6 shipped scripts, moving average and legacy positioning audit',async({page})=>{
  test.setTimeout(180000);const phase=process.env.IQ_R6_CAPTURE??'before';
  await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
  const panel=page.locator('.candle-panel').first();const inventory=[];
  for(const name of ['EMA overlay','Volume','Binance depth band']){
    await panel.getByRole('button',{name:'Indicators',exact:true}).click();const picker=panel.getByRole('dialog',{name:'Add an indicator',exact:true});await picker.getByRole('button',{name:`Add ${name}`,exact:true}).click();await picker.getByRole('button',{name:'Done',exact:true}).click();
    await page.waitForFunction(name=>([...(window as any).__terminal.panels.values()][0] as any).studyHost.views().some((v:any)=>v.title===name),name);
    await page.evaluate(async name=>{const p=[...(window as any).__terminal.panels.values()][0] as any;const v=p.studyHost.views().find((v:any)=>v.title===name);await p.openAttachmentSettings(v.attachmentId);},name);
    const dialog=page.locator('dialog.chart-object-settings[open]');await expect(dialog).toBeVisible();for(const tab of await dialog.getByRole('tab').allTextContents()){await dialog.getByRole('tab',{name:tab,exact:true}).click();inventory.push({name,tab,labels:await dialog.locator('[role=tabpanel]:visible label').allTextContents()});}
    if(await dialog.getByRole('tab',{name:'Style',exact:true}).count())await dialog.getByRole('tab',{name:'Style',exact:true}).click();await page.screenshot({path:`artifacts/chart-settings-r6/${phase}-script-${name.toLowerCase().replaceAll(' ','-')}.png`});await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  }
  await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return p.compositionOutputChoices().some((c:any)=>c.output.available&&c.output.instanceId.includes(''));});
  await page.evaluate(async()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;const source=p.compositionOutputChoices().find((c:any)=>c.output.available&&c.output.composable!==false);if(!source)throw Error('No numeric source');if(p.addCompositionSma(source.output,{length:20,color:'#63c7b2'})!==true)throw Error('SMA add failed');await p.openCompositionSma(undefined,p.selection.indicators.find((i:any)=>i.definitionId==='native.composition-sma'));});
  const dialog=page.locator('dialog.chart-object-settings[open]');await expect(dialog).toBeVisible();await dialog.getByRole('tab',{name:'Style',exact:true}).click();await page.screenshot({path:`artifacts/chart-settings-r6/${phase}-moving-average.png`});inventory.push({name:'Moving average',labels:await dialog.locator('[role=tabpanel]:visible label').allTextContents()});await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  for(const id of ['native.net-longs-estimated','native.net-shorts-estimated']){await page.evaluate(async id=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.addNativeIndicator(id);await p.openSharedIndicatorSettings(p.selection.indicators.find((i:any)=>i.definitionId===id)??p.selection.indicators.find((i:any)=>i.definitionId==='native.net-longs-shorts-estimated')); },id);await expect(dialog).toBeVisible();await dialog.getByRole('tab',{name:'Style',exact:true}).click();await page.screenshot({path:`artifacts/chart-settings-r6/${phase}-${id.slice(7)}.png`});inventory.push({id,labels:await dialog.locator('[role=tabpanel]:visible label').allTextContents()});await dialog.getByRole('button',{name:'Cancel',exact:true}).click();}
  await writeFile(`artifacts/chart-settings-r6/${phase}-additional-inventory.json`,JSON.stringify(inventory,null,2));
});
