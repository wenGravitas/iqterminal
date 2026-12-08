import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import Decimal from 'decimal.js';

if (process.env.IQ_AGGREGATION_STAGING_ACCEPTANCE !== '1') {
  throw Error('Set IQ_AGGREGATION_STAGING_ACCEPTANCE=1 to run the bounded staging reconciliation.');
}

const stagingOrigin = 'http://127.0.0.1:18780';
const receiptPath = process.env.IQ_AGGREGATION_RECONCILIATION_RECEIPT;
if (receiptPath && !/^artifacts\/candle-aggregation-r1\/[a-z0-9-]+\.json$/.test(receiptPath)) {
  throw Error('Reconciliation receipt must be a JSON file under artifacts/candle-aggregation-r1.');
}
const sourceReceipt = receiptPath ? JSON.parse(await readFile(receiptPath, 'utf8')) : undefined;
const receiptMarket = sourceReceipt?.targetMarket ?? sourceReceipt?.snapshot?.market;
const market = process.env.IQ_AGGREGATION_MARKET ?? receiptMarket ?? 'perpetual';
if (market !== 'spot' && market !== 'perpetual') throw Error('Aggregation market must be spot or perpetual.');
const continuation = process.env.IQ_AGGREGATION_TREV_CONTINUATION ?? sourceReceipt?.aggregation?.continuation ?? '12';
const reversal = process.env.IQ_AGGREGATION_TREV_REVERSAL ?? sourceReceipt?.aggregation?.reversal ?? '8';
if (![continuation, reversal].every(value => /^\d{1,6}$/.test(value) && Number(value) > 0)) {
  throw Error('TRev continuation and reversal must be positive integer tick distances.');
}
const spec = {version: 1, kind: 'trend-reversal', continuation, reversal, distanceUnit: 'ticks'};
const rowPrice = process.env.IQ_AGGREGATION_ROW_PRICE ?? (market === 'spot' ? '1' : '0.1');
if (!/^\d+(?:\.\d+)?$/.test(rowPrice) || Number(rowPrice) <= 0) throw Error('Footprint row price must be a positive decimal.');
const source = `binance:${market}:BTCUSDT`;
const tickSize = market === 'spot' ? '0.01' : '0.1';
const rawTradeLimit = Number(process.env.IQ_AGGREGATION_MAX_TRADES ?? 2_000);
if (!Number.isSafeInteger(rawTradeLimit) || rawTradeLimit < 1 || rawTradeLimit > 50_000) {
  throw Error('Raw execution limit must be an integer between 1 and 50,000.');
}
const reconciliationOutput = process.env.IQ_AGGREGATION_RECONCILIATION_OUTPUT
  ?? (market === 'perpetual'
    ? 'artifacts/candle-aggregation-r1/staging-independent-trev-reconciliation.json'
    : 'artifacts/candle-aggregation-r1/staging-independent-spot-trev-reconciliation.json');
