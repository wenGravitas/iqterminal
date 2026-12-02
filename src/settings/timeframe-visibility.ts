import { chartIntervals, intervals, type Interval } from '../feed/protocol';
export const TIMEFRAME_FAMILIES = ['minutes', 'hours'] as const;
export type TimeframeFamily = typeof TIMEFRAME_FAMILIES[number];
export interface TimeframeRange { enabled: boolean; min: number; max: number }
export interface TimeframeVisibility { version: 1; groups: Record<TimeframeFamily, TimeframeRange> }
export const TIMEFRAME_VALUES: Record<TimeframeFamily, readonly number[]> = {
  minutes: chartIntervals.filter(i => i.endsWith('m')).map(i => Number(i.slice(0, -1))),
  hours: chartIntervals.filter(i => i.endsWith('h')).map(i => Number(i.slice(0, -1))),
};
export function allTimeframes(): TimeframeVisibility {
  return { version: 1, groups: Object.fromEntries(TIMEFRAME_FAMILIES.map(family => [family, { enabled: true, min: TIMEFRAME_VALUES[family][0]!, max: TIMEFRAME_VALUES[family].at(-1)! }])) as TimeframeVisibility['groups'] };
}
export function parseTimeframeVisibility(value: unknown): TimeframeVisibility {
  if (!value || typeof value !== 'object' || (value as TimeframeVisibility).version !== 1) throw Error('Unsupported timeframe visibility version.');
  const source = value as TimeframeVisibility, result = allTimeframes();
  if (!source.groups || Object.keys(source.groups).some(key => !TIMEFRAME_FAMILIES.includes(key as TimeframeFamily))) throw Error('Unsupported timeframe family.');
  for (const family of TIMEFRAME_FAMILIES) {
    const range = source.groups[family], supported = TIMEFRAME_VALUES[family];
    if (!range || typeof range.enabled !== 'boolean' || !supported.includes(range.min) || !supported.includes(range.max) || range.min > range.max) throw Error(`Invalid ${family} timeframe range.`);
    result.groups[family] = { enabled: range.enabled, min: range.min, max: range.max };
  }
  return result;
}
export function timeframeAllowed(value: TimeframeVisibility | undefined, interval: string): boolean {
  if (!value) return true;
  if (!(chartIntervals as readonly string[]).includes(interval)) return false;
  const family = interval.endsWith('m') ? 'minutes' : 'hours';
  const range = value.groups[family], size = Number(interval.slice(0, -1));
  return range.enabled && size >= range.min && size <= range.max;
}
export function legacyTimeframes(range?: { from?: string; to?: string } | null): TimeframeVisibility {
  const result = allTimeframes(); if (!range) return result;
  const lower = range.from ? intervals.indexOf(range.from as Interval) : 0, upper = range.to ? intervals.indexOf(range.to as Interval) : intervals.length - 1;
  // Unsupported legacy bounds cannot be silently expanded.
  for (const family of TIMEFRAME_FAMILIES) {
    const suffix = family === 'minutes' ? 'm' : family === 'hours' ? 'h' : 'd';
    const allowed = TIMEFRAME_VALUES[family].filter(size => { const index = intervals.indexOf(`${size}${suffix}` as Interval); return lower >= 0 && upper >= 0 && index >= lower && index <= upper; });
    result.groups[family].enabled = allowed.length > 0;
    if (allowed.length) { result.groups[family].min = allowed[0]!; result.groups[family].max = allowed.at(-1)!; }
  }
  return result;
}
export type TimeframeShortcut = 'all' | 'current' | 'lower' | 'higher' | 'intraday';
export function timeframeShortcut(action: TimeframeShortcut, current: Interval): TimeframeVisibility {
  if (action === 'all') return allTimeframes();
  if (action === 'intraday') return allTimeframes();
  return legacyTimeframes({ ...(action !== 'lower' ? { from: current } : {}), ...(action !== 'higher' ? { to: current } : {}) });
}
export function drawingTimeframes(props: Record<string, unknown> | undefined, range?: { from?: string; to?: string }): TimeframeVisibility {
  return props?.iqterminalTimeframes == null ? legacyTimeframes(range) : parseTimeframeVisibility(props.iqterminalTimeframes);
}
