type PriceBar = { time: number; high: number; low: number };
const DAY_SECONDS = 86400;
const MAX_BARS = 5000;
export interface FootprintDayExtreme {
  day: number; high: boolean; low: boolean; dayHigh: number; dayLow: number;
}
/** UTC extremes of loaded native OHLC, independent of the visible stats slice.
 * Equal prices retain their first touch; corrections rebuild only affected days. */
export class FootprintDayExtremes {
  private days = new Map<number, Map<number, PriceBar>>();
  private extrema = new Map<number, { high: PriceBar; low: PriceBar }>();
  private retainedFrom = -Infinity;
  set(bars: readonly PriceBar[]) {
    this.days.clear(); this.extrema.clear(); this.retainedFrom = -Infinity; this.patch(bars.slice(-MAX_BARS));
  }
  patch(bars: readonly PriceBar[], retainedFrom = -Infinity) {
    const changed = new Set<number>();
    for (const bar of bars) {
      if (!Number.isFinite(bar.time) || bar.time < Math.max(0, retainedFrom)) continue;
      const day = Math.floor(bar.time / DAY_SECONDS) * DAY_SECONDS;
      let entries = this.days.get(day);
      if (!entries) { entries = new Map(); this.days.set(day, entries); }
      const previous = entries.get(bar.time);
      if (previous?.high === bar.high && previous.low === bar.low) continue;
      if (Number.isFinite(bar.high) && Number.isFinite(bar.low) && bar.high >= bar.low) entries.set(bar.time, { ...bar });
      else entries.delete(bar.time);
      changed.add(day);
    }
    if (retainedFrom > this.retainedFrom) {
      for (const [day, entries] of this.days) {
        for (const time of entries.keys()) if (time < retainedFrom) { entries.delete(time); changed.add(day); }
        if (!entries.size) { this.days.delete(day); this.extrema.delete(day); }
      }
    }
    this.retainedFrom = retainedFrom;
    for (const day of changed) {
      const entries = this.days.get(day);
      if (!entries?.size) { this.days.delete(day); this.extrema.delete(day); continue; }
      let high: PriceBar | undefined, low: PriceBar | undefined;
      for (const bar of entries.values()) {
        if (!high || bar.high > high.high || bar.high === high.high && bar.time < high.time) high = bar;
        if (!low || bar.low < low.low || bar.low === low.low && bar.time < low.time) low = bar;
      }
      this.extrema.set(day, { high: high!, low: low! });
    }
  }
  at(time: number): FootprintDayExtreme | undefined {
    const day = Math.floor(time / DAY_SECONDS) * DAY_SECONDS, value = this.extrema.get(day);
    if (!value || value.high.time !== time && value.low.time !== time) return;
    return { day, high: value.high.time === time, low: value.low.time === time, dayHigh: value.high.high, dayLow: value.low.low };
  }
}
