import {validListing,listingLabel,venueName,type Listing} from '../market-identity';
import { marketName,executionMarkets } from '../markets';
import type { ConnectionKey, Status } from '../feed/protocol';
import type { NormalizedExecution } from '../feed/footprint';
export type TickerUnit = string;
export type LegacyTickerUnit='BTC'|'USDT';
const assetUnit=(value:string)=>/^[A-Za-z0-9_.-]{1,40}$/.test(value);
/** Display preferences are not authority to subscribe; the worker must resolve current metadata. */
function nativeTickerIdentity(m:Listing){return validListing(m)&&m.venue==='lighter'&&m.quantityUnit!=='contracts'&&/^(0|[1-9]\d*)$/.test(m.native)&&Number.isSafeInteger(Number(m.native))&&assetUnit(m.base)&&assetUnit(m.quote)&&m.base!==m.quote&&(m.product==='perpetual'?m.quote==='USD'&&m.settlement==='USDC':m.quote==='USDC'&&m.settlement===undefined);}
export function nativeTickerEligible(m:Listing){return nativeTickerIdentity(m)&&m.status==='active';}
export function tickerUnits(instrument?:Listing){return instrument?{base:assetUnit(instrument.base)?instrument.base:'unknown-base',quote:assetUnit(instrument.quote)?instrument.quote:'unknown-quote'}:{base:'BTC',quote:'USDT'};}
export const SOUNDS = ['silent', 'bell', 'chime', 'alarm', 'jacktar'] as const;
export type Sound = typeof SOUNDS[number];
export interface Tier<Unit extends TickerUnit=LegacyTickerUnit> { id: string; name: string; minimum: number; unit: Unit; buyColor: string; sellColor: string; bold: boolean; pulse: boolean; sound: Sound; volume: number; toast: boolean }
export function isLegacyTier(tier:Tier<TickerUnit>):tier is Tier{return tier.unit==='BTC'||tier.unit==='USDT';}
export const TICKER_COLUMNS = [
  {id:"venueIcon",title:"E",label:"Venue icon",width:28},
  {id:"venue",title:"Venue",label:"Venue",width:68},
  {id:"marketType",title:"Type",label:"Market type",width:42},
  {id:"side",title:"Side",label:"Aggressor side",width:35},
  {id:"price",title:"Price USDT",label:"Price",width:100},
  {id:"quantity",title:"Size BTC",label:"Size BTC",width:100},
  {id:"notional",title:"Notional USDT",label:"Notional USDT",width:120},
] as const;
export type TickerColumn = typeof TICKER_COLUMNS[number]["id"];
/** Editable combo accepts ordinary numbers and compact K/M values. */
export function parseDisplayMinimum(text:string):number|null {
  const match=/^\s*(\d+(?:\.\d*)?|\.\d+)\s*([km]?)\s*$/i.exec(text);
  if(!match)return null;const value=Number(match[1])*(match[2].toLowerCase()==="m"?1e6:match[2].toLowerCase()==="k"?1e3:1);
  return Number.isFinite(value)&&value<=1e12?value:null;
}
export interface TickerConfig { version: 1; instrument?:Listing; columns: TickerColumn[]; markets: ConnectionKey[]; scope: ConnectionKey[]; tiers: Tier<TickerUnit>[]; displayMinimum: number; displayUnit: TickerUnit; side: 'both' | 'buy' | 'sell' | 'unknown'; muted: boolean; histogram: boolean; histogramSeconds: number; histogramOpacity: number }
/** Financial source changes rebind; display names, precision and status do not. */
export function tickerSourceIdentity(config:TickerConfig){const m=config.instrument;return JSON.stringify([config.markets,m&&[m.id,m.venue,m.product,m.native,m.base,m.quote,m.settlement,m.namespace,m.quantityUnit??'base',m.deployer]]);}
export function tickerMarketLabel(config:TickerConfig,market:ConnectionKey){return config.instrument?.id===market?listingLabel(config.instrument):marketName(market);}
export interface ClassifiedTrade { execution: NormalizedExecution; receivedAt: number; tier: Tier<TickerUnit> | null; notify: boolean }
export interface TickerBatch { type: 'ticker-batch'; ids: string[]; configRevision: number; generation: number; batchId: number; records: ClassifiedTrade[]; status: Status; dropped: number }
export const TICKER_MAX_ROWS = 500, TICKER_DISPLAY_ROWS = 100, TICKER_BATCH_LIMIT = 256, TICKER_MAX_RECENT = 8192, TICKER_MAX_WIDGETS = 8;
export function defaultTiers():Tier[];
export function defaultTiers(quote:TickerUnit):Tier<TickerUnit>[];
export function defaultTiers(quote:TickerUnit='USDT'): Tier<TickerUnit>[] {
  return [0,100000,1000000].map((minimum, i) => ({ id: `tier-${i}`, name: ['Small','Large','Very large'][i], minimum, unit: quote, buyColor: ['#426b4a','#65b873','#85d894'][i], sellColor: ['#79534e','#d17872','#e8a29c'][i], bold: i > 0, pulse: i === 2, sound: (['silent','bell','alarm'] as const)[i], volume: .5, toast: i === 2 }));
}
const finite = (v: unknown, fallback: number, max: number) => typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : fallback;
export function validateTiers(value:unknown):Tier[];
export function validateTiers(value:unknown,instrument:Listing|undefined):Tier<TickerUnit>[];
export function validateTiers(value: unknown,instrument?:Listing): Tier<TickerUnit>[] {
  if (!Array.isArray(value) || !value.length || value.length > 12) throw new Error('Use 1–12 tiers.');
  const units=tickerUnits(instrument);
  const ids = new Set<string>(), thresholds = new Set<number>(); let unit: TickerUnit | undefined;
  return value.map((v: any) => {
    if (!v || typeof v.id !== 'string' || !/^[\w-]{1,80}$/.test(v.id) || ids.has(v.id)) throw new Error('Tier identities must be unique.'); ids.add(v.id);
    if (typeof v.name !== 'string' || !v.name.trim() || v.name.length > 60) throw new Error('Give each tier a name (up to 60 characters).');
    if (typeof v.minimum !== 'number' || !Number.isFinite(v.minimum) || v.minimum < 0 || v.minimum > 1e12 || thresholds.has(v.minimum)) throw new Error('Thresholds must be positive or zero, finite and unique.'); thresholds.add(v.minimum);
    if (v.unit !== units.base && v.unit !== units.quote || unit && unit !== v.unit) throw new Error(`One ladder uses one unit: ${units.base} or ${units.quote}.`); unit = v.unit;
    if (![v.buyColor,v.sellColor].every(c => typeof c === 'string' && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c))) throw new Error('Choose valid buy and sell colours.');
    if (typeof v.volume !== 'number' || !Number.isFinite(v.volume) || v.volume < 0 || v.volume > 1) throw new Error('Sound volume must be between 0 and 1.');
    if (!SOUNDS.includes(v.sound)) throw new Error('Unknown sound.');
    return { id: v.id, name: v.name.trim(), minimum: v.minimum, unit: v.unit, buyColor: v.buyColor, sellColor: v.sellColor,
      bold: v.bold === true, pulse: v.pulse === true, sound: v.sound, volume: finite(v.volume,.5,1), toast: v.toast === true };
  }).sort((a,b) => a.minimum-b.minimum);
}
export function tickerConfig(value: unknown): TickerConfig {
  const v = value && typeof value === 'object' ? value as Record<string,unknown> : {};
  const requested=Object.hasOwn(v,'instrument')&&v.instrument!==undefined;
  const instrument=validListing(v.instrument)&&v.instrument.venue==='lighter'?{...v.instrument}:undefined;
  const units=tickerUnits(instrument),invalidNativeDisplayUnit=!!instrument&&v.displayUnit!==undefined&&v.displayUnit!==units.base&&v.displayUnit!==units.quote,nativeKey=instrument?.id as ConnectionKey|undefined;
  const selected=requested?(nativeKey?[nativeKey]:[]):Object.hasOwn(v,'markets') ? executionMarkets(v.markets) : ['binance:perpetual' as const];
  let invalidNativeTiers=false,tiers = defaultTiers(units.quote);try { if (v.tiers) tiers = validateTiers(v.tiers,instrument); } catch { invalidNativeTiers=!!instrument; /* no implicit unit conversion or alerts on an invalid native ladder */ }
  return { version: 1,...(instrument?{instrument}:{}), columns: TICKER_COLUMNS.filter(col=>!Array.isArray(v.columns)||v.columns.includes(col.id)).map(col=>col.id), markets: selected, scope: Object.hasOwn(v,'scope') ? instrument?(Array.isArray(v.scope)&&v.scope.includes(nativeKey)?[nativeKey!]:[]):executionMarkets(v.scope) : [...selected], tiers,
    displayMinimum: invalidNativeDisplayUnit?0:finite(v.displayMinimum,0,1e12), displayUnit: v.displayUnit===units.base?units.base:units.quote,
    side: v.side === 'buy' || v.side === 'sell' || v.side === 'unknown' ? v.side : 'both', muted: v.muted === true||invalidNativeTiers||invalidNativeDisplayUnit, histogram: v.histogram !== false, histogramSeconds: Math.max(5,Math.round(finite(v.histogramSeconds,60,300))), histogramOpacity: finite(v.histogramOpacity,.18,.6) };
}
/** No implicit base-asset or fiat conversion. Unknown denominations cannot qualify. */
export function tradeSize(e: NormalizedExecution, unit: TickerUnit) {
 const legacy=!e.instrumentId&&e.nativeSymbol==='BTCUSDT'&&['binance','bybit'].includes(e.venue);
 const base=e.base??(legacy?'BTC':undefined),quote=e.quote??(legacy?'USDT':undefined);
 return unit===base?e.quantity:unit===quote?(e.instrumentId&&e.quoteNotionalText!==undefined?Number(e.quoteNotionalText):e.quantity*e.price):NaN;
}
export function executionUnits(e:NormalizedExecution){return e.instrumentId||e.venue==='lighter'?{base:e.base??'unknown-base',quote:e.quote??'unknown-quote'}:{base:e.base??'BTC',quote:e.quote??(e.venue==='hyperliquid'?'USD':'USDT')};}
export function executionMarketLabel(e:NormalizedExecution){const units=executionUnits(e);return e.instrumentId?`${venueName(e.venue)} · ${units.base}/${units.quote} · ${e.market==='spot'?'Spot':'Perpetual'}`:marketName(`${e.venue}:${e.market}`);}
export function tickerColumns(config:TickerConfig){const units=tickerUnits(config.instrument);return TICKER_COLUMNS.map(column=>({...column,...(column.id==='price'?{title:`Price ${units.quote}`,label:'Price'}:column.id==='quantity'?{title:`Size ${units.base}`,label:`Size ${units.base}`}:column.id==='notional'?{title:`Notional ${units.quote}`,label:`Notional ${units.quote}`}:{})}));}
export function tickerExecutionKey(e:NormalizedExecution){return (e.instrumentId??`${e.venue}:${e.market}`) as ConnectionKey;}
export function tickerExecutionMatches(e:NormalizedExecution,config:TickerConfig){
 const m=config.instrument;
 if(!m)return !e.instrumentId&&e.nativeSymbol==='BTCUSDT'&&['binance','bybit'].includes(e.venue)&&(e.base===undefined||e.base==='BTC')&&(e.quote===undefined||e.quote==='USDT');
 return nativeTickerIdentity(m)&&e.instrumentId===m.id&&e.venue===m.venue&&e.market===m.product&&e.nativeSymbol===m.native&&e.base===m.base&&e.quote===m.quote&&e.settlement===m.settlement&&e.granularity==='individual-trade'&&e.executionId.startsWith(`${m.id}:trade:`)&&/^[1-9]\d{0,127}$/.test(e.executionId.slice(`${m.id}:trade:`.length))&&Number.isSafeInteger(e.timeMs)&&e.timeMs>0&&Number.isFinite(e.price)&&e.price>0&&Number.isFinite(e.quantity)&&e.quantity>0;
}
export function classify(e: NormalizedExecution, config: TickerConfig): Tier<TickerUnit> | null {
 if(!tickerExecutionMatches(e,config)||!config.scope.includes(tickerExecutionKey(e)))return null;
 let winner:Tier<TickerUnit>|null=null;
 for(const tier of config.tiers)if(tradeSize(e,tier.unit)>=tier.minimum&&(!winner||tier.minimum>winner.minimum))winner=tier;
 return winner;
}
export function displayed(e:NormalizedExecution,c:TickerConfig){return tickerExecutionMatches(e,c)&&c.markets.includes(tickerExecutionKey(e))&&(c.side==='both'||e.side===c.side)&&tradeSize(e,c.displayUnit)>=c.displayMinimum;}
/** No presentation filters or pause state are inputs to classification. */
export class TickerPipeline {
  readonly retained: ClassifiedTrade[] = []; private recent = new Set<string>();
  constructor(public config: TickerConfig, private startedAt: number) {}
  accept(execution: NormalizedExecution, now: number, liveSince: number): ClassifiedTrade | null {
    if ((this.config.instrument&&!nativeTickerEligible(this.config.instrument))||this.recent.has(execution.executionId) || !tickerExecutionMatches(execution,this.config)||!this.config.markets.includes(tickerExecutionKey(execution))) return null;
    this.recent.add(execution.executionId); if (this.recent.size > TICKER_MAX_RECENT) this.recent.delete(this.recent.values().next().value!);
    const record = { execution, receivedAt: now, tier: classify(execution,this.config), notify: execution.timeMs >= Math.max(this.startedAt,liveSince) && now-execution.timeMs <= 3000 && execution.timeMs-now <= 1000 };
    this.retained.push(record); if (this.retained.length > TICKER_MAX_ROWS) this.retained.shift(); return record;
  }
}
/** UI scrolling pauses a snapshot, not ingestion. */
export class TickerTape {
  rows: ClassifiedTrade[] = []; private frozen: ClassifiedTrade[] | null = null; private frozenAt: number | null = null;
  private matching: ClassifiedTrade[] = []; private frozenMatching: ClassifiedTrade[] | null = null;
  private clearedAt = Number.NEGATIVE_INFINITY;
  private config = tickerConfig({}); private filterKey = '';
  configure(config: TickerConfig) {
    const key = JSON.stringify([config.markets,config.instrument,config.side,config.displayUnit,config.displayMinimum]);
    this.config = config; if (key === this.filterKey) return; this.filterKey = key;
    // Matching prints evicted from the raw buffer are older than all remaining raw prints.
    // Reuse both bounded tapes on an explicit filter edit, without duplicating their overlap.
    const select = (matching: ClassifiedTrade[], raw: ClassifiedTrade[]) => {
      const ids = new Set(raw.map(r=>r.execution.executionId));
      return [...matching.filter(r=>!ids.has(r.execution.executionId)),...raw]
        .filter(r=>displayed(r.execution,config)).slice(-TICKER_DISPLAY_ROWS);
    };
    this.matching = select(this.matching,this.rows);
    if (this.frozen && this.frozenMatching) this.frozenMatching = select(this.frozenMatching,this.frozen);
  }
  ingest(records: ClassifiedTrade[]) {
    const fresh = records.filter(record => record.receivedAt > this.clearedAt);
    this.rows.push(...fresh); if (this.rows.length > TICKER_MAX_ROWS) this.rows.splice(0,this.rows.length-TICKER_MAX_ROWS);
    this.matching.push(...fresh.filter(r=>displayed(r.execution,this.config)));
    if (this.matching.length > TICKER_DISPLAY_ROWS) this.matching.splice(0,this.matching.length-TICKER_DISPLAY_ROWS);
  }
  /** Clear this panel's bounded tape and ignore batches accepted by the worker before the clear. */
  clear(now=Date.now()) {
    this.clearedAt = now;
    this.rows = []; this.matching = [];
    if (this.frozen !== null) this.frozen = [];
    if (this.frozenMatching !== null) this.frozenMatching = [];
    if (this.frozenAt !== null) this.frozenAt = now;
  }
  pause(now=Date.now()) { this.frozen = [...this.rows]; this.frozenMatching = [...this.matching]; this.frozenAt=now; }
  live() { this.frozen = null; this.frozenMatching = null; this.frozenAt=null; }
  snapshot(now=Date.now()) { return { records: this.frozen ?? this.rows, now: this.frozenAt ?? now }; }
  get paused() { return this.frozen !== null; }
  visible(config: TickerConfig) { this.configure(config); return [...(this.frozenMatching ?? this.matching)].reverse(); }
}
