import { cashSessionSchedule, MARKET_CALENDAR_VERSION } from '../market-sessions';
export { MARKET_CALENDAR_VERSION };
export const TPO_PERIODS = ['daily', 'weekly', 'monthly', 'asian', 'london', 'ny'] as const;
export type TpoPeriod = typeof TPO_PERIODS[number];
export interface TpoWindow { start: number; end: number; intervals: Array<{ start: number; end: number }> }
const DAY = 86_400_000;
export function tpoPeriod(value: unknown): TpoPeriod { return TPO_PERIODS.includes(value as TpoPeriod) ? value as TpoPeriod : 'daily'; }
export function dailyTpoWindow(start: number): TpoWindow { return { start, end: start + DAY, intervals: [{ start, end: start + DAY }] }; }

/** Calendar boundaries remain absolute UTC instants, independent of display timezone. */
export function tpoWindows(period: TpoPeriod, from: number, to: number): { windows: TpoWindow[]; calendarUnknown: boolean } {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return { windows: [], calendarUnknown: false };
  if (period === 'asian' || period === 'london' || period === 'ny') {
    const schedule = cashSessionSchedule(period === 'asian' ? 'tse' : period === 'london' ? 'lse' : 'nyse', from - DAY, to + DAY);
    const grouped = new Map<string, TpoWindow>();
    for (const interval of schedule) {
      if (interval.kind !== 'open') continue;
      const key = interval.tradeDate!;
      const window = grouped.get(key) ?? { start: interval.startMs, end: interval.endMs, intervals: [] };
      window.start = Math.min(window.start, interval.startMs); window.end = Math.max(window.end, interval.endMs);
      window.intervals.push({ start: interval.startMs, end: interval.endMs }); grouped.set(key, window);
    }
    return { windows: [...grouped.values()].filter(window=>window.start<to&&window.end>from).sort((a,b)=>a.start-b.start), calendarUnknown: schedule.some(interval=>interval.kind==='unknown'&&interval.startMs<to&&interval.endMs>from) };
  }
  let start = Math.floor(from / DAY) * DAY;
  if (period === 'weekly') start -= ((new Date(start).getUTCDay() + 6) % 7) * DAY;
  if (period === 'monthly') { const date = new Date(start); start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1); }
  const windows: TpoWindow[] = [];
  while (start < to && windows.length < 101) {
    const date = new Date(start);
    const end = period === 'monthly' ? Date.UTC(date.getUTCFullYear(), date.getUTCMonth()+1, 1) : start + (period === 'weekly' ? 7 : 1) * DAY;
    windows.push({ start, end, intervals: [{ start, end }] }); start = end;
  }
  return { windows, calendarUnknown: false };
}

export function tpoWindowContains(window: TpoWindow, time: number) {
  if(window.intervals.length===1){const interval=window.intervals[0]!;return time>=interval.start&&time<interval.end;}
  return window.intervals.some(interval=>time>=interval.start&&time<interval.end);
}
export function tpoActiveOffset(window: TpoWindow, time: number): number {
  let offset=0;
  for (const interval of window.intervals) { if(time<interval.end) return offset+Math.max(0,time-interval.start);offset+=interval.end-interval.start; }
  return offset;
}
