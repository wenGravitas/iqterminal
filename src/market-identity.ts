/** Public chart identity. Display text is never used as a wire identifier. */
export const venues = ['binance', 'bybit', 'hyperliquid', 'lighter', 'coinbase'] as const;
export type MarketVenue = typeof venues[number];
export type Product = 'spot' | 'perpetual';
export type Sector = 'Crypto' | 'Commodities' | 'Equities' | 'Indices' | 'FX' | 'Other';
export interface Listing {
  id: string; venue: MarketVenue; product: Product; native: string; base: string; quote: string;
  settlement?: string; namespace?: 'inverse'; quantityUnit?: 'base'|'contracts'; name: string; deployer?: string; tickSize?: number; quantityDecimals?: number;
  status: string; sector: Sector; sectorSource?: string;
}
export const listingId = (m: Pick<Listing, 'venue'|'product'|'native'|'settlement'|'namespace'>) =>
  [m.venue, m.product, encodeURIComponent(m.native), encodeURIComponent(m.settlement ?? ''), ...(m.namespace?[m.namespace]:[])].join(':');
export function validListing(value: unknown): value is Listing {
  if (!value || typeof value !== 'object') return false;
  const m = value as Listing;
  return venues.includes(m.venue) && (m.product === 'spot' || m.product === 'perpetual')
    && typeof m.native === 'string' && m.native.length > 0 && m.native.length <= 160
    && !/[\x00-\x20]/.test(m.native) && typeof m.base === 'string' && typeof m.quote === 'string'
    && (m.namespace===undefined||m.venue==='bybit'&&m.product==='perpetual'&&m.namespace==='inverse')
    && typeof m.name === 'string' && typeof m.status === 'string' && m.id === listingId(m);
}
export const venueName = (venue: MarketVenue) => ({binance:'Binance',bybit:'Bybit',hyperliquid:'Hyperliquid',lighter:'Lighter',coinbase:'Coinbase Exchange'})[venue];
export const listingLabel = (m: Listing) => `${venueName(m.venue)} · ${m.name} · ${m.product === 'spot' ? 'Spot' : 'Perp'}`;
