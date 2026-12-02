import {venueName} from '../market-identity';
import {venueIconPath} from '../chart/venue-label';
import { marketName } from '../markets';
import { executionUnits,executionMarketLabel,TICKER_COLUMNS, type TickerColumn, type ClassifiedTrade } from './model';
import { formatDateTime, formatTickerTime } from '../timezone';
export function showTradeColumns(row:HTMLTableRowElement,columns:TickerColumn[]) {
  for(const cell of row.cells)cell.hidden=cell.dataset.column!== 'time'&&!columns.includes(cell.dataset.column as TickerColumn);
}
const quantityFormat = new Intl.NumberFormat('en-US',{maximumFractionDigits:6});
const priceFormat = new Intl.NumberFormat('en-US',{maximumFractionDigits:2});
export function compactSize(value: number) { return Math.abs(value) >= 1e6 ? `${(value/1e6).toFixed(2).replace(/\.00$/,'')}M` : Math.abs(value) >= 1e3 ? `${(value/1e3).toFixed(1).replace(/\.0$/,'')}K` : quantityFormat.format(value); }
export function tradeText(r: ClassifiedTrade) { const e = r.execution; const units=executionUnits(e);return `${executionMarketLabel(e)} · ${e.side} · ${compactSize(e.quantity)} ${units.base} · ${compactSize(e.instrumentId?Number(e.quoteNotionalText??e.quantity*e.price):e.quantity*e.price)} ${units.quote}`; }
export function tradeRow(r: ClassifiedTrade, pulse = false, timezone = 'UTC') {
  const row = document.createElement('tr'); row.className = 'ticker-row';
  row.tabIndex = -1;
  row.addEventListener('animationend', event => { if(event.target===row&&event.animationName==='ticker-pulse')row.classList.remove('trade-pulse'); });
  for(const id of ['time',...TICKER_COLUMNS.map(col=>col.id)]){const cell=document.createElement('td');cell.dataset.column=id;row.append(cell);}
  updateTradeRow(row,r,pulse,timezone); return row;
}
export function updateTradeRow(row:HTMLTableRowElement,r:ClassifiedTrade,pulse=false,timezone='UTC') {
  if(row.dataset.executionId===r.execution.executionId) {
    if(row.dataset.displayZone!==timezone) {
      const e=r.execution;
      row.children[0]!.textContent=formatTickerTime(e.timeMs,timezone);
      row.dataset.displayZone=timezone;
      row.setAttribute('aria-label', `${venueName(e.venue)} ${e.market === 'perpetual' ? 'perpetual' : 'spot'} ${e.side} execution · ${formatDateTime(e.timeMs,timezone)} ${timezone} · ${e.instrumentId?e.priceText??String(e.price):priceFormat.format(e.price)} ${executionUnits(e).quote}`);
    }
    return;
  }
  row.dataset.executionId = r.execution.executionId;row.dataset.aggressor=r.execution.side;
  const e = r.execution, tier = r.tier,units=executionUnits(e);
  row.classList.remove('emphasized','trade-pulse');row.style.removeProperty('--trade-color');
  if (tier) { row.style.setProperty('--trade-color', e.side === 'buy' ? tier.buyColor : e.side === 'sell' ? tier.sellColor : 'var(--muted)'); row.classList.toggle('emphasized',tier.bold); row.classList.toggle('trade-pulse',pulse && tier.pulse); }
  row.removeAttribute('title');
  row.dataset.displayZone=timezone;
  row.setAttribute('aria-label', `${venueName(e.venue)} ${e.market === 'perpetual' ? 'perpetual' : 'spot'} ${e.side} execution · ${formatDateTime(e.timeMs,timezone)} ${timezone} · ${e.instrumentId?e.priceText??String(e.price):priceFormat.format(e.price)} ${executionUnits(e).quote}`);
  const cells = [formatTickerTime(e.timeMs,timezone), '', venueName(e.venue), e.market === 'perpetual' ? 'Perp' : 'Spot', e.side === 'unknown' ? '?' : e.side === 'buy' ? 'B' : 'S', e.instrumentId?e.priceText??String(e.price):priceFormat.format(e.price), `${e.instrumentId&&e.quantity<1000?e.quantityText??String(e.quantity):compactSize(e.quantity)} ${units.base}`, `${e.instrumentId&&Number(e.quoteNotionalText??e.quantity*e.price)<.000001?e.quoteNotionalText??String(e.quantity*e.price):compactSize(e.instrumentId?Number(e.quoteNotionalText??e.quantity*e.price):e.quantity*e.price)} ${units.quote}`];
  cells.forEach((text,i)=>{row.children[i].textContent=text;});
  const logo=document.createElement('img');logo.className='ticker-venue-icon';logo.src=venueIconPath(e.venue);logo.alt=venueName(e.venue);row.children[1].replaceChildren(logo);
  row.children[4].setAttribute('aria-label',`${e.side} aggressor`); return row;
}
