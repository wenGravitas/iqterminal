import type { Tier } from '../ticker/model';
/** Independent snapshots available from Trade Ticker panels. */
export interface TradeTickerTierSource { id: string; label: string; tiers: Tier[] }
