import { instrumentOf, marketOf, type Series } from '../feed/protocol';
import { listingId, validListing, type Listing } from '../market-identity';
export function tsizeListing(series: Series): Listing {
  if (series.instrument) { if (!validListing(series.instrument) || series.instrument.venue !== series.venue || series.instrument.product !== marketOf(series)) throw Error('Trade Size instrument identity is unavailable.'); return { ...series.instrument }; }
  const info = instrumentOf(series), product = marketOf(series);
  const source = { venue: series.venue, product, native: info.native, settlement: info.settlement };
  return { ...source, id: listingId(source), base: info.base, quote: info.quote, name: info.native, status: 'active', sector: 'Crypto', quantityUnit: 'base' };
}
export function tsizeSource(instrument: Listing): { kind: 'recorded' | 'session' | 'unsupported'; reason: string; semantics: string } {
  if (instrument.quantityUnit === 'contracts' || instrument.namespace === 'inverse') return { kind: 'unsupported', reason: 'Exact contract multiplier metadata is unavailable for this market.', semantics: '' };
  if (!['USD', 'USDT', 'USDC'].includes(instrument.quote)) return { kind: 'unsupported', reason: `USD-equivalent trade notional is unavailable for ${instrument.quote}-quoted markets.`, semantics: '' };
  if (instrument.venue === 'binance' && instrument.native === 'BTCUSDT' && instrument.quote === 'USDT') return { kind: 'recorded', reason: 'Retained Binance published aggregate trades · USDT notional at USD proxy parity.', semantics: instrument.product === 'spot' ? 'published-spot-aggregate-trade' : 'published-usdm-100ms-aggregate-trade' };
  if (instrument.venue === 'bybit' && instrument.product === 'perpetual' && instrument.native === 'BTCUSDT' && instrument.quote === 'USDT' && instrument.settlement === 'USDT') return { kind: 'session', reason: 'Session trade IDs only · retained Bybit publication cut is not qualified · no historical or reconnect backfill.', semantics: 'observed-bybit-public-trade' };
  if (instrument.venue === 'lighter') return { kind: 'session', reason: `Ordinary session trade IDs only · no historical backfill · ${instrument.quote} USD proxy.`, semantics: 'observed-lighter-public-trade' };
  if (instrument.venue === 'hyperliquid' && instrument.product === 'perpetual') return { kind: 'session', reason: 'Observed public matched trades only · no retained size history or reconnect backfill.', semantics: 'observed-hyperliquid-public-trade' };
  return { kind: 'unsupported', reason: 'Trade Size has no reliable normalized execution source for this selected market.', semantics: '' };
}
