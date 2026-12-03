/** Versioned, DOM-free Alerts R1 contract. Synced into the companion service. */
export const ALERTS_VERSION = 1 as const;
export const ALERT_LIMITS = Object.freeze({ definitions: 10_000, history: 100_000, historyDays: 90, page: 500, bodyBytes: 16_384, message: 2_000, lineCount: 128 });
export const PRICE_OPERATORS = ['crossing', 'crossing-up', 'crossing-down', 'greater-than', 'less-than'] as const;
export type PriceOperator = typeof PRICE_OPERATORS[number];
export type AlertStatus = 'active' | 'paused' | 'triggered' | 'expired';
export type AlertSound = 'silent' | 'bell' | 'chime' | 'alarm';
export interface AlertInstrument {
  venue: 'binance' | 'hyperliquid' | 'lighter' | 'bybit' | 'coinbase';
  product: 'spot' | 'perpetual'; native: string; settlement?: string; namespace?: 'inverse';
  base: string; quote: string; label: string;
}
export function alertInstrumentKey(instrument: Pick<AlertInstrument, 'venue' | 'product' | 'native' | 'settlement' | 'namespace'>) {
  return [instrument.venue, instrument.product, encodeURIComponent(instrument.native), encodeURIComponent(instrument.settlement ?? ''), ...(instrument.namespace ? [instrument.namespace] : [])].join(':');
}
export interface PriceAlertSource { kind: 'price'; field: 'last'; instrument: AlertInstrument }
export interface PriceAlertCondition { kind: 'price.threshold'; operator: PriceOperator; target: string; tickSize: string }
export interface AlertDelivery { inApp: boolean; desktop: boolean; sound: AlertSound }
export interface AlertInput {
  source: PriceAlertSource; condition: PriceAlertCondition; frequency: 'once' | 'repeat'; cooldownMs: number;
  expiresAt: number | null; name: string; message: string; delivery: AlertDelivery;
}
export interface AlertDefinition extends AlertInput {
  version: 1; id: string; owner: string; revision: number; status: AlertStatus; createdAt: number; updatedAt: number;
}
/** A source/evaluator may add versioned JSON state without involving a chart. */
export interface AlertRuntime {
  version: 1; occurrence: number; lastTriggeredAt: number | null;
  activationSequence: string | null; baselineValue: string | null; evaluator: Record<string, unknown>;
}
export type AlertSourceState = 'idle' | 'connecting' | 'recovering' | 'live' | 'stale' | 'gap' | 'unavailable' | 'error';
export interface AlertSourceHealth {
  id: string; state: AlertSourceState; reason: string; serverAt: number; lastObservedAt: number | null;
  lastPrice: string | null; tickSize: string | null; cursor: string | null;
}
export interface AlertRecord { definition: AlertDefinition; runtime: AlertRuntime; cursor: number; availability?: { state: 'available' | 'unsupported' | 'unavailable'; reason: string } }
export interface AlertSourceCapability {
  id: string; source: PriceAlertSource; authority: 'server'; supported: boolean; tickSize: string | null; health: AlertSourceHealth;
}
/** Only an authoritative source adapter creates these; never chart loading/replay. */
export interface AlertSample {
  sourceId: string; kind: string; sequence: string; at: number; receivedAt: number; value: string;
  provenance: 'durable-execution'; recovered: boolean;
}
export interface AlertSourceCheckpoint {
  sourceId: string; sequence: string; value: string; at: number; receivedAt: number; committedAt: number; tickSize: string; discontinuous?: boolean;
}
export interface AlertTrigger {
  id: string; alertId: string; revision: number; occurrence: number; at: number; committedAt: number;
  sourceId: string; sourceSequence: string; price: string; recovered: boolean; definition: AlertDefinition;
}
export type AlertJournalEvent =
  | { kind: 'alert'; cursor: number; at: number; alertId: string; record: AlertRecord | null }
  | { kind: 'trigger'; cursor: number; at: number; trigger: AlertTrigger; record: AlertRecord }
  | { kind: 'source'; cursor: number; at: number; health: AlertSourceHealth; gap: boolean };

