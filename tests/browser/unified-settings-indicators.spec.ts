import { setSettingColor } from './settings-actions';
import { test, expect } from '@playwright/test';
const nativeIds = ['native.daily-vwap','native.footprint-totals','native.tpo','native.order-walls','native.net-longs-shorts-estimated','native.orderbook-heatmap','native.liquidation-map','native.effort-result','native.market-conditions','native.liquidations','native.trade-bubbles','native.multi-venue-cvd','native.raw-open-interest','native.chart-journal'];

test('all registered native settings open in shared tabs and cancel unchanged', async ({ page }) => {
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20);
  for (const id of nativeIds) {
    const before = await page.evaluate(id => { const panel = [...(window as any).__terminal.panels.values()][0] as any; panel.addNativeIndicator(id); const saved = panel.selection.indicators.find((i: any) => i.definitionId === id); panel.openIndicatorSettings(saved); return JSON.stringify(saved); }, id);
    const dialog = page.locator('dialog.chart-object-settings[open]'); await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('tab', { name: 'Visibility', exact: true })).toBeVisible();
    await dialog.getByLabel('Template', { exact: true }).selectOption('@factory');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    const after = await page.evaluate(id => { const panel = [...(window as any).__terminal.panels.values()][0] as any; return JSON.stringify(panel.selection.indicators.find((i: any) => i.definitionId === id)); }, id);
    expect(after, id).toBe(before);
    await page.evaluate(id => { const panel = [...(window as any).__terminal.panels.values()][0] as any; const saved = panel.selection.indicators.find((i: any) => i.definitionId === id); panel.changeIndicator(saved.instanceId, { visible: false }); }, id);
  }
});

test('indicator timeframe restriction persists separately from manual visibility', async ({ page }) => {
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20);
  await page.evaluate(() => { const panel = [...(window as any).__terminal.panels.values()][0] as any; panel.addNativeIndicator('native.daily-vwap'); panel.openIndicatorSettings(panel.selection.indicators.find((i: any) => i.definitionId === 'native.daily-vwap')); });
  const dialog = page.locator('dialog.chart-object-settings[open]'); await dialog.getByRole('tab', { name: 'Visibility' }).click();
  await dialog.getByLabel('Timeframe shortcut').selectOption('current');
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  const saved = await page.evaluate(() => { const panel = [...(window as any).__terminal.panels.values()][0] as any; return panel.selection.indicators.find((i: any) => i.definitionId === 'native.daily-vwap'); });
  expect(saved.visible).toBe(true); expect(saved.timeframes.version).toBe(1);
  await page.reload();
  await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20);
  expect(await page.evaluate(() => { const panel = [...(window as any).__terminal.panels.values()][0] as any; return panel.selection.indicators.find((i: any) => i.definitionId === 'native.daily-vwap'); })).toEqual(saved);
});

