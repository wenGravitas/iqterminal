import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
for (const theme of ['dark', 'light']) test(`UTC day Total Volume highlights retain render-only settings in ${theme}`, async ({ page }) => {
  await page.addInitScript(theme => localStorage.setItem('basis.theme.v1', theme), theme);
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.candles.length > 1000);
  await page.evaluate(() => { const p = [...(window as any).__terminal.panels.values()][0] as any; p.addNativeIndicator('native.footprint-totals'); });
  await page.waitForFunction(() => [...(window as any).__terminal.panels.values()][0].engine.footprintTotalsDiagnostics().length > 0);
  const times = await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0] as any;
    const id = p.selection.indicators.find((i: any) => i.definitionId === 'native.footprint-totals').instanceId;
    const primitive = p.engine.footprintTotalsPanes.get(id).primitive;
    // Explicit controlled OHLC/stats; this does not qualify live source coverage.
    p.releaseFootprint?.(); p.releaseFootprint = undefined;
    const day = Math.floor(p.candles.at(-1).t / 86400000) * 86400000 - 86400000;
    const chosen = p.candles.filter((c: any) => c.t >= day && c.t < day + 86400000).slice(10, 13);
    if (chosen.length !== 3) throw Error('Fixture day is missing');
    const high = Math.max(...p.candles.map((c: any) => c.h)) + 100, low = Math.min(...p.candles.map((c: any) => c.l)) - 100;
    p.engine.applyPatch([{ ...chosen[0], h: high }, { ...chosen[1], l: low }]);
    primitive.setStats(chosen.map((c: any, i: number) => ({ time: c.t / 1000, volume: [12, 999, 45][i], bidVolume: 6, askVolume: 6, delta: 0, minDelta: 0, maxDelta: 0, deltaPct: 0, cvd: 0, trades: null, poc: null, vah: null, val: null })));
    primitive.setStats = () => {}; // Keep this controlled table stable during capture.
    (window as any).__dayTotalsPrimitive = primitive;
    p.engine.restoreHistoryTimeRange({ from: chosen[0].t - 5 * 60000, to: chosen[2].t + 15 * 60000 });
    p.feed.resetProtocolDiagnostics();
    return chosen.map((c: any) => c.t / 1000);
  });
  const diagnostic = () => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].engine.footprintTotalsDiagnostics()[0]);
  await expect.poll(async () => (await diagnostic()).utcDayExtremes.filter((mark: any) => times.includes(mark.time))).toEqual([
    expect.objectContaining({ time: times[0], high: true, low: false }), expect.objectContaining({ time: times[1], high: false, low: true }),
  ]);
  await mkdir('artifacts/footprint-day-extremes', { recursive: true });
  const clip = await page.evaluate(() => { const p = [...(window as any).__terminal.panels.values()][0] as any, d = p.engine.footprintTotalsDiagnostics()[0], plot = p.engine.chart.plotRect(d.paneIndex), box = p.element.querySelector('.chart-stage').getBoundingClientRect(); return { x: box.x + plot.left, y: box.y + plot.top, width: plot.width, height: Math.min(plot.height, 110) }; });
  await page.screenshot({ path: `artifacts/footprint-day-extremes/${theme}-table.png`, clip });
  const open = async () => { await page.evaluate(async () => { const p = [...(window as any).__terminal.panels.values()][0] as any; await p.openSharedIndicatorSettings(p.selection.indicators.find((i: any) => i.definitionId === 'native.footprint-totals')); }); return page.locator('dialog.chart-object-settings[open]'); };
  let dialog = await open(); await dialog.getByRole('tab', { name: 'Style', exact: true }).click();
  const control = dialog.getByLabel('Highlight UTC day high / low', { exact: true }); await expect(control).toBeChecked();
  await control.uncheck(); await expect.poll(async () => (await diagnostic()).highlightUtcDayExtremes).toBe(false);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click(); await expect.poll(async () => (await diagnostic()).highlightUtcDayExtremes).toBe(true);
  if (theme === 'light') await page.setViewportSize({ width: 460, height: 700 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.evaluate(() => [...(window as any).__terminal.panels.values()][0].feed.resetProtocolDiagnostics());
  dialog = await open(); await dialog.getByRole('tab', { name: 'Style', exact: true }).click();
  await page.screenshot({ path: `artifacts/footprint-day-extremes/${theme}-settings.png` });
  await dialog.getByLabel('Highlight UTC day high / low', { exact: true }).uncheck(); await dialog.getByRole('button', { name: 'OK', exact: true }).click();
  const work = await page.evaluate(() => { const p = [...(window as any).__terminal.panels.values()][0] as any; return { same: p.engine.footprintTotalsPanes.values().next().value.primitive === (window as any).__dayTotalsPrimitive, settings: p.selection.indicators.find((i: any) => i.definitionId === 'native.footprint-totals').settings, commands: p.feed.protocolDiagnostics().commandTypes }; });
  expect(work.same).toBe(true); expect(work.settings.highlightUtcDayExtremes).toBe(false);
  expect(Object.keys(work.commands).filter(key => /subscribe|unsubscribe|viewport/.test(key))).toEqual([]);
  await page.reload(); await page.waitForFunction(() => [...(window as any).__terminal?.panels.values() ?? []][0]?.selection.indicators.some((i: any) => i.definitionId === 'native.footprint-totals' && i.settings.highlightUtcDayExtremes === false));
});
