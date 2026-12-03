import { instrumentOf, instrumentLabel, marketOf, type Series } from '../feed/protocol';
import { listingId, type Listing } from '../market-identity';
import { alertInstrumentKey, alertInputOf, priceOperatorLabel, type AlertInput, type AlertInstrument, type AlertRecord } from './model';
export interface AlertCreationContext { instrument: AlertInstrument; series: Series; price: string; tickSize?: string }
export function alertInstrumentFromSeries(series: Series): AlertInstrument {
  const info = instrumentOf(series);
  return { venue: series.venue, product: marketOf(series), native: info.native, ...(info.settlement ? { settlement: info.settlement } : {}), ...(series.instrument?.namespace ? { namespace: series.instrument.namespace } : {}), base: info.base, quote: info.quote, label: instrumentLabel(series) };
}
export function alertInstrumentFromListing(listing: Listing): AlertInstrument {
  return alertInstrumentFromSeries({ venue: listing.venue, market: listing.product, interval: '1m', instrument: listing });
}
export function seriesForAlert(instrument: AlertInstrument): Series {
  const listing: Listing = { id: listingId(instrument), ...instrument, name: `${instrument.base}/${instrument.quote}`, status: 'active', sector: 'Crypto' };
  return { venue: instrument.venue, market: instrument.product, interval: '1m', instrument: listing };
}
export function alertDescription(record: AlertRecord | AlertInput) {
  const input = 'definition' in record ? record.definition : record;
  return `${priceOperatorLabel(input.condition.operator)} ${input.condition.target}`;
}
export function inputForAlert(record: AlertRecord) { return structuredClone(alertInputOf(record.definition)); }
export { alertInstrumentKey };
