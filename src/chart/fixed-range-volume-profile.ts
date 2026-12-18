import {chartCacheBudget} from './resident-budget';
import type { Bar, DataLayer } from 'openalgo-charts';
import { getDrawingTool, registerDrawingTool, type DrawContext } from 'openalgo-charts/draw';
import { compactVol } from 'openalgo-charts/profile';

export const FIXED_PROFILE_TOOL = 'fixed-range-volume-profile';
const MAX_ROWS = 100_000;
const steps = new WeakMap<DataLayer, number>();
export function setFixedProfileStep(layer: DataLayer, step: number) { if (Number.isFinite(step) && step > 0) steps.set(layer, step); }

/** Candle-volume estimate on fixed chart-price buckets; never presented as executions. */
export function profileBins(bars: readonly Bar[], from: number, to: number, step: number, valueArea = 70) {
  const selected = bars.filter(b => b.time >= Math.min(from, to) && b.time <= Math.max(from, to));
  const usable = selected.filter(b => Number.isFinite(b.low) && Number.isFinite(b.high) && b.high >= b.low && Number.isFinite(b.volume) && b.volume! > 0);
  const partial = !bars.length || Math.min(from, to) < bars[0]!.time || Math.max(from, to) > bars.at(-1)!.time || selected.some(b => !Number.isFinite(b.low) || !Number.isFinite(b.high) || b.high < b.low || !Number.isFinite(b.volume) || b.volume! < 0);
  if (!usable.length || !Number.isFinite(step) || step <= 0) return { status: 'No volume in selected range', volumes:new Float64Array(),peaks:new Uint32Array(),first:0,step, total: 0, partial, poc: 0, val: 0, vah: 0 };
  const first = Math.floor(Math.min(...usable.map(b => b.low)) / step + 1e-7);
  const last = Math.floor(Math.max(...usable.map(b => b.high)) / step + 1e-7), count = last - first + 1;
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || count > MAX_ROWS) return { status: 'Range exceeds 100,000 price rows — shorten the range', volumes:new Float64Array(),peaks:new Uint32Array(),first:0,step, total: 0, partial, poc: 0, val: 0, vah: 0 };
  const diff = new Float64Array(count + 1);
  let total = 0;
  for (const b of usable) {
    const low = Math.max(0, Math.floor(b.low / step + 1e-7) - first), high = Math.min(count - 1, Math.floor(b.high / step + 1e-7) - first);
    const volume = b.volume! / (high - low + 1); diff[low]! += volume; diff[high + 1]! -= volume; total += b.volume!;
  }
  let running = 0, poc = 0;
  // Reuse the difference buffer in place. Keep unrounded Float64 sums and
  // the original first-maximum tie break, including tiny negative residuals.
  const volumes=diff.subarray(0,count),peaks=new Uint32Array(Math.ceil(count/32));
  for(let i=0;i<count;i++){
    running+=diff[i]!;volumes[i]=Math.max(0,running);
    if(volumes[i]!>volumes[poc]!)poc=i;
    const block=i>>>5;
    if(!(i&31)||volumes[i]!>volumes[peaks[block]!]!)peaks[block]=i;
  }
  let val = poc, vah = poc, included = volumes[poc]!;
  const target = total * Math.max(.01, Math.min(1, valueArea / 100));
  while (included < target && (val > 0 || vah < count - 1)) {
    if (val > 0 && (vah === count - 1 || volumes[val - 1]! >= volumes[vah + 1]!)) included += volumes[--val]!;
    else included += volumes[++vah]!;
  }
  return { status: '', volumes,peaks,first,step, total, partial, poc, val, vah };
}


export function fixedProfile(bars: readonly Bar[], from:number,to:number,step:number,valueArea=70){
 const {volumes,peaks,first,step:tick,...summary}=profileBins(bars,from,to,step,valueArea);
 return {...summary,rows:Array.from(volumes,(volume,i)=>({low:(first+i)*tick,high:(first+i+1)*tick,volume}))};
}

type Bins=ReturnType<typeof profileBins>;
type Pixel={volume:number;area:boolean;height:number};
/** Bucket only visible rows. With a monotone price scale entire off-screen
 * blocks can be skipped. Within one device pixel only the first maximum wins. */
