import type { ChartSettingField } from './schema';
import type { OpenInterestFrame, OpenInterestSettings } from '../indicators/open-interest-data';
import { openInterestVenueLabel } from '../indicators/open-interest-data';
import type { MapSourceStatus } from '../liquidation-map/model';

function details(lines: readonly string[]): ChartSettingField {
  return { key: '$sourceDetails', label: 'Source and coverage details', kind: 'custom', tab: 'Inputs', impact: 'render', custom: value => {
    const element = document.createElement('details'), summary = document.createElement('summary');
    summary.textContent = 'Source and coverage details'; element.append(summary);
    for (const line of lines) { const row = document.createElement('p'); row.textContent = line; element.append(row); }
    return { element, read: () => value, write: () => {}, disable: () => {} };
  } };
}
export function openInterestSourceDetails(settings: OpenInterestSettings, frame?: OpenInterestFrame) {
  const native = Object.hasOwn(settings, 'instrument');
  return details(native ? [`Lighter · ${frame?.feeds.lighter?.source ?? 'market_stats.open_interest_usd'} · reported USD notional · API frame-generation timestamp (ms) · ${frame?.feeds.lighter?.lastError ?? frame?.history ?? 'Waiting for observations.'}`] : settings.venues.map(venue => {
    const feed = frame?.feeds[venue];
    return `${openInterestVenueLabel(venue)} · ${feed?.source ?? 'source pending'} · ${feed?.unitVerification?.status ?? 'unit unknown'} ${feed?.unitVerification?.units ?? ''} · ${feed?.lastError ?? frame?.history ?? 'No source detail is available.'}`;
  }));
}
export function mapSourceDetails(samples: readonly MapSourceStatus[]) {
  return details([samples.length ? 'Current source coverage · all scenarios, unfiltered.' : 'Waiting for current source coverage.', ...samples.map(sample => {
    const source = sample.asOf && Date.now() - sample.asOf > 120000 ? { ...sample, state: sample.state + ' (stale snapshot)', freshQuantity: 0, staleQuantity: sample.staleQuantity + sample.freshQuantity, locatedQuantity: 0, coverageProxy: null, locatedCoverageProxy: null } : sample;
    return `${source.venue}: ${source.state} · ${source.asOf ? Math.max(0, Math.round((Date.now() - source.asOf) / 1000)) + 's old' : 'no sample'} · ${source.accounts} accounts · fresh ${source.freshQuantity.toPrecision(3)} BTC · located ${source.locatedQuantity.toPrecision(3)} BTC · stale ${source.staleQuantity.toPrecision(3)} BTC · unknown ${source.unknownQuantity.toPrecision(3)} BTC · coverage ${source.coverageProxy === null ? 'unverified' : (source.coverageProxy * 100).toPrecision(2) + '% captured-position proxy'} · threshold coverage ${source.locatedCoverageProxy == null ? 'unverified' : (source.locatedCoverageProxy * 100).toPrecision(2) + '% proxy'} · ${source.message}${source.unknownBreakdown ? ' · unlocated reasons ' + Object.entries(source.unknownBreakdown).map(([reason, q]) => reason + ' ' + q.toPrecision(3) + ' BTC').join(', ') : ''}${source.unresolvedCollateralQuantity !== undefined ? ' · actual account collateral unobserved for ' + source.unresolvedCollateralQuantity.toPrecision(3) + ' BTC (overlaps scenario quantities)' : ''}`;
  })]);
}
