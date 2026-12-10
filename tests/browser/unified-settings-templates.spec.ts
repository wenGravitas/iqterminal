import { setSettingColor } from './settings-actions';
import { test, expect, type Page } from '@playwright/test';
async function ready(page: Page) { await page.goto('/?fixture=1&fixtureTime=now'); await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20); }
const dialogSelector='dialog.chart-object-settings[open]';
test('individual preset saves draft, applies without replacing identity and defaults affect only new instances',async({page})=>{
  await ready(page);
  const original=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.addNativeIndicator('native.daily-vwap');const i=p.selection.indicators.find((i:any)=>i.definitionId==='native.daily-vwap');p.openIndicatorSettings(i);return i;});
  const dialog=page.locator(dialogSelector);await dialog.getByRole('tab',{name:'Style',exact:true}).click();await setSettingColor(dialog.locator('[data-setting-path="lineColor"]'),'#123456');
  await dialog.getByLabel('Template',{exact:true}).selectOption('save-default');await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  expect(await page.evaluate(id=>([...(window as any).__terminal.panels.values()][0] as any).selection.indicators.find((i:any)=>i.instanceId===id),original.instanceId)).toEqual(original);
  await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.removeIndicatorInstance('native.daily-vwap');p.addNativeIndicator('native.daily-vwap');p.openIndicatorSettings(p.selection.indicators.find((i:any)=>i.definitionId==='native.daily-vwap'));});
  await dialog.getByRole('tab',{name:'Style',exact:true}).click();await expect(dialog.locator('[data-setting-path="lineColor"]')).toHaveAttribute('data-value','#123456');
  await dialog.getByLabel('Template',{exact:true}).selectOption('@factory');
  await dialog.getByRole('button',{name:'OK',exact:true}).click();
  await page.reload();await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('iqterminal:indicator-templates:v1')!).records[0].preset.settings.lineColor)).toBe('#123456');
});

test('header saves collection, replaces target only, preserves drawings and supports undo redo',async({page})=>{
  test.setTimeout(60000);
  await ready(page);
  await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.addNativeIndicator('native.daily-vwap');p.addNativeIndicator('native.footprint-totals');const b=p.candles.at(-1);p.engine.drawings.add({tool:'horizontal-line',points:[{time:b.t/1000,price:b.c}],style:{color:'#123456',width:1}});});
  const before=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return {drawings:p.engine.drawings.toJSON(),series:{venue:p.selection.venue,interval:p.selection.interval},ids:p.selection.indicators.map((i:any)=>i.instanceId)};});
  await page.locator('.candle-panel').first().getByRole('button',{name:'Indicator templates',exact:true}).click();await page.getByRole('button',{name:'Save indicator template…',exact:true}).click();
  const save=page.getByRole('dialog',{name:'Save indicator template settings',exact:true});await save.getByLabel('Template name',{exact:true}).fill('Auction');await save.getByRole('button',{name:'OK',exact:true}).click();await expect(save).not.toBeVisible();
  await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.addNativeIndicator('native.tpo');});
  await page.locator('.candle-panel').first().getByRole('button',{name:'Indicator templates',exact:true}).click();await page.getByRole('dialog',{name:'Indicator templates',exact:true}).getByRole('button',{name:'Auction',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Indicator templates',exact:true})).not.toBeVisible();
  const after=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return {drawings:p.engine.drawings.toJSON(),series:{venue:p.selection.venue,interval:p.selection.interval},ids:p.selection.indicators.map((i:any)=>i.instanceId),definitions:p.selection.indicators.map((i:any)=>i.definitionId)};});
  expect(after.drawings).toEqual(before.drawings);expect(after.series).toEqual(before.series);expect(after.definitions).not.toContain('native.tpo');expect(after.ids).not.toEqual(before.ids);
  await page.locator('.candle-panel').first().getByRole('button',{name:'Indicator templates',exact:true}).click();await page.getByRole('button',{name:'Undo indicator template',exact:true}).click();await expect(page.getByRole('dialog',{name:'Indicator templates',exact:true})).not.toBeVisible();
  expect(await page.evaluate(()=>([...(window as any).__terminal.panels.values()][0] as any).selection.indicators.some((i:any)=>i.definitionId==='native.tpo'))).toBe(true);
  await page.locator('.candle-panel').first().getByRole('button',{name:'Indicator templates',exact:true}).click();await page.getByRole('button',{name:'Redo indicator template',exact:true}).click();await expect(page.getByRole('dialog',{name:'Indicator templates',exact:true})).not.toBeVisible();
  expect(await page.evaluate(()=>([...(window as any).__terminal.panels.values()][0] as any).selection.indicators.some((i:any)=>i.definitionId==='native.tpo'))).toBe(false);
});

