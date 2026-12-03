import { test, expect, type Page } from '@playwright/test';
import { addIndicator } from './indicator-actions';
import { selectTheme } from './footer-actions';

test.use({ storageState: { cookies: [], origins: [] } });

const state = (page: Page) => page.evaluate(() => {
  const panel = [...(window as any).__terminal.panels.values()][0], engine = panel.engine, chart = engine.chart;
  const totals = engine.footprintTotalsDiagnostics()[0];
  const stage = document.querySelector('.chart-stage')!.getBoundingClientRect();
  const headers = [...document.querySelectorAll<HTMLElement>('.pane-indicator-host')].filter(node => !node.hidden).map(node => {
    const rect = node.getBoundingClientRect(), index = Number(node.dataset.paneIndex), plot = chart.plotRect(index);
    return { index, top: rect.top, expected: stage.top + plot.top };
  });
  return { totals, headers, subscriptions: (window as any).__terminal.profileSubscriptions, paneCount: chart.panes().length };
});

async function divider(page: Page, index: number) {
  return page.evaluate(index => {
    const panel = [...(window as any).__terminal.panels.values()][0];
    const rect = panel.engine.chart.panes()[index].element.getBoundingClientRect();
    return { x: rect.left + rect.width * .65, y: rect.bottom };
  }, index);
}

async function aligned(page: Page) {
  await expect.poll(async () => Math.max(...(await state(page)).headers.map(h => Math.abs(h.top - h.expected)))).toBeLessThanOrEqual(1);
}

test('Totals stays content-sized and pane headers follow every held divider drag', async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', error => { errors.push(error.message); console.log(error.message); });
  await page.goto('/?fixture=1&fixtureTime=now');
  await expect.poll(() => page.evaluate(() => (window as any).__terminal?.stats().panels[0]?.bars), { timeout: 30000 }).toBe(5000);
  const panel = page.locator('.candle-panel').first();
  await selectTheme(page, 'dark');
  await addIndicator(panel, 'Multi-Venue CVD');
  await addIndicator(panel, 'Footprint Totals');
  await expect.poll(async () => (await state(page)).totals?.paneHeight).toBeGreaterThan(100);
  const before = await state(page);
  expect(Math.abs(before.totals.paneHeight - before.totals.autoHeight)).toBeLessThanOrEqual(1);
  await aligned(page);
  const cvdTop = before.headers.find(h => h.index === 1)!.top;
  const freeDivider = await divider(page, 0);
  await page.mouse.move(freeDivider.x, freeDivider.y);
  await page.mouse.down();
  for (const delta of [-25, -50, -75]) {
    await page.mouse.move(freeDivider.x, freeDivider.y + delta);
    await aligned(page); // Assert while the pointer is still held, before paneResized.
    expect(Math.abs((await state(page)).totals.paneHeight - before.totals.autoHeight)).toBeLessThanOrEqual(1);
  }
  expect((await state(page)).headers.find(h => h.index === 1)!.top).toBeLessThan(cvdTop - 50);
  await page.screenshot({ path: 'artifacts/footprint-totals-live-divider.png' });
  await page.mouse.up();
  for (const delta of [-70, 50]) {
    const fixedDivider = await divider(page, 1);
    await page.mouse.move(fixedDivider.x, fixedDivider.y); await page.mouse.down();
    await page.mouse.move(fixedDivider.x, fixedDivider.y + delta, { steps: 5 });
    await aligned(page);
    expect(Math.abs((await state(page)).totals.paneHeight - before.totals.autoHeight)).toBeLessThanOrEqual(1);
    await page.mouse.up();
  }
  const settings = panel.getByRole('dialog', { name: 'Footprint Totals settings', exact: true });
  await panel.getByRole('button', { name: 'Footprint Totals settings', exact: true }).click();
  await settings.getByRole('tab', { name: 'Style', exact: true }).click();
  await settings.getByLabel('Bid volume', { exact: true }).uncheck();
  await settings.getByLabel('Ask volume', { exact: true }).uncheck();
  await settings.getByRole('button', { name: 'OK', exact: true }).click();
  await expect.poll(async () => (await state(page)).totals.autoHeight).toBe(68);
  await expect.poll(async () => Math.abs((await state(page)).totals.paneHeight - 68)).toBeLessThanOrEqual(1);
  // A legacy saved weight cannot reintroduce vertical padding.
  await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0], view = p.engine.footprintTotalsDiagnostics()[0];
    p.engine.restoreFootprintTotalsPaneWeight(view.id, 8);
  });
  await expect.poll(async () => Math.abs((await state(page)).totals.paneHeight - 68)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1366, height: 2400 });
  await expect.poll(async () => Math.abs((await state(page)).totals.paneHeight - 68)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 900, height: 700 });
  await aligned(page);
  await expect.poll(async () => Math.abs((await state(page)).totals.paneHeight - 68)).toBeLessThanOrEqual(1);
  await selectTheme(page, 'light');
  await page.screenshot({ path: 'artifacts/footprint-totals-fixed-ivory.png' });
  expect((await state(page)).subscriptions).toBe(before.subscriptions);
  await expect(panel.getByRole('button', { name: 'Maximize pane 3', exact: true })).toBeDisabled();
  await panel.getByRole('button', { name: 'Collapse pane 3 to header only', exact: true }).click();
  await panel.getByRole('button', { name: 'Expand pane 3', exact: true }).click();
  await expect.poll(async () => Math.abs((await state(page)).totals.paneHeight - 68)).toBeLessThanOrEqual(1);
  await panel.getByRole('button', { name: 'Move pane 3 up', exact: true }).click();
  await expect.poll(async () => (await state(page)).totals.paneIndex).toBe(1);
  await aligned(page);
  await expect.poll(async () => Math.abs((await state(page)).totals.paneHeight - 68)).toBeLessThanOrEqual(1);
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean((window as any).__terminal?.stats().panels[0]?.bars))).toBe(true);
  await expect.poll(async () => (await state(page)).totals?.autoHeight).toBe(68);
  await expect.poll(async () => Math.abs((await state(page)).totals.paneHeight - 68)).toBeLessThanOrEqual(1);
  await aligned(page);
  expect(errors).toEqual([]);
});

