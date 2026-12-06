import {instruments} from '../../src/feed/protocol';
import {listingId,type MarketVenue,type Product} from '../../src/market-identity';
import { expect, type Locator } from '@playwright/test';
export async function expectHeatmapLiveQuiet(panel: Locator) {
  const notice = panel.locator('.heatmap-notice');
  await expect(notice).toHaveAttribute('data-state', 'live');
  await expect(notice).toBeHidden();
}
export async function addIndicator(panel: Locator, name: string) {
  await panel.getByRole('button', { name: 'Indicators', exact: true }).click();
  await panel.getByRole('button', { name: `Add ${name}`, exact: true }).click();
  await panel.locator('.indicator-picker').getByRole('button', { name: 'Done', exact: true }).click();
}
export async function setFootprint(panel: Locator, enabled: boolean) {
  const row = panel.locator('.active-indicator[data-definition-id="native.footprint"]');
  if (enabled) { if (await row.count()) { const show = row.getByRole('button', { name: 'Show Footprint', exact: true }); if (await show.count()) await show.click(); } else await addIndicator(panel, 'Footprint'); }
  else if (await row.count()) await row.getByRole('button', { name: 'Remove Footprint', exact: true }).click();
}
export async function footprintSettings(panel: Locator) { await panel.getByRole('button', { name: 'Footprint settings', exact: true }).click(); }
export async function setPriceLevel(panel: Locator, value: string) {
  await footprintSettings(panel);const dialog=panel.getByRole('dialog',{name:'Footprint settings',exact:true});await dialog.getByLabel('Price level (USDT)', { exact: true }).fill(value);
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
}
export async function setUnits(panel: Locator, value: string) {
  await footprintSettings(panel);const dialog=panel.getByRole('dialog',{name:'Footprint settings',exact:true});await dialog.getByLabel('Volume units', { exact: true }).selectOption(value);
  await dialog.getByRole('button', { name: 'OK', exact: true }).click();
}
export async function chooseChartMarket(panel: Locator, label: string) {
  await panel.getByRole('button',{name:'Chart market',exact:true}).click();
  const entry=Object.entries(instruments).find(([,info])=>info.label===label);if(!entry)throw Error(`Unknown fixture chart market: ${label}`);
  const [venue,product]=entry[0].split(':') as [MarketVenue,Product],info=entry[1],picker=panel.locator('.chart-market-picker');
  await picker.getByRole('combobox',{name:'Search chart markets',exact:true}).fill(info.native);
  await picker.locator(`[data-market-id="${listingId({venue,product,native:info.native,settlement:info.settlement})}"] .chart-market-pick`).click();
}
