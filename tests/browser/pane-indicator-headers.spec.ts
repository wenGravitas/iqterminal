import { selectTheme } from './footer-actions';
import { expect, test } from '@playwright/test';
import { installDepthFixture } from './depth-fixture';
import { addIndicator, setFootprint } from './indicator-actions';

async function expectPaneHeaderBounds(page: import('@playwright/test').Page, expectedHosts = 2) {
  await expect.poll(() => page.evaluate(expected => {
    const p = [...(window as any).__terminal.panels.values()][0], stage = p.element.querySelector('.chart-stage').getBoundingClientRect();
    const hosts = [...p.element.querySelectorAll('.pane-indicator-host')] as HTMLElement[];
    return hosts.length === expected && hosts.every(host => {
      const index = Number(host.dataset.paneIndex), pane = p.engine.chart.panes()[index]?.element;
      const paneRect = pane?.getBoundingClientRect(), plot = p.engine.chart.plotRect(index);
      const rect = host.getBoundingClientRect();
      const rowList = (host.querySelector('.pane-indicator-rows') as HTMLElement | null)?.getBoundingClientRect();
      const title = (host.querySelector('.active-indicator-copy > span') as HTMLElement | null)?.getBoundingClientRect();
      const paneActions = host.querySelector<HTMLElement>('.pane-layout-controls-inline')?.getBoundingClientRect();
      const edgePadding = Number.parseFloat(getComputedStyle(host).paddingRight) + 1;
      if (!paneRect || !rowList || !title) return false;
      const contentLeft = plot ? stage.left + plot.left + 1 : paneRect.left + 5;
      const titleLeft = plot ? stage.left + plot.left + 4 : paneRect.left + 8;
      return rect.top >= stage.top - 1 && rect.bottom <= stage.bottom + 1
        && Math.abs(rect.left - paneRect.left) < 2 && Math.abs(rect.right - stage.right) < 2
        && Math.abs(rowList.left - contentLeft) < 2 && Math.abs(title.left - titleLeft) < 2
        && (!paneActions || Math.abs(paneActions.right - (stage.right - edgePadding)) < 2);
    });
  }, expectedHosts)).toBe(true);
}

