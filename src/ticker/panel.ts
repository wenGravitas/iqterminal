import {ChartMarketPicker} from '../chart-market-picker';
import {venueIconPath} from '../chart/venue-label';
import { workspacePanelVisible, onWorkspaceVisibilityChange } from '../workspaces/visibility';
import { positionMarketCard, renderTickerCard } from '../market-hover-card';
import { CURRENCY_EVENT, effectiveCurrency } from '../currency-display';
import type { IContentRenderer, IDockviewPanelProps } from 'dockview-core';
import type { FeedClient } from '../feed/client';
import type { Scheduler } from '../chart/scheduler';
import type { Notifications } from '../notifications';
import type { NormalizedExecution } from '../feed/footprint';
import { histogramScale, histogramWidth } from './histogram';
import { MarketPicker } from '../market-picker';
import { marketName } from '../markets';
import {isLegacyTier, TICKER_COLUMNS,tickerColumns,tickerUnits,tickerMarketLabel,tickerSourceIdentity,nativeTickerEligible,defaultTiers, displayed, parseDisplayMinimum, tickerConfig, tradeSize, TickerTape, type TickerConfig } from './model';
import { audioEngine, soundRules } from '../audio/sound-lab';
import { TickerSettings } from './settings';
import { showTradeColumns, updateTradeRow, tradeRow, tradeText, compactSize } from './presentation';
import { indicatorIcon } from '../indicators/icons';
import { getDisplayTimezone, getTimezonePreference, TIMEZONE_EVENT, type TimezonePreference } from '../timezone';
export class TradeTickerPanel implements IContentRenderer {
  readonly element=document.createElement('section'); visible=false; private dead=false; private params!:IDockviewPanelProps;
  private selection!:TickerConfig; private minimum=document.createElement('input');private unit=document.createElement('select');private presets=document.createElement('datalist');private table=document.createElement('table'); private tape=new TickerTape(); private release?:()=>void;private generation=0;
  private hoverCard = document.createElement('div'); private pointerRow: HTMLTableRowElement | null = null; private hoverScale?: { maximum: number; seconds: number; start: number };
  private tbody=document.createElement('tbody');private toolbar=document.createElement('header');private markets=document.createElement('button');private pause=document.createElement('button');private audio=document.createElement('button');private status=document.createElement('footer');private viewport=document.createElement('div');private timeHeader?:HTMLTableCellElement;private displayZone=getDisplayTimezone();
  private retryTimer?:ReturnType<typeof setTimeout>;private retryUntil=0;private picker:MarketPicker;private nativePicker:ChartMarketPicker;private nativeButton=document.createElement('button');private retry=document.createElement('button');private settings:TickerSettings;private listeners:{dispose():void}[]=[];private abort=new AbortController();private timer?:ReturnType<typeof setInterval>;private dirty=false;private pulsed=new Set<string>();private rowPool:HTMLTableRowElement[]=[];private rowRecords=new WeakMap<HTMLTableRowElement,import('./model').ClassifiedTrade>();private pointerHover:NormalizedExecution|null=null;private focusHover:NormalizedExecution|null=null;private activeHoverId:string|null=null;private drawCount=0;private histogramClock=0;private statusText='Collecting reported prints…';
  constructor(private feed:FeedClient,private scheduler:Scheduler,private notifications:Notifications,private save:()=>void,private register:(id:string,panel:TradeTickerPanel|null)=>void,private onHover:(sourceId:string,execution:NormalizedExecution|null)=>void,private onAddExecutionRay:(execution:NormalizedExecution)=>number){
    this.element.className='trade-ticker';this.toolbar.className='ticker-toolbar';this.markets.setAttribute('aria-label','Ticker markets');this.pause.className='ticker-icon-button';this.pause.append(indicatorIcon('pause'));this.pause.setAttribute('aria-label','Pause');this.pause.title='Pause';this.pause.setAttribute('aria-pressed','false');const settings=document.createElement('button');settings.className='ticker-icon-button';settings.append(indicatorIcon('settings'));settings.setAttribute('aria-label','Trade Ticker settings');settings.title='Trade Ticker settings';const audio=this.audio;audio.className='ticker-icon-button ticker-audio';this.syncAudio();const clear=document.createElement('button');clear.type='button';clear.className='ticker-icon-button';clear.append(indicatorIcon('clear'));clear.setAttribute('aria-label','Clear trades');clear.title='Clear trades';
    const filter=document.createElement('div');filter.className='ticker-quick-filter';const label=document.createElement('span');label.textContent='≥';label.setAttribute('aria-hidden','true');this.minimum.type='text';this.minimum.inputMode='decimal';this.minimum.maxLength=24;this.minimum.setAttribute('aria-label','Minimum trade size');this.minimum.title='Minimum trade size for rows and live alerts · numbers or K/M';this.presets.id=`ticker-size-${crypto.randomUUID()}`;this.minimum.setAttribute('list',this.presets.id);this.unit.setAttribute('aria-label','Trade size filter unit');for(const value of ['USDT','BTC'])this.unit.add(new Option(value,value));filter.append(label,this.minimum,this.unit,this.presets);
    this.nativeButton.type='button';this.nativeButton.className='ticker-icon-button';this.retry.type='button';this.retry.textContent='Retry';this.retry.hidden=true;this.retry.addEventListener('click',()=>{if(Date.now()<this.retryUntil)return;this.retryUntil=Date.now()+1000;this.retry.disabled=true;this.retry.textContent='Retrying…';clearTimeout(this.retryTimer);this.retryTimer=setTimeout(()=>{this.retry.disabled=false;this.retry.textContent='Retry';},1000);this.feed.retryTicker(this.params.api.id);},{signal:this.abort.signal});this.toolbar.append(this.markets,this.nativeButton,filter,this.retry,this.pause,settings,audio,clear);this.viewport.className='ticker-viewport';const table=this.table;table.className='ticker-table';const thead=document.createElement('thead'),tr=document.createElement('tr');for(const col of [{id:'time',title:'Time',label:'Execution timestamp in display timezone',width:105},...TICKER_COLUMNS]){const th=document.createElement('th');th.scope='col';th.dataset.column=col.id;th.textContent=col.title;th.title=col.label;th.style.width=`${col.width}px`;if(col.id==='time')this.timeHeader=th;tr.append(th);}thead.append(tr);table.append(thead,this.tbody);this.viewport.append(table);this.syncTimeHeader();
    this.status.className='ticker-status';this.status.setAttribute('role','status');this.element.append(this.toolbar,this.viewport,this.status);this.hoverCard.className='ticker-tooltip market-hover-card';this.hoverCard.hidden=true;this.hoverCard.setAttribute('role','tooltip');this.element.append(this.hoverCard);this.picker=new MarketPicker(this.element);this.nativePicker=new ChartMarketPicker(this.element,this.feed,{title:'Ticker market',eligible:nativeTickerEligible});this.settings=new TickerSettings(this.element,this.notifications,()=>this.params.api.id,c=>this.apply(c));
    const opt={signal:this.abort.signal};
    window.addEventListener(TIMEZONE_EVENT,event=>{const detail=(event as CustomEvent<{zone?:string;preference?:TimezonePreference}>).detail;this.setTimezone(detail?.zone??getDisplayTimezone(),detail?.preference??getTimezonePreference());},opt);
    this.minimum.addEventListener('change',()=>{const value=parseDisplayMinimum(this.minimum.value);this.minimum.setCustomValidity(value===null?'Enter a size from 0 to 1 trillion, optionally using K or M.':'');if(value===null){this.minimum.reportValidity();return;}this.apply({...this.selection,displayMinimum:value});},opt);
    this.unit.addEventListener('change',()=>this.apply({...this.selection,displayUnit:this.unit.value as TickerConfig['displayUnit']}),opt);this.markets.addEventListener('click',()=>this.selection.instrument?this.openNative():this.openLegacy(),opt);this.nativeButton.addEventListener('click',()=>this.selection.instrument?this.openLegacy():this.openNative(),opt);
    settings.addEventListener('click',()=>this.settings.open(this.selection),opt);audio.addEventListener('click',()=>{if(this.notifications.audioEnabled()&&!this.selection.muted)this.notifications.disable();else{if(this.selection.muted)this.apply({...this.selection,muted:false});void this.notifications.enable();}},opt);
    window.addEventListener(CURRENCY_EVENT, () => this.scheduler.invalidate(this), { signal: this.abort.signal });
    this.notifications.subscribeAudio(()=>this.syncAudio(),this.abort.signal);
    clear.addEventListener('click',()=>this.clearTrades(),opt);this.pause.addEventListener('click',()=>this.setPause(!this.tape.paused),opt);
    this.viewport.addEventListener('pointermove',event=>{const row=this.rowFromEvent(event);this.pointerRow=row;this.pointerHover=row?this.rowRecords.get(row)?.execution??null:null;this.syncHover();},opt);
    this.viewport.addEventListener('pointerleave',()=>{this.pointerHover=null;this.pointerRow=null;this.syncHover();},opt);
    this.tbody.addEventListener('focusin',event=>{const row=this.rowFromEvent(event);if(!row)return;this.focusHover=this.rowRecords.get(row)?.execution??null;for(const item of this.tbody.querySelectorAll<HTMLTableRowElement>('.ticker-row'))item.tabIndex=item===row?0:-1;this.syncHover();},opt);
    this.tbody.addEventListener('focusout',event=>{const row=this.rowFromEvent(event);if(!row)return;const next=event.relatedTarget instanceof Element?event.relatedTarget.closest<HTMLTableRowElement>('.ticker-row'):null;this.focusHover=next&&this.tbody.contains(next)?this.rowRecords.get(next)?.execution??null:null;row.tabIndex=-1;if(next)next.tabIndex=0;this.syncHover();},opt);
    this.tbody.addEventListener('dblclick',event=>{const row=this.rowFromEvent(event),execution=row?this.rowRecords.get(row)?.execution:null;if(!execution)return;event.preventDefault();event.stopPropagation();this.onAddExecutionRay(execution);},opt);
    this.tbody.addEventListener('keydown',event=>{const row=this.rowFromEvent(event);if(!row)return;if(event.key==='Enter'){const execution=this.rowRecords.get(row)?.execution;if(execution){event.preventDefault();this.onAddExecutionRay(execution);}return;}if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return;const rows=[...this.tbody.querySelectorAll<HTMLTableRowElement>('.ticker-row')],index=rows.indexOf(row),next=rows[index+(event.key==='ArrowDown'?1:-1)];if(!next)return;event.preventDefault();next.tabIndex=0;next.focus();},opt);
    this.viewport.addEventListener('scroll',()=>{this.pointerHover=null;this.pointerRow=null;this.syncHover();this.hoverCard.hidden=true;if(this.viewport.scrollTop>4&&!this.tape.paused)this.setPause(true);else this.scheduler.invalidate(this);},opt);
  }
  init(params:IDockviewPanelProps){this.params=params;this.selection=tickerConfig(params.params);this.tape.configure(this.selection);params.api.updateParameters(this.selection);params.api.setTitle(`Trade Ticker · ${this.selection.instrument?.name??'BTC'}`);this.register(params.api.id,this);this.syncControls();this.listeners.push(onWorkspaceVisibilityChange(params.api, ()=>{this.visible=workspacePanelVisible(params.api);if(this.visible)this.scheduler.invalidate(this);else this.hoverCard.hidden=true;}),params.api.onDidDimensionsChange(()=>this.scheduler.invalidate(this)));this.visible=workspacePanelVisible(params.api);this.subscribe();this.timer=setInterval(()=>{if(this.dirty||(this.visible&&this.selection.histogram&&!this.tape.paused&&this.tape.rows.length&&Date.now()-this.histogramClock>=1000)){this.dirty=false;this.scheduler.invalidate(this);}},200);}
  private apply(value:TickerConfig){const next=tickerConfig(value),sourceChanged=tickerSourceIdentity(next)!==tickerSourceIdentity(this.selection),subscriptions=sourceChanged||JSON.stringify([next.markets,next.scope,next.tiers])!==JSON.stringify([this.selection.markets,this.selection.scope,this.selection.tiers]);if(sourceChanged){this.clearTrades();this.setPause(false);clearTimeout(this.retryTimer);this.retryUntil=0;this.retry.hidden=true;}this.selection=next;this.params.api.setTitle(`Trade Ticker · ${next.instrument?.name??'BTC'}`);this.tape.configure(next);this.syncControls();this.params.api.updateParameters(next);this.save();if(subscriptions){this.feed.updateTicker(this.params.api.id,next);this.syncMarket();}this.dirty=true;this.scheduler.invalidate(this);}
  private openLegacy(){this.picker.open(this.selection.instrument?[]:this.selection.markets,{multiple:true,capability:'executions',apply:ids=>this.apply(this.selection.instrument?{...this.selection,instrument:undefined,markets:ids,scope:ids,tiers:defaultTiers(),displayUnit:'USDT',displayMinimum:0,muted:true}:{...this.selection,markets:ids})});}
  private openNative(){this.nativePicker.open(this.selection.instrument?{venue:'lighter',market:this.selection.instrument.product,instrument:this.selection.instrument,interval:'1m'}:{venue:'binance',market:'perpetual',interval:'1m'},instrument=>this.apply({...this.selection,instrument,markets:[instrument.id as import('../feed/protocol').ConnectionKey],scope:[instrument.id as import('../feed/protocol').ConnectionKey],tiers:defaultTiers(instrument.quote).map(tier=>({...tier,sound:'silent',toast:false})),displayUnit:instrument.quote,displayMinimum:0,muted:true}));}
  private syncMarket(){const m=this.selection.instrument;this.markets.textContent=this.selection.markets.map(market=>tickerMarketLabel(this.selection,market)).join(' + ')||'Select markets';this.nativeButton.setAttribute('aria-label',m?'Select BTC ticker sources':'Select Lighter ticker market');this.nativeButton.title=m?'Return to BTC execution sources; units and alerts reset':'Select one native Lighter market; units and alerts reset';const image=document.createElement('img');image.className='ticker-venue-icon';image.alt='';image.src=venueIconPath(m?'binance':'lighter');this.nativeButton.replaceChildren(image);}
  setTimezone(zone:string,preference:TimezonePreference=getTimezonePreference()){if(zone===this.displayZone&&this.timeHeader?.textContent===(preference==='UTC'?'Time · UTC':'Time · Local'))return;this.displayZone=zone;this.syncTimeHeader(preference);for(const row of this.rowPool){const record=this.rowRecords.get(row);if(record)updateTradeRow(row,record,false,zone);}this.updateHoverCard();}
  private syncTimeHeader(preference:TimezonePreference=getTimezonePreference()){if(!this.timeHeader)return;this.timeHeader.textContent=preference==='UTC'?'Time · UTC':'Time · Local';this.timeHeader.title=preference==='UTC'?'Execution timestamp in UTC':'Execution timestamp in detected local time · '+this.displayZone;}
  private syncAudio(){
    const enabled=this.notifications.audioEnabled()&&!this.selection?.muted;
    this.audio.replaceChildren(indicatorIcon(enabled?'audio':'audio-off'));
    this.audio.setAttribute('aria-label',enabled?'Audio enabled':'Enable audio');
    this.audio.title=enabled?'Audio enabled · Disable audio':'Audio disabled · Enable audio';
    this.audio.setAttribute('aria-pressed',String(enabled));
    this.audio.dataset.audio=enabled?'enabled':'disabled';
  }
  private syncControls(){
    this.syncAudio();
    this.table.style.setProperty('--ticker-bar-opacity',String(this.selection.histogramOpacity));
    const units=tickerUnits(this.selection.instrument);this.unit.replaceChildren(new Option(units.quote,units.quote),new Option(units.base,units.base));this.minimum.value=String(this.selection.displayMinimum);this.minimum.setCustomValidity('');this.unit.value=this.selection.displayUnit;this.syncMarket();for(const column of tickerColumns(this.selection)){const th=this.table.querySelector<HTMLElement>(`th[data-column=${column.id}]`);if(th){th.textContent=column.title;th.title=column.label;}}
    this.presets.replaceChildren(...(this.selection.displayUnit===units.base?['0','.01','.1','1','5','10','25','100']:['0','10K','50K','100K','250K','500K','1M','5M']).map(value=>new Option(value,value)));
    for(const th of this.table.querySelectorAll<HTMLElement>('th'))th.hidden=th.dataset.column!=='time'&&!this.selection.columns.includes(th.dataset.column as TickerConfig['columns'][number]);
    this.table.style.minWidth=`${105+TICKER_COLUMNS.filter(col=>this.selection.columns.includes(col.id)).reduce((sum,col)=>sum+col.width,0)}px`;
    const empty=this.tbody.querySelector<HTMLTableCellElement>('.ticker-empty');if(empty)empty.colSpan=1+this.selection.columns.length;
  }
  private subscribe(){this.release?.();const generation=++this.generation;this.syncMarket();this.release=this.feed.subscribeTicker(this.params.api.id,this.selection,e=>{if(this.dead||generation!==this.generation)return;this.retry.hidden=!['failed','stale','reconnecting'].includes(e.status.state);this.retry.disabled=e.status.state==='loading'||Date.now()<this.retryUntil;this.retry.textContent=Date.now()<this.retryUntil?'Retrying…':'Retry';this.tape.ingest(e.records);for(const r of e.records){if(!r.tier||!r.notify||!displayed(r.execution,this.selection))continue;if(r.tier.sound==='jacktar'){if(!this.selection.muted){const tierIndex=this.selection.tiers.findIndex(t=>t.id===r.tier!.id),minimum=r.tier.minimum,size=tradeSize(r.execution,r.tier.unit);soundRules.triggerTrade(audioEngine,{side:r.execution.side,tierIndex,tierCount:this.selection.tiers.length,eventId:r.execution.executionId,volumeFrac:Number.isFinite(size)&&minimum>0?Math.min(1,Math.log10(Math.max(1,size/minimum))/2):.5});}if(r.tier.toast)this.notifications.deliver({eventId:r.execution.executionId,ruleId:`${this.params.api.id}:${r.tier.id}`,owner:this.params.api.id,timeMs:r.execution.timeMs,fresh:r.notify,muted:this.selection.muted,title:r.tier.name,text:tradeText(r),sound:'silent',volume:0,toast:true});continue;}if(r.tier.sound==='silent'&&!r.tier.toast)continue;this.notifications.deliver({eventId:r.execution.executionId,ruleId:`${this.params.api.id}:${r.tier.id}`,owner:this.params.api.id,timeMs:r.execution.timeMs,fresh:r.notify,muted:this.selection.muted,title:r.tier.name,text:tradeText(r),sound:r.tier.sound,volume:r.tier.volume,toast:r.tier.toast});}this.statusText=`${this.selection.markets.map(market=>tickerMarketLabel(this.selection,market)).join(' · ')||'No markets'} · ${e.status.state} · ${e.status.message} · reported prints${e.dropped?` · ${e.dropped} rows dropped at transport cap`:''}`;this.dirty=true;});}
  private setPause(paused:boolean){if(paused)this.tape.pause();else{this.tape.live();this.viewport.scrollTop=0;}const label=paused?'Return to live':'Pause';this.pause.replaceChildren(indicatorIcon(paused?'play':'pause'));this.pause.setAttribute('aria-label',label);this.pause.title=label;this.pause.setAttribute('aria-pressed',String(paused));this.scheduler.invalidate(this);}
  private rowFromEvent(event:Event){const target=event.target instanceof Element?event.target.closest<HTMLTableRowElement>('.ticker-row'):null;return target&&this.tbody.contains(target)?target:null;}
  private syncHover(){this.updateHoverCard();const execution=this.pointerHover??this.focusHover,id=execution?.executionId??null;if(this.activeHoverId===id)return;this.activeHoverId=id;if(this.params)this.onHover(this.params.api.id,execution);}
  private updateHoverCard(){
    const execution=this.pointerHover??this.focusHover;
    const row=execution?this.rowPool.find(row=>row.isConnected&&this.rowRecords.get(row)?.execution.executionId===execution.executionId):undefined;
    const record=row?this.rowRecords.get(row):undefined;
    if(!row||!record||!this.visible||this.dead){this.hoverCard.hidden=true;return;}
    renderTickerCard(this.hoverCard,record,{timezone:this.displayZone,units:effectiveCurrency(this.selection.displayUnit===tickerUnits(this.selection.instrument).base?'btc':'usdt'),paused:this.tape.paused,histogram:this.selection.histogram?this.hoverScale:undefined});
    positionMarketCard(this.hoverCard,this.element,row.getBoundingClientRect());
  }
  private pruneHover(rendered:readonly import('./model').ClassifiedTrade[]){const ids=new Set(rendered.map(record=>record.execution.executionId));if(this.pointerHover&&this.pointerRow&&this.rowRecords.get(this.pointerRow)?.execution.executionId!==this.pointerHover.executionId){this.pointerHover=null;this.pointerRow=null;}if(this.pointerHover&&!ids.has(this.pointerHover.executionId))this.pointerHover=null;if(this.focusHover&&!ids.has(this.focusHover.executionId))this.focusHover=null;this.syncHover();}
  private clearTrades(){this.pointerHover=null;this.focusHover=null;this.syncHover();this.tape.clear();this.pulsed.clear();this.viewport.scrollTop=0;this.dirty=true;this.scheduler.invalidate(this);}
  draw(){
    if(this.dead||!this.visible)return;this.drawCount++;this.histogramClock=Date.now();
    const snapshot=this.tape.snapshot(this.histogramClock),records=this.tape.visible(this.selection),scaleRecords=snapshot.records.slice();
    const scaleIds=new Set(scaleRecords.map(record=>record.execution.executionId));
    for(const record of records)if(!scaleIds.has(record.execution.executionId)){scaleIds.add(record.execution.executionId);scaleRecords.push(record);}
    const units=tickerUnits(this.selection.instrument),mode=effectiveCurrency(this.selection.displayUnit===units.base?'btc':'usdt');const display={...this.selection,displayUnit:mode==='btc'?units.base:units.quote};
    const scale=histogramScale(scaleRecords,display,snapshot.now,records);
    this.hoverScale={maximum:scale.maximum,seconds:this.selection.histogramSeconds,start:scale.start};
    const barStatus=this.selection.histogram?` · bars: ${this.selection.histogramSeconds}s + visible / ≤600 retained prints · max ${compactSize(scale.maximum)} ${display.displayUnit}${this.tape.paused?' · frozen':''}`:'';
    const retention=` · ${this.tape.rows.length}/500 raw · ${records.length}/100 matching retained`;
    this.status.textContent=this.statusText+retention+barStatus;this.status.title=this.statusText+retention+barStatus+' · sell bars enter from left, buy bars from right; scale uses recent raw prints plus every visible matching row';
    let pulses=0;
    if(!records.length){
      this.pruneHover([]);
      if(!this.tbody.querySelector('.ticker-empty')){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=1+this.selection.columns.length;td.className='ticker-empty';tr.append(td);this.tbody.replaceChildren(tr);}
      this.tbody.querySelector('.ticker-empty')!.textContent=this.selection.markets.length?'No prints match the display filter · collecting live':'Select a supported market';return;
    }
    // Virtualize the 100-row tape; offscreen records remain available on scroll.
    const start=Math.max(0,Math.min(records.length-1,Math.floor(Math.max(0,this.viewport.scrollTop-28)/27)));
    const end=Math.min(records.length,start+Math.ceil(this.viewport.clientHeight/27)+3),nodes:HTMLTableRowElement[]=[];
    const previousRows=new Map(this.rowPool.map(row=>[row.dataset.executionId,row]));
    const nextRows:HTMLTableRowElement[]=[];
    const spacer=(height:number)=>{const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=1+this.selection.columns.length;td.style.height=`${height}px`;td.style.padding='0';td.style.border='0';tr.setAttribute('aria-hidden','true');tr.append(td);return tr;};
    if(start)nodes.push(spacer(start*27));
    records.slice(start,end).forEach((r,index)=>{
      const fresh=!this.tape.paused&&Date.now()-r.receivedAt<500&&!this.pulsed.has(r.execution.executionId)&&pulses<2;
      let row=previousRows.get(r.execution.executionId);if(row)updateTradeRow(row,r,fresh,this.displayZone);else row=tradeRow(r,fresh,this.displayZone);nextRows.push(row);this.rowRecords.set(row,r);row.tabIndex=this.focusHover?.executionId===r.execution.executionId||(!this.focusHover&&index===0)?0:-1;showTradeColumns(row,this.selection.columns);
      const width=histogramWidth(r,scale.maximum,display);row.style.setProperty('--ticker-bar-width',`${width}%`);
      row.removeAttribute('title');
      row.setAttribute('aria-description','Hover to preview this execution on matching charts. Double-click or press Enter to add a saved native horizontal ray with execution details.');
      nodes.push(row);
      if(fresh){this.pulsed.add(r.execution.executionId);pulses++;}
    });
    if(end<records.length)nodes.push(spacer((records.length-end)*27));
    // Preserve connected execution nodes: reattachment restarts CSS pulse animations.
    let cursor=this.tbody.firstChild;
    for(const node of nodes){if(node===cursor)cursor=cursor.nextSibling;else this.tbody.insertBefore(node,cursor);}
    while(cursor){const next=cursor.nextSibling;this.tbody.removeChild(cursor);cursor=next;}
    this.rowPool=nextRows;
    this.pruneHover(records.slice(start,end));
    while(this.pulsed.size>500)this.pulsed.delete(this.pulsed.values().next().value!);
  }
  diagnostics(){return{settings:this.selection,retained:this.tape.rows.length,paused:this.tape.paused,visible:this.visible,draws:this.drawCount,generation:this.generation};}
  tierSnapshot(){if(this.selection.instrument)return null;return{id:this.params.api.id,label:`Trade Ticker · ${this.selection.markets.map(marketName).join(' + ')||'No markets'} · panel ${this.params.api.id.slice(-6)}`,tiers:structuredClone(this.selection.tiers.filter(isLegacyTier))};}
  dispose(){if(this.dead)return;this.pointerHover=null;this.focusHover=null;this.syncHover();this.dead=true;this.generation++;this.release?.();clearInterval(this.timer);clearTimeout(this.retryTimer);this.abort.abort();this.listeners.forEach(l=>l.dispose());this.picker.dispose();this.nativePicker.dispose();this.settings.dispose();this.rowPool=[];this.scheduler.remove(this);this.notifications.release(this.params.api.id);this.register(this.params.api.id,null);}
}
