/** DOM-free Trade Size contract. Mirrored into the companion; no raw history wire. */
export const TSIZE_VERSION = 1;
export const TSIZE_MINUTE = 60_000;
export const TSIZE_DEFAULT_BOUNDARIES = ['10000', '25000', '50000', '100000', '200000', '300000'] as const;
export const TSIZE_MAX_MINUTES = 10_080;
export type TSizeSide = 'buy' | 'sell';
export type TSizeMode = 'delta' | 'bid-ask' | 'volume' | 'count';
export interface TSizeCell { buy: string; sell: string; buyCount: number; sellCount: number }
export interface TSizeMinute { time: number; cells: TSizeCell[] }
export interface TSizeGap { from: number; to: number; reason: string }
export interface TSizeCoverage { from: number; to: number; gaps: TSizeGap[]; kind: 'recorded' | 'session' }
export interface TSizeInstrument {
  id: string; venue: string; product: 'spot' | 'perpetual'; native: string;
  base: string; quote: string; settlement?: string; namespace?: string; quantityUnit?: 'base' | 'contracts';
}
export type TSizeQuantity = { kind: 'base'; multiplier?: string }
  | { kind: 'linear-contracts'; basePerContract: string }
  | { kind: 'inverse-contracts'; quotePerContract: string };
export interface TSizeExecution {
  executionId: string; timeMs: number; side: 'buy' | 'sell' | 'unknown';
  priceText?: string; quantityText?: string; quoteNotionalText?: string;
}
export interface TSizePage {
  version: 1; instrument: TSizeInstrument; boundaries: string[]; from: number; to: number;
  watermark: string; revision: string; replaceFrom?: number; minutes: TSizeMinute[]; coverage: TSizeCoverage;
  status: 'live' | 'stale' | 'loading' | 'unavailable'; semantics: string; asOf: number;
}
const DECIMAL = /^(?:0|[1-9]\d{0,23})(?:\.\d{1,32})?$/;
export function tsizeDecimal(value: unknown): string {
  if (typeof value !== 'string' || !DECIMAL.test(value)) throw Error('A bounded plain nonnegative decimal is required.');
  const [whole, fraction = ''] = value.split('.'), trimmed = fraction.replace(/0+$/, '');
  return trimmed ? `${whole}.${trimmed}` : whole!;
}
function parts(value: string) { const [whole = '0', fraction = ''] = value.split('.'); return { coefficient: BigInt(whole + fraction), scale: fraction.length }; }
function text(coefficient: bigint, scale: number): string {
  const negative = coefficient < 0n; if (negative) coefficient = -coefficient;
  const digits = coefficient.toString().padStart(scale + 1, '0');
  const result = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}`.replace(/\.?0+$/, '') : digits;
  return (negative && coefficient !== 0n ? '-' : '') + result;
}
export function tsizeCompare(left: string, right: string) {
  const a = parts(tsizeDecimal(left)), b = parts(tsizeDecimal(right)), scale = Math.max(a.scale, b.scale);
  const x = a.coefficient * 10n ** BigInt(scale - a.scale), y = b.coefficient * 10n ** BigInt(scale - b.scale);
  return x < y ? -1 : x > y ? 1 : 0;
}
export function tsizeAdd(left: string, right: string, subtract = false): string {
  const a = parts(tsizeDecimal(left)), b = parts(tsizeDecimal(right)), scale = Math.max(a.scale, b.scale);
  return text(a.coefficient * 10n ** BigInt(scale - a.scale) + (subtract ? -1n : 1n) * b.coefficient * 10n ** BigInt(scale - b.scale), scale);
}
export function tsizeMultiply(left: string, right: string): string {
  const a = parts(tsizeDecimal(left)), b = parts(tsizeDecimal(right)); return text(a.coefficient * b.coefficient, a.scale + b.scale);
}
export function tsizeBoundaries(value: unknown = TSIZE_DEFAULT_BOUNDARIES): string[] {
  if (!Array.isArray(value) || value.length !== 6) throw Error('Enter six increasing size boundaries.');
  const values = value.map(v => tsizeDecimal(typeof v === 'number' && Number.isFinite(v) ? String(v) : v));
  for (let i = 0; i < values.length; i++) if (tsizeCompare(values[i]!, '0') <= 0 || tsizeCompare(values[i]!, '1000000000000') > 0
    || (values[i]!.split('.')[1]?.length ?? 0) > 8 || i > 0 && tsizeCompare(values[i - 1]!, values[i]!) >= 0) throw Error('Size boundaries must increase, be positive and at most $1 trillion (eight decimal places).');
  return values;
}
export function tsizeBucket(notional: string, boundaries: readonly string[]): number {
  tsizeDecimal(notional); for (let i = 0; i < boundaries.length; i++) if (tsizeCompare(notional, boundaries[i]!) < 0) return i; return 6;
}
export function tsizeEmptyCell(): TSizeCell { return { buy: '0', sell: '0', buyCount: 0, sellCount: 0 }; }
export function tsizeEmptyMinute(time: number): TSizeMinute { return { time, cells: Array.from({ length: 7 }, tsizeEmptyCell) }; }
export function tsizeMergeCell(target: TSizeCell, value: TSizeCell) {
  const buyCount = target.buyCount + value.buyCount, sellCount = target.sellCount + value.sellCount;
  if (!Number.isSafeInteger(buyCount) || !Number.isSafeInteger(sellCount) || buyCount < 0 || sellCount < 0) throw Error('Trade count capacity exceeded.');
  target.buy = tsizeAdd(target.buy, value.buy); target.sell = tsizeAdd(target.sell, value.sell); target.buyCount = buyCount; target.sellCount = sellCount;
}
export function tsizeTotals(cells: readonly TSizeCell[]) {
  const total = tsizeEmptyCell(); for (const cell of cells) tsizeMergeCell(total, cell);
  return { ...total, volume: tsizeAdd(total.buy, total.sell), delta: tsizeAdd(total.buy, total.sell, true), count: total.buyCount + total.sellCount };
}
export function tsizeNotional(trade: TSizeExecution, quantity: TSizeQuantity): string {
  if (!trade.quantityText || !trade.priceText) throw Error('Exact instrument price and quantity are required.');
  const size = tsizeDecimal(trade.quantityText), price = tsizeDecimal(trade.priceText);
  if (tsizeCompare(size, '0') <= 0 || tsizeCompare(price, '0') <= 0) throw Error('Positive execution size and price are required.');
  const notional = quantity.kind === 'inverse-contracts' ? tsizeMultiply(size, quantity.quotePerContract)
    : tsizeMultiply(tsizeMultiply(price, size), quantity.kind === 'linear-contracts' ? quantity.basePerContract : quantity.multiplier ?? '1');
  if (tsizeCompare(notional, '0') <= 0) throw Error('Positive contract multiplier is required.');
  if (trade.quoteNotionalText !== undefined && tsizeCompare(notional, tsizeDecimal(trade.quoteNotionalText)) !== 0) throw Error('Execution notional conflicts with instrument quantity semantics.');
  return notional;
}
export function tsizeAccumulate(minute: TSizeMinute, side: TSizeSide, notional: string, boundaries: readonly string[]) {
  const cell = minute.cells[tsizeBucket(notional, boundaries)]!;
  if (!Number.isSafeInteger(cell[side === 'buy' ? 'buyCount' : 'sellCount'] + 1)) throw Error('Trade count capacity exceeded.');
  if (side === 'buy') { cell.buy = tsizeAdd(cell.buy, notional); cell.buyCount++; }
  else { cell.sell = tsizeAdd(cell.sell, notional); cell.sellCount++; }
}