test('pane indicators use one local header while overlays stay in the main list', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const original = CanvasRenderingContext2D.prototype.fillText;
    (window as any).__paneHeaderCanvasText = [];
    CanvasRenderingContext2D.prototype.fillText = function (text: string, ...args: any[]) {
      if (/Net Longs & Shorts|Footprint Totals/.test(text)) (window as any).__paneHeaderCanvasText.push(text);
      return Reflect.apply(original, this, [text, ...args]);
    };
  });
  await page.route('**/market-data/v1/net-positioning*', async route => {
    const url = new URL(route.request().url()), method = url.searchParams.get('method') ?? 'price-oi';
    const venues = (url.searchParams.get('venues') ?? 'binance').split(',');
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      version: 1, method, market: 'perpetual', nativeSymbol: 'BTC', units: 'BTC', venues,
      from: Number(url.searchParams.get('from') ?? 0), to: Number(url.searchParams.get('to') ?? Date.now()),
      unitVerification: Object.fromEntries(venues.map(venue => [venue, { status: 'verified', units: 'BTC', evidence: 'explicit layout fixture' }])),
      feeds: Object.fromEntries(venues.map(venue => [venue, { state: 'live', source: 'explicit-layout-fixture', stale: false, expectedIntervalMs: 30_000 }])),
      intervals: [], truncated: false, pendingIntervals: 0, history: 'explicit layout fixture', semantics: 'layout only',
    }) });
  });
  await installDepthFixture(page);
  await page.setViewportSize({ width: 2560, height: 1080 });
  const panel = page.locator('.candle-panel').first();
  // Keep sidebar width independent of the pane-header geometry under test.
  const closeObjects=panel.locator('.chart-objects-panel').getByRole('button',{name:'Close Object Tree',exact:true});
  if(await closeObjects.isVisible())await closeObjects.click();
  await addIndicator(panel, 'Net Longs & Shorts');
  await setFootprint(panel, true);
  await addIndicator(panel, 'Footprint Totals');
  await addIndicator(panel, 'Order-book Heatmap');

  const paneRows = panel.locator('.pane-indicator-host .pane-indicator-rows > .active-indicator');
  const ids = ['native.net-longs-shorts-estimated', 'native.footprint-totals'];
  await expect(paneRows).toHaveCount(2);
  await expect(panel.locator('.pane-indicator-host .active-indicator[data-definition-id="native.footprint-totals"] .active-indicator-copy span'))
    .toHaveAttribute('title', 'Footprint Totals');
  await expect(panel.locator('.active-indicator-rows > .active-indicator[data-definition-id="native.orderbook-heatmap"]')).toHaveCount(1);
  const mapping = await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0];
    return [...document.querySelectorAll('.candle-panel .pane-indicator-host')].flatMap(host =>
      [...host.querySelectorAll<HTMLElement>('.active-indicator')].map(row => ({ id: row.dataset.definitionId, pane: Number((host as HTMLElement).dataset.paneIndex),
        expectedPane: row.dataset.definitionId === 'native.net-longs-shorts-estimated' ? p.engine.netPositioningPaneIndex('native.net-longs-shorts-estimated')
          : p.engine.footprintTotalsPaneIndex('native.footprint-totals'),
        plot: p.engine.chart.plotRect(Number((host as HTMLElement).dataset.paneIndex)) })));
  });
  expect(mapping.map((item: any) => item.id).sort()).toEqual([...ids].sort());
  for (const item of mapping as any[]) { expect(item.pane).toBeGreaterThan(0); expect(item.pane).toBe(item.expectedPane); }
  expect(mapping.every((item: any) => item.plot && item.plot.width >= 150 && item.plot.height >= 36)).toBe(true);
  await expectPaneHeaderBounds(page);
  await page.screenshot({ path: 'artifacts/pane-indicator-headers/two-native-panes.png' });
  const themePicker = page.getByRole('combobox', { name: 'Theme', exact: true });
  await selectTheme(page, 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: 'artifacts/pane-indicator-headers/desktop-dark.png' });
  await selectTheme(page, 'light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.screenshot({ path: 'artifacts/pane-indicator-headers/desktop-light.png' });
  await selectTheme(page, 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const positioningSubscriptions = await page.evaluate(() => (window as any).__terminal.feed.currentNetPositioning.size);
  expect(positioningSubscriptions).toBe(1);

  await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0];
    (window as any).__paneHeaderBeforeResize = { engine: p.engine, chart: p.engine.chart, request: p.diagnostics().netPositioning.request,
      subscribers: (window as any).__terminal.feed.currentNetPositioning.size,
      rows: [...document.querySelectorAll('.candle-panel .pane-indicator-host .pane-indicator-rows > .active-indicator')] };
  });
  await page.setViewportSize({ width: 1260, height: 1080 });
  await expect.poll(() => page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0], before = (window as any).__paneHeaderBeforeResize;
    const hosts = [...document.querySelectorAll('.candle-panel .pane-indicator-host')];
    const alignedActionLefts = hosts.map(host => host.querySelector<HTMLElement>('.active-indicator-actions')?.getBoundingClientRect().left);
    const groupsFit = hosts.filter(host => (host as HTMLElement).dataset.nativeChrome === 'true').every(host => {
      const row = host.querySelector<HTMLElement>('.active-indicator');
      const copy = row?.querySelector<HTMLElement>('.active-indicator-copy')?.getBoundingClientRect();
      const actions = row?.querySelector<HTMLElement>('.active-indicator-actions')?.getBoundingClientRect();
      const options = host.querySelector<HTMLElement>('.pane-indicator-rows > .net-positioning-legend[data-pane-header="true"]')?.getBoundingClientRect();
      const paneActions = host.querySelector<HTMLElement>('.pane-layout-controls-inline')?.getBoundingClientRect();
      return Boolean(row && copy && actions && paneActions && actions.left >= copy.right + 5 && actions.left - copy.right <= 7
        && row.getBoundingClientRect().width < 295 && (!options || options.left > actions.right && options.right <= paneActions.left + 2));
    });
    const actionStripsAligned = alignedActionLefts.every((left): left is number => typeof left === 'number')
      && Math.max(...alignedActionLefts as number[]) - Math.min(...alignedActionLefts as number[]) <= 1;
    const aligned = hosts.every(host => {
      const index = Number((host as HTMLElement).dataset.paneIndex), plot = p.engine.chart.plotRect(index);
      const paneRect = p.engine.chart.panes()[index].element.getBoundingClientRect(), rect = (host as HTMLElement).getBoundingClientRect();
      const chartRect = p.element.querySelector('.chart-stage').getBoundingClientRect();
      const rowList = host.querySelector<HTMLElement>('.pane-indicator-rows')?.getBoundingClientRect();
      const title = host.querySelector<HTMLElement>('.active-indicator-copy > span')?.getBoundingClientRect();
      const paneActions = host.querySelector<HTMLElement>('.pane-layout-controls-inline')?.getBoundingClientRect();
      const edgePadding = Number.parseFloat(getComputedStyle(host as HTMLElement).paddingRight) + 1;
      return Boolean(plot && rowList && title && Math.abs(rect.left - paneRect.left) < 2 && Math.abs(rect.right - chartRect.right) < 2
        && Math.abs(rect.top - (chartRect.top + plot.top)) < 2
        && Math.abs(rowList.left - (chartRect.left + plot.left + 1)) < 2
        && Math.abs(title.left - (chartRect.left + plot.left + 4)) < 2
        && (!paneActions || Math.abs(paneActions.right - (chartRect.right - edgePadding)) < 2));
    });
    const controlsFit = [...p.element.querySelectorAll('.pane-layout-controls:not([hidden])')].every((host: HTMLElement) => {
      const rect = host.getBoundingClientRect();
      if (host.classList.contains('pane-layout-controls-toolbar')) {
        const toolbar = host.closest('.chart-toolbar')?.getBoundingClientRect();
        return Boolean(toolbar && rect.width === 82 && rect.height === 23 && rect.top >= toolbar.top && rect.bottom <= toolbar.bottom);
      }
      const stage = host.closest('.chart-stage')?.getBoundingClientRect();
      if (!stage) return false;
      return rect.left >= stage.left && rect.right <= stage.right && rect.top >= stage.top && rect.bottom <= stage.bottom;
    });
    return p.engine === before.engine && p.engine.chart === before.chart && p.diagnostics().netPositioning.request === before.request
      && (window as any).__terminal.feed.currentNetPositioning.size === before.subscribers
      && before.rows.every((row: Element) => row.isConnected) && hosts.length === 2 && aligned
      && controlsFit && groupsFit && actionStripsAligned
      && Math.min(...hosts.map(host => p.engine.chart.plotRect(Number((host as HTMLElement).dataset.paneIndex)).width)) >= 150;
  })).toBe(true);
  await expectPaneHeaderBounds(page);
  await page.setViewportSize({ width: 680, height: 1080 });
  await expect.poll(() => page.evaluate(() => {
    const hosts = [...document.querySelectorAll('.candle-panel .pane-indicator-host')];
    const headers = hosts.map(host => ({
      header: (host as HTMLElement).getBoundingClientRect(),
      actions: host.querySelector<HTMLElement>('.active-indicator-actions')?.getBoundingClientRect(),
    }));
    const actionLefts = headers.map(item => item.actions?.left);
    return hosts.length === 2 && headers.every(({ header, actions }) => actions
      && actions.left >= header.left && actions.right <= header.right && actions.top >= header.top && actions.bottom <= header.bottom)
      && actionLefts.every((left): left is number => typeof left === 'number')
      && Math.max(...actionLefts as number[]) - Math.min(...actionLefts as number[]) <= 1;
  })).toBe(true);
  await expectPaneHeaderBounds(page);
  await page.screenshot({ path: 'artifacts/pane-indicator-headers/narrow-dark.png' });
  await selectTheme(page, 'light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.screenshot({ path: 'artifacts/pane-indicator-headers/narrow-light.png' });
  await selectTheme(page, 'dark');
  await page.setViewportSize({ width: 1260, height: 1080 });
  const positioningIndex = mapping.find((item: any) => item.id === 'native.net-longs-shorts-estimated')!.pane;
  const totalsIndex = mapping.find((item: any) => item.id === 'native.footprint-totals')!.pane;
  await page.evaluate(index => [...(window as any).__terminal.panels.values()][0].engine.chart.maximizePane(index), positioningIndex);
  await expect.poll(() => page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0];
    return p.engine.chart.maximizedPane() !== null
      && document.querySelectorAll('.candle-panel .pane-indicator-host').length === 1
      && document.querySelector('.active-indicator-rows > .active-indicator[data-definition-id="native.footprint-totals"]') !== null;
  })).toBe(true);
  await expectPaneHeaderBounds(page, 1);
  await expect(panel.locator('.chart-top-overlays')).toBeHidden();
  const maximizedHeader = panel.locator('.pane-indicator-host');
  await expect(maximizedHeader.getByRole('button', { name: 'Restore all panes', exact: true })).toBeVisible();
  await expect.poll(() => maximizedHeader.evaluate(host => {
    const rect = host.getBoundingClientRect();
    return host.contains(document.elementFromPoint(rect.left + 20, rect.top + rect.height / 2));
  })).toBe(true);
  await page.screenshot({ path: 'artifacts/pane-indicator-headers/maximized-unobstructed.png' });
  await page.evaluate(index => [...(window as any).__terminal.panels.values()][0].engine.chart.maximizePane(index), positioningIndex);
  await expect(panel.locator('.chart-top-overlays')).toBeVisible();
  await expect(paneRows).toHaveCount(2);
  await expectPaneHeaderBounds(page);
  await page.evaluate(index => [...(window as any).__terminal.panels.values()][0].engine.chart.setPaneCollapsed(index, true), totalsIndex);
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('.candle-panel .pane-indicator-host').length === 2
    && document.querySelector('.pane-indicator-host[data-collapsed="true"] .pane-indicator-rows > .active-indicator[data-definition-id="native.footprint-totals"]') !== null
    && document.querySelector('.active-indicator-rows > .active-indicator[data-definition-id="native.footprint-totals"]') === null)).toBe(true);
  await expectPaneHeaderBounds(page);
  const collapsedTotals = panel.locator(`.pane-indicator-host[data-pane-index="${totalsIndex}"][data-collapsed="true"]`);
  const collapsedTotalsRow = collapsedTotals.locator('.active-indicator[data-definition-id="native.footprint-totals"]');
  const totalsInfo = collapsedTotalsRow.getByRole('button', { name: 'About Footprint Totals', exact: true });
  await expect(collapsedTotalsRow).toBeVisible();
  await expect(totalsInfo).toBeVisible();
  await expect(collapsedTotalsRow.getByRole('button', { name: 'Remove Footprint Totals', exact: true })).toBeVisible();
  await expect(collapsedTotals.locator('.pane-layout-controls-inline')).toHaveCount(1);
  await expect(collapsedTotals.locator('.pane-layout-controls-inline').getByRole('button', { name: `Expand pane ${totalsIndex + 1}`, exact: true })).toBeVisible();
  await totalsInfo.click();
  await expect(totalsInfo).toHaveAttribute('aria-describedby', /indicator-title-tooltip-/);
  const tooltipId = await totalsInfo.getAttribute('aria-describedby');
  await expect(page.locator(`#${tooltipId}`)).toContainText('selected volume figures');
  await page.keyboard.press('Escape');
  await page.evaluate(index => [...(window as any).__terminal.panels.values()][0].engine.chart.setPaneCollapsed(index, false), totalsIndex);
  await expect(paneRows).toHaveCount(2);
  await page.setViewportSize({ width: 2560, height: 1080 });

  await panel.getByRole('button', { name: 'Footprint Totals settings', exact: true }).click();
  const settings = panel.getByRole('dialog', { name: 'Footprint Totals settings', exact: true });
  await expect(settings).toBeVisible();
  await settings.getByRole('button', { name: 'Close', exact: true }).click();

  const positioning = panel.locator('.pane-indicator-host .active-indicator[data-definition-id="native.net-longs-shorts-estimated"]');
  await positioning.getByRole('button', { name: 'Hide Net Longs & Shorts', exact: true }).click();
  await expect(panel.locator('.active-indicator-rows > .active-indicator[data-definition-id="native.net-longs-shorts-estimated"]')).toHaveCount(1);
  await panel.locator('.active-indicator[data-definition-id="native.net-longs-shorts-estimated"]')
    .getByRole('button', { name: 'Show Net Longs & Shorts', exact: true }).click();
  await expect(panel.locator('.pane-indicator-host .active-indicator[data-definition-id="native.net-longs-shorts-estimated"]')).toHaveCount(1);
  await expectPaneHeaderBounds(page, 2);
  await expect.poll(() => page.evaluate(() => (window as any).__paneHeaderCanvasText.length)).toBe(0);

  const initialPrimaryIndex = await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0];
    return p.engine.chart.primaryPaneIndex();
  });
  const moveMainDown = panel.getByRole('button', { name: 'Move main pane down', exact: true });
  await expect(moveMainDown).toHaveAttribute('title', 'Move pane down');
  await moveMainDown.click();
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].engine.chart.primaryPaneIndex())).toBe(initialPrimaryIndex + 1);
  const moveMainUp = panel.getByRole('button', { name: 'Move main pane up', exact: true });
  await expect(moveMainUp).toBeEnabled();
  await expect(moveMainUp).toHaveAttribute('title', 'Move pane up');
  await moveMainUp.click();
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].engine.chart.primaryPaneIndex())).toBe(initialPrimaryIndex);
  await expect.poll(() => page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0], index = p.engine.chart.primaryPaneIndex();
    return [...p.element.querySelectorAll('.pane-layout-controls button[aria-label="Collapse main pane to header only"]')]
      .some((button: HTMLButtonElement) => button.dataset.paneIndex === String(index));
  })).toBe(true);

  const secondaryMove = await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0], chart = p.engine.chart, index = p.engine.netPositioningPaneIndex('native.net-longs-shorts-estimated');
    return { index, direction: index < chart.panes().length - 1 ? 1 : -1 };
  });
  const secondaryMoveLabel = (index: number, direction: number) => `Move pane ${index + 1} ${direction > 0 ? 'down' : 'up'}`;
  await panel.getByRole('button', { name: secondaryMoveLabel(secondaryMove.index, secondaryMove.direction), exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0];
    return p.engine.netPositioningPaneIndex('native.net-longs-shorts-estimated');
  })).toBe(secondaryMove.index + secondaryMove.direction);
  await expectPaneHeaderBounds(page, 2);
  const movedSecondaryIndex = secondaryMove.index + secondaryMove.direction;
  await panel.getByRole('button', { name: secondaryMoveLabel(movedSecondaryIndex, -secondaryMove.direction), exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0];
    return p.engine.netPositioningPaneIndex('native.net-longs-shorts-estimated');
  })).toBe(secondaryMove.index);
  await expectPaneHeaderBounds(page, 2);
  const secondaryControls = panel.locator(`.pane-layout-controls[data-pane-index="${secondaryMove.index}"]`);
  const paneLabel = `pane ${secondaryMove.index + 1}`;
  await secondaryControls.getByRole('button', { name: `Collapse ${paneLabel} to header only`, exact: true }).click();
  await expect.poll(() => page.evaluate(index => [...(window as any).__terminal.panels.values()][0].engine.chart.paneCollapsed(index), secondaryMove.index)).toBe(true);
  await expectPaneHeaderBounds(page, 2);
  await expect(secondaryControls.getByRole('button', { name: `Expand ${paneLabel}`, exact: true })).toBeEnabled();
  await secondaryControls.getByRole('button', { name: `Expand ${paneLabel}`, exact: true }).click();
  await expect.poll(() => page.evaluate(index => [...(window as any).__terminal.panels.values()][0].engine.chart.paneCollapsed(index), secondaryMove.index)).toBe(false);
  await expectPaneHeaderBounds(page, 2);
  await secondaryControls.getByRole('button', { name: `Maximize ${paneLabel}`, exact: true }).click();
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].engine.chart.maximizedPane())).toBe(secondaryMove.index);
  await expectPaneHeaderBounds(page, 1);
  await expect(secondaryControls.getByRole('button', { name: 'Restore all panes', exact: true })).toBeEnabled();
  await secondaryControls.getByRole('button', { name: 'Restore all panes', exact: true }).click();
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].engine.chart.maximizedPane())).toBe(null);
  await expectPaneHeaderBounds(page, 2);

  const originalWeight = await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0];
    return p.engine.chart.paneWeight(p.engine.chart.primaryPaneIndex());
  });
  await panel.getByRole('button', { name: 'Collapse main pane to header only', exact: true }).click();
  await expect(panel.locator('.primary-pane-collapsed-header')).toBeVisible();
  const collapsedLayout = await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0], chart = p.engine.chart, pane = chart.panes()[chart.primaryPaneIndex()];
    return { height: pane.element.getBoundingClientRect().height, visibility: pane.element.style.visibility,
      weight: chart.paneWeight(chart.primaryPaneIndex()), chartHeight: p.element.querySelector('.chart-stage').clientHeight,
      otherOpen: chart.panes().some((item: any, index: number) => index !== chart.primaryPaneIndex() && !chart.paneCollapsed(index)) };
  });
  expect(collapsedLayout).toMatchObject({ visibility: 'hidden', otherOpen: true });
  expect(collapsedLayout.height).toBeGreaterThanOrEqual(20);
  expect(collapsedLayout.height).toBeLessThanOrEqual(36);
  await panel.getByRole('button', { name: 'Expand main pane', exact: true }).click();
  await expect(panel.locator('.primary-pane-collapsed-header')).toBeHidden();
  await expect.poll(() => page.evaluate(weight => {
    const p = [...(window as any).__terminal.panels.values()][0], chart = p.engine.chart;
    return Math.abs(chart.paneWeight(chart.primaryPaneIndex()) - weight) < 0.001
      && chart.panes()[chart.primaryPaneIndex()].element.style.visibility !== 'hidden';
  }, originalWeight)).toBe(true);

  await panel.getByRole('button', { name: 'Maximize main pane', exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const chart = [...(window as any).__terminal.panels.values()][0].engine.chart;
    return chart.maximizedPane() === chart.primaryPaneIndex();
  })).toBe(true);
  await panel.getByRole('button', { name: 'Restore all panes', exact: true }).click();
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].engine.chart.maximizedPane())).toBe(null);
  await expectPaneHeaderBounds(page, 2);
  await panel.locator('.pane-indicator-host .active-indicator[data-definition-id="native.net-longs-shorts-estimated"]')
    .getByRole('button', { name: 'Remove Net Longs & Shorts', exact: true }).click();
  await expect(panel.locator('.pane-indicator-host .active-indicator[data-definition-id="native.net-longs-shorts-estimated"]')).toHaveCount(0);
  await expectPaneHeaderBounds(page, 1);
});

