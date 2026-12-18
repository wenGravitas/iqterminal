import type { MapSettings } from './model';
import type { HeatmapViewData } from './tile-client';
import { projectHeatmapTile } from './tile-projection';

const day = 86_400_000;
type Peak = { start:number; end:number; amount:number };

/** Only display references. No request, model replay or mutation of stock runs.
 * Keep scalar peaks for loaded tiles across zoom, scoped to one immutable
 * generation, filter and grid. Never hold a tile or a numerical projection. */
export class ReferenceScale {
 private scope = '';
 private generation?:number;
 private peaks = new Map<string,Peak>();

 clear() {
  this.scope = '';
  this.peaks.clear();
 }

 resolve(data:HeatmapViewData, settings:MapSettings, quote:string, filter:string):MapSettings {
  if (settings.scaling === 'fixed') {
   return {...settings,fixedMaximum:settings.units==='BTC'?settings.fixedBtc:settings.fixedQuote};
  }
  const m = data.manifest;
  const scope = JSON.stringify([filter,m.dataset,m.modelVersion,m.resolution,m.priceWidth]);
  if (scope !== this.scope) {
   this.clear();
   this.scope = scope;
  }
  // Content-addressed tiles can be reused across live updates, but an
  // off-screen peak from a superseded generation cannot be verified.
  if (this.generation !== m.generation) {
   const current = new Set(data.tiles.map(t=>t.hash));
   for (const hash of this.peaks.keys()) if (!current.has(hash)) this.peaks.delete(hash);
   this.generation = m.generation;
  }
  // The manifest is rounded to whole tiles. Do not look ahead past the
  // requested historical endpoint or the committed watermark.
  const to = Math.min(m.through ?? m.to, data.requested.to);
  const from = to - day;
  for (const [hash,peak] of this.peaks) {
   if (peak.start < from || peak.end > to) this.peaks.delete(hash);
  }
  for (const {hash,tile} of data.tiles) {
   const h = tile.header;
   const start = Math.max(from,h.validFrom ?? h.from);
   const end = Math.min(to,h.validTo ?? h.to);
   if (start >= end) continue;
   const hit = this.peaks.get(hash);
   if (hit && hit.start === start && hit.end === end) continue;
   const runs = projectHeatmapTile(tile,settings,quote,m.scenarioCatalog);
   let amount = 0;
   for (let i=0;i<runs.length;i+=4) {
    if (runs[i]<end && runs[i+1]>start) amount=Math.max(amount,runs[i+3]);
   }
   this.peaks.set(hash,{start,end,amount});
  }
  // Bound off-screen metadata without dropping any current tile from the scale.
  if (this.peaks.size > 256) {
   const current = new Set(data.tiles.map(t=>t.hash));
   for (const hash of this.peaks.keys()) {
    if (this.peaks.size <= 256) break;
    if (!current.has(hash)) this.peaks.delete(hash);
   }
  }
  let maximum = 0;
  for (const peak of this.peaks.values()) maximum=Math.max(maximum,peak.amount);
  return {...settings,fixedMaximum:maximum,minimum:Math.max(settings.minimum,maximum*.1)};
 }
}
