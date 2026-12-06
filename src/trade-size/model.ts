import {EVENT_POSITION_MAX} from '../aggregation/execution-key';
import { TSIZE_MINUTE, tsizeAdd, tsizeEmptyMinute, tsizeMergeCell, type TSizeCell, type TSizeMinute } from './core';
import type { TSizeBatch, TSizeInfo,TSizeCandle } from './protocol';
import {aggregationKey,aggregationSpec,timeBucket,type AggregationSpec} from '../aggregation/spec';
import {executionVersionOlder} from '../feed/execution-footprints';
export interface TSizeBar { time: number; cells: TSizeCell[]; observedMinutes: number; revision: number;execution?:TSizeCandle }
/** Native windows fold resident minute replacements. Execution-derived windows
 * keep source candle identity instead; they never claim minute observations. */
export class TSizeModel {
  readonly minutes = new Map<number, TSizeMinute>(); private bars = new Map<number, TSizeBar>();
  private oldest = Infinity; private newest = -Infinity; private boundsDirty = false; private gaps: Array<{from:number;to:number}> = [];
  info?: TSizeInfo; intervalMs = TSIZE_MINUTE; revision = 0; derived = 0;
  executionSpec?:AggregationSpec;private domain?:string;private executionBars=new Map<number,TSizeBar>();
  get observations(){return this.executionSpec?this.executionBars.size:this.minutes.size;}
  clear() { this.minutes.clear(); this.bars.clear(); this.executionBars.clear();this.domain=undefined; this.info = undefined; this.oldest = Infinity; this.newest = -Infinity; this.boundsDirty = false; this.gaps = []; this.revision++; }
  setAggregation(spec:AggregationSpec|undefined){if((spec?aggregationKey(spec):null)!==(this.executionSpec?aggregationKey(this.executionSpec):null)){this.clear();this.executionSpec=spec?aggregationSpec(spec):undefined;}}
  positionAt(time:number){return this.executionSpec?.kind==='trend-reversal'?Math.round(time/1000)*1000:this.executionSpec?timeBucket(this.executionSpec,time).from:Math.floor(time/this.intervalMs)*this.intervalMs;}
  endAt(time:number){return this.executionSpec?.kind==='trend-reversal'?time+1000:this.executionSpec?timeBucket(this.executionSpec,time).to:time+this.intervalMs;}
  private applyExecution(event:TSizeBatch){
    if(!event.aggregation||!this.executionSpec||aggregationKey(event.aggregation)!==aggregationKey(this.executionSpec)||event.domain===undefined||!event.sizeCandles||event.sizeCandles.length>512)throw Error('Invalid Trade Size aggregation domain');
    const reset=event.snapshot||this.domain!==event.domain,next=reset?new Map<number,TSizeBar>():new Map(this.executionBars),ids=new Map([...next].map(([time,bar])=>[bar.execution!.id,time]));
    if(event.removedIds){if(!Array.isArray(event.removedIds)||event.removedIds.length>512||event.removedIds.some(id=>typeof id!=='string'||!id||id.length>2048))throw Error('Invalid Trade Size removals');const removed=new Set(event.removedIds);for(const [time,bar]of next)if(removed.has(bar.execution!.id)){next.delete(time);ids.delete(bar.execution!.id);}}
    // Stage the entire batch before publishing any prefix or domain reset.
    for(const candle of event.sizeCandles){
      const isEvent=this.executionSpec.kind==='trend-reversal',time=isEvent?(candle.orderKey??candle.ordinal!+1)*1000:candle.openTimeMs,old=next.get(time);
      if(!Number.isSafeInteger(candle.openTimeMs)||!Number.isSafeInteger(candle.closeTimeMs)||candle.closeTimeMs<candle.openTimeMs||typeof candle.id!=='string'||!candle.id||!Number.isSafeInteger(candle.revision)||!Array.isArray(candle.cells)||candle.cells.length!==7||isEvent&&candle.ordinal!==undefined&&(!Number.isSafeInteger(candle.ordinal)||candle.ordinal<0)||isEvent&&(candle.orderKey!==undefined?(!Number.isSafeInteger(candle.orderKey)||candle.orderKey<=0||candle.orderKey>EVENT_POSITION_MAX):(!Number.isSafeInteger(candle.ordinal)||candle.ordinal!<0))||!isEvent&&(candle.ordinal!==undefined||candle.orderKey!==undefined)||old&&old.execution!.id!==candle.id||ids.has(candle.id)&&ids.get(candle.id)!==time)throw Error('Trade Size candle identity conflict');
      if(executionVersionOlder({lastExecution:candle.lastExecution,closed:candle.closed},old?.execution?.lastExecution,old?.execution?.closed))continue;
      next.set(time,{time,cells:structuredClone(candle.cells),observedMinutes:0,revision:candle.revision,execution:structuredClone(candle)});ids.set(candle.id,time);
    }
    if(next.size>512){const ordered=[...next.keys()].sort((a,b)=>a-b);for(const time of ordered.slice(0,next.size-512))next.delete(time);}
    const changed=reset||event.sizeCandles.length>0||Boolean(event.removedIds?.length)||JSON.stringify(this.info)!==JSON.stringify(event.info);this.executionBars=next;this.domain=event.domain;this.info=event.info;if(changed)this.revision++;return changed;
  }
  setInterval(intervalMs: number) { if (intervalMs !== this.intervalMs) { this.intervalMs = intervalMs; this.bars.clear(); this.revision++; } }
  apply(event: TSizeBatch) {
    if(event.aggregation||this.executionSpec)return this.applyExecution(event);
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
    time = this.positionAt(time);
    if(this.executionSpec)return this.executionBars.get(time)??{...tsizeEmptyMinute(time),observedMinutes:0,revision:0};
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
    if(this.executionSpec){const bar=this.executionBars.get(this.positionAt(time));return !bar?'unknown':bar.execution!.closed?'complete':'partial';}
    const c = this.info?.coverage, end = time + this.intervalMs;
    if (!c || end <= c.from || time >= c.to) return this.barAt(time).observedMinutes ? 'partial' : 'unknown';
    let lo=0,hi=this.gaps.length;while(lo<hi){const mid=(lo+hi)>>>1;if(this.gaps[mid]!.to<=time)lo=mid+1;else hi=mid;}
    if (c.kind === 'session' || time < c.from || end > c.to || this.gaps[lo] && this.gaps[lo]!.from < end) return 'partial';
    return 'complete';
  }
  diagnostics() { return { minutes: this.minutes.size, cachedCandles: this.executionSpec?this.executionBars.size:this.bars.size, aggregation:this.executionSpec,domain:this.domain,derivedCandles: this.derived, revision: this.revision, info: this.info }; }
}