if (!/^artifacts\/candle-aggregation-r1\/[a-z0-9-]+\.json$/.test(reconciliationOutput)) {
  throw Error('Reconciliation output must be a JSON file under artifacts/candle-aggregation-r1.');
}
let pageRequest;
let expectedPageCount;
let browserPageReplay;
if (sourceReceipt) {
  const history = sourceReceipt.historyPage;
  const receiptResponses = sourceReceipt.responses ?? sourceReceipt.responseProgress;
  const receiptRender = sourceReceipt.finalRender ?? sourceReceipt.render;
  const earlierResponse = receiptResponses?.findLast(response =>
    response.detail === 'candles'
    && (history?.beforeFirstExecution === undefined || response.requestWindow?.beforeFirstExecution === history.beforeFirstExecution)
    && typeof response.requestWindow?.beforeFirstExecution === 'string'
    && response.frame?.state === 'ready'
    && response.frame?.candles > 0
    && (history?.olderCandles === undefined || response.frame.candles === history.olderCandles));
  if (!earlierResponse?.requestWindow?.originId) {
    throw Error('Receipt does not contain a ready earlier candle page with an origin ID.');
  }
  if (receiptMarket !== market
    || sourceReceipt.aggregation?.kind !== 'trend-reversal'
    || sourceReceipt.aggregation.continuation !== continuation
    || sourceReceipt.aggregation.reversal !== reversal) {
    throw Error('Reconciliation market or TRev spec differs from the browser receipt.');
  }
  const candleId = JSON.parse(receiptRender?.candleDomain?.first?.aggregationId ?? 'null');
  if (!Array.isArray(candleId) || candleId.length !== 3 || !/^[a-f0-9]{64}$/.test(candleId[0])
    || !Number.isSafeInteger(candleId[1])) {
    throw Error('Receipt lacks the aggregation epoch and anchor needed to bind its history domain.');
  }
  const aggregationKey = `agg:1:trev:${sourceReceipt.aggregation.distanceUnit}:${continuation}:${reversal}`;
  const historyDomain = JSON.stringify([
    'execution-aggregation:4', candleId[0], source, aggregationKey, tickSize, candleId[1],
  ]);
  pageRequest = {
    from: earlierResponse.requestWindow.from,
    to: earlierResponse.requestWindow.to,
    originId: earlierResponse.requestWindow.originId,
    beforeFirstExecution: earlierResponse.requestWindow.beforeFirstExecution,
    historyDomain,
  };
  expectedPageCount = history?.olderCandles ?? earlierResponse.frame.candles;
  browserPageReplay = history?.pageReplay ?? {
    firstKey: Number(earlierResponse.frame.first?.firstExecution?.split(':').at(-1)),
    lastKey: Number(earlierResponse.frame.last?.firstExecution?.split(':').at(-1)),
  };
  if (!Number.isSafeInteger(browserPageReplay.firstKey) || !Number.isSafeInteger(browserPageReplay.lastKey)) {
    throw Error('Receipt does not include the earlier page execution bounds.');
  }
} else {
  pageRequest = {from: String(Date.now() - 15 * 60 * 1000), to: String(Date.now() - 30_000)};
}
const verificationScriptSha256 = createHash('sha256')
  .update(await readFile(new URL(import.meta.url)))
  .digest('hex');

async function boundedJson(response, maximumBytes, label) {
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.byteLength > maximumBytes) throw Error(`${label} exceeded its ${maximumBytes}-byte response bound.`);
  if (!response.ok) throw Error(`${label} returned HTTP ${response.status}: ${bytes.toString('utf8').slice(0, 500)}`);
  return {value: JSON.parse(bytes.toString('utf8')), bytes: bytes.byteLength};
}

function boundedCurlJson(url, maximumBytes, label) {
  const body = execFileSync('curl', [
    '--fail', '--silent', '--show-error', '--max-time', '15',
    '--retry', '2', '--retry-all-errors', '--retry-delay', '1', url.href,
  ], {encoding: 'utf8', maxBuffer: maximumBytes + 1});
  const bytes = Buffer.byteLength(body);
  if (bytes > maximumBytes) throw Error(`${label} exceeded its ${maximumBytes}-byte response bound.`);
  return {value: JSON.parse(body), bytes};
}

const request = new URL('/v2/history/aggregation', stagingOrigin);
for (const [key, value] of Object.entries({
  market, spec: JSON.stringify(spec), rowPrice,
  ...pageRequest, detail: 'footprint', wireVersion: '6',
})) request.searchParams.set(key, value);

const stagedResponse = await fetch(request, {signal: AbortSignal.timeout(30_000)});
const staged = await boundedJson(stagedResponse, 8 * 1024 * 1024, 'Staging aggregation response');
assert.equal(staged.value.version, 6);
const frame = staged.value.frame;
assert.equal(frame.source, source);
assert.equal(frame.aggregation.kind, 'trend-reversal');
assert.equal(frame.aggregation.continuation, spec.continuation);
assert.equal(frame.aggregation.reversal, spec.reversal);
assert.equal(frame.geometry.tickSize, tickSize);
assert.equal(frame.geometry.rowPrice, rowPrice);
const candles = frame.candles.filter(candle => candle.closed);
assert.ok(candles.length > 0, 'The staging response must contain closed candles.');
if (expectedPageCount !== undefined) {
  assert.equal(frame.mode, 'snapshot', 'The staging history page must be an immutable snapshot.');
  assert.equal(candles.length, expectedPageCount, 'The staging page must match the browser receipt candle count.');
  assert.equal(candles[0].firstExecution, `${source}:agg:${browserPageReplay.firstKey}`);
  assert.equal(candles.at(-1).firstExecution, `${source}:agg:${browserPageReplay.lastKey}`);
} else {
  assert.equal(candles.length >= 50, true, 'The staging window must contain at least 50 closed candles.');
  candles.splice(0, candles.length - 50);
}