test('template validation and application failure retain previous chart configuration',async({page})=>{
  await ready(page);
  const result=await page.evaluate(async()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.addNativeIndicator('native.daily-vwap');const before=structuredClone(p.selection.indicators);const c=p.captureIndicatorTemplate();c.indicators[0].settingsVersion=99;let error='';try{await p.applyIndicatorTemplate(c);}catch(e){error=String(e);}return {before,after:p.selection.indicators,error};});
  expect(result.after).toEqual(result.before);expect(result.error).toContain('Unsupported settings version');
});

test('collection restores composed script outputs, exact revision and shared pane placement',async({page})=>{
  await ready(page);const panel=page.locator('.candle-panel').first();await panel.getByRole('button',{name:'Indicators',exact:true}).click();const picker=panel.getByRole('dialog',{name:'Add an indicator',exact:true});await picker.getByRole('button',{name:'Add Volume',exact:true}).click();await picker.getByRole('button',{name:'Done',exact:true}).click();
  await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return p.studyHost.views().some((s:any)=>s.scriptId==='builtin.volume-histogram'&&s.numericOutputs[0]?.available);});
  const result=await page.evaluate(async()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;const source=p.studyHost.views().find((s:any)=>s.scriptId==='builtin.volume-histogram');const added=p.addCompositionSma(source.numericOutputs[0],{length:5,color:'#123456'});if(added!==true)throw Error(String(added));const before=p.captureIndicatorTemplate();await p.applyIndicatorTemplate(before);return {before,after:p.captureIndicatorTemplate(),views:p.studyHost.views().map((v:any)=>({id:v.attachmentId,revision:v.revisionId,outputs:v.numericOutputs})),panes:p.engine.chart.panes().length};});
  const oldScript=result.before.indicators.find((i:any)=>i.script)!;const newScript=result.after.indicators.find((i:any)=>i.script)!;const sma=result.after.indicators.find((i:any)=>i.definitionId==='native.composition-sma')!;
  expect(newScript.instanceId).not.toBe(oldScript.instanceId);expect(newScript.script.revisionId).toBe(oldScript.script.revisionId);expect(sma.numericInputs.source.instanceId).toBe(newScript.instanceId);expect(sma.paneId).toBe(newScript.paneId);expect(result.views.map((v:any)=>v.id)).toEqual([newScript.instanceId]);
  await expect.poll(()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;const sma=p.selection.indicators.find((i:any)=>i.definitionId==='native.composition-sma');return p.outputRegistry.outputsForOwner(sma.instanceId).some((o:any)=>o.available);})).toBe(true);
});

test('script startup failure rolls back collection and keeps immutable pins',async({page})=>{
  await ready(page);const panel=page.locator('.candle-panel').first();await panel.getByRole('button',{name:'Indicators',exact:true}).click();const picker=panel.getByRole('dialog',{name:'Add an indicator',exact:true});await picker.getByRole('button',{name:'Add Volume',exact:true}).click();await picker.getByRole('button',{name:'Done',exact:true}).click();
  await page.waitForFunction(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;return p.studyHost.views().some((s:any)=>s.numericOutputs[0]?.available);});
  const result=await page.evaluate(async()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;const before=structuredClone(p.selection.indicators),c=p.captureIndicatorTemplate(),apply=p.studyHost.apply.bind(p.studyHost);let once=true,error='';p.studyHost.apply=(draft:any)=>{if(once){once=false;return Promise.reject(Error('Injected worker startup failure'));}return apply(draft);};try{await p.applyIndicatorTemplate(c);}catch(e){error=String(e);}finally{p.studyHost.apply=apply;}return {before,after:p.selection.indicators,pins:p.studyHost.pins(),error,undo:p.indicatorTemplateUndo.length};});
  expect(result.error).toContain('Injected worker startup failure');expect(result.after).toEqual(result.before);expect(result.pins[0].revisionId).toBe(result.before[0].script.revisionId);expect(result.undo).toBe(0);
});

test('template preserves native pane proportions across reload',async({page})=>{
  await ready(page);
  const result=await page.evaluate(async()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.addNativeIndicator('native.footprint-totals');const i=p.selection.indicators.find((i:any)=>i.definitionId==='native.footprint-totals'),index=p.indicatorPaneIndex(i);p.engine.chart.setPaneWeight(index,.37);const saved=p.captureIndicatorTemplate();await p.applyIndicatorTemplate(saved);const restored=p.selection.indicators.find((i:any)=>i.definitionId==='native.footprint-totals');return {saved:saved.paneLayout,weight:p.engine.chart.paneWeight(p.indicatorPaneIndex(restored))};});
  expect(result.weight).toBeCloseTo(.37,4);await page.reload();await page.waitForFunction(()=>[...(window as any).__terminal?.panels.values()??[]][0]?.diagnostics().bars>20);
  await expect.poll(()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;const i=p.selection.indicators.find((i:any)=>i.definitionId==='native.footprint-totals');return i?p.engine.chart.paneWeight(p.indicatorPaneIndex(i)):null;})).toBeCloseTo(.37,4);
});
