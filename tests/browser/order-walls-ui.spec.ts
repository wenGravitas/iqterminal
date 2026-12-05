import {selectChartInterval} from './interval-actions';
import { test, expect } from '@playwright/test';
import { installDepthFixture } from './depth-fixture';
import { addIndicator, chooseChartMarket } from './indicator-actions';
import {twoChartWorkspaceState} from './workspace-state';

test.use({storageState:async({baseURL},use)=>{await use(twoChartWorkspaceState(baseURL??'http://127.0.0.1:4173'));}});

test('historical archive gaps do not claim a live-feed continuity failure',async({page})=>{
  await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>(window as any).__terminal?.stats().panels.every((p:any)=>p.bars>=1000));
  const panel=page.locator('.candle-panel').first(),id=await panel.getAttribute('data-panel-id');await page.evaluate(()=>(window as any).__terminal.feed.subscribeOrderWalls=()=>()=>{});await addIndicator(panel,'Order Walls');
  const apply=async(currentSubscribed:boolean,state:string)=>page.evaluate(({id,currentSubscribed,state})=>{const p=(window as any).__terminal.panels.get(id);p.orderWallsControls.setStatus({state,currentSubscribed,lastConfirmedAt:1800000000000,archive:{profileId:'explicit-fixture',state:'partial',from:1800000000000,to:1800000060000,eligibleTo:1800000030000,loadedThrough:1800000020000,confirmedTo:1800000030000,gaps:[{from:1800000001000,to:1800000002000,reason:'Recorded history gap'}],requestedBandPercent:10,profileBandPercent:10,requestedTopN:8,exact:true,requestComplete:true,reason:'Recorded history gap'}});},{id,currentSubscribed,state});
  const notice=panel.locator('.order-walls-notice');await apply(false,'gap');await expect(notice).toContainText('Historical view · history partial');await expect(notice).toContainText('1 gap');await expect(notice).toContainText('requested');await expect(notice).toContainText('eligible through');await expect(notice).toContainText('loaded through');await expect(notice).not.toContainText('Live has a continuity gap');
  await apply(true,'live');await expect(notice).toContainText('Live · confirmed');await expect(notice).toContainText('history partial');await apply(true,'gap');await expect(notice).toContainText('Live has a continuity gap');
  await apply(false,'gap');await page.screenshot({path:`${process.env.IQ_HISTORY_CAPTURE_DIR??'artifacts/pi-history-r1'}/wall-status-live-history-scope.png`});
});

