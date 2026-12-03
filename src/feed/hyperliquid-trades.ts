import type { Listing } from '../market-identity';
import type { NormalizedExecution } from './footprint';
import { multiplyDecimalText } from './decimal';
const decimal = (value: unknown): value is string => typeof value === 'string' && value.length <= 40 && /^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value)) && Number(value) > 0;
/** Public WsTrade records, not reconstructed parent orders or user fills. */
export function parseHyperliquidTrades(raw: any, listing: Listing, receivedAtMs: number): NormalizedExecution[] {
  if (raw?.channel !== 'trades') return [];
  if (listing.venue !== 'hyperliquid' || listing.product !== 'perpetual' || listing.quantityUnit === 'contracts' || !Number.isSafeInteger(receivedAtMs) || receivedAtMs <= 0 || !Array.isArray(raw.data) || raw.data.length > 2048) throw Error('Invalid Hyperliquid trade envelope.');
  return raw.data.filter((row: any) => row?.coin === listing.native).map((row: any): NormalizedExecution => {
    if (!['B', 'A'].includes(row.side) || !Number.isSafeInteger(row.time) || row.time <= 0 || row.time > receivedAtMs + 5000 || !Number.isSafeInteger(row.tid) || row.tid < 0 || !decimal(row.px) || !decimal(row.sz) || typeof row.hash !== 'string' || !/^0x[\da-f]+$/i.test(row.hash)) throw Error('Invalid Hyperliquid public matched trade.');
    return { venue: 'hyperliquid', market: 'perpetual', nativeSymbol: listing.native, instrumentId: listing.id, base: listing.base, quote: listing.quote, settlement: listing.settlement,
      granularity: 'individual-trade', executionId: `${listing.id}:trade:${row.time}:${row.tid}`, timeMs: row.time, receivedAtMs, eventTimeMs: row.time,
      price: Number(row.px), quantity: Number(row.sz), priceText: row.px, quantityText: row.sz, quoteNotionalText: multiplyDecimalText(row.px, row.sz), side: row.side === 'B' ? 'buy' : 'sell' };
  });
}
