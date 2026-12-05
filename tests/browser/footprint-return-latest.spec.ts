import {test, expect} from '@playwright/test';

test('Latest retains footprint zoom while restoring price autoscale and the live edge', async ({page}) => {
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => [...((window as any).__terminal?.panels.values() ?? [])].some((p:any) => p.candles.length > 100));
  const panel = page.locator('.candle-panel').first();
  await panel.evaluate(element => {
    const p = [...(window as any).__terminal.panels.values()].find((p:any) => p.element === element) as any;
    p.engine.setDisplayMode('footprint', true);
    p.engine.chart.timeScale.setBarSpacing(240);
    p.engine.chart.timeScale.setRightOffset(-30);
    p.engine.chart.panes()[0].priceScale.setAutoScale(false);
  });
  await panel.getByRole('button', {name:'Latest', exact:true}).click();
  const view = await panel.evaluate(element => {
    const p = [...(window as any).__terminal.panels.values()].find((p:any) => p.element === element) as any;
    return {...p.diagnostics(), plotWidth: p.engine.chart.timeScale.width};
  });
  expect(view.spacing).toBe(240);
  expect(view.autoPrice).toBe(true);
  expect(view.rightOffset * view.spacing).toBeCloseTo(Math.min(112, view.plotWidth / 3), 0);
});
