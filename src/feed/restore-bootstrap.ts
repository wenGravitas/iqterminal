import type {SerializedDockview} from 'dockview-core';
import type {FeedClient} from './client';
import {supportsDepth,seriesAggregation,duration,keyOf,footprintKeyOf,type Series} from './protocol';
export interface RestoreFeedSelection extends Series {type:'candle'|'footprint';rowPrice:number;historyViewport?:{from:number;to:number};indicators:Array<{definitionId:string;visible:boolean;settings:unknown;timeframes?:import('../settings/timeframe-visibility').TimeframeVisibility}>}
import {orderWallMarket,orderWallsSettings} from './order-walls';
import {timeframeAllowed} from '../settings/timeframe-visibility';

function wantsSpotCvd(s:RestoreFeedSelection){
 const item=s.indicators.find(i=>i.definitionId==='native.multi-venue-cvd');
 if(!item?.visible||!supportsDepth(s)||!timeframeAllowed(item.timeframes,seriesAggregation(s)))return false;
 const settings=item.settings as {sources?:unknown;nativeInstruments?:unknown}|undefined;
 return Array.isArray(settings?.sources)&&settings.sources.includes('binance:spot')&&
  (!settings.nativeInstruments||Array.isArray(settings.nativeInstruments)&&!settings.nativeInstruments.length);
}
let restoreSequence=0;
/** A candle chart owns an absolute history range when its restored Top Levels
 * history is visible. A leftover footprint-only range does not move plain candles. */
export function restoredHistoryViewport(selection:RestoreFeedSelection){
 if(selection.type==='footprint')return selection.historyViewport;
 const wall=selection.indicators.find(i=>i.definitionId==='native.order-walls'&&i.visible);
 if(!wall)return undefined;const settings=orderWallsSettings(wall.settings);
 return settings.enabled&&settings.mode==='top-levels'&&settings.showHistory?selection.historyViewport:undefined;
}
/** Initial client startup always opens charts at the live edge. Preserve all
 * other workspace state and leave later workspace switches untouched. */
export function latestOnStartupLayout(layout:SerializedDockview):SerializedDockview {
 const panels=Object.fromEntries(Object.entries(layout.panels).map(([id,panel])=>{
  if(panel.contentComponent!=='candle'||!panel.params||typeof panel.params!=='object'||Array.isArray(panel.params))return[id,panel];
  const params={...(panel.params as Record<string,unknown>)};delete params.historyViewport;
  return[id,{...panel,params}];
 }));
 return{...layout,panels};
}
/** Join the same worker groups before synchronous chart construction. Temporary
 * consumers hold the cursor until the real visible panels have subscribed. */
