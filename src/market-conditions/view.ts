import { InvalidationLevel } from 'openalgo-charts';
import { PaneLoading } from '../pane-loading';
import type { Chart, IPrimitive, PrimitiveHost, PrimitiveRenderContext, SeriesApi } from 'openalgo-charts';
import type { Series, Interval } from '../feed/protocol';
import { aggregationLabel } from '../aggregation/spec';
import { instrumentLabel, keyOf, seriesAggregation, seriesForInstrument } from '../feed/protocol';
import type { FeedClient } from '../feed/client';
import type { Scheduler, Drawable } from '../chart/scheduler';
import type { Notifications } from '../notifications';
import { ConditionsAlerts } from './alerts';
import { conditionsService, type ConditionsUpdate } from './service';
import { calculationKey, conditionsReferenceColor, conditionsSettings, warmupBars, type ConditionsSettings } from './settings';
import type { ConditionsPoint } from './engine';
const number=(v:number|null|undefined,digits=0)=>v===null||v===undefined?'—':v.toFixed(digits);
const regColor=(p:ConditionsPoint,s:ConditionsSettings)=>s[`${(p.regime??'NORMAL').toLowerCase()}Color` as 'normalColor'];
function explanation(p:ConditionsPoint){return `ATR ${number(p.atr,2)} quote · ATR ${number(p.atrPercent,3)}% · ATR rank ${number(p.atrRank,1)} · BBW ${number(p.bbw,3)}% · BBW rank ${number(p.bbwRank,1)} · ER ${number(p.er,3)} · CHOP ${number(p.chop,1)}${Object.entries(p.hv).map(([n,v])=>` · HV(${n}) ${v.toFixed(2)}% annualized`).join('')} · ${new Date(p.t).toISOString()} UTC candle open${p.warning?' · EXCESSIVE VOLATILITY':''}`;}
interface ConditionsFrame {id:string;label:string;interval:Interval;series:Series;showInDashboard:boolean}
class RegimeShading implements IPrimitive {
  enabled=true;readonly id=`conditions-shading-${crypto.randomUUID()}`;points:readonly ConditionsPoint[]=[];settings=conditionsSettings({});private host?:PrimitiveHost;
  zOrder(){return 'bottom' as const;}attached(host:PrimitiveHost){this.host=host;}detached(){this.host=undefined;}
  draw(ctx:CanvasRenderingContext2D,rc:PrimitiveRenderContext){
    if(!this.enabled||!this.settings.shading||this.settings.mode!=='detailed')return;
    ctx.save();ctx.globalAlpha=.055;
    for(const p of this.points){if(!p.regime)continue;const i=rc.dataLayer.timeToIndex(p.axis);if(i===undefined)continue;const x=rc.timeScale.indexToX(i)*rc.dpr,w=rc.timeScale.barSpacing*rc.dpr;if(x+w<0||x-w>rc.plotWidth*rc.dpr)continue;ctx.fillStyle=regColor(p,this.settings);ctx.fillRect(x-w/2,0,w,rc.plotHeight*rc.dpr);}
    ctx.restore();
  }
}
/** Native pane, native line series and the existing dirty-visible scheduler; no private render loop. */
export class ConditionsView implements Drawable {
  onSettings?: () => void;
  visible=true; private timeframeVisible=true; private previousCollapsed=false;
  private anchor:SeriesApi;private pane:HTMLElement;private surface=document.createElement('div');private summary=document.createElement('div');private table=document.createElement('table');private detail=document.createElement('p');
  private select=document.createElement('select');private component=document.createElement('select');
  private series=new Map<string,SeriesApi>();private references:ReturnType<Chart['addPriceLine']>[]=[];private shading=new RegimeShading();
  private releases:(()=>void)[]=[];private subscriptions:(()=>void)[]=[];private snapshots=new Map<string,ConditionsUpdate>();private alerts=new Map<string,ConditionsAlerts>();
  private settings=conditionsSettings({});private source:Series;private frames:ConditionsFrame[]=[];private mainFrameId='';private subscriptionKey='';private selected='';private dirty=new Map<string,ConditionsUpdate>();private disposed=false;
  constructor(private chart:Chart,private feed:FeedClient,private scheduler:Scheduler,private notifications:Notifications,source:Series,private change:(settings:ConditionsSettings)=>void){
    this.source=source;this.selected=keyOf(source);
    const index=chart.panes().length;this.anchor=chart.addSeries('line',{paneIndex:index,priceScaleId:'right',style:{visible:false}});this.anchor.setData([]);
    this.pane=chart.panes()[index].element;this.pane.dataset.marketConditions='true';chart.setPaneWeight(index,.18);chart.addPrimitive(this.shading,index);
    this.surface.className='market-conditions-surface';
    // Keep native controls out of the chart's pan/drawing pointer capture, as the existing pane headers do.
    for(const name of ['pointerdown','mousedown','wheel','dblclick','keydown'])this.surface.addEventListener(name,event=>event.stopPropagation());this.summary.className='market-conditions-summary';this.table.className='market-conditions-table';this.detail.className='market-conditions-detail';
    const toolbar=document.createElement('div');toolbar.className='market-conditions-toolbar';
    for(const [value,label] of [['compact','Compact'],['detailed','Detailed'],['dashboard','Multi-Timeframe Dashboard']])this.select.add(new Option(label,value));this.select.setAttribute('aria-label','Market Conditions display mode');
    for(const [value,label] of [['both','Both components'],['volatility','Volatility Regime'],['tradeability','Market Tradeability']])this.component.add(new Option(label,value));this.component.setAttribute('aria-label','Market Conditions component');
    this.select.onchange=()=>this.change({...this.settings,mode:this.select.value as ConditionsSettings['mode']});this.component.onchange=()=>this.change({...this.settings,component:this.component.value as ConditionsSettings['component']});
    const settings=document.createElement('button');settings.textContent='SET';settings.setAttribute('aria-label','Market Conditions settings');settings.onclick=()=>this.openSettings();toolbar.append(this.select,this.component,settings);
    this.summary.setAttribute('role','status');this.surface.append(toolbar,this.summary,this.table,this.detail);this.pane.append(this.surface);

    this.subscriptions.push(chart.on('resize',()=>this.invalidate()),chart.on('paneResized',()=>this.invalidate()));
  }
  paneIndex(){return this.chart.panes().findIndex(p=>p.element===this.pane);}
  openSettings() { this.onSettings?.(); }
  configure(raw:unknown,source:Series){
    const previous=this.settings;const previousSource=this.source;this.settings=conditionsSettings(raw);this.source=source;this.select.value=this.settings.mode;this.component.value=this.settings.component;
    this.surface.dataset.mode=this.settings.mode;this.surface.dataset.density=this.settings.density;
    this.shading.settings=this.settings;
    if(previous.mode!==this.settings.mode)this.chart.setPaneWeight(this.paneIndex(),this.settings.mode==='dashboard'?.85:this.settings.mode==='detailed'?.55:.18);
    const selectedBase=this.settings.source==='chart'?source:seriesForInstrument(this.settings.source,source.interval)??source;
    const primary:Series={...selectedBase,interval:source.interval,...(source.aggregation?{aggregation:source.aggregation}:{aggregation:undefined})};
    const primaryId=keyOf(primary),primaryLabel=aggregationLabel(seriesAggregation(primary));
    const mainIsCustom=source.aggregation!==undefined&&primaryLabel!==source.interval;
    const frames:ConditionsFrame[]=[{id:primaryId,label:primaryLabel,interval:primary.interval,series:primary,showInDashboard:mainIsCustom}];
    if(this.settings.mode==='dashboard')for(const interval of this.settings.timeframes){
      const nativeBase=this.settings.source==='chart'?source:seriesForInstrument(this.settings.source,source.interval)??source;
      const series:Series={...nativeBase,interval,aggregation:undefined};const id=keyOf(series),existing=frames.find(frame=>frame.id===id);
      if(existing)existing.showInDashboard=true;else frames.push({id,label:interval,interval,series,showInDashboard:true});
    }
    const subscriptionKey=JSON.stringify([frames.map(frame=>frame.id),calculationKey(this.settings),this.settings.alertEvents,this.settings.alertAbove,this.settings.alertBelow,this.settings.combinedThreshold,this.settings.alertConfirmation,this.settings.alertHysteresis,this.settings.alertSound]);
    if(subscriptionKey!==this.subscriptionKey){
      this.subscriptionKey=subscriptionKey;const previousReleases=this.releases;this.releases=[];this.snapshots.clear();this.alerts.clear();this.dirty.clear();this.selected=primaryId;this.shading.points=[];for(const series of this.series.values())series.setData([]);
      this.frames=frames;this.mainFrameId=primaryId;
      for(const frame of frames){const detector=new ConditionsAlerts(this.settings);this.alerts.set(frame.id,detector);
        this.releases.push(conditionsService(this.feed).subscribe(frame.series,this.settings,update=>{
          if(this.disposed)return;this.snapshots.set(frame.id,update);
          if(update.initial||update.corrected)detector.seed(update.points.at(-1));
          else for(const p of update.changed)for(const event of detector.next(p)){
            const timeMs=p.endMs;const text=`${instrumentLabel(frame.series)} · ${frame.label} · ${event} · tradeability ${number(p.score)} · ${p.regime} · ${new Date(timeMs).toISOString()}`;
            this.notifications.deliver({owner:'market-conditions',ruleId:`market-conditions:${keyOf(frame.series)}:${event}:${this.settings.alertAbove}:${this.settings.alertBelow}:${this.settings.combinedThreshold}`,eventId:`${p.identity}:${event}`,timeMs,fresh:true,title:'Market Conditions',text,sound:this.settings.alertSound?'chime':'silent',volume:.5,toast:true});
          }
          if (update.initial || update.reset || update.changed.length) {
            const pending = this.dirty.get(frame.id);
            this.dirty.set(frame.id, pending ? { ...update, reset: pending.reset || update.reset, initial: pending.initial || update.initial,
              changed: update.reset ? update.changed : [...pending.changed, ...update.changed] } : update);
          }
          this.invalidate();
        }));
      }
      for(const release of previousReleases)release();
    }else{this.frames=frames;this.mainFrameId=primaryId;}
    if(JSON.stringify(previous)!==JSON.stringify(this.settings)||keyOf(previousSource)!==keyOf(source)||!this.series.size)this.syncPlots();
    if(calculationKey(previous)!==calculationKey(this.settings))for(const [id,update]of this.snapshots)this.dirty.set(id,{...update,reset:true});
    this.invalidate();
  }
  private invalidate(){if(!this.disposed)this.scheduler.invalidate(this);}
  setTimeframeVisible(value:boolean){
    if(value===this.timeframeVisible)return;
    if(!value)this.previousCollapsed=this.chart.paneCollapsed(this.paneIndex());
    this.timeframeVisible=value;this.surface.hidden=!value;this.shading.enabled=value;
    this.chart.setPaneCollapsed(this.paneIndex(),value?this.previousCollapsed:true);
    this.syncPlots();this.chart.invalidate(mask=>{for(let index=0;index<this.chart.panes().length;index++)mask.invalidatePane(index,{level:InvalidationLevel.Full,autoScale:false});});
  }
  setVisible(value:boolean){this.visible=value;if(value)this.invalidate();}
  private syncPlots(){
    const s=this.settings,detailed=s.mode==='detailed'&&this.timeframeVisible,trade=s.component!=='volatility',vol=s.component!=='tradeability';
    const fields:Record<string,[boolean,string]>={score:[detailed&&trade,s.scoreColor],atrRank:[detailed&&vol&&(s.plotAtr||s.component==='volatility'),s.atrColor],bbwRank:[detailed&&vol&&s.plotBbw,s.bbwColor],er:[detailed&&trade&&s.plotEr,s.erColor],chop:[detailed&&trade&&s.plotChop,s.chopColor]};
    for(const period of s.hvPeriods)fields[`hv:${period}`]=[detailed&&vol&&s.hvEnabled&&s.plotHv,s.hvColor];
    for(const [key,series]of this.series)if(!(key in fields)){series.remove();this.series.delete(key);}
    for(const [key,[shown,color]]of Object.entries(fields)){
      const prefix=key==='atrRank'?'atr':key==='bbwRank'?'bbw':key.startsWith('hv:')?'hv':key as 'score'|'er'|'chop';
      const lineWidth=s[`${prefix}LineWidth`],lineStyle=s[`${prefix}LineStyle`];
      let series=this.series.get(key);if(shown&&!series){series=this.chart.addSeries('line',{paneIndex:this.paneIndex(),priceScaleId:key.startsWith('hv:')?'left':'right',style:{color,lineWidth,lineStyle}});series.setData([]);this.series.set(key,series);const update=this.snapshots.get(this.mainFrameId);if(update)this.dirty.set(this.mainFrameId,{...update,reset:true});}
      series?.applyOptions({visible:shown&&this.timeframeVisible,color,lineWidth,lineStyle});if(series&&key.startsWith('hv:')){series.priceScale().setAutoScale(true);series.priceScale().setPriceFormatter(v=>`${v.toFixed(1)}% HV`);}
    }
    this.anchor.priceScale().setAutoScale(false);this.anchor.priceScale().setPriceRange({min:0,max:100});this.anchor.priceScale().setPriceFormatter(v=>v.toFixed(0));
    for(const ref of this.references)this.chart.removePrimitive(ref);this.references=[];
    if(detailed)for(const level of s.referenceLines)this.references.push(this.chart.addPriceLine({id:`conditions-ref-${level}`,price:level,color:conditionsReferenceColor(s),lineWidth:s.referenceLineWidth,lineStyle:s.referenceLineStyle,label:String(level)},this.paneIndex()));
  }
  private loading = new PaneLoading();
  draw(){
    if(this.disposed||!this.visible)return;
    const s=this.settings,update=this.snapshots.get(this.mainFrameId),last=update?.points.at(-1),prior=update?.points.at(-2);
    if (!this.loading.element.parentElement) this.surface.append(this.loading.element);
    const failed = update?.status?.state === 'failed' || update?.status?.state === 'stale';
    this.loading.update(!last ? { kind: failed ? 'error' : 'loading', title: failed ? 'Market Conditions unavailable' : 'Loading Market Conditions…', detail: update?.status?.message ?? 'Preparing candle history' } : !last.ready ? { kind: 'empty', title: 'Collecting warm-up candles', detail: `${last.count}/${warmupBars(s)} candles` } : null);
    Object.assign(this.loading.element.style, { inset: '36px 0 0' });
    this.surface.dataset.mode=s.mode;
    this.summary.replaceChildren();
    const bound=s.source==='chart'?this.source:seriesForInstrument(s.source,this.source.interval)??this.source;
    const mainLabel=this.frames.find(frame=>frame.id===this.mainFrameId)?.label??this.source.interval;
    this.surface.setAttribute('aria-label',`Market Conditions · ${instrumentLabel(bound)} · ${mainLabel}`);
    const text=(value:string,color?:string)=>{const span=document.createElement('span');span.textContent=value;if(color)span.style.color=color;this.summary.append(span);};
    if(s.component!=='tradeability')text(`VOL: ${last?.regime??'WARMING'}`,last?regColor(last,s):undefined);
    if(s.component!=='volatility'){const delta=last?.score!==null&&last?.score!==undefined&&prior?.score!==null&&prior?.score!==undefined?last.score-prior.score:0;text(`TRADEABILITY: ${number(last?.score)} ${delta>0?'↑':delta<0?'↓':'→'}`);text(last?.band??'WARMING',last?.band?s[`${last.band.toLowerCase()}Color` as 'deadColor']:undefined);}
    if(!last?.ready)text(` · ${last?.count??0}/${warmupBars(s)} candles`);
    if(last?.warning)text('EXCESSIVE VOLATILITY',s.extremeColor);
    if(update?.status&&update.status.state!=='live')text(` · ${update.status.message}`);
    if(last)this.summary.title=`${instrumentLabel(bound)} · ${mainLabel} · ${explanation(last)}`;
    this.table.hidden=s.mode!=='dashboard';this.detail.hidden=s.mode!=='dashboard';
    if(s.mode==='dashboard')this.renderTable();
    const pending=this.dirty.get(this.mainFrameId);
    if(pending){
      const points=pending.reset||pending.initial?pending.points:pending.changed;
      for(const [key,series]of this.series){const data=points.map(p=>{const value=key.startsWith('hv:')?p.hv[key.slice(3)]??null:key==='er'?p.er===null?null:100*p.er:key==='chop'?p.chop===null?null:100-p.chop:p[key as 'score'|'atrRank'|'bbwRank'];return value===null||!Number.isFinite(value)?{time:p.axis}:{time:p.axis,value};});
        if(pending.reset||pending.initial)series.setData(data);else for(const point of data)series.update(point);
      }
      this.shading.points=pending.points;
    }
    this.dirty.clear();
  }
  private renderTable(){
    const s=this.settings,vol=s.component!=='tradeability',trade=s.component!=='volatility';
    this.table.replaceChildren();const head=this.table.createTHead().insertRow();for(const title of ['TF',...(vol?['VOL','ATR %ile']:[]),...(trade?['ER','CHOP','SCORE','CLASS']:[])]){const th=document.createElement('th');th.textContent=title;head.append(th);}
    const body=this.table.createTBody();
    for(const frame of this.frames.filter(value=>value.showInDashboard)){const update=this.snapshots.get(frame.id),p=update?.points.at(-1),row=body.insertRow();row.dataset.timeframe=frame.label;row.dataset.frameKey=frame.id;row.dataset.selected=String(frame.id===this.selected);
      const button=document.createElement('button');button.textContent=frame.label;button.setAttribute('aria-label',`Inspect ${frame.label} Market Conditions`);button.onclick=()=>{this.selected=frame.id;this.invalidate();};const cell=row.insertCell();cell.append(button);if(update?.status&&update.status.state!=='live'){const state=document.createElement('small');state.textContent=` ${update.status.state.toUpperCase()}`;state.title=update.status.message;cell.append(state);}
      for(const value of [...(vol?[p?.regime??'WARMING',number(p?.atrRank)]:[]),...(trade?[number(p?.er,2),number(p?.chop),number(p?.score),p?.band??'WARMING']:[])])row.insertCell().textContent=value;
      row.title=p?explanation(p)+(update?.status?.state!=='live'?` · ${update?.status?.message??'Loading'}`:''):(update?.status?.message??'Loading native candle history');
      if(p?.regime&&vol)row.cells[1].style.color=regColor(p,s);
    }
    const selectedFrame=this.frames.find(frame=>frame.id===this.selected),selected=this.snapshots.get(this.selected),point=selected?.points.at(-1);this.detail.textContent=`${selectedFrame?.label??this.selected} · ${point?explanation(point):(selected?.status?.message??'Loading candles…')}`;
  }
  diagnostics(){return {pane:this.paneIndex(),mode:this.settings.mode,timeframes:this.frames.map(frame=>({id:frame.id,label:frame.label,interval:frame.interval,aggregation:seriesAggregation(frame.series),latest:this.snapshots.get(frame.id)?.points.at(-1),status:this.snapshots.get(frame.id)?.status})),calculations:conditionsService(this.feed).diagnostics()};}
  dispose(){this.disposed=true;this.scheduler.remove(this);for(const release of this.releases)release();for(const release of this.subscriptions)release();this.surface.remove();const index=this.paneIndex();if(index>=0)this.chart.removePane(index);}
}
