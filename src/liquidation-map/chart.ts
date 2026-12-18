import{heatmapColumnAt}from'./tile-projection';
import {HeatmapTileRenderer} from './tile-renderer';
import type {HeatmapViewData} from './tile-client';
import type { IPrimitive, PrimitiveHost, PrimitiveRenderContext } from 'openalgo-charts';
import { isOiInventory, mapSettings, mapColumnAt, mapColumnEnd, freshProfile, type MapColumn, type MapSettings, type MapCell } from './model';
import { exposureColor, exposurePalette } from './palettes';
export function selectedCells(column: MapColumn, settings: MapSettings, quote: string) { return column.cells.filter(c => settings.venues.includes(c.venue) && (c.side === 'long' ? settings.longs : settings.shorts) && (c.kind === 'observed' ? settings.observed : settings.estimated) && (c.leverage === null ? settings.includeUnknownLeverage : settings.leverage.includes(c.leverage)) && (settings.units === 'BTC' || c.quote === quote&&c.quoteVerified!==false&&(c.venue!=='lighter'||c.quoteVerified===true))); }
/** Alternative scenarios are averaged, never added as independent stock.
 * Leverage choices carry an equal explicit prior; turnover cases are alternatives. */
export function exposureContributions(column: MapColumn, settings: MapSettings, quote: string) {
    const cells = selectedCells(column, settings, quote);
    const alternatives = new Map<string, Set<string>>();
    for (const item of column.scenarioCatalog ?? [])
        if (!/^oi-L\d+$/.test(item.id) && settings.venues.includes(item.venue) && settings.leverage.includes(item.leverage)) {
            let set = alternatives.get(item.venue);
            if (!set)
                alternatives.set(item.venue, set = new Set());
            set.add(item.id);
        }
    for (const c of column.cells)
        if (c.kind === 'estimated' && !isOiInventory(c) && settings.venues.includes(c.venue) && c.leverage !== null && settings.leverage.includes(c.leverage)) {
            const key = c.venue;
            let set = alternatives.get(key);
            if (!set)
                alternatives.set(key, set = new Set());
            set.add(c.scenario);
        }
    return cells.map(cell=>({cell,amount:cell.quantity/(cell.kind==='estimated'&&!isOiInventory(cell)?Math.max(1,alternatives.get(cell.venue)?.size??1):1)*(settings.units==='BTC'?1:cell.nativePrice)}));
}
export function exposureRows(column:MapColumn,settings:MapSettings,quote:string){
    const rows=new Map<number,number>();
    for(const {cell,amount} of exposureContributions(column,settings,quote))rows.set(cell.low,(rows.get(cell.low)??0)+amount);
    return rows;
}
export function exposureSummary(column: MapColumn, settings: MapSettings, quote: string, low = -Infinity, high = Infinity) {
    const rows = exposureRows(column, settings, quote);
    let mean = 0;
    for (const [price, value] of rows)
        if (price >= low && price < high)
            mean += value;
    const cells = selectedCells(column, settings, quote).filter(c => c.low >= low && c.low < high), observed = cells.filter(c => c.kind === 'observed'||isOiInventory(c)).reduce((n, c) => n + c.quantity * (settings.units === 'BTC' ? 1 : c.nativePrice), 0);
    const totals = new Map<string, number>();
    for (const item of column.scenarioCatalog ?? [])
        if (!/^oi-L\d+$/.test(item.id) && settings.venues.includes(item.venue) && settings.leverage.includes(item.leverage))
            totals.set(item.id, observed);
    for (const c of cells)
        if (c.kind === 'estimated'&&!isOiInventory(c))
            totals.set(c.scenario, (totals.get(c.scenario) ?? observed) + c.quantity * (settings.units === 'BTC' ? 1 : c.nativePrice));
    const values = totals.size ? [...totals.values()] : [observed];
    return { mean, minimum: Math.min(...values), maximum: Math.max(...values), dependence: 'shared-scenario-index across venues', label: 'uncalibrated model-scenario range' };
}
export interface ProfileRow {price:number;total:number;long:number;short:number;layers:Map<number|null,number>}
/** POC uses the selected display unit and only the visible price range.
 * Cumulative sides run outward (longs descending, shorts ascending). */