export function profilePixels(result:Bins,y:(price:number)=>number,heightLimit:number){
 const pixels=new Map<number,Pixel>();
 const {first,step,volumes,val,vah}=result;
 const edge=(i:number)=>y((first+i)*step);
 let low=edge(0);
 for(let i=0;i<volumes.length;){
  const stop=Math.min((i|31)+1,volumes.length),end=edge(stop);
  if(Math.max(low,end)<-1||Math.min(low,end)>heightLimit){i=stop;low=end;continue;}
  const high=edge(i+1);
  const height=Math.max(1,low-high);
  const initial=i;let best=i;
  i++;
  // Consecutive rows rounding to this pixel have unit height. Preserve
  // the first row's height if it wins, and the original visibility test.
  if(high+height>=0&&high<=heightLimit){
   if(high===end&&high>=-1){
    if(!(initial&31)){best=result.peaks[initial>>>5]!;i=stop;}
    else for(;i<stop;i++)if(volumes[i]!>volumes[best]!)best=i;
   }
   const previous=pixels.get(high);
   if(!previous||volumes[best]!>previous.volume)pixels.set(high,{
    volume:volumes[best]!,area:best>=val&&best<=vah,height:best===initial?height:1
   });
  }
  low=high;
 }
 return pixels;
}

type ProfileResult = Bins;
const caches = new WeakMap<DataLayer, Map<string, { signature: string; result: ProfileResult; low:number; high:number; release?:()=>void }>>();
const managed = new WeakSet<DataLayer>();
/** The chart owner calls this on every write. At most four ranges are
 * registered, so an interior repair needs no scan of historical candles. */
export function invalidateProfiles(layer: DataLayer, time?: number) {
  managed.add(layer);
  const cache = caches.get(layer);
  if (!cache) return;
  for (const [id,entry] of cache) if (time === undefined || time >= entry.low && time <= entry.high) {
    entry.release?.();
    cache.delete(id);
  }
}
export function cachedProfile(layer: DataLayer, id: string, read: () => readonly Bar[], from: number, to: number, step: number, area: number) {
  const low=Math.min(from,to),high=Math.max(from,to);
  // Unmanaged layers cannot promise invalidations. Keep the legacy comparison.
  const bars = managed.has(layer) ? undefined : read();
  const signature = JSON.stringify([from,to,step,area,bars?.[0]?.time,bars?.at(-1)?.time,
    bars?.filter(b=>b.time>=low&&b.time<=high).map(b=>[b.time,b.low,b.high,b.volume])]);
  let cache = caches.get(layer);
  if (!cache) { cache = new Map(); caches.set(layer, cache); }
  const previous = cache.get(id);
  if (previous?.signature === signature) {
    cache.delete(id);cache.set(id,previous);
    return previous.result;
  }
  const result = profileBins(bars ?? read(), from, to, step, area);
  previous?.release?.();cache.delete(id);
  if (cache.size >= 4) {
    const oldest=cache.keys().next().value!;
    cache.get(oldest)?.release?.();cache.delete(oldest);
  }
  // Charge both backing stores and an allowance for metadata. Keep
  // drawing the computed result even when cache admission is refused.
  const reservation = managed.has(layer) ? chartCacheBudget.reserve(512 + result.volumes.buffer.byteLength+result.peaks.byteLength,'geometry','fixed-profile') : undefined;
  if (!managed.has(layer)||reservation) cache.set(id, { signature, result, low, high, release:reservation?.release });
  return result;
}

