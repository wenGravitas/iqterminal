import { describe,expect,test } from 'vitest';
import { buildSessionSchedule } from '../src/market-sessions';
import { tpoPeriod,tpoWindows,dailyTpoWindow,type TpoWindow } from '../src/indicators/tpo-periods';
import { calculateTpoProfile,calculateTpoSession,calculateNakedLevels,DEFAULT_TPO_SETTINGS,DAY_MS,MINUTE_MS,type TpoMinute } from '../src/indicators/tpo-engine';
import { tpoCalculationKey,tpoIndicatorSettings } from '../src/indicators/tpo-settings';
const at=(value:string)=>Date.parse(value);
const bars=(window:TpoWindow):TpoMinute[]=>window.intervals.flatMap(interval=>{
 const result:TpoMinute[]=[];for(let time=interval.start;time<interval.end;time+=MINUTE_MS)result.push({time,open:100,high:101,low:99,close:100,closed:true});return result;
});

describe('TPO selected calendar periods',()=>{
 test('legacy and invalid settings retain daily UTC profiles and isolate calculation cache identities',()=>{
  expect(tpoPeriod(undefined)).toBe('daily');expect(tpoPeriod('invalid')).toBe('daily');expect(tpoIndicatorSettings({}).period).toBe('daily');
  const keys=['daily','weekly','monthly','asian','london','ny'].map(period=>tpoCalculationKey(tpoIndicatorSettings({period})));
  expect(new Set(keys).size).toBe(6);
  const window=dailyTpoWindow(at('2026-01-05T00:00Z'));
  expect(calculateTpoProfile(window,bars(window),DEFAULT_TPO_SETTINGS,window.end)).toEqual(calculateTpoSession(window.start,bars(window),DEFAULT_TPO_SETTINGS,window.end));
 });
 test('weeks start on Monday UTC across a year boundary, and months follow leap-year boundaries',()=>{
  const week=tpoWindows('weekly',at('2026-01-01T12:00Z'),at('2026-01-04T23:59Z')).windows;
  expect(week.map(w=>[w.start,w.end])).toEqual([[at('2025-12-29T00:00Z'),at('2026-01-05T00:00Z')]]);
  const month=tpoWindows('monthly',at('2028-02-20T00:00Z'),at('2028-03-02T00:00Z')).windows;
  expect(month.map(w=>[w.start,w.end])).toEqual([[at('2028-02-01T00:00Z'),at('2028-03-01T00:00Z')],[at('2028-03-01T00:00Z'),at('2028-04-01T00:00Z')]]);
  const profile=calculateTpoProfile(month[0]!,bars(month[0]!),DEFAULT_TPO_SETTINGS,month[0]!.end)!;
  expect(profile.bracketCount).toBe(29*48);expect(profile.observedMinutes).toBe(29*1440);expect(profile.complete).toBe(true);
  expect(profile.rows.some(row=>row.brackets.includes(29*48-1))).toBe(true);
 });
 test.each([['asian','tse'],['london','lse'],['ny','nyse']] as const)('%s windows are identical to the clock popup schedule', (period,market)=>{
  const from=at('2026-11-23T00:00Z'),to=at('2026-11-28T00:00Z');
  const expected=buildSessionSchedule(from,to)[market].filter(interval=>interval.kind==='open').map(interval=>[interval.startMs,interval.endMs]);
  const actual=tpoWindows(period,from,to).windows.flatMap(window=>window.intervals.map(interval=>[interval.start,interval.end]));
  expect(actual).toEqual(expected);
 });
 test('session history spans the full retained quarter rather than the popup’s short display range',()=>{
  const windows=tpoWindows('ny',at('2026-01-01T00:00Z'),at('2026-04-01T00:00Z')).windows;
  expect(windows.length).toBeGreaterThan(50);
  expect(windows[0]?.start).toBe(at('2026-01-02T14:30Z'));
  expect(windows.at(-1)?.start).toBe(at('2026-03-31T13:30Z'));
 });
 test('Tokyo combines morning and afternoon without treating lunch as missing data or a traded bracket',()=>{
  const window=tpoWindows('asian',at('2026-01-05T00:00Z'),at('2026-01-05T01:00Z')).windows[0]!;
  expect(window.end).toBe(at('2026-01-05T06:30Z'));
  const input=bars(window);input.push({time:at('2026-01-05T02:45Z'),open:1000,high:1001,low:999,close:1000});
  const profile=calculateTpoProfile(window,input,{...DEFAULT_TPO_SETTINGS,openingRangeMinutes:180},window.end)!;
  expect(profile.bracketCount).toBe(11);expect(profile.expectedMinutes).toBe(330);expect(profile.observedMinutes).toBe(330);expect(profile.missingMinutes).toBe(0);expect(profile.complete).toBe(true);
  expect(profile.vah).toBeLessThan(110);expect(profile.openingRange?.to).toBe(at('2026-01-05T04:00Z'));expect(profile.openingRange?.observedMinutes).toBe(180);
  const afternoonOnly=calculateTpoProfile(window,bars(window).filter(bar=>bar.time===at('2026-01-05T03:30Z')),DEFAULT_TPO_SETTINGS,window.end)!;
  expect(afternoonOnly.rows.some(row=>row.brackets.includes(5))).toBe(true);
 });
 test('London and NY independently follow DST and NY Thanksgiving early close/holiday',()=>{
  for(const [date,ny,london] of [['2026-03-09','13:30','08:00'],['2026-07-06','13:30','07:00'],['2026-11-02','14:30','08:00']]){
   const from=at(date+'T00:00Z'),to=from+DAY_MS;
   expect(tpoWindows('ny',from,to).windows[0]?.start).toBe(at(date+'T'+ny+'Z'));
   expect(tpoWindows('london',from,to).windows[0]?.start).toBe(at(date+'T'+london+'Z'));
  }
  expect(tpoWindows('ny',at('2026-11-26T00:00Z'),at('2026-11-27T00:00Z')).windows).toEqual([]);
  const early=tpoWindows('ny',at('2026-11-27T00:00Z'),at('2026-11-28T00:00Z')).windows[0]!;
  expect(early.end).toBe(at('2026-11-27T18:00Z'));expect(calculateTpoProfile(early,bars(early),DEFAULT_TPO_SETTINGS,early.end)?.expectedMinutes).toBe(210);
 });
 test('unknown calendar years do not invent sessions, and weekends stay closed',()=>{
  expect(tpoWindows('london',at('2025-07-07T00:00Z'),at('2025-07-08T00:00Z'))).toEqual({windows:[],calendarUnknown:true});
  expect(tpoWindows('ny',at('2026-07-11T00:00Z'),at('2026-07-13T00:00Z'))).toEqual({windows:[],calendarUnknown:false});
 });
 test('partial month coverage stays incomplete and naked levels start at the actual selected period close',()=>{
  const window=tpoWindows('monthly',at('2026-02-01T00:00Z'),at('2026-02-02T00:00Z')).windows[0]!;
  const source=bars(window),complete=calculateTpoProfile(window,source,DEFAULT_TPO_SETTINGS,window.end)!;
  const partial=calculateTpoProfile(window,source.slice(100),DEFAULT_TPO_SETTINGS,window.end)!;
  expect(partial.missingMinutes).toBe(100);expect(partial.complete).toBe(false);expect(calculateNakedLevels([partial],source,window.end+DAY_MS)).toEqual([]);
  const levels=calculateNakedLevels([complete],[...source,{time:window.end,open:100,high:103,low:97,close:100}],window.end+MINUTE_MS);
  expect(levels).toHaveLength(3);expect(levels.every(level=>level.from===window.end&&level.firstTouch===window.end)).toBe(true);
 });
});