test('narrow indicator headers span the price scale and main pane controls follow Watch level', async ({ page }) => {
  test.setTimeout(90_000);
  await page.route('**/market-data/v1/net-positioning*', async route => {
    const url = new URL(route.request().url()), venues = (url.searchParams.get('venues') ?? 'binance').split(',');
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      version: 1, method: url.searchParams.get('method') ?? 'price-oi', market: 'perpetual', nativeSymbol: 'BTC', units: 'BTC', venues,
      from: Number(url.searchParams.get('from') ?? 0), to: Number(url.searchParams.get('to') ?? Date.now()),
      unitVerification: {}, feeds: {}, intervals: [], truncated: false, pendingIntervals: 0, history: 'explicit layout fixture', semantics: 'layout only',
    }) });
  });
  await installDepthFixture(page);
  await page.evaluate(() => { const terminal = (window as any).__terminal; for (const panel of [...terminal.dock.panels].slice(1)) panel.api.close(); });
  await expect(page.locator('.candle-panel')).toHaveCount(1);
  const panel = page.locator('.candle-panel').first();
  const closeObjects = panel.locator('.chart-objects-panel').getByRole('button', { name: 'Close Object Tree', exact: true });
  if (await closeObjects.isVisible()) await closeObjects.click();
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].engine.chart.panes().length)).toBe(1);
  const watch = panel.getByRole('button', { name: 'Watch level', exact: true });
  const mainControls = panel.locator('.chart-toolbar .pane-layout-controls-toolbar');
  await expect(watch).toBeVisible();
  await expect(watch).toBeInViewport();
  await expect(mainControls).toHaveCount(1);
  await expect(mainControls).toBeVisible();
  await expect(mainControls).toBeInViewport();
  await expect.poll(() => watch.evaluate(element => element.nextElementSibling?.classList.contains('pane-layout-controls-toolbar'))).toBe(true);
  await expect(mainControls.getByRole('button', { name: 'Move main pane up', exact: true })).toBeDisabled();
  await expect(mainControls.getByRole('button', { name: 'Move main pane down', exact: true })).toBeDisabled();
  await expect(mainControls.getByRole('button', { name: 'Collapse main pane to header only', exact: true })).toBeDisabled();
  await expect(mainControls.getByRole('button', { name: 'Maximize main pane', exact: true })).toBeDisabled();
  await page.setViewportSize({ width: 500, height: 860 });
  await addIndicator(panel, 'Net Longs & Shorts');
  await addIndicator(panel, 'Open Interest');
  await expectPaneHeaderBounds(page, 2);

  const stageWidth = await panel.locator('.chart-stage').evaluate(element => element.getBoundingClientRect().width);
  expect(stageWidth).toBeGreaterThanOrEqual(300);
  expect(stageWidth).toBeLessThanOrEqual(500);
  await expect.poll(() => watch.evaluate(element => element.nextElementSibling?.classList.contains('pane-layout-controls-toolbar'))).toBe(true);
  await expect(mainControls).toHaveCount(1);
  await expect(mainControls.getByRole('button', { name: 'Move main pane down', exact: true })).toBeEnabled();
  await mainControls.getByRole('button', { name: 'Move main pane down', exact: true }).click();
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].engine.chart.primaryPaneIndex())).toBe(1);
  await expect.poll(() => mainControls.getAttribute('data-pane-index')).toBe('1');
  await mainControls.getByRole('button', { name: 'Move main pane up', exact: true }).click();
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].engine.chart.primaryPaneIndex())).toBe(0);
  await mainControls.getByRole('button', { name: 'Maximize main pane', exact: true }).click();
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].engine.chart.maximizedPane())).toBe(0);
  await mainControls.getByRole('button', { name: 'Restore all panes', exact: true }).click();
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].engine.chart.maximizedPane())).toBe(null);

  await mainControls.getByRole('button', { name: 'Collapse main pane to header only', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Expand main pane', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Expand main pane', exact: true }).click();
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].primaryPaneCollapsed)).toBe(false);
  await expectPaneHeaderBounds(page, 2);

  await panel.locator('.pane-indicator-host .active-indicator[data-definition-id="native.net-longs-shorts-estimated"]')
    .getByRole('button', { name: 'Remove Net Longs & Shorts', exact: true }).click();
  await panel.locator('.pane-indicator-host .active-indicator[data-definition-id="native.raw-open-interest"]')
    .getByRole('button', { name: 'Remove Open Interest', exact: true }).click();
  await expect.poll(() => page.evaluate(() => [...(window as any).__terminal.panels.values()][0].engine.chart.panes().length)).toBe(1);
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(mainControls).toBeVisible();
  await expect(mainControls).toBeInViewport();
  await expect(watch).toBeInViewport();
  await expect(mainControls.getByRole('button', { name: 'Move main pane up', exact: true })).toBeDisabled();
  await expect(mainControls.getByRole('button', { name: 'Move main pane down', exact: true })).toBeDisabled();
  await expect(mainControls.getByRole('button', { name: 'Collapse main pane to header only', exact: true })).toBeDisabled();
  await expect(mainControls.getByRole('button', { name: 'Maximize main pane', exact: true })).toBeDisabled();
});