test('Order Walls settings persist and remain a single viewport consumer alongside Heatmap', async ({ page }) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await installDepthFixture(page);
  const panelId = await page.locator('.candle-panel').first().getAttribute('data-panel-id');
  const panel = page.locator(`.candle-panel[data-panel-id="${panelId}"]`);
  await page.evaluate(() => {
    const feed = (window as any).__terminal.feed;
    const calls: { subscribe: unknown[]; unsubscribe: unknown[]; settings: unknown[]; viewport: unknown[] } = (window as any).__orderWallsUiCalls = { subscribe: [], unsubscribe: [], settings: [], viewport: [] };
    const subscribe = feed.subscribeOrderWalls.bind(feed);
    const update = feed.updateOrderWalls.bind(feed);
    const viewport = feed.updateOrderWallsViewport.bind(feed);
    feed.subscribeOrderWalls = (id: string, request: unknown, callback: unknown) => {
      calls.subscribe.push({ id, request });
      const release = subscribe(id, request, callback);
      return () => { calls.unsubscribe.push(id); release(); };
    };
    feed.updateOrderWalls = (id: string, settings: unknown) => {
      calls.settings.push({ id, settings });
      return update(id, settings);
    };
    feed.updateOrderWallsViewport = (id: string, from: number, to: number) => {
      calls.viewport.push({ id, from, to });
      return viewport(id, from, to);
    };
  });

  await addIndicator(panel, 'Order Walls');
  await expect(panel.locator('.active-indicator[data-definition-id="native.order-walls"]')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => (window as any).__orderWallsUiCalls.subscribe.length)).toBe(1);
  await expect(panel.locator('.order-walls-notice')).toBeVisible();

  await panel.getByRole('button', { name: 'Order Walls settings', exact: true }).click();
  const settings = panel.locator('dialog.order-walls-settings');
  await settings.getByLabel('Detection mode', {exact:true}).selectOption('threshold');
  await settings.getByLabel('Detection', { exact: true }).selectOption('absolute');
  await expect(settings.getByLabel('Relative percentile', { exact: true })).toBeHidden();
  await settings.getByLabel('Absolute notional (USD)', { exact: true }).fill('725000');
  await settings.getByLabel('Price aggregation', { exact: true }).selectOption('50');
  await settings.getByLabel('Wall colour', { exact: true }).selectOption('bid-ask');
  await settings.getByLabel('Line thickness (px)', { exact: true }).fill('3');
  await settings.getByLabel('Opacity', { exact: true }).fill('.7');
  await settings.getByLabel('Show historical walls', { exact: true }).uncheck();
  await settings.getByLabel('Price lines and size tags (active walls)', { exact: true }).check();
  expect(await settings.locator('form').evaluate(form => (form as HTMLFormElement).checkValidity())).toBe(true);
  await settings.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(settings).toBeHidden();
  await expect.poll(() => page.evaluate(id => (window as any).__terminal.panels.get(id).diagnostics().series.indicators.find((i: any) => i.definitionId === 'native.order-walls')?.settings, panelId)).toMatchObject({
    method: 'absolute', thresholdUsd: 725000, aggregation: 50, colorMode: 'bid-ask', thicknessPx: 3, opacity: .7, showHistory: false, showPriceLines: true,
  });
  await expect.poll(() => page.evaluate(() => (window as any).__orderWallsUiCalls.settings.length)).toBe(1);

  await panel.getByRole('button', { name: 'Hide Order Walls', exact: true }).click();
  await expect(panel.locator('.order-walls-notice')).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as any).__orderWallsUiCalls.unsubscribe.length)).toBe(1);
  expect(await page.evaluate(() => (window as any).__terminal.stats().panels[0].orderWalls.mounted)).toBe(false);
  await panel.getByRole('button', { name: 'Show Order Walls', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__orderWallsUiCalls.subscribe.length)).toBe(2);
  expect(await page.evaluate(() => (window as any).__terminal.stats().panels[0].orderWalls.mounted)).toBe(true);
  await addIndicator(panel, 'Order-book Heatmap');
  await expect(panel.locator('.active-indicator[data-definition-id="native.orderbook-heatmap"]')).toHaveCount(1);
  // Hide/show above deliberately released and recreated the consumer. Heatmap
  // must leave that second subscription intact, with one active consumer.
  expect(await page.evaluate(() => (window as any).__orderWallsUiCalls.subscribe)).toHaveLength(2);
  expect(await page.evaluate(() => {const c=(window as any).__orderWallsUiCalls;return c.subscribe.length-c.unsubscribe.length;})).toBe(1);

  await selectChartInterval(panel,'5m');
  const viewportCount = await page.evaluate(() => (window as any).__orderWallsUiCalls.viewport.length);
  await page.evaluate(() => {
    const engine = ([...(window as any).__terminal.panels.values()][0] as any).engine;
    const range = engine.visibleRange();
    if (range) engine.setRange({ from: range.from - 60, to: range.to - 60 });
  });
  await expect.poll(() => page.evaluate(() => (window as any).__orderWallsUiCalls.viewport.length)).toBeGreaterThan(viewportCount);
  await page.setViewportSize({ width: 900, height: 760 });
  expect(await page.evaluate(() => (window as any).__orderWallsUiCalls.subscribe.length)).toBe(2);
  expect(await page.evaluate(() => {const c=(window as any).__orderWallsUiCalls;return c.subscribe.length-c.unsubscribe.length;})).toBe(1);

  await chooseChartMarket(panel, 'Binance · BTCUSDT Spot');
  await expect.poll(() => page.evaluate(() => (window as any).__orderWallsUiCalls.subscribe.length)).toBe(3);
  await chooseChartMarket(panel, 'Hyperliquid · BTC Perp');
  await expect(panel.locator('.active-indicator[data-definition-id="native.order-walls"]')).toContainText('Unavailable');
  expect(await page.evaluate(() => (window as any).__orderWallsUiCalls.subscribe.length)).toBe(3);

  await page.reload();
  await page.waitForFunction(() => (window as any).__terminal?.panels.size === 2);
  const restored = await page.evaluate(() => {
    const p = [...(window as any).__terminal.panels.values()][0];
    return { series: p.diagnostics().series, walls: p.diagnostics().series.indicators.find((i: any) => i.definitionId === 'native.order-walls') };
  });
  expect(restored.series.venue).toBe('hyperliquid');
  expect(restored.walls.settings).toMatchObject({ method: 'absolute', thresholdUsd: 725000, aggregation: 50, colorMode: 'bid-ask', thicknessPx: 3, opacity: .7, showHistory: false, showPriceLines: true });
  await expect(panel.locator('.active-indicator[data-definition-id="native.order-walls"]')).toContainText('Unavailable');
  expect(errors).toEqual([]);
});