function plain(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)); }
function fields(value: Record<string, unknown>, allowed: readonly string[]) { if (Object.keys(value).some(key => !allowed.includes(key))) throw Error('Unknown alert field. Refresh the application.'); }
function text(value: unknown, name: string, limit: number, required = false) {
  if (typeof value !== 'string' || value.length > limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value) || required && !value.trim()) throw Error(`Invalid ${name}.`);
  return value.trim();
}
export function validateAlertInstrument(raw: unknown): AlertInstrument {
  if (!plain(raw)) throw Error('Choose an instrument.');
  fields(raw, ['venue', 'product', 'native', 'settlement', 'namespace', 'base', 'quote', 'label']);
  if (!['binance', 'hyperliquid', 'lighter', 'bybit', 'coinbase'].includes(String(raw.venue)) || !['spot', 'perpetual'].includes(String(raw.product))) throw Error('Invalid venue or market type.');
  const native = text(raw.native, 'native instrument', 160, true);
  if (/[\s\x00-\x1f]/.test(native)) throw Error('Invalid native instrument.');
  if (raw.namespace !== undefined && (raw.namespace !== 'inverse' || raw.venue !== 'bybit' || raw.product !== 'perpetual')) throw Error('Invalid instrument namespace.');
  return { venue: raw.venue as AlertInstrument['venue'], product: raw.product as AlertInstrument['product'], native,
    ...(raw.settlement !== undefined ? { settlement: text(raw.settlement, 'settlement', 32, true) } : {}),
    ...(raw.namespace ? { namespace: 'inverse' as const } : {}), base: text(raw.base, 'base currency', 40, true), quote: text(raw.quote, 'quote currency', 40, true), label: text(raw.label, 'instrument label', 180, true) };
}