export function startVisibleChartFeeds(feed:Pick<FeedClient,'subscribe'|'subscribeFootprint'|'subscribeOrderWalls'>&Partial<Pick<FeedClient,'send'|'requestFootprintViewport'|'requestCandleViewport'>>,layout:SerializedDockview,normalize:(value:unknown)=>RestoreFeedSelection,preloadHistory=false){
 const scope=`restore-${++restoreSequence}`;
 let primeSpot=false;
 const visible=new Set<string>(),releases:Array<()=>void>=[];
 let focused:string|undefined;
 const visit=(node:any)=>{
  if(node?.type==='leaf'){
   const id=node.data?.activeView??node.data?.views?.[0];
   if(typeof id==='string'){
    visible.add(id);
    if(layout.activeGroup&&node.data.id===layout.activeGroup)focused=id;
   }
  }else for(const child of node?.data??[])visit(child);
 };
 visit(layout.grid.root);
 for(const edge of Object.values(layout.edgeGroups??{})){
  if(edge?.visible&&!edge.collapsed&&edge.group)visit({type:'leaf',data:edge.group});
 }
 // Binance serializes cold interval reads. Move only the focused view
 // within the existing admission set and keep all other views in order.
 const admitted=[...visible].slice(0,8);
 const index=focused===undefined?-1:admitted.indexOf(focused);
 if(index>0)admitted.unshift(...admitted.splice(index,1));
 try{for(const id of admitted){
  const panel=layout.panels[id];if(panel?.contentComponent!=='candle')continue;
  const selection=normalize(panel.params);if(selection.venue!=='binance')continue;
  if(preloadHistory&&wantsSpotCvd(selection))primeSpot=true;
  const nativeToken=`${scope}:native:${id}`;
  releases.push(feed.subscribe(nativeToken,selection,()=>{}));
  // Saved wall charts need native OHLC context before panel construction too.
  // Keep footprint-only ranges out of ordinary candle restoration and let the
  // shared native loader own bounded chunks, validation and consumer release.
  const nativeRange=selection.type==='candle'?restoredHistoryViewport(selection):undefined;
  if(preloadHistory&&nativeRange)feed.requestCandleViewport?.(nativeToken,nativeRange.from,nativeRange.to,[]);
  if(supportsDepth(selection)&&(selection.type==='footprint'||selection.indicators.some(i=>i.definitionId==='native.footprint-totals'&&i.visible))){
   const token=`${scope}:footprint:${id}`;releases.push(feed.subscribeFootprint(token,selection,selection.rowPrice,()=>{}));
   if(preloadHistory){const end=Math.floor(Date.now()/duration[selection.interval])*duration[selection.interval],range=restoredHistoryViewport(selection)??{from:end-4*3600000,to:end};feed.requestFootprintViewport?.(token,range.from,range.to);}
  }
  const wall=selection.indicators.find(i=>i.definitionId==='native.order-walls'&&i.visible);
  if(wall&&supportsDepth(selection)){const settings=orderWallsSettings(wall.settings);if(settings.enabled&&settings.mode==='top-levels'){
   const now=Date.now(),saved=restoredHistoryViewport(selection),step=duration[selection.interval];
   const historical=saved&&saved.to<now-step?{from:Math.max(0,Math.floor(saved.from/step)*step-step),to:Math.min(now,Math.ceil(saved.to/step)*step+step),followLive:false}:undefined;
   releases.push(feed.subscribeOrderWalls(`${scope}:walls:${id}`,{market:orderWallMarket(selection),...(historical??{from:now-60000,to:now+60000,followLive:true,currentOnly:true}),settings},()=>{}));
  }}
 }
 if(primeSpot&&feed.send&&import.meta.env.VITE_SHARED_DEMAND==='1'){
  const id=scope+':cvd-spot';
  feed.send({type:'cvd-prime-spot',id});
  releases.push(()=>feed.send!({type:'cvd-unsubscribe',id}));
 }
 }catch(error){for(const release of releases.reverse())release();throw error;}
 let released=false;return()=>{if(released)return;released=true;for(const release of releases.reverse())release();};
}

/** Compare authoritative UI sources before handing temporary consumers over. */
export function restoreFeedPlan(layout:SerializedDockview,normalize:(value:unknown)=>RestoreFeedSelection){
 const keys:string[]=[];
 const visit=(node:any)=>{if(node?.type==='leaf'){
  const id=node.data?.activeView??node.data?.views?.[0],panel=layout.panels[id];if(panel?.contentComponent!=='candle')return;
  const s=normalize(panel.params);if(s.venue!=='binance')return;keys.push(keyOf(s));if(wantsSpotCvd(s))keys.push('cvd:spot');
  if(supportsDepth(s)&&(s.type==='footprint'||s.indicators.some(i=>i.definitionId==='native.footprint-totals'&&i.visible)))keys.push(footprintKeyOf(s,s.rowPrice)+':'+JSON.stringify(s.historyViewport??null));
  const wall=s.indicators.find(i=>i.definitionId==='native.order-walls'&&i.visible);if(wall&&supportsDepth(s))keys.push('walls:'+JSON.stringify([s.market,orderWallsSettings(wall.settings),restoredHistoryViewport(s)??null]));
 }else for(const child of node?.data??[])visit(child);};visit(layout.grid.root);for(const edge of Object.values(layout.edgeGroups??{})){if(edge?.visible&&!edge.collapsed&&edge.group)visit({type:'leaf',data:edge.group});}return keys.sort().join('|');
}