for (const retryWithoutCursor of [false,true]) test(`Order Walls exposes scoped history retry with ${retryWithoutCursor ? 'a superseded revision' : 'a resume cursor'}`, async ({ page }) => {
  await installDepthFixture(page);
  const panel = page.locator('.candle-panel').first();
  const panelId = await panel.getAttribute('data-panel-id');
  await chooseChartMarket(panel, 'Binance · BTCUSDT Spot');
  await page.evaluate(() => {
    const feed = (window as any).__terminal.feed;
    (window as any).__orderWallsRetryUi = { ids: [], callback: undefined };
    feed.subscribeOrderWalls = (id: string, _request: unknown, callback: unknown) => {
      (window as any).__orderWallsRetryUi.callback = callback;
      (window as any).__orderWallsRetryUi.panelId = id;
      return () => {};
    };
    feed.retryOrderWallsHistory = (id: string) => {
      const ui = (window as any).__orderWallsRetryUi; ui.ids.push(id);
      ui.callback({ kind: 'patch', patches: [], status: { state: 'live', lastConfirmedAt: Date.now(), message: 'Resuming the validated Order Walls history prefix.',
        archive: { profileId: 'binance-spot-profile', market: 'spot', state: 'loading', requestComplete: false, rangeComplete: false,
          from: Date.now() - 3_600_000, to: Date.now(), gaps: [], requestedBandPercent: 10, profileBandPercent: 10,
          requestedTopN: 8, exact: true } } });
    };
  });
  await addIndicator(panel, 'Order Walls');
  await expect.poll(() => page.evaluate(() => Boolean((window as any).__orderWallsRetryUi.callback))).toBe(true);
  await page.evaluate((retryWithoutCursor) => (window as any).__orderWallsRetryUi.callback({ kind: 'patch', patches: [], status: {
    state: 'live', lastConfirmedAt: Date.now(), message: 'History request incomplete; validated prefix retained and can be resumed.',
    archive: { profileId: 'binance-spot-profile', market: 'spot', state: 'partial', requestComplete: false, ...(retryWithoutCursor ? {retryable: true} : {resumeAfter: 321}),
      from: Date.now() - 3_600_000, to: Date.now(), gaps: [], requestedBandPercent: 10, profileBandPercent: 10,
      requestedTopN: 8, exact: true },
  } }), retryWithoutCursor);

  const resume = panel.getByRole('button', { name: 'Resume Order Walls history', exact: true });
  await expect(resume).toBeVisible();
  await resume.click();
  await expect.poll(() => page.evaluate(() => (window as any).__orderWallsRetryUi.ids)).toEqual([panelId]);
  await expect(resume).toHaveCount(0);
  await expect(panel.locator('.order-walls-notice')).toContainText('history loading');

  await panel.getByRole('button', { name: 'Hide Order Walls', exact: true }).click();
  await expect(panel.locator('.order-walls-notice')).toBeHidden();
  await expect(resume).toHaveCount(0);
});