test('all statistics rows fit without stretching and the price plot remains flexible', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto('/?fixture=1&fixtureTime=now');
  await expect.poll(() => page.evaluate(() => (window as any).__terminal?.stats().panels[0]?.bars), { timeout: 30000 }).toBe(5000);
  const panel = page.locator('.candle-panel').first();
  await addIndicator(panel, 'Footprint Totals');
  const settings = panel.getByRole('dialog', { name: 'Footprint Totals settings', exact: true });
  await panel.getByRole('button', { name: 'Footprint Totals settings', exact: true }).click();
  await settings.getByRole('tab', { name: 'Style', exact: true }).click();
  for (const label of ['Volume', 'Bid volume', 'Ask volume', 'Delta', 'Minimum running delta', 'Maximum running delta', 'Delta percentage', 'Cumulative delta', 'Trades']) await settings.getByLabel(label, { exact: true }).check();
  await settings.getByRole('button', { name: 'OK', exact: true }).click();
  await expect.poll(async () => (await state(page)).totals.autoHeight).toBe(194);
  await expect.poll(async () => Math.abs((await state(page)).totals.paneHeight - 194)).toBeLessThanOrEqual(1);
  await expect(panel.getByRole('button', { name: 'Collapse main pane to header only', exact: true })).toBeDisabled();
  for (const height of [600, 1200]) {
    await page.setViewportSize({ width: 1000, height });
    await aligned(page);
    await expect.poll(async () => Math.abs((await state(page)).totals.paneHeight - 194)).toBeLessThanOrEqual(1);
  }
  // Hiding/removing the table releases its observer and input constraint.
  await panel.getByRole('button', { name: 'Remove Footprint Totals', exact: true }).click();
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].engine.chart.panes().length)).toBe(1);
});