const sequence = value => Number(value.slice(value.lastIndexOf(':') + 1));
const firstExecution = sequence(candles[0].firstExecution);
const lastExecution = sequence(candles.at(-1).lastExecution);
if (!Number.isSafeInteger(firstExecution) || !Number.isSafeInteger(lastExecution)
  || firstExecution < 1 || lastExecution < firstExecution
  || lastExecution - firstExecution + 1 > rawTradeLimit) {
  throw Error('The selected event-candle window is outside the bounded raw execution range.');
}

const rawTrades = [];
for (let cursor = firstExecution; cursor <= lastExecution;) {
  const limit = Math.min(1000, lastExecution - cursor + 1);
  const url = new URL(market === 'spot'
    ? 'https://api.binance.com/api/v3/aggTrades'
    : 'https://fapi.binance.com/fapi/v1/aggTrades');
  url.searchParams.set('symbol', 'BTCUSDT');
  url.searchParams.set('fromId', String(cursor));
  url.searchParams.set('limit', String(limit));
  const {value: page} = boundedCurlJson(url, 2 * 1024 * 1024, 'Binance aggTrades page');
  if (!Array.isArray(page) || !page.length) throw Error('Binance returned no executions for the selected retained candle range.');
  for (const trade of page) {
    if (trade.a > lastExecution) break;
    assert.equal(trade.a, cursor, 'The Binance aggregate execution sequence has a gap.');
    rawTrades.push(trade);
    cursor++;
  }
}
assert.equal(rawTrades.length, lastExecution - firstExecution + 1);

const exact = value => new Decimal(value).toFixed();
const checked = [];
for (const candle of candles) {
  const first = sequence(candle.firstExecution);
  const last = sequence(candle.lastExecution);
  const trades = rawTrades.filter(trade => trade.a >= first && trade.a <= last);
  assert.equal(trades.length, candle.trades, `Trade count for executions ${first}–${last}`);
  assert.equal(trades[0]?.a, first);
  assert.equal(trades.at(-1)?.a, last);
  assert.equal(last - first + 1, trades.length);

  let open;
  let close;
  let high;
  let low;
  let volume = new Decimal(0);
  let quoteVolume = new Decimal(0);
  let delta = new Decimal(0);
  let quoteDelta = new Decimal(0);
  let minDelta = new Decimal(0);
  let maxDelta = new Decimal(0);
  let minQuoteDelta = new Decimal(0);
  let maxQuoteDelta = new Decimal(0);
  const cells = new Map();

  for (const trade of trades) {
    const price = new Decimal(trade.p);
    const quantity = new Decimal(trade.q);
    const notional = price.mul(quantity);
    const signedQuantity = trade.m ? quantity.negated() : quantity;
    const signedNotional = trade.m ? notional.negated() : notional;
    if (open === undefined) open = price;
    close = price;
    high = high === undefined || price.gt(high) ? price : high;
    low = low === undefined || price.lt(low) ? price : low;
    volume = volume.add(quantity);
    quoteVolume = quoteVolume.add(notional);
    delta = delta.add(signedQuantity);
    quoteDelta = quoteDelta.add(signedNotional);
    minDelta = Decimal.min(minDelta, delta);
    maxDelta = Decimal.max(maxDelta, delta);
    minQuoteDelta = Decimal.min(minQuoteDelta, quoteDelta);
    maxQuoteDelta = Decimal.max(maxQuoteDelta, quoteDelta);

    const priceRow = price.div(rowPrice).floor().mul(rowPrice).toFixed();
    const cell = cells.get(priceRow) ?? {
      buy: new Decimal(0), sell: new Decimal(0),
      buyNotional: new Decimal(0), sellNotional: new Decimal(0), trades: 0,
    };
    const side = trade.m ? 'sell' : 'buy';
    cell[side] = cell[side].add(quantity);
    cell[`${side}Notional`] = cell[`${side}Notional`].add(notional);
    cell.trades++;
    cells.set(priceRow, cell);
  }

  const expected = {open, high, low, close, volume, quoteVolume, delta, quoteDelta, minDelta, maxDelta, minQuoteDelta, maxQuoteDelta};
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(exact(candle[key]), value.toFixed(), `${key} for executions ${first}–${last}`);
  }
  assert.equal(candle.openTimeMs, trades[0].T, `Opening execution time for ${first}–${last}`);
  assert.equal(candle.closeTimeMs, trades.at(-1).T, `Closing execution time for ${first}–${last}`);
  assert.equal(candle.cells.length, cells.size, `Price-row count for executions ${first}–${last}`);
  for (const cell of candle.cells) {
    const actual = cells.get(exact(cell.price));
    assert.ok(actual, `Missing price row ${cell.price} in executions ${first}–${last}`);
    for (const key of ['buy', 'sell', 'buyNotional', 'sellNotional', 'trades']) {
      const value = typeof actual[key] === 'number' ? String(actual[key]) : actual[key].toFixed();
      assert.equal(exact(cell[key]), value, `${key} at price row ${cell.price} for executions ${first}–${last}`);
    }
  }
  checked.push({firstExecution: first, lastExecution: last, aggregateExecutions: trades.length});
}