test('Order Walls releases its current/history consumer while a Dockview panel is hidden and on destroy', async ({ page }) => {
  await installDepthFixture(page);
  const panel = page.locator('.candle-panel').first(), panelId = await panel.getAttribute('data-panel-id');
  await page.evaluate(() => {
    const feed = (window as any).__terminal.feed;
    const calls = (window as any).__orderWallsVisibilityCalls = { subscribe: 0, unsubscribe: 0 };
    const subscribe = feed.subscribeOrderWalls.bind(feed);
    feed.subscribeOrderWalls = (id: string, request: unknown, callback: unknown) => {
      calls.subscribe++;
      const release = subscribe(id, request, callback);
      return () => { calls.unsubscribe++; release(); };
    };
  });
  await chooseChartMarket(panel, 'Binance · BTCUSDT Spot');
  await addIndicator(panel, 'Order Walls');
  await expect.poll(() => page.evaluate(() => (window as any).__orderWallsVisibilityCalls.subscribe)).toBe(1);

  await page.evaluate(id => {
    const p = (window as any).__terminal.panels.get(id);
    Object.defineProperty(p.params.api, 'isVisible', { configurable: true, value: false });
    p.visibility();
  }, panelId);
  await expect.poll(() => page.evaluate(() => (window as any).__orderWallsVisibilityCalls.unsubscribe)).toBe(1);

  await page.evaluate(id => {
    const p = (window as any).__terminal.panels.get(id);
    Object.defineProperty(p.params.api, 'isVisible', { configurable: true, value: true });
    p.visibility(); p.visibility();
  }, panelId);
  await expect.poll(() => page.evaluate(() => (window as any).__orderWallsVisibilityCalls.subscribe)).toBe(2);
  expect(await page.evaluate(() => (window as any).__orderWallsVisibilityCalls.subscribe)).toBe(2);

  await page.evaluate(id => (window as any).__terminal.panels.get(id).dispose(), panelId);
  expect(await page.evaluate(() => (window as any).__orderWallsVisibilityCalls.unsubscribe)).toBe(2);
});

test('wall tooltip uses the historical hit value and labels unknown bounds', async ({ page }) => {
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => (window as any).__terminal?.stats().panels.every((p: any) => p.bars === 5000));
  const panel = page.locator('.candle-panel').first();
  const panelId = await panel.getAttribute('data-panel-id');
  const text = await page.evaluate(id => {
    const p = (window as any).__terminal.panels.get(id);
    const start = Date.UTC(2026, 0, 1, 0, 0, 0);
    const segment = {
      id: 'fixture-wall', epoch: 1, side: 'bid', price: 83000, start, end: start + 5000,
      peakUsd: 170000, meanUsd: 80000, durationMs: 5000, percentile: 99,
      scopePartial: true, startKnown: false,
      valueRuns: [{ at: start, usd: 100000 }, { at: start + 2000, usd: 130000 }],
      valueRunsTruncated: false, endReason: 'censored', endKnown: false, censoredReason: 'depth sequence gap',
    };
    const hit = { segment, at: start + 3000, x: 1, y: 1, priceLow: 83000, priceHigh: 83050 };
    const status = { state: 'gap', coverage: { complete: false, partial: true, reason: 'depth sequence gap' } };
    const tooltip = p.orderWallsControls.tooltip(hit, p.diagnostics().series, status, start + 7000);
    p.heatmapControls.showSharedTooltip(tooltip);
    const knownExit = p.orderWallsControls.tooltip({ ...hit, segment: { ...segment, startKnown: true, endReason: 'removed', endKnown: true } }, p.diagnostics().series, status, start + 7000);
    const truncated = p.orderWallsControls.tooltip({ ...hit, segment: { ...segment, valueRuns: [{ at: start + 4000, usd: 140000 }], valueRunsTruncated: true } }, p.diagnostics().series, status, start + 7000);
    return { tooltip, knownExit, truncated };
  }, panelId);

  expect(text.tooltip).toContain('Binance · BTCUSDT USD-M Perp');
  expect(text.tooltip).toContain('Resting notional $130,000 at 2026-01-01 00:00:03.000 UTC');
  expect(text.tooltip).not.toContain('$80,000');
  expect(text.tooltip).not.toContain('$170,000');
  expect(text.tooltip).toContain('Observed since 2026-01-01 00:00:00.000 UTC · start unknown');
  expect(text.tooltip).toContain('Censored at last confirmed 2026-01-01 00:00:05.000 UTC · depth sequence gap');
  expect(text.tooltip).toContain('feed gap');
  expect(text.knownExit).toContain('Observed exit 2026-01-01 00:00:05.000 UTC · level removed');
  expect(text.knownExit).not.toContain('Censored at');
  expect(text.truncated).toContain('Historical notional unavailable · earlier value history was evicted');
  await expect(panel.locator('.heatmap-readout')).toHaveText(text.tooltip);
});

