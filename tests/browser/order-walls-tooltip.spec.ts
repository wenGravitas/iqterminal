import { expect, test, type Page } from '@playwright/test';
import { topLevelsFixture } from '../fixtures/top-levels-depth';
import { addIndicator } from './indicator-actions';

test.use({ storageState: { cookies: [], origins: [] } });

async function wallPoint(page: Page, fraction: number) {
  return page.evaluate(fraction => {
    const p = [...(window as any).__terminal.panels.values()][0], chart = p.engine.chart;
    const plot = chart.plotRect(chart.primaryPaneIndex()), rect = p.element.querySelector('.chart-stage').getBoundingClientRect();
    const x = plot.width * fraction;
    for (let y = 8; y < plot.height - 8; y += 2) {
      const hit = p.engine.orderWallAt(x, y);
      if (hit) return { x: rect.left + plot.left + x, y: rect.top + plot.top + y, stage: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } };
    }
    return null;
  }, fraction);
}

for (const theme of ['dark', 'light']) test(`Order Walls uses the shared card beside the actual hovered wall (${theme})`, async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(theme => localStorage.setItem('basis.theme.v1', theme), theme);
  await page.goto('/?fixture=1&fixtureTime=now');
  await expect.poll(() => page.evaluate(() => (window as any).__terminal?.stats().panels[0]?.bars), { timeout: 30000 }).toBe(5000);
  await page.evaluate(() => {
    (window as any).__terminal.feed.subscribeOrderWalls = (_id: string, _request: unknown, callback: unknown) => {
      (window as any).__wallTooltipCallback = callback; return () => {};
    };
  });
  const panel = page.locator('.candle-panel').first();
  await addIndicator(panel, 'Order Walls');
  const input = await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0], bar = p.engine.latestCandle();
    return { center: Math.round(bar.close / 100) * 100, to: bar.time * 1000 };
  });
  const fixture = topLevelsFixture(input.center, input.to, 'perpetual');
  await page.evaluate(({ fixture, center }) => {
    const p = [...(window as any).__terminal.panels.values()][0], engine = p.engine;
    engine.setOrderWalls(fixture.settings, 60000);
    (window as any).__wallTooltipCallback({ kind: 'snapshot', segments: fixture.segments, status: fixture.status });
    const base = engine.chart.dataLayer.baseIndex;
    engine.setRange({ from: base - 48, to: base + 2 });
    engine.chart.setAutoScale(false); engine.chart.panes()[0].priceScale.setPriceRange({ min: center - 510, max: center + 510 });
  }, { fixture, center: input.center });
  const tooltip = panel.locator('.net-positioning-tooltip[data-tooltip-kind="order-walls"]');
  for (const fraction of [.5, .95]) {
    await expect.poll(() => wallPoint(page, fraction)).not.toBeNull();
    const point = (await wallPoint(page, fraction))!;
    await page.mouse.move(point.x, point.y);
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText('Top Level');
    await expect(tooltip).toContainText('Resting notional');
    expect(await panel.locator('.heatmap-readout').textContent()).not.toContain('Resting notional');
    const box = (await tooltip.boundingBox())!;
    expect(box.x >= point.x + 8 || box.x + box.width <= point.x - 8).toBe(true);
    expect(box.x).toBeGreaterThanOrEqual(point.stage.left + 3);
    expect(box.x + box.width).toBeLessThanOrEqual(point.stage.right - 3);
    expect(box.y).toBeGreaterThanOrEqual(point.stage.top + 3);
    expect(box.y + box.height).toBeLessThanOrEqual(point.stage.bottom - 3);
    const style = await tooltip.evaluate(element => ({ font: getComputedStyle(element).fontSize, border: getComputedStyle(element).borderTopWidth }));
    expect(style).toEqual({ font: '10px', border: '1px' });
    await page.screenshot({ path: `artifacts/order-walls-tooltip-${theme}.png` });
    await page.mouse.move(5, 5);
    await expect(tooltip).toBeHidden();
  }
  const lastPoint = (await wallPoint(page, .95))!;
  await page.mouse.move(lastPoint.x, lastPoint.y);
  await expect(tooltip).toBeVisible();
  await panel.getByRole('button', { name: 'Hide Order Walls', exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  await expect(tooltip).toBeHidden();
  expect(errors).toEqual([]);
});
