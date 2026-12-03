import { TSIZE_MAX_MINUTES, TSIZE_MINUTE, tsizeAccumulate, tsizeBoundaries, tsizeEmptyMinute, tsizeNotional, type TSizeExecution, type TSizeGap, type TSizeMinute, type TSizeQuantity } from './core';
/** Bounded ordinary session observations. Evicted IDs cannot be replayed into
 * cumulative cells: older observations become explicitly unavailable instead. */
export class TSizeSession {
  readonly minutes = new Map<number, TSizeMinute>();
  readonly gaps: TSizeGap[] = [];
  readonly boundaries: string[];
  private ids = new Map<string, { signature: string; time: number }>();
  private dedupeAfter = 0;
  readonly metrics = { accepted: 0, duplicates: 0, unknownSide: 0, dropped: 0, rejected: 0 };
  constructor(boundaries: readonly string[], readonly startedAt: number, private quantity: TSizeQuantity = { kind: 'base' }, private maxIds = 65536, private maxMinutes = TSIZE_MAX_MINUTES) { this.boundaries = tsizeBoundaries([...boundaries]); }
  markGap(from: number, to: number, reason: string) {
    if (!(Number.isSafeInteger(from) && Number.isSafeInteger(to) && to > from)) return;
    const previous = this.gaps.at(-1);
    if (previous && previous.reason === reason && previous.to >= from) previous.to = Math.max(previous.to, to);
    else this.gaps.push({ from, to, reason });
    if (this.gaps.length > 256) { const old = this.gaps.splice(0, this.gaps.length - 255); this.gaps.unshift({ from: old[0]!.from, to: old.at(-1)!.to, reason: 'Older session interruptions compacted; coverage remains incomplete.' }); }
  }
  ingest(trades: readonly TSizeExecution[], now: number): TSizeMinute[] {
    const changed = new Set<number>();
    for (const trade of trades) {
      if (!trade || !Number.isSafeInteger(trade.timeMs) || trade.timeMs <= 0 || trade.timeMs > now + 5000 || typeof trade.executionId !== 'string' || !trade.executionId || trade.executionId.length > 512) { this.metrics.rejected++; continue; }
      if (trade.side === 'unknown') { this.metrics.unknownSide++; this.markGap(trade.timeMs, trade.timeMs + 1, 'Execution aggressor side is unavailable.'); continue; }
      if (trade.side !== 'buy' && trade.side !== 'sell') { this.metrics.rejected++; continue; }
      if (trade.timeMs < this.startedAt || trade.timeMs <= this.dedupeAfter) { this.metrics.dropped++; if (trade.timeMs >= this.startedAt && trade.timeMs <= this.dedupeAfter) this.markGap(trade.timeMs, trade.timeMs + 1, 'Late observation outside the retained deduplication horizon; not counted twice.'); continue; }
      let notional: string;
      try { notional = tsizeNotional(trade, this.quantity); } catch { this.metrics.rejected++; this.markGap(trade.timeMs, trade.timeMs + 1, 'Exact execution notional is unavailable.'); continue; }
      const signature = `${trade.timeMs}:${trade.side}:${notional}`, old = this.ids.get(trade.executionId);
      if (old) { if (old.signature !== signature) throw Error('Conflicting Trade Size execution identity; observations suspended.'); this.metrics.duplicates++; continue; }
      this.ids.set(trade.executionId, { signature, time: trade.timeMs });
      if (this.ids.size > this.maxIds) {
        const [id, evicted] = this.ids.entries().next().value!; this.ids.delete(id); this.dedupeAfter = Math.max(this.dedupeAfter, evicted.time);
      }
      const time = Math.floor(trade.timeMs / TSIZE_MINUTE) * TSIZE_MINUTE;
      let minute = this.minutes.get(time); if (!minute) this.minutes.set(time, minute = tsizeEmptyMinute(time));
      tsizeAccumulate(minute, trade.side, notional, this.boundaries); changed.add(time); this.metrics.accepted++;
    }
    const cutoff = Math.max(this.startedAt - TSIZE_MINUTE, now - this.maxMinutes * TSIZE_MINUTE);
    for (const time of this.minutes.keys()) if (time < cutoff) this.minutes.delete(time);
    while (this.minutes.size > this.maxMinutes) this.minutes.delete(Math.min(...this.minutes.keys()));
    return [...changed].sort((a, b) => a - b).flatMap(time => this.minutes.has(time) ? [this.minutes.get(time)!] : []);
  }
  diagnostics() { return { ...this.metrics, ids: this.ids.size, minutes: this.minutes.size, dedupeAfter: this.dedupeAfter }; }
}