test('Fit Walls changes only the primary vertical scale and keeps it manual through the next candle update', async ({ page }) => {
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => (window as any).__terminal?.stats().panels.every((p: any) => p.bars >= 1000));
  const panel = page.locator('.candle-panel').first(), panelId = await panel.getAttribute('data-panel-id');
  await page.evaluate(() => {
    (window as any).__terminal.feed.subscribeOrderWalls = () => () => {};
  });
  await addIndicator(panel, 'Order Walls');
  await page.evaluate(id => {
    const p = (window as any).__terminal.panels.get(id), last = p.candles.at(-1), start = last.t;
    const old = { id: 'past-only', epoch: 1, side: 'bid', price: last.c * .9, start: start - 3600000, end: null,
      peakUsd: 500000, meanUsd: 500000, durationMs: 0, percentile: null, scopePartial: true, startKnown: false,
      detectionMode: 'top-levels', currentSelection: false, rank: 1, valueRuns: [{ at: start - 3600000, usd: 500000, percentile: null, rank: 1, quantity: 1 }],
      valueRunsTruncated: false, endReason: null, endKnown: false };
    p.engine.setOrderWallSnapshot([old], { state: 'loading', tickSize: 0.01, lastConfirmedAt: start - 3600000,
      archive: { profileId: 'fixture', state: 'complete', from: start - 3600000, to: start - 1, gaps: [], requestedBandPercent: 10, profileBandPercent: 10, requestedTopN: 8, exact: true } });
    p.orderWallsControls.setStatus({ state: 'loading', lastConfirmedAt: start - 3600000,
      archive: { profileId: 'fixture', state: 'complete', from: start - 3600000, to: start - 1, gaps: [], requestedBandPercent: 10, profileBandPercent: 10, requestedTopN: 8, exact: true } });
  }, panelId);

  await panel.getByRole('button', { name: 'Order Walls settings', exact: true }).click();
  const settings = panel.locator('dialog.order-walls-settings');
  await expect(settings.getByRole('button', { name: 'Fit Walls', exact: true })).toBeDisabled();
  await page.evaluate(id => {
    const p = (window as any).__terminal.panels.get(id), last = p.candles.at(-1), start = last.t;
    const low = last.c * 1.001, high = last.c * 1.01;
    const segment = (wallId: string, price: number, side: 'bid' | 'ask') => ({
      id: wallId, archiveEntryId: wallId, epoch: 1, side, price, priceExact: String(price), start, end: null,
      peakUsd: 500000, meanUsd: 500000, durationMs: 0, percentile: null, scopePartial: true, startKnown: false,
      detectionMode: 'top-levels', currentSelection: true, rank: 1, valueRuns: [{ at: start, usd: 500000, percentile: null, rank: 1, quantity: 1 }],
      valueRunsTruncated: false, endReason: null, endKnown: false,
    });
    p.engine.setOrderWallSnapshot([segment('fit-bid', low, 'bid'), segment('fit-ask', high, 'ask')], {
      state: 'live', tickSize: 0.01, lastConfirmedAt: start,
    });
    p.orderWallsControls.setStatus({ state: 'live', tickSize: 0.01, lastConfirmedAt: start });
  }, panelId);

  await expect(settings.getByRole('button', { name: 'Fit Walls', exact: true })).toBeVisible();
  const before = await page.evaluate(id => {
    const p = (window as any).__terminal.panels.get(id), chart = p.engine.chart;
    return { time: p.engine.visibleTimeRange(), price: chart.panes()[chart.primaryPaneIndex()].readoutScale().priceRange() };
  }, panelId);
  await settings.getByRole('button', { name: 'Fit Walls', exact: true }).click();
  const fitted = await page.evaluate(id => {
    const p = (window as any).__terminal.panels.get(id), chart = p.engine.chart;
    return { time: p.engine.visibleTimeRange(), price: chart.panes()[chart.primaryPaneIndex()].readoutScale().priceRange() };
  }, panelId);
  expect(fitted.time).toEqual(before.time);
  const candidates = await page.evaluate(id => {
    const p = (window as any).__terminal.panels.get(id);
    return p.engine.orderWallSegments ? [...p.engine.orderWallSegments.values()].map((segment: any) => segment.price) : [];
  }, panelId);
  expect(candidates.length).toBeGreaterThanOrEqual(2);
  expect(fitted.price.min).toBeLessThan(Math.min(...candidates));
  expect(fitted.price.max).toBeGreaterThan(Math.max(...candidates));

  await page.evaluate(id => {
    const p = (window as any).__terminal.panels.get(id), next = p.candles.map((c: any) => ({ ...c })), last = next.at(-1);
    last.c += 75; last.h = Math.max(last.h, last.c); last.revision++;
    p.engine.setSnapshot(next);
  }, panelId);
  await expect.poll(() => page.evaluate(id => {
    const p = (window as any).__terminal.panels.get(id), chart = p.engine.chart;
    return chart.panes()[chart.primaryPaneIndex()].readoutScale().priceRange();
  }, panelId)).toEqual(fitted.price);
  expect(await page.evaluate(id => (window as any).__terminal.panels.get(id).engine.visibleTimeRange(), panelId)).toEqual(before.time);
});

