import { TooltipDwell } from '../tooltip-dwell';
import {heatmapCoverage} from './tile-coverage';
import {materializedHeatmapEnabled} from './feature';
import {displayTileWidth,heatmapColumnAt} from './tile-projection';
import type {HeatmapViewData} from './tile-client';
import { activityMessage } from '../connection-status-model';
import type { Chart } from 'openalgo-charts';
import type { FeedClient } from '../feed/client';
import type { Series } from '../feed/protocol';
import { duration, instrumentOf } from '../feed/protocol';
import { mapSettings, mergeMapColumns, mapColumnAt, freshProfile, mapColumnEnd, type MapSettings, type MapPayload } from './model';
import { LiquidationMapPrimitive, profileWidth } from './chart';
import {renderMapTooltip, tooltipExposure} from './tooltip';
import type { MapSourceStatus } from './model';
export class LiquidationMapView {
  onSettings?: () => void;
    private primitive:LiquidationMapPrimitive;
    takeRasters(){return this.primitive.takeRasters();}
    sources: MapSourceStatus[] = [];
    private status = document.createElement('div');
    private tooltip = document.createElement('div');
    private tooltipKey='';
    private readonly dwell = new TooltipDwell();
    private readonly hoverEvents = new AbortController();
    private hoverBlocked = true;
    private pointer?: {x:number;y:number};
    private settings = mapSettings(undefined);
    private series: Series;
    private subscription?: ReturnType<FeedClient['subscribeLiquidationMap']>;
    private releases: Array<() => void> = [];
    private timer?: ReturnType<typeof setTimeout>;
    private dead = false;
    private shown = true;
    private payload?: MapPayload;
    private tileView?:HeatmapViewData;
    constructor(private host: HTMLElement, private chart: Chart, private feed: FeedClient, series: Series, change: (s: MapSettings) => void, private owner: string, renderer?:import('./tile-renderer').HeatmapTileRenderer) { this.primitive=new LiquidationMapPrimitive(renderer);this.series = series;  this.status.className = 'liquidation-map-status'; Object.assign(this.status.style, { position: 'absolute', left: '6px', top: '6px', maxWidth: '90%', fontSize: '10px', color: 'var(--muted)', zIndex: '4', background: 'var(--overlay)', padding: '1px 3px', pointerEvents: 'none', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }); this.tooltip.className = 'net-positioning-tooltip positioning-tooltip liquidation-map-tooltip';this.tooltip.setAttribute('role','tooltip'); this.tooltip.hidden = true; this.status.textContent='Loading Liquidation Map…';this.status.setAttribute('role','status');host.append(this.status, this.tooltip); chart.addPrimitive(this.primitive); this.releases.push(...(['resize','paneResized','paneMoved'] as const).map(event=>chart.on(event,()=>this.placeStatus())),
        ...(['pan','zoom'] as const).map(event=>chart.on(event,()=>this.viewport())),
        chart.on('data:update',()=>this.viewport(true)),
        chart.subscribeCrosshairMove(e=>{
            if (this.hoverBlocked) { this.cancelTooltip(); return; }
            this.pointer=e.point?{x:e.point.x,y:e.point.y}:undefined;
            this.inspectPointer();
        }));
        // Observe controls before their own handlers stop bubbling. Never
        // consume an event or capture the pointer on behalf of the tooltip.
        const options = {capture:true, passive:true, signal:this.hoverEvents.signal};
        const block = () => {
            this.hoverBlocked = true;
            this.cancelTooltip();
        };
        const track = (event: PointerEvent) => {
            if (event.buttons || event.pointerType === 'touch' ||
                event.target instanceof Element && event.target.closest(
                    'button,input,select,textarea,dialog,.active-indicators,.pane-indicator-layer,.drawing-sidebar'
                )) block();
            else if (event.type === 'pointermove') this.hoverBlocked = false;
        };
        host.addEventListener('pointerover', track, options);
        host.addEventListener('pointermove', track, options);
        for (const event of ['pointerdown','pointercancel','wheel'] as const) host.addEventListener(event, block, options);
        host.addEventListener('pointerleave', block, {signal:options.signal});
        document.addEventListener('visibilitychange', block, options);
        window.addEventListener('blur', block, options);
    }
    private cancelTooltip() {
        this.dwell.clear();
        this.pointer = undefined;
        this.tooltip.hidden = true;
    }
    private inspectPointer() {
        const point=this.pointer,chart=this.chart;
        if (!point || this.dead || this.hoverBlocked || document.hidden || !this.shown || !this.settings.hover) return this.cancelTooltip();
        const plot = chart.plotRect(chart.primaryPaneIndex());
        if (!plot || !chart.dataLayer.length || point.x < plot.left || point.x > plot.left + plot.width ||
            point.y < plot.top || point.y > plot.top + plot.height) return this.cancelTooltip();
        const index = chart.timeScale.xToIndex(point.x - plot.left);
        const at = chart.dataLayer.indexToTimeFloat(index)*1000;
        const inspectProfile = this.settings.profile && point.x >= plot.left + plot.width - profileWidth(this.settings,plot.width);
        const inspectionAt = inspectProfile && !this.settings.profileCrosshair ? Infinity : at;
        const price = chart.panes()[chart.primaryPaneIndex()]!.yToPrice(point.y - plot.top);
        const widthPerRow = this.primitive.displayPriceWidth;
        const low = Math.floor(price / widthPerRow) * widthPerRow;
        if (this.settings.profileCrosshair && this.primitive.profileTime!==at) {
            this.primitive.profileTime = at;
            this.primitive.update();
        }
        const target = inspectProfile ? 'profile' : Math.round(index);
        if (!this.dwell.request(`${target}:${low}:${widthPerRow}`, () => this.inspectPointer())) {
            this.tooltip.hidden = true;
            return;
        }
        const column = inspectionAt === Infinity
            ? freshProfile(this.primitive.profile ?? mapColumnAt(this.primitive.columns, Infinity))
            : this.tileView
                ? heatmapColumnAt(this.tileView, at, this.settings, this.primitive.quote, low, low + widthPerRow)
                : mapColumnAt(this.primitive.columns, inspectionAt);
        if (!column || !inspectProfile && mapColumnEnd(column,undefined,this.primitive.settings.resolution) < at) {
            this.tooltip.hidden = true;
            return;
        }
        const {venues, total} = tooltipExposure(column, this.settings, this.primitive.quote, low, low + widthPerRow);
        if (!venues.size || total < this.settings.minimum) {
            this.tooltip.hidden = true;
            return;
        }
        const tooltipKey = JSON.stringify([...venues].map(([venue, row]) => [venue, ...row.levels]));
        if (tooltipKey !== this.tooltipKey) {
            renderMapTooltip(this.tooltip, venues, this.settings.units === 'BTC' ? 'BTC' : this.primitive.quote);
            this.tooltipKey = tooltipKey;
        }
        this.tooltip.style.maxWidth=`${Math.max(0,plot.width-8)}px`;this.tooltip.style.maxHeight=`${Math.max(0,plot.height-8)}px`;this.tooltip.style.overflow='hidden';this.tooltip.hidden=false;
        const width=this.tooltip.offsetWidth,height=this.tooltip.offsetHeight;
        const right=plot.left+plot.width,bottom=plot.top+plot.height;
        const x=point.x+12+width<=right-4?point.x+12:point.x-width-12;
        const above=point.y-height-10,below=point.y+12;
        const y=above>=plot.top+4?above:below+height<=bottom-4?below:point.y-height/2;
        this.tooltip.style.left=`${Math.max(plot.left+4,Math.min(right-width-4,x))}px`;
        this.tooltip.style.top=`${Math.max(plot.top+4,Math.min(bottom-height-4,y))}px`;
    }
    private refreshTooltip() {
        if(this.tooltip.hidden)return;
        this.inspectPointer();
    }
    configure(value: unknown, series: Series) {
        const next=mapSettings(value),info=instrumentOf(series),unsupported=next.model==='estimated-oi'&&(series.venue!=='binance'||info.native!=='BTCUSDT'||info.settlement!=='USDT'||series.market==='spot');
        const previous=this.settings,previousSeries=this.series;
        // A new interval can select a different price grid. Never paint the
        // previous grid between the candle reset and the new viewport reply.
        if(next.model!==this.settings.model||series.interval!==this.series.interval||series.venue!==this.series.venue||info.native!==instrumentOf(this.series).native){
            clearTimeout(this.timer);
            this.timer=undefined;
            this.primitive.profileTime=null;
            this.subscription?.dispose();this.subscription=undefined;this.primitive.columns=[];this.primitive.profile=undefined;this.primitive.tileView=undefined;this.tileView=undefined;this.payload=undefined;
        }
        this.settings=next;this.tooltipKey='';this.cancelTooltip();this.series=series;
        if (unsupported || series.market === 'spot' || info.base !== 'BTC') {
            this.subscription?.dispose();
            this.subscription = undefined;
            this.primitive.columns = [];this.primitive.profile=undefined;this.primitive.tileView=undefined;this.tileView=undefined;
            this.payload = undefined;this.tileView=undefined;this.primitive.tileView=undefined;
            const message=next.model==='estimated-oi'?'Switch the chart to Binance BTCUSDT USD-M perpetual to use Estimated OI.':'Liquidation Map requires BTC perpetuals';
            this.report('unavailable',message);
            this.status.textContent = message; this.status.hidden = !this.shown;
            this.primitive.update();
            return;
        }
        this.settings = next.model==='estimated-oi'?{...next,venues:['binance'],observed:false,estimated:true}:next.model==='observed'?{...next,estimated:false,observed:true}:next;
        this.primitive.barDuration=duration[series.interval];
        if (!this.settings.profileCrosshair) this.primitive.profileTime = null;
        this.primitive.settings = { ...this.settings, priceWidth: this.tileView ? displayTileWidth(this.tileView.manifest.priceWidth,this.settings) : this.payload?.priceWidth ?? this.settings.priceWidth, resolution: this.tileView?.manifest.resolution ?? this.payload?.resolution ?? this.settings.resolution };
        this.primitive.quote = info.quote;
        const dataKeys = ['model','venues','longs','shorts','observed','estimated','leverage','includeUnknownLeverage','priceWidth','resolution','lookback'] as const;
        if (!this.subscription || JSON.stringify(previousSeries) !== JSON.stringify(series) || dataKeys.some(key => JSON.stringify(previous[key]) !== JSON.stringify(this.settings[key]))) this.viewport();
        this.primitive.update();
    }
    private report(state:string,message:string) {
        if(this.shown&&!this.dead)this.feed.reportChartStatus('liquidation-map:'+this.owner,`${this.series.venue} · ${instrumentOf(this.series).native}`,message,state,Date.now(),[],'Liquidation Map');
    }
    private placeStatus() {
        const plot=this.chart.plotRect(this.chart.primaryPaneIndex());if(!plot)return;
        this.status.style.left=`${plot.left+6}px`;this.status.style.top=`${plot.top+Math.max(0,plot.height-18)}px`;
        this.status.style.maxWidth=`${Math.max(0,plot.width-12)}px`;this.cancelTooltip();
    }
    private viewport(dataUpdate=false) {
        // Live candles do not end a hover. Recheck the same screen point
        // against the updated scales in the coalesced viewport pass.
        if(!dataUpdate)this.placeStatus();
        if(this.timer!==undefined)return;
        this.timer = setTimeout(() => {
            this.timer=undefined;
            if (this.dead || !this.shown)
                return;
            if(!this.tooltip.hidden)this.inspectPointer();
            const info = instrumentOf(this.series);
            if (info.base !== 'BTC' || this.series.market === 'spot') {
                this.report('unavailable','Liquidation Map requires BTC perpetuals');
        this.status.textContent = 'Liquidation Map requires BTC perpetuals'; this.status.hidden = !this.shown;
                return;
            }
            const range=this.chart.getVisibleLogicalRange(),now=Date.now();
            const from=range?this.chart.dataLayer.indexToTimeFloat(range.from)*1000:NaN;
            const to=range?this.chart.dataLayer.indexToTimeFloat(range.to)*1000:NaN;
            const end=Math.min(now+this.settings.resolution,to),start=Math.max(0,from);
            if(!this.chart.dataLayer.length||!Number.isFinite(start)||!Number.isFinite(end)||start>=end){
                this.subscription?.dispose();this.subscription=undefined;
                this.primitive.columns=[];this.primitive.profile=undefined;this.payload=undefined;this.primitive.update();
                this.report(this.chart.dataLayer.length?'empty':'loading',this.chart.dataLayer.length?'No data available for this view.':'Waiting for chart candles');
                this.status.textContent=this.chart.dataLayer.length?'No recorded Liquidation Map history in this viewport':'Waiting for chart candles before loading Liquidation Map…';
                this.status.hidden=!this.shown;
                return;
            }
            const plot=this.chart.plotRect(this.chart.primaryPaneIndex()),prices=this.chart.panes()[this.chart.primaryPaneIndex()]!.priceScale.priceRange();
            if(!plot)return;
            const viewport=(materializedHeatmapEnabled||this.settings.model==='estimated-oi')?{priceFrom:Math.max(0,prices.min),priceTo:prices.max,width:plot.width,height:plot.height}:undefined;
            if (!this.subscription){
                this.report('loading','Loading Liquidation Map history');
                this.status.textContent='Loading Liquidation Map history…'; this.status.hidden = !this.shown;
                this.subscription = this.feed.subscribeLiquidationMap(this.owner, start, end, this.settings, batch => { if (this.dead)
                    return;
                if(batch.currentProfile){this.feed.clearChartStatus('liquidation-map-current:'+this.owner);this.primitive.profile=batch.currentProfile.profile;this.sources=batch.currentProfile.sources;this.refreshTooltip();this.primitive.update();}
                if(batch.currentError&&this.shown){this.feed.reportChartStatus('liquidation-map-current:'+this.owner,`${this.series.venue} · ${instrumentOf(this.series).native}`,batch.currentError,'partial',Date.now(),[],'Liquidation Map');}
                if (batch.error) {
                    this.report('failed',batch.error);
                    this.status.hidden = !this.shown;
                    this.status.textContent = this.tileView?.previewTotal
                        ? 'Older history failed to load. Only the preview is available.' + (batch.error.endsWith('retrying history')?' Retrying…':'')
                        : activityMessage('failed',batch.error) + (this.primitive.columns.length||this.tileView?.tiles.length?' Keeping the loaded map.':'');
                    return;
                } if(batch.tileView){this.acceptTiles(batch.tileView);return;} if (!batch.payload)
                    return; const generationChanged = this.payload && (this.payload.generation??0)!==(batch.payload.generation??0); const gridChanged = this.payload && (this.payload.priceWidth !== batch.payload.priceWidth); this.payload = batch.payload;this.primitive.profile=batch.payload.profile; this.primitive.settings = { ...this.settings, priceWidth: batch.payload.priceWidth, resolution: batch.payload.resolution }; this.primitive.columns = mergeMapColumns(gridChanged || generationChanged ? [] : this.primitive.columns,batch.payload); this.sources = batch.payload.sources;this.refreshTooltip(); const empty=!this.primitive.columns.some(column=>column.cells.length)&&!batch.payload.profile?.cells.length; const sources=batch.payload.sources.filter(source=>this.settings.venues.includes(source.venue));const missingMarks=sources.length>0&&sources.every(source=>source.state==='mark-unavailable'||source.state==='paused');const loading=batch.payload.historyLoading===true,limited=batch.payload.historyLimited===true;const limitMessage=`Partial history · last ${Math.ceil((batch.payload.to-batch.payload.from)/60000)}m of this view (history capacity)`;const message=missingMarks?'Live prices unavailable. Liquidation Map cannot update.':loading?'Loading older Liquidation Map history':limited?limitMessage:empty?'No data available for this view.':'Connected';this.report(missingMarks?'unavailable':loading?'loading':limited?'partial':empty?'empty':'live',message);this.status.textContent=missingMarks?message:loading?'Loading remaining history…':limited?limitMessage:empty?'No Liquidation Map data available in this view':''; this.status.hidden = !(empty||missingMarks||loading||limited)||!this.shown; this.primitive.update(); },viewport,this.series.venue==='binance'&&info.native==='BTCUSDT'&&info.settlement==='USDT'?'binance:binance-usdm:linear-perpetual:BTCUSDT':undefined);
            } else
                this.subscription.update(start, end, this.settings,viewport,this.series.venue==='binance'&&info.native==='BTCUSDT'&&info.settlement==='USDT'?'binance:binance-usdm:linear-perpetual:BTCUSDT':undefined);
        // Coalesce initial setup in this turn. Keep the existing debounce
        // for subsequent viewport changes and the legacy history path.
        }, !this.subscription&&(materializedHeatmapEnabled||this.settings.model==='estimated-oi')?0:150);
    }
    private acceptTiles(next:HeatmapViewData){
      const old=this.tileView,same=old&&old.manifest.dataset===next.manifest.dataset&&old.manifest.resolution===next.manifest.resolution&&old.manifest.priceWidth===next.manifest.priceWidth;
      // Keep the old grid while a replacement grid is incomplete; never overlap
      // incompatible price cells or blank admitted history during navigation.
      if(old&&(!same||old.complete)&&!next.complete){this.status.textContent='Loading prepared heatmap…';this.status.hidden=!this.shown;return;}
      const key=(t:HeatmapViewData['tiles'][number])=>t.hash;
      // A preview is an exact snapshot. Retaining fragments from another
      // viewport or revision could count the same inventory twice.
      const tiles=new Map((same&&!old.previewTotal&&!next.previewTotal?old.tiles:[]).map(t=>[key(t),t]));for(const t of next.tiles)tiles.set(key(t),t);
      if(next.complete){const selected=new Set(next.tiles.map(key));for(const k of tiles.keys())if(!selected.has(k))tiles.delete(k);}
      this.tileView={...next,tiles:[...tiles.values()]};this.primitive.tileView=this.tileView;this.primitive.columns=[];
      const priceWidth=displayTileWidth(next.manifest.priceWidth,this.settings);
      this.primitive.settings={...this.settings,priceWidth,resolution:next.manifest.resolution};this.primitive.displayPriceWidth=priceWidth;this.refreshTooltip();
      const hasCells=this.tileView.tiles.some(t=>t.tile.values.length),recorded=next.manifest.coverage.some(c=>c.from<next.requested.to&&c.to>next.requested.from);
      const coverage=heatmapCoverage(next.manifest,next.requested.from,next.requested.to);
      const historyMessage=next.previewTotal?`Loading older history · ${next.tiles.length}/${next.previewTotal} tiles · preview`:!next.complete?'Loading prepared heatmap…':!recorded?'No recorded heatmap history in this range':!coverage.complete?'Partial recorded history · missing periods remain blank':!hasCells?'No located exposure recorded in this range':'';
      const grouping=next.complete&&priceWidth!==this.settings.priceWidth?`Overview uses ${next.manifest.priceWidth.toLocaleString()} ${this.primitive.quote} price bands`:'';const message=[historyMessage,grouping].filter(Boolean).join(' · ');
      this.status.textContent=message;this.status.hidden=!this.shown||!message;this.report(next.complete?(recorded?(coverage.complete?'live':'partial'):'empty'):'loading',message||'Recorded heatmap loaded');this.primitive.update();
    }
    setVisible(value: boolean) { if (this.shown === value)
        return; this.shown = value; this.primitive.visible = value; this.status.hidden = !value || !this.status.textContent; if (!value) {
        this.cancelTooltip();this.feed.clearChartStatus('liquidation-map:'+this.owner);this.feed.clearChartStatus('liquidation-map-current:'+this.owner);
    }
    else
        this.viewport(); this.primitive.update(); }
    openSettings() { this.onSettings?.(); }
    diagnostics() { return { ...this.primitive.metrics, tileRendering:this.tileView?this.primitive.tileDiagnostics():undefined, columns: this.primitive.columns.length, sources: this.payload?.sources, acquisition:this.tileView?.metrics??this.payload?.acquisition,prepared:this.tileView?{complete:this.tileView.complete,from:this.tileView.requested.from,to:this.tileView.requested.to,through:this.tileView.manifest.through,tiles:this.tileView.tiles.length,generation:this.tileView.manifest.generation}:undefined }; }
    dispose() { this.dead = true;this.hoverEvents.abort();this.dwell.dispose();this.feed.clearChartStatus('liquidation-map:'+this.owner);this.feed.clearChartStatus('liquidation-map-current:'+this.owner); clearTimeout(this.timer); this.subscription?.dispose(); for (const release of this.releases)
        release(); this.chart.removePrimitive(this.primitive);  this.status.remove(); this.tooltip.remove(); }
}