export function stockProfile(column:MapColumn,settings:MapSettings,quote:string,width:number,low=-Infinity,high=Infinity){
    const rows=new Map<number,ProfileRow>(),totals=new Map<number|null,number>();
    for(const {cell,amount} of exposureContributions(column,settings,quote)){
        const price=Math.floor(cell.low/width)*width;if(price>=high||price+width<=low)continue;
        let row=rows.get(price);if(!row){row={price,total:0,long:0,short:0,layers:new Map()};rows.set(price,row);}
        row.total+=amount;row[cell.side]+=amount;row.layers.set(cell.leverage,(row.layers.get(cell.leverage)??0)+amount);totals.set(cell.leverage,(totals.get(cell.leverage)??0)+amount);
    }
    const ordered=[...rows.values()].sort((a,b)=>a.price-b.price),poc=ordered.reduce<ProfileRow|undefined>((best,row)=>!best||row.total>best.total?row:best,undefined);
    let long=0,short=0;const longCurve=[...ordered].reverse().filter(r=>r.long>0).map(r=>({price:r.price,amount:long+=r.long})),shortCurve=ordered.filter(r=>r.short>0).map(r=>({price:r.price,amount:short+=r.short}));
    return {rows:ordered,totals,poc,longCurve,shortCurve,total:long+short};
}
export function profileWidth(s:MapSettings,width:number){
    return s.model==='estimated-oi'&&s.palette==='heat'?width*.07:Math.min(50,width*.1);
}
const HEAT_LAYERS=new Map<number|null,string>([[5,'#562b89'],[10,'#823fb8'],[25,'#b363ec'],[50,'#df79e8'],[75,'#fe806d'],[100,'#ffa433']]);
const compact=new Intl.NumberFormat('en',{notation:'compact',maximumSignificantDigits:3});
const LEVERAGE_COLOURS=new Map<number|null,string>([[null,'#858585'],[3,'#6f8589'],[5,'#718fb8'],[10,'#6eb5b0'],[25,'#9bb876'],[50,'#cab566'],[75,'#cc9373'],[100,'#b7799f']]);
export const spectrum = exposureColor;
export class LiquidationMapPrimitive implements IPrimitive {
    private tiles?:HeatmapViewData;
    get tileView(){return this.tiles;}
    set tileView(next:HeatmapViewData|undefined){
        if(!next&&this.tiles)this.tileRenderer.clear();
        this.tiles=next;
    }
    constructor(private tileRenderer=new HeatmapTileRenderer()){}
    takeRasters(){
        if(!this.tileRenderer.park())return;
        const renderer=this.tileRenderer;
        this.tileRenderer=new HeatmapTileRenderer();
        return renderer;
    }
    private geometry?: {
        key: string;
        columns: MapColumn[];
        paths: Map<number, Path2D>;
        anchor: number;
        anchorX: number;
        count: number;
    };
    private profileCache = new WeakMap<MapColumn,{key:string;stock:ReturnType<typeof stockProfile>}>();
    private rowsCache = new WeakMap<MapColumn, {
        key: string;
        rows: Map<number, number>;
    }>();
    private host?: PrimitiveHost;
    columns: MapColumn[] = [];
    settings = mapSettings(undefined);
    quote = 'USDT';
    barDuration=300000;
    visible = true;
    displayPriceWidth = 100;
    profileTime: number | null = null;
    profile?:MapColumn;
    readonly metrics = { draws: 0, lastMs: 0, maxMs: 0, cells: 0 };
    tileDiagnostics(){return this.tileRenderer.diagnostics();}
    zOrder() { return 'bottom' as const; }
    autoscaleInfo() { return null; }
    attached(host: PrimitiveHost) { this.host = host; }
    detached() { this.host = undefined; this.tileRenderer.clear(); }
    update() { this.host?.requestUpdate(); }
    draw(ctx: CanvasRenderingContext2D, rc: PrimitiveRenderContext) {
        if (!this.visible || !rc.dataLayer.length)
            return;
        const started = performance.now(), s = this.settings, d = rc.dpr;
        // Constrain the composited history, including cached raster edges,
        // to the last candle. Only the optional projection can extend past it.
        const lastRight = rc.timeScale.indexToX(rc.dataLayer.length - 1) + rc.timeScale.barSpacing / 2;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, Math.max(0, Math.min(rc.plotWidth, lastRight)) * d, rc.plotHeight * d);
        ctx.clip();
        const tiled=s.heatmap&&this.tileView?this.tileRenderer.draw(ctx,rc,this.tileView,s,this.quote):undefined;
        const range = rc.timeScale.visibleRange(), from = rc.dataLayer.indexToTimeFloat(range.from) * 1000, to = rc.dataLayer.indexToTimeFloat(range.to) * 1000;
        const priceRange = rc.priceScale.priceRange();
        const rowPixels = Math.abs(rc.priceScale.priceToY(priceRange.min + s.priceWidth) - rc.priceScale.priceToY(priceRange.min));
        const factor = Number.isFinite(rowPixels) && rowPixels > 0 ? Math.max(1, 2 ** Math.ceil(Math.log2(2 / rowPixels))) : 1;
        const displayWidth = s.priceWidth * (this.tileView ? 1 : factor);
        this.displayPriceWidth = displayWidth;
        const visible = this.columns.filter((c,index) => c.availableAt < to && mapColumnEnd(c,this.columns[index+1],s.resolution) >= from);
        const key = JSON.stringify([s.venues, s.longs, s.shorts, s.observed, s.estimated, s.leverage, s.includeUnknownLeverage, s.units, this.quote, displayWidth]);
        const bins = (column: MapColumn) => { const cached = this.rowsCache.get(column); if (cached?.key === key)
            return cached.rows; const raw = exposureRows(column, s, this.quote), rows = new Map<number, number>(); for (const [price, amount] of raw) {
            const low = Math.floor(price / displayWidth) * displayWidth;
            rows.set(low, (rows.get(low) ?? 0) + amount);
        } this.rowsCache.set(column, { key, rows }); return rows; };
        let maximum = s.fixedMaximum;
        if (!maximum)
            for (const c of visible)
                for (const [price,amount] of bins(c))
                    if(price<priceRange.max&&price+displayWidth>priceRange.min)maximum = Math.max(maximum, amount);
        maximum = Math.max(maximum, 1e-12);
        const profileColumn = this.profileTime===null?freshProfile(this.profile??mapColumnAt(this.columns,Infinity)):this.tileView?heatmapColumnAt(this.tileView,this.profileTime,s,this.quote,priceRange.min-displayWidth,priceRange.max+displayWidth):mapColumnAt(this.columns,this.profileTime), profile = profileColumn ? bins(profileColumn) : new Map<number, number>();
        const profileMax = s.fixedMaximum||Math.max(1e-12, ...[...profile].filter(([price])=>price<priceRange.max&&price+displayWidth>priceRange.min).map(([,amount])=>amount));
        const anchor = this.columns[0]?.availableAt ?? 0, anchorX = rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(anchor / 1000));
        const geometryKey = JSON.stringify([key, s.priceWidth, s.resolution, s.minimum, s.intensity, maximum, s.labels, rc.timeScale.barSpacing, priceRange, rc.plotWidth, rc.plotHeight, d, rc.dataLayer.length, rc.dataLayer.indexToTimeFloat(0), rc.dataLayer.indexToTimeFloat(rc.dataLayer.length - 1)]);
        const cached = !s.labels && this.geometry?.key === geometryKey && this.geometry.columns === this.columns ? this.geometry : undefined;
        let count = cached?.count ?? 0;
        const paths = cached?.paths ?? new Map<number, Path2D>(), labels: Array<{
            x: number;
            y: number;
            text: string;
            colour: string;
        }> = [];
        ctx.globalAlpha = s.opacity;
        if (!cached)
            for (let index = 0; index < this.columns.length; index++) {
                const c = this.columns[index];
                const end = mapColumnEnd(c,this.columns[index+1],s.resolution);
                const x = rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(c.availableAt / 1000)), right = rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(end / 1000));
                for (const [price, amount] of bins(c)) {
                    if (amount < s.minimum)
                        continue;
                    const y = rc.priceScale.priceToY(price + displayWidth), bottom = rc.priceScale.priceToY(price);
                    if (bottom < 0 || y > rc.plotHeight)
                        continue;
                    const colour = Math.max(0, Math.min(127, Math.floor(amount / maximum * s.intensity * 127)));
                    let path = paths.get(colour);
                    if (!path)
                        paths.set(colour, path = new Path2D());
                    path.rect(x * d, y * d, Math.max(1, right - x - (right - x > 4 ? 1 : 0)) * d, Math.max(1, bottom - y - 1) * d);
                    if (s.labels && right - x > 48 && bottom - y > 14)
                        labels.push({ x: (Math.max(0, x) + 2) * d, y: (y + 11) * d, text: amount.toPrecision(2), colour: amount / maximum * s.intensity > .85 ? '#fff' : '#090909' });
                    count++;
                }
            }
        if (!cached && !s.labels)
            this.geometry = { key: geometryKey, columns: this.columns, paths, anchor, anchorX, count };
        ctx.save();
        if (cached)
            ctx.translate((anchorX - cached.anchorX) * d, 0);
        for (const [colour, path] of s.heatmap?paths:[]) {
            ctx.fillStyle = exposurePalette(s.palette)[colour];
            ctx.fill(path);
        }
        ctx.restore();
        ctx.font = `${9 * d}px monospace`;
        ctx.textAlign = 'left';
        for (const label of s.heatmap?labels:[]) {
            ctx.fillStyle = label.colour;
            ctx.fillText(label.text, label.x, label.y);
        }
        ctx.restore();
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, rc.plotWidth * d, rc.plotHeight * d);
        ctx.clip();
        const current=freshProfile(this.profile??mapColumnAt(this.columns,Infinity));
        if(s.projected&&current){
            const latest=rc.dataLayer.indexToTimeFloat(rc.dataLayer.length-1)*1000;
            const begin=Math.max(current.availableAt,latest+this.barDuration),end=begin+s.projectionBars*this.barDuration;
            const x=rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(begin/1000)),right=rc.timeScale.indexToX(rc.dataLayer.timeToIndexFloat(end/1000));
            ctx.globalAlpha=s.opacity*.3;
            for(const [price,amount] of bins(current)){if(price>=priceRange.max||price+displayWidth<=priceRange.min||amount<s.minimum)continue;const y=rc.priceScale.priceToY(price+displayWidth),bottom=rc.priceScale.priceToY(price);ctx.fillStyle=exposurePalette(s.palette)[Math.min(127,Math.floor(amount/profileMax*s.intensity*127))];ctx.fillRect(x*d,y*d,Math.max(0,right-x)*d,Math.max(1,bottom-y)*d);}
            ctx.globalAlpha=.7;ctx.strokeStyle=rc.theme.axisText;ctx.setLineDash([3*d,3*d]);ctx.beginPath();ctx.moveTo(x*d,0);ctx.lineTo(x*d,rc.plotHeight*d);ctx.stroke();ctx.setLineDash([]);
        }
        if(profileColumn&&(s.profile||s.leverageStrip)){
            // A fresh profile can contain thousands of source cells. Reuse its
            // grouped rows until freshness, selection or visible prices change.
            const profileKey=JSON.stringify([key,priceRange.min,priceRange.max]);
            const previous=this.profileCache.get(profileColumn);
            const stock=previous?.key===profileKey?previous.stock:stockProfile(profileColumn,s,this.quote,displayWidth,priceRange.min,priceRange.max);
            if(previous?.stock!==stock)this.profileCache.set(profileColumn,{key:profileKey,stock});
            const max=Math.max(1e-12,...stock.rows.map(r=>r.total)),span=profileWidth(s,rc.plotWidth);
            const heat=s.model==='estimated-oi'&&s.palette==='heat';
            const colours=heat?HEAT_LAYERS:LEVERAGE_COLOURS;
            const format=(amount:number)=>heat?compact.format(amount):amount.toPrecision(3);
            ctx.globalAlpha=.85;ctx.fillStyle=rc.theme.axisText;ctx.font=`${9*d}px monospace`;ctx.textAlign='right';
            if(s.profile){
                // Separate the profile from panned history on the bottom
                // primitive layer. Candles and chart controls remain above it.
                const left=Math.round((rc.plotWidth-span)*d);
                ctx.globalAlpha=.92;
                ctx.fillStyle=rc.theme.background;
                ctx.fillRect(left,0,rc.plotWidth*d-left,rc.plotHeight*d);
                ctx.fillStyle=rc.theme.axisText;
                ctx.globalAlpha=.45;
                ctx.fillRect(left,0,Math.max(1,Math.round(d)),rc.plotHeight*d);
                ctx.globalAlpha=.85;
                const time=new Date(profileColumn.availableAt).toISOString().slice(11,19);
                const unit=s.units==='BTC'?'BTC':this.quote;
                const textWidth=Math.max(1,(span-6)*d),textRight=(rc.plotWidth-3)*d;
                if(span<88){
                    ctx.fillText(time,textRight,11*d,textWidth);
                    ctx.fillText(unit,textRight,22*d,textWidth);
                }else ctx.fillText(`${time} · ${unit}`,textRight,12*d,textWidth);
                ctx.globalAlpha=s.opacity;
                for(const row of stock.rows){if(row.total<s.minimum)continue;const y=rc.priceScale.priceToY(row.price+displayWidth),bottom=rc.priceScale.priceToY(row.price);let offset=0;
                    for(const [leverage,amount] of [...row.layers].sort((a,b)=>(a[0]??0)-(b[0]??0))){const width=span*amount/Math.max(row.total,s.fixedMaximum||max);ctx.fillStyle=s.stackedProfile?(colours.get(leverage)??rc.theme.axisText):exposurePalette(s.palette)[Math.min(127,Math.floor(row.total/max*127))];ctx.fillRect((rc.plotWidth-offset-width)*d,y*d,width*d,Math.max(1,bottom-y-1)*d);offset+=width;}
                }
                if(s.cumulative){
                    ctx.globalAlpha=.9;ctx.lineWidth=d;
                    for(const [curve,colour] of [[stock.longCurve,'#58a65c'],[stock.shortCurve,'#ad5858']] as const){ctx.strokeStyle=colour;ctx.beginPath();curve.forEach((point,index)=>{const x=(rc.plotWidth-span*point.amount/Math.max(stock.total,1e-12))*d,y=rc.priceScale.priceToY(point.price+displayWidth/2)*d;if(index)ctx.lineTo(x,y);else ctx.moveTo(x,y);});ctx.stroke();}
                }
                if(s.poc&&stock.poc&&stock.poc.total>=s.minimum){
                    const top=rc.priceScale.priceToY(stock.poc.price+displayWidth);
                    const bottom=top+Math.max(1,rc.priceScale.priceToY(stock.poc.price)-top-1);
                    const y=(Math.max(0,top)+Math.min(rc.plotHeight,bottom))*d/2;
                    const labelY=Math.max(6*d,Math.min((rc.plotHeight-6)*d,y));
                    const barWidth=span*stock.poc.total/Math.max(stock.poc.total,s.fixedMaximum||max);
                    ctx.globalAlpha=.85;ctx.strokeStyle=rc.theme.axisText;ctx.setLineDash([4*d,3*d]);
                    ctx.beginPath();ctx.moveTo((rc.plotWidth-barWidth)*d,y);ctx.lineTo(rc.plotWidth*d,y);ctx.stroke();ctx.setLineDash([]);
                    const price=(stock.poc.price+(heat?displayWidth/2:0)).toLocaleString();
                    const amount=format(stock.poc.total);
                    const label=`POC ${price} · ${amount}`;
                    const right=(rc.plotWidth-barWidth-5)*d;
                    const width=Math.min(right-3*d,ctx.measureText(label).width);
                    if(width>0){
                        ctx.save();
                        ctx.textBaseline='middle';
                        ctx.fillStyle=rc.theme.background;
                        ctx.fillRect(right-width-2*d,labelY-6*d,width+4*d,12*d);
                        ctx.fillStyle=rc.theme.axisText;
                        ctx.fillText(label,right,labelY,width);
                        ctx.restore();
                    }
                }
            }
            if(s.leverageStrip){
                ctx.globalAlpha=.9;ctx.textAlign='left';let x=4*d,y=(rc.plotHeight-28)*d;
                const labels:Array<[string,string]>=[[`${heat?'Estimated OI · ':''}Visible ${s.units==='BTC'?'BTC':this.quote} · `,rc.theme.axisText],...[...stock.totals].sort((a,b)=>(a[0]??0)-(b[0]??0)).map(([leverage,amount]):[string,string]=>[`${leverage??'?'}x ${format(amount)}  `,colours.get(leverage)??rc.theme.axisText])];
                for(const [label,colour] of labels){const width=ctx.measureText(label).width;if(x+width>(rc.plotWidth-span-12)*d){x=4*d;y-=12*d;}ctx.fillStyle=rc.theme.background;ctx.fillRect(x-2*d,y-10*d,width+4*d,13*d);ctx.fillStyle=colour;ctx.fillText(label,x,y);x+=width;}
            }
        }
        ctx.restore();
        this.metrics.draws++;
        this.metrics.cells = count+(tiled?.cells??0);
        this.metrics.lastMs = performance.now() - started;
        this.metrics.maxMs = Math.max(this.metrics.maxMs, this.metrics.lastMs);
    }
}