test('Order Walls distinguishes pending replay from an empty finished history',async({page})=>{
  await installDepthFixture(page);
  await page.evaluate(()=>{
    (window as any).__terminal.feed.subscribeOrderWalls=(_id:string,_request:unknown,callback:unknown)=>{
      (window as any).__wallProgressCallback=callback;return()=>{};
    };
  });
  const panel=page.locator('.candle-panel').first();await addIndicator(panel,'Order Walls');
  await page.evaluate(()=>{
    const from=Date.UTC(2026,9,27,12),to=from+4*3600000;
    (window as any).__wallProgressCallback({kind:'patch',patches:[],status:{state:'loading',provisional:true,replay:{from,to,through:from+3600000}}});
  });
  await expect(panel.locator('.order-walls-notice')).toHaveText('Loading earlier order history. Current order sizes are still updating.');
  await expect(panel.locator('.order-walls-notice')).not.toContainText(/replay|loaded through|remaining history pending/i);
  await page.screenshot({path:'/tmp/iqterminal-order-walls-replay-progress.png'});
  await page.evaluate(()=>(window as any).__wallProgressCallback({kind:'patch',patches:[],status:{state:'live',provisional:false}}));
  await expect(panel.locator('.order-walls-notice')).not.toContainText('History replay');
});