test('CVD pane entry and Trade Bubbles tier editing use transactional shared settings', async ({ page }) => {
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20);
  await page.evaluate(() => { const panel = [...(window as any).__terminal.panels.values()][0] as any; panel.addNativeIndicator('native.multi-venue-cvd'); panel.cvdView.openSettings(); });
  const dialog = page.locator('dialog.chart-object-settings[open]'); await expect(dialog).toHaveAttribute('aria-label', 'Multi-Venue CVD settings');
  await dialog.getByRole('tab', { name: 'Style' }).click(); await setSettingColor(dialog.locator('[data-setting-path="color:total"]'),'#123456');
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  expect(await page.evaluate(() => ([...(window as any).__terminal.panels.values()][0] as any).selection.indicators.find((i: any) => i.definitionId === 'native.multi-venue-cvd').settings.colors.total)).toBe('#123456');
  await page.evaluate(() => { const panel = [...(window as any).__terminal.panels.values()][0] as any; panel.addNativeIndicator('native.trade-bubbles'); panel.tradeBubblesView.openSettings(); });
  await dialog.getByRole('tab', { name: 'Style' }).click();
  const count = await dialog.getByRole('button', { name: 'Remove tier', exact: true }).count();
  await dialog.getByRole('button', { name: 'Add tier', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Remove tier', exact: true })).toHaveCount(count + 1);
  await dialog.getByRole('button', { name: 'OK', exact: true }).click(); await expect(dialog).not.toBeVisible();
  expect(await page.evaluate(() => ([...(window as any).__terminal.panels.values()][0] as any).selection.indicators.find((i: any) => i.definitionId === 'native.trade-bubbles').settings.tiers.length)).toBe(count + 1);
});

test('script timeframe hiding preserves manual state and revision pins', async ({ page }) => {
  await page.goto('/?fixture=1&fixtureTime=now');
  const panel = page.locator('.candle-panel').first();
  await panel.getByRole('button', { name: 'Indicators', exact: true }).click();
  const picker = panel.getByRole('dialog', { name: 'Add an indicator', exact: true });
  await picker.getByRole('button', { name: 'Add Volume', exact: true }).click();
  await picker.getByRole('button', { name: 'Done', exact: true }).click();
  await page.waitForFunction(() => { const p = [...(window as any).__terminal.panels.values()][0] as any; return p.studyHost.views().some((s: any) => s.scriptId === 'builtin.volume-histogram' && s.numericOutputs[0]?.available); });
  const initial = await page.evaluate(() => { const p = [...(window as any).__terminal.panels.values()][0] as any; const instance = p.selection.indicators.find((i: any) => i.definitionId === 'script:builtin.volume-histogram'); p.openIndicatorSettings(instance); return instance; });
  const dialog = page.locator('dialog.chart-object-settings[open]');
  await dialog.getByRole('tab', { name: 'Visibility' }).click();
  await dialog.getByLabel('Timeframe shortcut').selectOption('current'); await dialog.getByRole('button', { name: 'OK', exact: true }).click(); await expect(dialog).not.toBeVisible();
  await panel.getByLabel('Timeframe', { exact: true }).selectOption('5m');
  await expect.poll(() => page.evaluate(id => { const p = [...(window as any).__terminal.panels.values()][0] as any; return p.studyHost.apiForAttachment(id)?.visible(); }, initial.instanceId)).toBe(false);
  expect(await page.evaluate(id => { const p = [...(window as any).__terminal.panels.values()][0] as any; return p.selection.indicators.find((i: any) => i.instanceId === id).visible; }, initial.instanceId)).toBe(true);
  await panel.getByLabel('Timeframe', { exact: true }).selectOption('1m');
  await expect.poll(() => page.evaluate(id => { const p = [...(window as any).__terminal.panels.values()][0] as any; return p.studyHost.apiForAttachment(id)?.visible(); }, initial.instanceId)).toBe(true);
  expect(await page.evaluate(id => { const p = [...(window as any).__terminal.panels.values()][0] as any; return p.selection.indicators.find((i: any) => i.instanceId === id).script.revisionId; }, initial.instanceId)).toBe(initial.script.revisionId);
});

test('configured alerts retain calculation while timeframe-restricted panes stop painting', async ({ page }) => {
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20);
  const state = await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0] as any;
    const timeframes = { version: 1, groups: { minutes: { enabled: false, min: 1, max: 15 }, hours: { enabled: false, min: 1, max: 4 } } };
    p.addNativeIndicator('native.market-conditions');
    let i = p.selection.indicators.find((i: any) => i.definitionId === 'native.market-conditions');
    p.changeIndicator(i.instanceId, { settings: { ...i.settings, alertEvents: ['expansion'] }, timeframes });
    const conditions = { retained: !!p.conditionsView, visible: p.conditionsView?.visible, collapsed: p.engine.chart.paneCollapsed(p.conditionsView.paneIndex()) };
    p.addNativeIndicator('native.liquidations'); i = p.selection.indicators.find((i: any) => i.definitionId === 'native.liquidations');
    p.changeIndicator(i.instanceId, { settings: { ...i.settings, burst: { ...i.settings.burst, alerts: true } }, timeframes });
    return { conditions, liquidations: { retained: !!p.liquidationsView, visible: p.liquidationsView?.visible, collapsed: p.engine.chart.paneCollapsed(p.liquidationsView.paneIndex()) } };
  });
  expect(state.conditions).toEqual({ retained: true, visible: false, collapsed: true });
  expect(state.liquidations).toEqual({ retained: true, visible: false, collapsed: true });
});

test('Footprint remains a chart type and source provenance is available', async ({ page }) => {
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20);
  await page.evaluate(() => { const p = [...(window as any).__terminal.panels.values()][0] as any; p.addNativeIndicator('native.raw-open-interest'); p.openIndicatorSettings(p.selection.indicators.find((i: any) => i.definitionId === 'native.raw-open-interest')); });
  const dialog = page.locator('dialog.chart-object-settings[open]');
  await expect(dialog.getByText('Source and coverage details', { exact: true }).last()).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.evaluate(() => { const p = [...(window as any).__terminal.panels.values()][0] as any; p.addNativeIndicator('native.footprint'); p.openFootprintSettings(); });
  await expect(dialog).toHaveAttribute('aria-label', 'Footprint settings');
  await expect(dialog.getByRole('tab', { name: 'Visibility', exact: true })).toHaveCount(0);
  await dialog.getByRole('tab', { name: 'Style', exact: true }).click();
  await dialog.getByRole('button',{name:'Display mode: Delta profile',exact:true}).click();
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  const value = await page.evaluate(() => { const p = [...(window as any).__terminal.panels.values()][0] as any; return { type: p.selection.type, view: p.selection.footprint }; });
  expect(value.type).toBe('footprint'); expect(value.view.displayMode).toBe('delta'); expect(value.view.cellStyle).toBe('profile');
});

 test('Footprint hide and show restores the rendering surface', async ({ page }) => {
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20);
  const state = await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0] as any;
    p.addNativeIndicator('native.footprint');
    const id = p.selection.indicators.find((i: any) => i.definitionId === 'native.footprint').instanceId;
    p.changeIndicator(id, { visible: false });
    const hidden = p.engine.displayMode;
    p.changeIndicator(id, { visible: true });
    return { hidden, mode: p.engine.displayMode, surface: p.engine.footprintSurfaceMounted };
  });
  expect(state).toEqual({ hidden: 'candle', mode: 'footprint', surface: true });
});
