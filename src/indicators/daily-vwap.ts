import { plotLineStyle, type PlotLineStyle } from '../chart/line-style';
import type { Bar } from 'openalgo-charts';
export const DAILY_VWAP_ID = 'native.daily-vwap';
export const VWAP_DAY_SECONDS = 86400;
export interface DailyVwapSettings {
  source: 'hlc3' | 'hl2' | 'close'; bands: boolean; secondDeviation: boolean; thirdDeviation: boolean; readout: boolean; nakedGaps: boolean; multiplier: number;
  lineStyle: PlotLineStyle; bandStyle: PlotLineStyle; bandWidth: number; lineColor: string; bandColor: string; lineWidth: number; fillOpacity: number;
}
export const DEFAULT_DAILY_VWAP: DailyVwapSettings = {
  lineStyle: 'solid', bandStyle: 'solid', bandWidth: 1, source: 'hlc3', bands: true, secondDeviation: false, thirdDeviation: false, readout: true, nakedGaps: true, multiplier: 1, lineColor: '#2962ff', bandColor: '#4b9b38', lineWidth: 1, fillOpacity: .04,
};
export function dailyVwapSettings(value: unknown): DailyVwapSettings {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const numeric = (key: keyof DailyVwapSettings, min: number, max: number) => typeof raw[key] === 'number' && Number.isFinite(raw[key])
    ? Math.max(min, Math.min(max, raw[key] as number)) : DEFAULT_DAILY_VWAP[key] as number;
  const color = (key: 'lineColor' | 'bandColor') => typeof raw[key] === 'string' && /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(raw[key] as string) ? raw[key] as string : DEFAULT_DAILY_VWAP[key];
  return { source: raw.source === 'hl2' || raw.source === 'close' ? raw.source : 'hlc3', bands: raw.bands !== false,
    secondDeviation: raw.secondDeviation === true, thirdDeviation: raw.thirdDeviation === true, readout: raw.readout !== false, nakedGaps: raw.nakedGaps !== false,
    multiplier: numeric('multiplier', .1, 5), lineColor: color('lineColor'), bandColor: color('bandColor'),
    lineStyle: plotLineStyle(raw.lineStyle), bandStyle: plotLineStyle(raw.bandStyle), bandWidth: numeric('bandWidth', 1, 4), lineWidth: numeric('lineWidth', 1, 4), fillOpacity: numeric('fillOpacity', 0, .3) };
}
export interface VwapPoint { time: number; day: number; value: number | null; deviation: number; partial: boolean; breakBefore: boolean }
export interface NakedVwapGap { time: number; availableAt: number; value: number }
export interface VwapTimeSplit {
  time: number; day: number; aboveSeconds: number; belowSeconds: number; neutralSeconds: number; observedSeconds: number;
  abovePercent: number; belowPercent: number; partial: boolean;
}
interface State {
  time: number; high: number; low: number; close: number; volume: number;
  day: number; weight: number; mean: number; m2: number; partial: boolean;
  aboveSeconds: number; belowSeconds: number; neutralSeconds: number;
}
function candleSide(close: number, vwap: number): 'above' | 'below' | 'neutral' | null {
  if (!Number.isFinite(close) || close <= 0 || !Number.isFinite(vwap) || vwap <= 0) return null;
  const difference = close - vwap;
  const equalityTolerance = Number.EPSILON * Math.max(1, Math.abs(close), Math.abs(vwap)) * 8;
  return Math.abs(difference) <= equalityTolerance ? 'neutral' : difference > 0 ? 'above' : 'below';
}
/** Candle-volume weighted HLC3 by default; weighted Welford avoids price-squared cancellation.
 * Changed/replaced bars replay only their suffix, so cumulative forming volume is never added twice.
 * Time-in-position uses close vs each candle's updated VWAP as a candle-based proxy; the last
 * candle is weighted only for time that has elapsed, never for its future interval.
 */
