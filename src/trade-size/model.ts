import { TSIZE_MINUTE, tsizeAdd, tsizeEmptyMinute, tsizeMergeCell, type TSizeCell, type TSizeMinute } from './core';
import type { TSizeBatch, TSizeInfo } from './protocol';
export interface TSizeBar { time: number; cells: TSizeCell[]; observedMinutes: number; revision: number }
/** Minute replacements update an already-derived host candle in seven cells.
 * Changing chart timeframe reuses minutes; presentation never changes data. */
export class TSizeModel {
  readonly minutes = new Map<number, TSizeMinute>(); private bars = new Map<number, TSizeBar>();
  private oldest = Infinity; private newest = -Infinity; private boundsDirty = false; private gaps: Array<{from:number;to:number}> = [];
  info?: TSizeInfo; intervalMs = TSIZE_MINUTE; revision = 0; derived = 0;
  clear() { this.minutes.clear(); this.bars.clear(); this.info = undefined; this.oldest = Infinity; this.newest = -Infinity; this.boundsDirty = false; this.gaps = []; this.revision++; }
  setInterval(intervalMs: number) { if (intervalMs !== this.intervalMs) { this.intervalMs = intervalMs; this.bars.clear(); this.revision++; } }
  apply(event: TSizeBatch) {
    const coverageChanged = event.snapshot || JSON.stringify(this.info?.coverage) !== JSON.stringify(event.info.coverage);
    if (event.snapshot) { this.clear(); }
    const replacements = new Set<number>();
    for (const [time] of this.minutes) if (time < event.removeBefore || event.removeRanges.some(range => time >= range.from && time < range.to)) replacements.add(time);
    for (const time of replacements) this.replace(time, undefined);
    for (const minute of event.minutes) this.replace(minute.time, minute);
    this.info = event.info; this.revision++;
    if (coverageChanged) { this.gaps = []; for (const gap of [...event.info.coverage.gaps].sort((a,b)=>a.from-b.from)) { const prior=this.gaps.at(-1); if(prior&&gap.from<=prior.to)prior.to=Math.max(prior.to,gap.to);else this.gaps.push({from:gap.from,to:gap.to}); } }
    return event.snapshot || replacements.size > 0 || event.minutes.length > 0 || coverageChanged;
  }
  private replace(time: number, minute: TSizeMinute | undefined) {
    const old = this.minutes.get(time), candleTime = Math.floor(time / this.intervalMs) * this.intervalMs, bar = this.bars.get(candleTime);
    if (bar) {
      for (let group = 0; group < 7; group++) {
        const target = bar.cells[group]!;
        if (old) { const value = old.cells[group]!; target.buy = tsizeAdd(target.buy, value.buy, true); target.sell = tsizeAdd(target.sell, value.sell, true); target.buyCount -= value.buyCount; target.sellCount -= value.sellCount; }
        if (minute) tsizeMergeCell(target, minute.cells[group]!);
      }
      bar.observedMinutes += Number(!!minute) - Number(!!old); bar.revision++;
    }
    if (minute) { this.minutes.set(time, structuredClone(minute)); this.oldest = Math.min(this.oldest, time); this.newest = Math.max(this.newest, time); } else { this.minutes.delete(time); if (time === this.oldest || time === this.newest) this.boundsDirty = true; }
  }
  barAt(time: number): TSizeBar {
    time = Math.floor(time / this.intervalMs) * this.intervalMs;
    const old = this.bars.get(time); if (old) return old;
    const bar: TSizeBar = { ...tsizeEmptyMinute(time), observedMinutes: 0, revision: 0 };
    if (this.boundsDirty) { this.oldest = Infinity; this.newest = -Infinity; for (const minute of this.minutes.keys()) { this.oldest = Math.min(this.oldest, minute); this.newest = Math.max(this.newest, minute); } this.boundsDirty = false; }
    if (time + this.intervalMs > this.oldest && time <= this.newest) {
      for (let minute = Math.max(time, this.oldest); minute < Math.min(time + this.intervalMs, this.newest + TSIZE_MINUTE); minute += TSIZE_MINUTE) {
        const source = this.minutes.get(minute); if (!source) continue;
        for (let group = 0; group < 7; group++) tsizeMergeCell(bar.cells[group]!, source.cells[group]!);
        bar.observedMinutes++;
      }
    }
    this.bars.set(time, bar); this.derived++;
    if (this.bars.size > 6000) this.bars.delete(this.bars.keys().next().value!);
    return bar;
  }
  quality(time: number): 'complete' | 'partial' | 'unknown' {
    const c = this.info?.coverage, end = time + this.intervalMs;
    if (!c || end <= c.from || time >= c.to) return this.barAt(time).observedMinutes ? 'partial' : 'unknown';
    let lo=0,hi=this.gaps.length;while(lo<hi){const mid=(lo+hi)>>>1;if(this.gaps[mid]!.to<=time)lo=mid+1;else hi=mid;}
    if (c.kind === 'session' || time < c.from || end > c.to || this.gaps[lo] && this.gaps[lo]!.from < end) return 'partial';
    return 'complete';
  }
  diagnostics() { return { minutes: this.minutes.size, cachedCandles: this.bars.size, derivedCandles: this.derived, revision: this.revision, info: this.info }; }
}