test('wall value patches preserve every point without rebuilding pane and indicator controls',async({page})=>{
  await installDepthFixture(page);
  await page.evaluate(()=>{(window as any).__terminal.feed.subscribeOrderWalls=(_id:string,_request:unknown,callback:unknown)=>{
    (window as any).__wallDataOnlyCallback=callback;return()=>{};
  };});
  const panel=page.locator('.candle-panel').first(),panelId=await panel.getAttribute('data-panel-id');await addIndicator(panel,'Order Walls');
  const result=await page.evaluate(id=>{
    const p=(window as any).__terminal.panels.get(id),send=(window as any).__wallDataOnlyCallback,at=Date.now()-10000;
    const segment={id:'data-only-wall',epoch:1,side:'bid',price:p.candles.at(-1).c,start:at,end:null,peakUsd:100000,meanUsd:100000,durationMs:0,percentile:null,scopePartial:false,startKnown:true,currentSelection:true,rank:1,
      detectionMode:'top-levels',valueRuns:[{at,usd:100000,percentile:null,rank:1,quantity:1}],valueRunsTruncated:false,endReason:null,endKnown:false};
    send({kind:'snapshot',segments:[segment],status:{state:'live',lastConfirmedAt:at}});
    const before=p.diagnostics().compositionWork.activeIndicatorRenders;
    for(let i=1;i<=100;i++)send({kind:'patch',patches:[{id:segment.id,revision:i,segment:{...segment,rank:i%8+1,durationMs:i,valueRuns:[]},valuePoints:[{at:at+i,usd:100000+i,percentile:null,rank:i%8+1,quantity:1+i/100}]}],status:{state:'live',lastConfirmedAt:at+i}});
    const after=p.diagnostics().compositionWork.activeIndicatorRenders,wall=p.engine.orderWallSegments.get(segment.id);
    send({kind:'patch',patches:[],status:{state:'loading',message:'Revalidating history'}});
    const loading=p.diagnostics().compositionWork.activeIndicatorRenders;
    return {before,after,loading,points:wall.valueRuns.length,last:wall.valueRuns.at(-1),rank:wall.rank};
  },panelId);
  expect(result.after).toBe(result.before);expect(result.loading).toBe(result.after+1);expect(result.points).toBe(101);
  expect(result.last).toMatchObject({usd:100100,quantity:2,rank:5});expect(result.rank).toBe(5);
  await expect(panel.getByRole('button',{name:'Hide Order Walls',exact:true})).toHaveAttribute('aria-busy','true');
  await page.evaluate(()=> (window as any).__wallDataOnlyCallback({kind:'patch',patches:[],status:{state:'live',lastConfirmedAt:Date.now()}}));
  await expect(panel.getByRole('button',{name:'Hide Order Walls',exact:true})).not.toHaveAttribute('aria-busy','true');
});

test('current snapshot tooltip reports one selected state without inventing episode duration',async({page})=>{
  await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=>(window as any).__terminal?.stats().panels.every((p:any)=>p.bars>=1000));
  await page.evaluate(()=>(window as any).__terminal.feed.subscribeOrderWalls=()=>()=>{});
  const panel=page.locator('.candle-panel').first(),id=await panel.getAttribute('data-panel-id');await addIndicator(panel,'Order Walls');
  const result=await page.evaluate(id=>{
    const p=(window as any).__terminal.panels.get(id),at=Date.now()-10000,price=p.candles.at(-1).c;
    const snapshot={id:'explicit-current-snapshot-fixture',archiveEntryId:'current-checkpoint',presentationKind:'current-snapshot',currentSelection:true,epoch:1,side:'bid',price,priceExact:String(price),
      start:at,end:null,peakUsd:130000,meanUsd:130000,durationMs:0,percentile:null,scopePartial:false,startKnown:false,rank:3,detectionMode:'top-levels',
      valueRuns:[{at,usd:130000,percentile:null,rank:3,quantity:1.5,quantityExact:'1.50000000',notionalExact:'130000.00000000'}],valueRunsTruncated:false,endReason:null,endKnown:false};
    const status={state:'live',currentSubscribed:true,lastConfirmedAt:at+5000,coverage:{complete:true,partial:false,from:at-100000,to:at},archive:{profileId:'explicit-fixture',state:'complete',from:at-100000,to:at,confirmedTo:at,gaps:[],requestedTopN:8,requestedBandPercent:10,profileBandPercent:10,exact:true,requestComplete:true}};
    p.engine.setOrderWallSnapshot([snapshot],status);p.orderWallsControls.setStatus(status);
    const text=p.orderWallsControls.tooltip({segment:snapshot,at,x:0,y:0,priceLow:price,priceHigh:price,percentile:null},p.diagnostics().series,status,at+7000);
    p.heatmapControls.showSharedTooltip(text);return {text,retention:p.engine.orderWallsDiagnostics(),snapshotAt:at,scope:'Explicit diagnostic fixture in real native chart; no venue, serving, foreground or latency acceptance'};
  },id);
  expect(result.retention).toMatchObject({archiveSegments:0,archiveValueRuns:0,directSegments:1,directValueRuns:1});
  expect(result.text).toContain('selected Top Level');expect(result.text).toContain('Selected snapshot');expect(result.text).toContain('observed rank #3');expect(result.text).toContain('1.5 BTC');
  expect(result.text).toContain('Resting notional $130,000');expect(result.text).toContain('observed book');
  for(const text of ['Observed since','Observed span','Duration','Active through','complete history window'])expect(result.text).not.toContain(text);
  await expect(panel.locator('.heatmap-readout')).toHaveText(result.text);
  await page.screenshot({path:`${process.env.IQ_HISTORY_CAPTURE_DIR??'artifacts/pi-history-r1/verified-wall-revisions-r1'}/current-snapshot-ui-fixture.png`});
});

