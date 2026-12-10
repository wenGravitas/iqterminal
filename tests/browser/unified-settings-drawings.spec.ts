import {selectChartInterval} from './interval-actions';
import { test, expect } from '@playwright/test';
test('all exposed drawing adapters preserve geometry; independent timeframe groups persist', async ({ page }) => {
  test.setTimeout(90000);
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20);
  const panel = page.locator('.candle-panel').first(), dialog = panel.getByRole('dialog', { name: 'Drawing settings', exact: true });
  const tools = ['horizontal-line', 'horizontal-ray', 'trend-line', 'rectangle', 'fib-retracement', 'text', 'callout', 'long-position', 'short-position', 'date-range', 'price-range', 'arrow', 'path', 'brush', 'fixed-range-volume-profile'];
  for (const tool of tools) {
    const before = await page.evaluate(tool => { const p = [...(window as any).__terminal.panels.values()][0] as any, last = p.candles.at(-1); const d = p.engine.drawings.add({ tool, points: [{ time: last.t / 1000 - 600, price: last.c }, { time: last.t / 1000, price: last.c + 100 }], style: {}, text: { value: 'Keep authored text' } }); p.openDrawingSettings(d.id); return d; }, tool);
    await expect(dialog, tool).toBeVisible();
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    await expect(dialog, `${tool}: ${await panel.locator('.chart-object-settings .dialog-status').textContent()}`).not.toBeVisible();
    const after = await page.evaluate(id => { const p = [...(window as any).__terminal.panels.values()][0] as any; return p.engine.drawings.get(id); }, before.id);
    expect(after).toEqual(before);
  }
  const id = await page.evaluate(() => { const p = [...(window as any).__terminal.panels.values()][0] as any, id = p.engine.drawings.drawings()[0].id; p.openDrawingSettings(id); return id; });
  await dialog.getByRole('tab', { name: 'Visibility', exact: true }).click();
  await dialog.getByLabel('minutes maximum', { exact: true }).fill('15');
  await dialog.getByLabel('hours minimum', { exact: true }).fill('4');
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  const state = () => page.evaluate(id => { const p = [...(window as any).__terminal.panels.values()][0] as any; return { hidden: p.engine.drawings.hiddenOnInterval().includes(id), drawing: p.engine.drawings.get(id) }; }, id);
  expect((await state()).hidden).toBe(false);
  for (const [interval, hidden] of [['1h', true], ['4h', false], ['15m', false]] as const) {
    await selectChartInterval(panel,interval); await expect.poll(async () => (await state()).hidden).toBe(hidden);
    expect((await state()).drawing.visible).not.toBe(false);
  }
  await page.reload(); await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20);
  expect((await state()).drawing.props.iqterminalTimeframes.groups.hours.min).toBe(4);
});

test('coordinates and Fibonacci levels edit transactionally in a responsive dialog', async ({ page }) => {
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20);
  const before = await page.evaluate(() => { const p = [...(window as any).__terminal.panels.values()][0] as any, last = p.candles.at(-1); const d = p.engine.drawings.add({ tool: 'fib-retracement', points: [{ time: last.t / 1000 - 600, price: last.c }, { time: last.t / 1000, price: last.c + 100 }], style: {} }); p.openDrawingSettings(d.id); return d; });
  const dialog = page.getByRole('dialog', { name: 'Drawing settings', exact: true });
  await dialog.getByRole('tab', { name: 'Coordinates', exact: true }).click();
  await dialog.getByLabel('Price 1', { exact: true }).fill(String(before.points[0].price + 1));
  await dialog.getByLabel('Anchor time 1', { exact: true }).fill(new Date((before.points[0].time+.5)*1000).toISOString().slice(0,23).replace(/0+$/, ''));
  await dialog.getByRole('tab', { name: 'Levels', exact: true }).click();
  await dialog.getByLabel('Level 1 label', { exact: true }).fill('Origin');
  await dialog.getByLabel('Level 2 enabled', { exact: true }).uncheck();
  await page.screenshot({ path: 'artifacts/unified-chart-settings/r2-levels-desktop.png' });
  await page.setViewportSize({ width: 390, height: 720 });
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox(); expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'artifacts/unified-chart-settings/r2-levels-narrow.png' });
  await dialog.getByRole('button', { name: 'OK', exact: true }).click(); await expect(dialog).not.toBeVisible();
  const after = await page.evaluate(id => { const p = [...(window as any).__terminal.panels.values()][0] as any; return p.engine.drawings.get(id); }, before.id);
  expect(after.points[0]).toEqual({ ...before.points[0], price: before.points[0].price + 1, time: before.points[0].time + .5 });
  expect(after.style.levels[0].label).toBe('Origin'); expect(after.style.levels[1].enabled).toBe(false);
  await page.evaluate(() => ([...(window as any).__terminal.panels.values()][0] as any).engine.drawings.undo());
  expect(await page.evaluate(id => ([...(window as any).__terminal.panels.values()][0] as any).engine.drawings.get(id), before.id)).toEqual(before);
});