export class DailyVwapCalculation {
  // Keep the copied candle inputs with their prefix state for repair and comparison.
  private states: State[] = [];
  readonly points: VwapPoint[] = [];
  nakedGaps: NakedVwapGap[] = [];
  private key = '';
  private beforeLast: NakedVwapGap[] = [];
  readonly work = { visited: 0, replayed: 0, gapBars: 0 };
  private sourceValue: DailyVwapSettings['source'] = 'hlc3';
  private intervalValue = 0;
  update(bars: readonly Bar[], source: DailyVwapSettings['source'], intervalSeconds: number) {
    const key = `${source}:${intervalSeconds}`;
    this.sourceValue = source;
    this.intervalValue = intervalSeconds;
    let first = 0;
    if (key === this.key) {
      while (first < bars.length && first < this.states.length) {
        this.work.visited++;
        const b = bars[first]!, input = this.states[first]!;
        if (b.time !== input.time || b.high !== input.high || b.low !== input.low ||
            b.close !== input.close || (b.volume ?? 0) !== input.volume) break;
        first++;
      }
      // The old trailing candle had unknown completion time. Once a successor arrives, replay
      // it with its full observed candle duration before extending the running time counters.
      if (first === this.states.length && bars.length > this.states.length && first > 0) first--;
    }
    // A shortened series has a new trailing candle with unknown duration.
    if (first === bars.length && first < this.states.length && first > 0) first--;
    const changed = first !== bars.length || first !== this.states.length;
    this.key = key;
    if (changed) {
      this.replay(bars, first, 0);
      this.updateNakedGaps(0);
    }
    return this.points;
  }
  /** Only the chart patch owner can attest that the prefix has not changed.
   * Insertions, repairs, rollover and configuration changes use update(). */
  patchLast(bar: Bar, count: number, source: DailyVwapSettings['source'], intervalSeconds: number) {
    const n = this.states.length, last = this.states.at(-1);
    if (!last || this.key !== `${source}:${intervalSeconds}`) return false;
    const append = count === n + 1 && bar.time > last.time;
    if (!append && !(count === n && bar.time === last.time)) return false;
    const {time,high,low,close,volume} = last;
    const tail = append ? [{time,open:close,high,low,close,volume},bar] : [bar];
    this.replay(tail, n - 1, n - 1);
    this.updateNakedGaps(n - 1);
    return true;
  }
  /** A point repair cannot change membership. UTC resets isolate the mean,
   * deviation and time counters. Naked levels can outlive a session, so replay
   * their independent wick checks through the latest bar. */
  repair(bar:Bar,index:number,count:number,source:DailyVwapSettings['source'],intervalSeconds:number){
    if(count!==this.states.length||this.states[index]?.time!==bar.time||this.key!==`${source}:${intervalSeconds}`)return false;
    const day=this.points[index]!.day,range=[bar];
    for(let i=index+1;i<count&&this.points[i]!.day===day;i++){
      const {time,high,low,close,volume}=this.states[i]!;
      range.push({time,open:close,high,low,close,volume});
    }
    this.replay(range,index,index,count);
    this.updateNakedGaps(0);
    return true;
  }
  private replay(bars: readonly Bar[], first: number, offset: number, retained=offset+bars.length) {
    const source = this.sourceValue, intervalSeconds = this.intervalValue;
    this.states.length = retained; this.points.length = retained;
    let previous = this.states[first-1];
    for (let index = first; index < offset + bars.length; index++) {
      this.work.replayed++;
      const bar = bars[index - offset]!, day = Math.floor(bar.time / VWAP_DAY_SECONDS) * VWAP_DAY_SECONDS;
      const gap = !!previous && bar.time !== previous.time + intervalSeconds;
      const prefix = previous?.day === day ? previous : undefined;
      const volume = bar.volume ?? 0;
      const state: State = {
        time: bar.time, high: bar.high, low: bar.low, close: bar.close, volume, day,
        weight: prefix?.weight ?? 0, mean: prefix?.mean ?? 0, m2: prefix?.m2 ?? 0,
        partial: prefix ? prefix.partial || gap : bar.time !== day,
        aboveSeconds: prefix?.aboveSeconds ?? 0, belowSeconds: prefix?.belowSeconds ?? 0,
        neutralSeconds: prefix?.neutralSeconds ?? 0,
      };
      const price = source === 'close' ? bar.close : source === 'hl2' ? (bar.high + bar.low) / 2 : (bar.high + bar.low + bar.close) / 3;
      const valid = Number.isFinite(price) && price > 0 && Number.isFinite(volume) && volume >= 0;
      if (!valid) state.partial = true;
      else if (volume > 0) {
        const weight = state.weight + volume, delta = price - state.mean;
        const mean = state.mean + volume / weight * delta;
        state.m2 += volume * delta * (price - mean); state.mean = mean; state.weight = weight;
      }
      const value = state.weight > 0 ? state.mean : null;
      this.states[index]=state;
      this.points[index]={ time: bar.time, day, value,
        deviation: state.weight > 0 ? Math.sqrt(Math.max(0,state.m2 / state.weight)) : 0,
        partial: state.partial, breakBefore: !previous || previous.day !== day || gap };
      // Earlier candles are known closed once a later candle is present. Count only the bar's
      // own interval (capped at UTC midnight), never the missing time between loaded candles.
      if (index < retained - 1 && value !== null && Number.isFinite(bar.time) && valid) {
        const observed = Math.max(0, Math.min(intervalSeconds, day + VWAP_DAY_SECONDS - bar.time));
        const side = candleSide(bar.close, value);
        if (side === 'above') state.aboveSeconds += observed;
        else if (side === 'below') state.belowSeconds += observed;
        else if (side === 'neutral') state.neutralSeconds += observed;
      }
      previous = state;
    }

  }
  /** Latest UTC session's observed time split. `nowSeconds` keeps the current candle partial and is not cached. */
  developingTimeSplit(nowSeconds: number): VwapTimeSplit | null {
    const point = this.points.at(-1), state = this.states.at(-1);
    if (!point || !state || point.value === null) return null;
    let aboveSeconds = state.aboveSeconds, belowSeconds = state.belowSeconds, neutralSeconds = state.neutralSeconds;
    const {time: barTime, high, low, close, volume} = state;
    const available = Math.max(0, Math.min(this.intervalSeconds(), point.day + VWAP_DAY_SECONDS - barTime));
    const elapsed = Number.isFinite(nowSeconds) ? Math.max(0, Math.min(available, nowSeconds - barTime)) : 0;
    const price = this.sourceValue === 'close' ? close : this.sourceValue === 'hl2' ? (high + low) / 2 : (high + low + close) / 3;
    const side = Number.isFinite(barTime) && Number.isFinite(price) && price > 0 && Number.isFinite(volume) && volume >= 0 ? candleSide(close, point.value) : null;
    if (side === 'above') aboveSeconds += elapsed;
    else if (side === 'below') belowSeconds += elapsed;
    else if (side === 'neutral') neutralSeconds += elapsed;
    const observedSeconds = aboveSeconds + belowSeconds + neutralSeconds;
    return {
      time: point.time, day: point.day, aboveSeconds, belowSeconds, neutralSeconds, observedSeconds,
      abovePercent: observedSeconds > 0 ? aboveSeconds / observedSeconds * 100 : 0,
      belowPercent: observedSeconds > 0 ? belowSeconds / observedSeconds * 100 : 0,
      partial: point.partial,
    };
  }
  private intervalSeconds() { return this.intervalValue; }
  private updateNakedGaps(start: number) {
    // Restore the levels just before the former last wick. Replacing a
    // provisional wick can make a level visible again.
    let active = start > 0 ? this.beforeLast.slice() : [];
    if (!start) this.beforeLast = [];
    for (let index = Math.max(start, 1); index < this.states.length; index++) {
      this.work.gapBars++;
      // Only the provisional wick needs an independent rollback copy.
      if (index === this.states.length - 1) this.beforeLast = active.slice();
      const {time,high,low} = this.states[index]!;
      const previous = this.points[index - 1]!, point = this.points[index]!;
      if (time !== previous.time + this.intervalValue || !Number.isFinite(high) || !Number.isFinite(low) || high < low) {
        active = [];
        continue;
      }
      if (point.day !== previous.day && !previous.partial && previous.value !== null) {
        active.push({ time: previous.time, availableAt: time, value: previous.value });
      }
      let kept = 0;
      for (let i = 0; i < active.length; i++) {
        const level = active[i]!;
        if (low > level.value || high < level.value) active[kept++] = level;
      }
      if (kept !== active.length) active.length = kept;
    }
    this.nakedGaps = active;
  }
}