const report = {
  evidence: sourceReceipt
    ? `A ${candles.length}-candle staging TRev earlier page from the recorded browser run was reconciled independently against Binance public aggTrades; this is bounded real-source financial evidence, not full-history or cross-venue acceptance.`
    : `A recent 50-candle staging ${market === 'spot' ? 'Binance Spot' : 'Binance USD-M'} TRev window was reconciled independently against public aggTrades; this is bounded real-source financial evidence, not full-history or cross-venue acceptance.`,
  clientSourceRevision: execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim(),
  verificationScriptSha256,
  platform: process.arch,
  ...(receiptPath ? {
    sourceReceipt: receiptPath,
    browserPageReplay,
    ...(sourceReceipt.failureStage ? {browserRunFailureStage: sourceReceipt.failureStage} : {}),
  } : {}),
  stagingWireVersion: staged.value.version,
  source: frame.source,
  aggregation: frame.aggregation,
  rowPrice,
  stagingFrameState: frame.state,
  stagingCoverage: frame.coverage,
  stagingProgress: frame.progress,
  window: {fromMs: candles[0].openTimeMs, toMs: candles.at(-1).closeTimeMs, bars: candles.length},
  exchangeExecutionRange: {first: firstExecution, last: lastExecution, records: rawTrades.length},
  stagingResponseBytes: staged.bytes,
  checks: ['contiguous exchange aggregate IDs', 'OHLC', 'base and quote volume', 'buy/sell delta and ordered extrema', 'price-row quantities and observed notionals', 'first and last execution times'],
  checked,
  limitations: sourceReceipt
    ? `This checks only the ${candles.length}-candle earlier page recorded by ${receiptPath} against Binance ${market === 'spot' ? 'Spot' : 'USD-M'} executions for one ${continuation}/${reversal} tick preset and ${rowPrice} quote-price rows. The source browser run${sourceReceipt.failureStage ? ` later failed its ${sourceReceipt.failureStage} gate` : ' passed its recorded gate'}; this does not validate workspace replay. The staging descriptor remains ${frame.coverage.complete ? 'complete' : 'incomplete'}; this does not prove full source history, other presets or venues, or platform performance.`
    : `This checks 50 recent Binance ${market === 'spot' ? 'Spot' : 'USD-M'} candles for one ${continuation}/${reversal} tick preset and ${rowPrice} quote-price rows. It does not prove all history, other presets or venues, or platform performance.`,
};
await mkdir('artifacts/candle-aggregation-r1', {recursive: true});
await writeFile(reconciliationOutput, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({status: 'verified', ...report, checked: `${checked.length} event candles`}));
