import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { addIndicator } from './indicator-actions';
test('bounded settings baseline and comparison', async ({ page }) => {
  test.skip(!process.env.IQ_SETTINGS_BENCH, 'Explicit before/after instrumentation');
  const phase = process.env.IQ_SETTINGS_BENCH!; if (!/^[a-z0-9-]+$/.test(phase)) throw Error('Invalid evidence name');
  const requests: string[] = []; page.on('request', r => { if (r.url().includes('/market-data/')) requests.push(r.url()); });
  const start = Date.now(); await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.diagnostics().bars > 20);
  const startupMs = Date.now() - start, panel = page.locator('.candle-panel').first();
  const samples: Record<string, unknown>[] = [];
  for (const name of ['Daily VWAP', 'Footprint Totals']) {
    await addIndicator(panel, name); const before = requests.length, started = Date.now();
    await panel.getByRole('button', { name: `${name} settings`, exact: true }).click();
    const dialog = panel.getByRole('dialog', { name: `${name} settings`, exact: true }); await expect(dialog).toBeVisible();
    samples.push({ name, openMs: Date.now() - started, historicalRequests: requests.length - before });
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  }
  await page.evaluate(() => { const p = [...(window as any).__terminal.panels.values()][0] as any, last = p.candles.at(-1); const d = p.engine.drawings.add({ tool: 'horizontal-line', points: [{ time: last.t / 1000, price: last.c }], style: { color: '#58a65c' } }); p.openDrawingSettings(d.id); });
  const drawing = panel.getByRole('dialog', { name: 'Drawing settings', exact: true }); await expect(drawing).toBeVisible();
  await page.screenshot({ path: `artifacts/unified-chart-settings/${phase}-drawing.png` }); await drawing.getByRole('button', { name: 'Cancel', exact: true }).click();
  const frameIntervals = await page.evaluate(async () => { const values: number[] = []; let previous = await new Promise<number>(r => requestAnimationFrame(r)); for (let i = 0; i < 20; i++) { const now = await new Promise<number>(r => requestAnimationFrame(r)); values.push(now - previous); previous = now; } return values; });
  const diagnostics = await page.evaluate(() => { const p = [...(window as any).__terminal.panels.values()][0] as any; return { panel: p.diagnostics(), memory: (performance as any).memory?.usedJSHeapSize }; });
  await writeFile(`artifacts/unified-chart-settings/${phase}-benchmark.json`, JSON.stringify({ kind: 'Explicit fixture; headless software rendering on Pi; not native foreground FPS or live venue qualification', startupMs, samples, frameIntervals, diagnostics }, null, 2));
});