const pow10 = (n: number) => 10n ** BigInt(n);
/** Canonical decimal text; bounded exponent support also accepts JS coordinate values. */
export function decimalText(raw: string | number): string {
  if (typeof raw !== 'string' && typeof raw !== 'number' || typeof raw === 'number' && !Number.isFinite(raw)) throw Error('Enter a valid price.');
  const text = String(raw).trim();
  const match = /^([+-]?)(\d{1,30})(?:\.(\d{1,24}))?(?:e([+-]?\d{1,2}))?$/i.exec(text);
  if (!match) throw Error('Enter a decimal price without separators.');
  const exponent = Number(match[4] ?? 0); if (Math.abs(exponent) > 24) throw Error('Price precision exceeds the supported range.');
  let digits = match[2]! + (match[3] ?? ''), scale = (match[3]?.length ?? 0) - exponent;
  if (scale < 0) { digits += '0'.repeat(-scale); scale = 0; }
  if (scale > 24 || digits.length > 54) throw Error('Price precision exceeds the supported range.');
  digits = digits.replace(/^0+/, '') || '0';
  if (scale) digits = digits.padStart(scale + 1, '0');
  let result = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits;
  result = result.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return match[1] === '-' && result !== '0' ? `-${result}` : result;
}
export function decimalParts(raw: string | number) {
  const value = decimalText(raw), parts = value.split('.');
  return { units: BigInt(parts.join('')), scale: parts[1]?.length ?? 0 };
}
export function tickCount(value: string | number, tick: string | number): bigint {
  const v = decimalParts(value), t = decimalParts(tick);
  if (t.units <= 0n) throw Error('Instrument tick size is unavailable.');
  const numerator = v.units * pow10(t.scale), denominator = t.units * pow10(v.scale);
  if (numerator % denominator) throw Error(`Price must be a multiple of ${decimalText(tick)}.`);
  return numerator / denominator;
}
export function priceFromTicks(ticks: bigint, tick: string | number) {
  const t = decimalParts(tick), signed = ticks * t.units, sign = signed < 0n ? '-' : '', digits = (signed < 0n ? -signed : signed).toString().padStart(t.scale + 1, '0');
  return decimalText(sign + (t.scale ? `${digits.slice(0, -t.scale)}.${digits.slice(-t.scale)}` : digits));
}
export function snapAlertPrice(value: string | number, tick: string | number): string {
  const v = decimalParts(value), t = decimalParts(tick);
  if (v.units <= 0n || t.units <= 0n) throw Error('Enter a positive target price.');
  const numerator = v.units * pow10(t.scale), denominator = t.units * pow10(v.scale);
  const rounded = (numerator + denominator / 2n) / denominator;
  if (rounded <= 0n) throw Error('Target price must be at least one tick.');
  return priceFromTicks(rounded, tick);
}
export function validateAlertInput(raw: unknown, authoritativeTick?: string | null): AlertInput {
  if (!plain(raw)) throw Error('Invalid alert.');
  fields(raw, ['source', 'condition', 'frequency', 'cooldownMs', 'expiresAt', 'name', 'message', 'delivery']);
  if (!plain(raw.source) || raw.source.kind !== 'price' || raw.source.field !== 'last') throw Error('Only last traded price is supported in R1.');
  fields(raw.source, ['kind', 'field', 'instrument']);
  const instrument = validateAlertInstrument(raw.source.instrument);
  if (!plain(raw.condition) || raw.condition.kind !== 'price.threshold' || !PRICE_OPERATORS.includes(raw.condition.operator as PriceOperator)) throw Error('Choose a supported price condition.');
  fields(raw.condition, ['kind', 'operator', 'target', 'tickSize']);
  const tickSize = decimalText(authoritativeTick ?? text(raw.condition.tickSize, 'tick size', 80, true));
  const target = decimalText(text(raw.condition.target, 'target price', 80, true));
  if (tickCount(target, tickSize) <= 0n) throw Error('Enter a positive tick-aligned target price.');
  if (!['once', 'repeat'].includes(String(raw.frequency))) throw Error('Choose once only or repeating.');
  if (!Number.isSafeInteger(raw.cooldownMs) || Number(raw.cooldownMs) < 0 || Number(raw.cooldownMs) > 30 * 86400000) throw Error('Repeat cooldown must be between zero and 30 days.');
  if (raw.expiresAt !== null && (!Number.isSafeInteger(raw.expiresAt) || Number(raw.expiresAt) <= 0 || Number(raw.expiresAt) > 8640000000000000)) throw Error('Choose a valid expiration or no expiry.');
  if (!plain(raw.delivery) || typeof raw.delivery.inApp !== 'boolean' || typeof raw.delivery.desktop !== 'boolean' || !['silent', 'bell', 'chime', 'alarm'].includes(String(raw.delivery.sound))) throw Error('Choose valid notification settings.');
  fields(raw.delivery, ['inApp', 'desktop', 'sound']);
  return { source: { kind: 'price', field: 'last', instrument }, condition: { kind: 'price.threshold', operator: raw.condition.operator as PriceOperator, target, tickSize },
    frequency: raw.frequency as 'once' | 'repeat', cooldownMs: Number(raw.cooldownMs), expiresAt: raw.expiresAt as number | null,
    name: text(raw.name, 'alert name', 120), message: text(raw.message, 'alert message', ALERT_LIMITS.message), delivery: raw.delivery as unknown as AlertDelivery };
}
export const priceOperatorLabel = (operator: PriceOperator) => ({ crossing: 'Crossing', 'crossing-up': 'Crossing up', 'crossing-down': 'Crossing down', 'greater-than': 'Greater than', 'less-than': 'Less than' })[operator];
export function alertTitle(definition: AlertInput) { return definition.name || `${definition.source.instrument.base} ${priceOperatorLabel(definition.condition.operator).toLowerCase()} ${definition.condition.target}`; }

export function alertInputOf(definition: AlertDefinition): AlertInput {
  const { version: _version, id: _id, owner: _owner, revision: _revision, status: _status, createdAt: _created, updatedAt: _updated, ...input } = definition;
  return input;
}
