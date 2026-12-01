import{HeatmapTileClient,selectHeatmapTier,heatmapManifestRange,type HeatmapViewport,type HeatmapViewData}from'../liquidation-map/tile-client';
import{mapSettings,type MapSettings,type MapBatch}from'../liquidation-map/model';
interface Consumer {view:HeatmapViewport;settings:MapSettings;abort:AbortController;revision:number;pending:boolean;queued?:MapBatch;key:string;data?:HeatmapViewData}
/** Independent prepared-history path. No JSON history paging, replay, viewport
 * compaction, shrinking lookback or per-chart market connections. */
export class LiquidationHeatmapService {
 private consumers=new Map<string,Consumer>();private tiles=new HeatmapTileClient();private closed=false;
 constructor(private emit:(event:MapBatch)=>void){}
 subscribe(id:string,from:number,to:number,value:MapSettings,viewport?:Omit<HeatmapViewport,'from'|'to'>){
  if(this.closed)return;if(!viewport){this.emit({type:'liquidation-map-batch',ids:[id],error:'Heatmap awaits chart price bounds'});return;}
  const view={from:Math.max(0,Math.floor(from)),to:Math.ceil(to),...viewport},settings=mapSettings(value),key=JSON.stringify(heatmapManifestRange(view,selectHeatmapTier(view,{resolution:settings.resolution,priceWidth:settings.priceWidth})));let c=this.consumers.get(id);
  if(c&&c.key===key){c.view=view;c.settings=settings;return;}
  if(c){c.abort.abort();c.abort=new AbortController();c.revision++;c.view=view;c.settings=settings;c.key=key;c.queued=undefined;}
  else{if(this.consumers.size>=8)return;c={view,settings,key,abort:new AbortController(),revision:1,pending:false};this.consumers.set(id,c);}
  const consumer=c,revision=c.revision,current=()=>!this.closed&&this.consumers.get(id)===consumer&&consumer.revision===revision&&!consumer.abort.signal.aborted;
  const deliver=(data:HeatmapViewData)=>{if(current()){consumer.data=data;this.deliver(id,consumer,{type:'liquidation-map-batch',ids:[id],tileView:data});}};
  void this.tiles.read(view,{resolution:settings.resolution,priceWidth:settings.priceWidth},consumer.abort.signal,deliver).then(deliver,error=>{if(current())this.deliver(id,consumer,{type:'liquidation-map-batch',ids:[id],error:(error as Error).message});});
 }
 private deliver(id:string,c:Consumer,batch:MapBatch){if(c.pending){c.queued=batch;return;}c.pending=true;this.emit(batch);}
 ack(id:string){const c=this.consumers.get(id);if(!c)return;c.pending=false;if(c.queued){const batch=c.queued;c.queued=undefined;this.deliver(id,c,batch);}}
 unsubscribe(id:string){this.consumers.get(id)?.abort.abort();this.consumers.delete(id);}
 diagnostics(){return{clients:this.consumers.size,tiles:this.tiles.cache.diagnostics()};}
 dispose(){this.closed=true;for(const c of this.consumers.values())c.abort.abort();this.consumers.clear();this.tiles.close();}
}
