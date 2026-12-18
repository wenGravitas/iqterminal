import { venueIconPath } from '../chart/venue-label';
import { exposureContributions } from './chart';
import type { MapColumn, MapSettings, MapVenue } from './model';

const names: Record<MapVenue, string> = {
    binance: 'Binance', bybit: 'Bybit', hyperliquid: 'Hyperliquid', lighter: 'Lighter', coinbase: 'Coinbase',
};
const quoteAmount = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const btcAmount = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 });
interface VenueExposure {
    total: number;
    levels: Map<number | null, number>;
}

/** Group after weighting the complete selection. Filtering to one leverage
 * before weighting would change the denominator for alternative scenarios. */
export function tooltipExposure(column: MapColumn, settings: MapSettings, quote: string, low: number, high: number) {
    const venues = new Map<MapVenue, VenueExposure>();
    let total = 0;
    for (const { cell, amount } of exposureContributions(column, settings, quote)) {
        if (cell.low < low || cell.low >= high || amount === 0) continue;
        let row = venues.get(cell.venue);
        if (!row) {
            row = { total: 0, levels: new Map() };
            venues.set(cell.venue, row);
        }
        total += amount;
        row.total += amount;
        row.levels.set(cell.leverage, (row.levels.get(cell.leverage) ?? 0) + amount);
    }
    return { venues, total };
}

export function renderMapTooltip(element: HTMLElement, venues: Map<MapVenue, VenueExposure>, unit: string) {
    const format = unit === 'BTC' ? btcAmount : quoteAmount;
    const amount = (value: number) => value > 0 && value < (unit === 'BTC' ? 1e-8 : .01)
        ? (unit === 'BTC' ? '<0.00000001' : '<0.01') : format.format(value);
    const content = document.createDocumentFragment();
    for (const [venue, { total, levels }] of venues) {
        const group = document.createElement('div');
        const label = document.createElement('strong');
        label.className = 'positioning-tooltip-venue';
        if (venue === 'binance' || venue === 'hyperliquid' || venue === 'bybit') {
            const icon = document.createElement('img');
            icon.src = venueIconPath(venue);
            icon.alt = '';
            icon.width = icon.height = 12;
            label.append(icon);
        }
        label.append(names[venue]);
        const value = document.createElement('strong');
        value.textContent = amount(total) + ' ' + unit;
        group.append(label, value);
        if (levels.size > 1 || !levels.has(null)) {
            for (const [leverage, subtotal] of [...levels].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity))) {
                const band = document.createElement('span');
                band.textContent = leverage === null ? 'Unknown' : leverage + '×';
                const number = document.createElement('span');
                number.textContent = amount(subtotal);
                group.append(band, number);
            }
        }
        content.append(group);
    }
    element.replaceChildren(content);
}