test('combined positioning pane order persists after an immediate refresh', async ({ page }) => {
  test.setTimeout(90_000);
  await page.route('**/market-data/v1/net-positioning*', async route => {
    const url = new URL(route.request().url()), venues = (url.searchParams.get('venues') ?? 'binance').split(',');
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ version: 1, method: url.searchParams.get('method') ?? 'price-oi', market: 'perpetual', nativeSymbol: 'BTC', units: 'BTC', venues,
      from: Number(url.searchParams.get('from')), to: Number(url.searchParams.get('to')), unitVerification: {}, feeds: {}, intervals: [], truncated: false, pendingIntervals: 0, history: 'layout fixture', semantics: 'layout fixture' }) });
  });
  await installDepthFixture(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  const panel = page.locator('.candle-panel').first();
  await setFootprint(panel, true);
  await addIndicator(panel, 'Footprint Totals');
  await addIndicator(panel, 'Net Longs & Shorts');
  const indexes = () => page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0];
    return { positioning: p.engine.netPositioningPaneIndex('native.net-longs-shorts-estimated'), totals: p.engine.footprintTotalsPaneIndex('native.footprint-totals'), saved: p.selection.paneOrder };
  });
  const before = await indexes();
  expect(before.positioning).toBeGreaterThan(before.totals);
  await panel.getByRole('button', { name: `Move pane ${before.positioning + 1} up`, exact: true }).click();
  // No storage wait: a real refresh must flush the pending workspace save.
  await page.reload();
  await page.waitForFunction(() => (window as any).__terminal?.panels.size > 0);
  await expect.poll(async () => { const order = await indexes(); return order.positioning >= 0 && order.totals >= 0 && order.positioning < order.totals; }).toBe(true);
  await page.reload();
  await page.waitForFunction(() => (window as any).__terminal?.panels.size > 0);
  await expect.poll(async () => { const order = await indexes(); return order.positioning >= 0 && order.totals >= 0 && order.positioning < order.totals; }).toBe(true);
});