function drawProfile({ ctx, rc, pts, drawing, style, formatPrice }: DrawContext) {
  if (pts.length < 2 || drawing.points.length < 2) return;
  const step = steps.get(rc.dataLayer);
  const d = rc.dpr, left = Math.min(pts[0]!.x, pts[1]!.x), right = Math.max(pts[0]!.x, pts[1]!.x);
  if (right < 0 || left > rc.plotWidth * d) return;
  const result = step ? cachedProfile(rc.dataLayer, drawing.id, () => rc.bars?.() ?? [], drawing.points[0]!.time, drawing.points[1]!.time, step, Number(drawing.props?.valueArea ?? 70)) : null;
  ctx.save();
  try {
    const accent = style.color === '#92b9c0' && rc.theme.background === '#f6f4ee' ? '#386e79' : style.color, muted = rc.theme.axisText;
    const y = (price: number) => Math.round(rc.priceScale.priceToY(price) * d);
    const top = result?.volumes.length ? y((result.first+result.volumes.length)*result.step) : Math.min(pts[0]!.y, pts[1]!.y);
    const bottom = result?.volumes.length ? y(result.first*result.step) : Math.max(pts[0]!.y, pts[1]!.y);
    ctx.lineWidth = Math.max(1, d); ctx.strokeStyle = accent; ctx.fillStyle = accent;
    // Corner brackets and range rails keep the overlay light over price action.
    ctx.globalAlpha = .35; ctx.setLineDash([2 * d, 4 * d]); ctx.beginPath();
    ctx.moveTo(left, top); ctx.lineTo(left, bottom); ctx.moveTo(right, top); ctx.lineTo(right, bottom); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = .85;
    const corner = Math.min(10 * d, (right - left) / 3, Math.max(0, (bottom - top) / 3));
    for (const x of [left, right]) for (const yy of [top, bottom]) { ctx.beginPath(); ctx.moveTo(x, yy + (yy === top ? corner : -corner)); ctx.lineTo(x, yy); ctx.lineTo(x + (x === left ? corner : -corner), yy); ctx.stroke(); }
    if (result?.volumes.length) {
      const max = result.volumes[result.poc]!;
      const width = (right - left) * Math.max(.05, Math.min(1, Number(drawing.props?.width ?? 35) / 100));
      const onRight = drawing.props?.side === 'right';
      // Aggregate subpixel rows for paint only; statistical bins retain the chart step.
      const pixels=profilePixels(result,y,rc.plotHeight*d);
      for (const [yy, row] of pixels) {
        const w = width * row.volume / max;
        ctx.globalAlpha = Math.max(0, Math.min(1, style.fillOpacity ?? .35)) * (row.area ? 1 : .4);
        ctx.fillRect(onRight ? right - w : left, yy, w, Math.max(1, row.height - (row.height > 3 * d ? d : 0)));
      }
      const level = (price: number, label: string, solid: boolean) => {
        const yy = y(price); ctx.globalAlpha = solid ? .95 : .6; ctx.setLineDash(solid ? [] : [3 * d, 3 * d]); ctx.beginPath(); ctx.moveTo(left, yy); ctx.lineTo(right, yy); ctx.stroke();
        if (style.showLabels !== false) { ctx.globalAlpha = 1; ctx.fillText(`${label} ${formatPrice(price)}`, Math.max(0, left) + 5 * d, yy - 4 * d, Math.max(1, right - Math.max(0, left) - 10 * d)); }
      };
      ctx.font = `${10 * d}px ui-monospace, monospace`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      if (drawing.props?.showPoc !== false) level((result.first+result.poc)*result.step, 'POC', true);
      if (drawing.props?.showValueArea !== false) { level((result.first+result.val)*result.step, 'VAL', false); level((result.first+result.vah+1)*result.step, 'VAH', false); }
    }
    if (style.showLabels !== false) {
      ctx.font = `${10 * d}px ui-monospace, monospace`; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.globalAlpha = 1; ctx.fillStyle = muted;
      const title = result?.status || (result ? `FRVP · EST · ${compactVol(result.total)} · Δ ${step}${result.partial ? ' · PARTIAL' : ''}` : 'FRVP · waiting for chart price step');
      ctx.fillText(title, Math.max(0, left) + 5 * d, Math.max(3 * d, top + 5 * d), Math.max(1, Math.min(right, rc.plotWidth * d) - Math.max(0, left) - 10 * d));
    }
  } finally { ctx.restore(); }
}

export function registerFixedRangeProfile() {
  const native = getDrawingTool(FIXED_PROFILE_TOOL);
  registerDrawingTool({ ...native, defaultStyle: { ...native.defaultStyle, color: '#92b9c0', lineWidth: 1, fillOpacity: .35 },
    settings: { ...native.settings, fields: (native.settings?.fields ?? []).filter(field => !['props.rows', 'style.lineWidth', 'style.lineStyle'].includes(field.path) && !field.path.startsWith('text.')) }, draw: drawProfile });
}