test('background wall and connection status changes retain every pane canvas size', async ({page}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({width:1366,height:900});
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => (window as any).__terminal?.stats().panels.every((p:any) => p.bars >= 1000));
  await page.evaluate(() => {
    const t=(window as any).__terminal;
    t.feed.subscribeOrderWalls=()=>()=>{};
    t.feed.subscribeFootprint=()=>()=>{};
  });
  const panel=page.locator('.candle-panel').first();
  await addIndicator(panel,'Order Walls');
  await addIndicator(panel,'Footprint Totals');
  for (const width of [1366,760]) {
    await page.setViewportSize({width,height:900});
    await expect.poll(() => page.evaluate(() => {
      const t=(window as any).__terminal,p=[...t.panels.values()][0] as any;
      const workspace=document.querySelector('#workspace')!;
      return t.dock.width === workspace.clientWidth && t.dock.height === workspace.clientHeight
        && Math.abs(p.engine.chart.panes().reduce((sum:number,pane:any)=>sum+pane.base.mediaHeight,0)-p.chart.clientHeight)<1;
    })).toBe(true);
    const samples=await page.evaluate(async () => {
      const p=[...(window as any).__terminal.panels.values()][0] as any;
      const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
      const sizes=()=>p.engine.chart.panes().map((pane:any)=>[pane.base.element.width,pane.base.element.height,pane.top.element.width,pane.top.element.height]);
      const results=[];
      const archive={profileId:'geometry-fixture',market:p.selection.market,from:1800000000000,to:1800000060000,gaps:[],requestedBandPercent:10,profileBandPercent:10,requestedTopN:8,exact:true};
      for (const state of ['loading','partial','ready','partial','ready','loading']) {
        p.orderWallsControls.setStatus({state:'live',lastConfirmedAt:1800000050000,archive:{...archive,state,requestComplete:state==='ready',retryable:state==='partial',reason:state==='partial'?'A long bounded history status '.repeat(25):undefined}});
        p.status={...p.status,state:state==='partial'?'stale':'live',nativeHistory:undefined};
        p.footprintStatus={...p.footprintStatus,state:'live',history:undefined};
        p.updateStatus();
        await frame();
        results.push({sizes:sizes(),noticeHeight:p.orderWallsControls.notice.getBoundingClientRect().height,retry:!!p.orderWallsControls.notice.querySelector('button'),title:p.orderWallsControls.notice.title});
      }
      return results;
    });
    expect(samples[0]!.sizes.length).toBeGreaterThan(1);
    for(const sample of samples) {
      expect(sample.sizes).toEqual(samples[0]!.sizes);
      expect(sample.noticeHeight).toBe(24);
    }
    expect(samples[1]!.retry).toBe(true);
    expect(samples[2]!.retry).toBe(false);
    expect(samples[1]!.title).toContain('A long bounded history status');
  }
});
