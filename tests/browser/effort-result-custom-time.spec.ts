import { expect, test } from '@playwright/test';
import { EffortEngine } from '../../src/effort-result/engine';
import { BINANCE_EFFORT, effortSettings } from '../../src/effort-result/settings';
import { addIndicator } from './indicator-actions';

test('Effort–Result retains its execution-time event on custom-time candles without resubscribing', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/?fixture=1');
  const panel = page.locator('.candle-panel').first();
  await expect(panel).toBeVisible({ timeout: 30_000 });
  await page.waitForFunction(() => [...((window as any).__terminal?.panels?.values() ?? [])][0]?.candles.length > 3);
  await addIndicator(panel, 'Effort–Result');

  const { base, price } = await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0];
    return { base: p.candles.at(-3).t, price: Math.round(p.candles.at(-3).c * 10) / 10 };
  });
  const engine = new EffortEngine(BINANCE_EFFORT, effortSettings({}));
  for (let i = 0; i < 600; i++) {
    const end = base - 30_000 * (600 - i);
    engine.references.push({ start: end - 30_000, end, buy: 1, sell: 1, range: 1 });
  }
  for (let i = 0; i < 34; i++) {
    const time = base + i * 1_000;
    engine.ingest({ venue: 'binance', market: 'perpetual', nativeSymbol: 'BTCUSDT', granularity: 'aggregate-trade',
      executionId: `custom-time:${i}`, timeMs: time, eventTimeMs: time, price, quantity: 10, side: 'buy' }, time + 100, 'browser-custom-time');
    engine.advance(time + 100);
  }
  expect(engine.events).toHaveLength(1);

  await page.evaluate(({ events, points }) => {
    const t = (window as any).__terminal;
    t.effortFixtureSubscriptions = 0;
    t.feed.subscribeEffort = (_id: string, _source: unknown, _settings: unknown, callback: (event: unknown) => void) => {
      t.effortFixtureSubscriptions++;
      const timer = setTimeout(() => callback({ type: 'effort-result', ids: [], key: 'explicit-browser-execution-fixture',
        events, points, status: 'Ready · explicit execution fixture', storage: 'durable', ready: true,
        references: 600, ranges: 239, notifications: [], diagnostics: {} }), 0);
      return () => clearTimeout(timer);
    };
    const p = [...t.panels.values()][0] as any;
    p.effortView.subscriptionKey = '';
    p.syncEffortResult();
  }, { events: engine.events, points: engine.points });
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].effortView.overlay.hits.length)).toBe(1);
  const before = await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0];
    return p.effortView.update.events.map((event: any) => ({ id: event.id, initial: event.initial }));
  });

  await panel.getByRole('button', { name: 'Choose interval', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Candle interval', exact: true });
  await dialog.getByRole('button', { name: 'Add custom interval', exact: true }).click();
  await dialog.getByLabel('Preset name', { exact: true }).fill('Seven minutes');
  await dialog.getByLabel('Period', { exact: true }).fill('7');
  await dialog.getByLabel('Time unit', { exact: true }).selectOption('minute');
  await dialog.getByRole('button', { name: 'Save interval preset', exact: true }).click();
  await dialog.getByRole('button', { name: 'Select 7m', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Choose interval', exact: true })).toHaveText('7m ▾');
  await page.waitForFunction(() => {
    const p = [...(window as any).__terminal.panels.values()][0];
    return p.selection.aggregation?.kind === 'time' && p.selection.aggregation.period === 7
      && p.candles.length > 0 && p.candles.every((c: any) => c.aggregationEndMs - c.t === 420_000);
  });
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].effortView.overlay.hits.length)).toBe(1);

  const after = await page.evaluate(() => {
    const t = (window as any).__terminal, p = [...t.panels.values()][0], hit = p.effortView.overlay.hits[0], plot = p.engine.chart.plotRect(0);
    return { aggregation: p.selection.aggregation,
      events: p.effortView.update.events.map((event: any) => ({ id: event.id, initial: event.initial })),
      subscriptions: t.effortFixtureSubscriptions, hitX: hit.x, plotWidth: plot.width };
  });
  expect(after.aggregation).toMatchObject({ kind: 'time', period: 7, unit: 'minute' });
  expect(after.events).toEqual(before);
  expect(after.subscriptions).toBe(1);
  expect(Number.isFinite(after.hitX) && after.hitX >= 0 && after.hitX <= after.plotWidth).toBe(true);
  expect(errors).toEqual([]);
});
