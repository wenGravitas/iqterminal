import {HeatmapTileClient} from '../liquidation-map/tile-client';
import type {HeatmapViewport} from '../liquidation-map/tile-client';
import type {MapBatch,MapSettings} from '../liquidation-map/model';
import {LiquidationHeatmapService} from './liquidation-heatmap-service';
import {LiquidationMapService} from './liquidation-map-service';

export const OI_INSTRUMENT='binance:binance-usdm:linear-perpetual:BTCUSDT';
/** Explicit model ownership. Each model has independent bounded caches and
 * profile clocks; switching aborts old consumers before admitting new data. */
export class LiquidationMapRouter {
 private incumbent:LiquidationHeatmapService|LiquidationMapService;
 private oi:LiquidationHeatmapService;
 private owners=new Map<string,LiquidationHeatmapService|LiquidationMapService>();
 constructor(prepared:boolean,private emit:(batch:MapBatch)=>void,fetcher:typeof fetch=fetch){
  this.incumbent=prepared?new LiquidationHeatmapService(emit,new HeatmapTileClient(fetcher),Date.now,fetcher):new LiquidationMapService(emit);
  const scoped:typeof fetch=(input,init)=>fetcher(String(input).replace('/market-data/v2/liquidation-map/','/market-data/v2/liquidation-map/oi/'),init);
  this.oi=new LiquidationHeatmapService(emit,new HeatmapTileClient(scoped,'oi'),Date.now,scoped,'/market-data/v2/liquidation-map/profile');
 }
 subscribe(id:string,from:number,to:number,settings:MapSettings,viewport?:Omit<HeatmapViewport,'from'|'to'>,instrument?:string){
  const next=settings.model==='estimated-oi'?this.oi:this.incumbent,old=this.owners.get(id);
  if(next===this.oi&&instrument!==OI_INSTRUMENT){this.unsubscribe(id);this.emit({type:'liquidation-map-batch',ids:[id],error:'Estimated OI requires Binance BTCUSDT USD-M perpetual · Follow chart'});return;}
  if(old&&old!==next)old.unsubscribe(id);
  if(!old&&this.owners.size>=8){this.emit({type:'liquidation-map-batch',ids:[id],error:'Liquidation Map chart capacity'});return;}
  this.owners.set(id,next);
  const selected=next===this.oi?{...settings,venues:['binance' as const],observed:false,estimated:true}:settings.model==='observed'?{...settings,estimated:false,observed:true}:settings;
  if(next instanceof LiquidationHeatmapService)next.subscribe(id,from,to,selected,viewport);else next.subscribe(id,from,to,selected);
 }
 ack(id:string){this.owners.get(id)?.ack(id);}
 unsubscribe(id:string){this.owners.get(id)?.unsubscribe(id);this.owners.delete(id);}
 dispose(){this.incumbent.dispose();this.oi.dispose();this.owners.clear();}
}
