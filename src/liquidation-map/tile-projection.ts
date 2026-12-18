import{heatmapValues,type NumericalHeatmapTile}from'./tile-resident';
import type{HeatmapLayer}from'./tile-format';import type{MapSettings}from'./model';
import {isOiInventory} from './model';
export interface ScenarioIdentity {venue:string;id:string;leverage:number}
export function selectedHeatmapLayer(layer:HeatmapLayer,settings:MapSettings,quote:string){return settings.venues.includes(layer.venue as any)&&(layer.side==='long'?settings.longs:settings.shorts)&&(layer.kind==='observed'?settings.observed:settings.estimated)&&(layer.leverage===null?settings.includeUnknownLeverage:settings.leverage.includes(layer.leverage))&&(settings.units==='BTC'||layer.quote===quote&&layer.quoteVerified);}
/** Numerical display runs: from, to, absolute price-bin, selected stock amount.
 * Recompute stock from active contributions at boundaries instead of repeatedly
 * adding/subtracting floats: an empty active set is EXACT zero after retirement. */
export function displayTileWidth(source:number,settings:MapSettings){
 return settings.model==='estimated-oi'&&settings.priceWidth===50&&source===25?50:source;
}
export function projectHeatmapTile(tile:NumericalHeatmapTile,settings:MapSettings,quote:string,catalog:ScenarioIdentity[],pricesInView?:{min:number;max:number}):Float64Array{
 const alternatives=new Map<string,Set<string>>();for(const s of catalog)if(!/^oi-L\d+$/.test(s.id)&&settings.venues.includes(s.venue as any)&&settings.leverage.includes(s.leverage)){let set=alternatives.get(s.venue);if(!set){set=new Set();alternatives.set(s.venue,set);}set.add(s.id);}
 const factors=tile.header.layers.map(l=>{if(!selectedHeatmapLayer(l,settings,quote))return 0;if(l.kind==='observed'||isOiInventory(l))return 1;const count=alternatives.get(l.venue)?.size;if(!count)throw Error('Estimated heatmap scenario catalogue unavailable');return 1/count;});
 const v=heatmapValues(tile),length=tile.values.length,prices=new Map<number,number[]>();
 const width=displayTileWidth(tile.header.priceWidth,settings),group=width===tile.header.priceWidth?1:2;
 for(let i=0;i<length;i+=6){if(!factors[v(i+3)])continue;const bin=Math.floor(v(i+2)/group);
  // Clip after grouping so both halves of a $50 band contribute. The
  // canonical numerical tile remains intact for crosshairs and navigation.
  if(pricesInView&&(bin*width>=pricesInView.max||bin*width+width<=pricesInView.min))continue;
  let list=prices.get(bin);if(!list){list=[];prices.set(bin,list);}
  list.push(i);
 }
 // Validated starts are chronological, including after filtering by bin.
 // Compact survivors in insertion order so compensated sums remain identical
 // even when runs retire out of order or are replaced at the same instant.
 const output:number[]=[],ends:number[]=[],amounts:number[]=[];
 const column=settings.units==='BTC'?4:5;
 for(const[price,rows]of prices){
  let index=0,count=0,start=v(rows[0]),expiry=Infinity;
  while(index<rows.length||count){
   const at=Math.min(start,expiry);
   while(start===at){
    const row=rows[index++];
    ends[count]=v(row+1);
    amounts[count++]=v(row+column)*factors[v(row+3)];
    start=index<rows.length?v(rows[index]):Infinity;
   }
   let amount=0,correction=0,live=0;
   expiry=Infinity;
   for(let j=0;j<count;j++){
    if(ends[j]<=at)continue;
    expiry=Math.min(expiry,ends[j]);
    const value=amounts[j],adjusted=value-correction,next=amount+adjusted;
    correction=(next-amount)-adjusted;amount=next;
    ends[live]=ends[j];amounts[live++]=value;
   }
   count=live;
   const end=Math.min(start,expiry);
   if(!(amount>0))continue;const last=output.length-4;
   if(last>=0&&output[last+1]===at&&output[last+2]===price&&output[last+3]===amount)output[last+1]=end;else output.push(at,end,price,amount);
  }
 }
 return Float64Array.from(output);
}
/** Inspection creates only the cells under the crosshair, never a viewport-sized
 * object reconstruction. Detailed cohort/account provenance stays server-side. */
export function inspectHeatmapTile(tile:NumericalHeatmapTile,at:number,low:number,high:number,settings:MapSettings,quote:string){
 const v=heatmapValues(tile),length=tile.values.length,cells=[];for(let i=0;i<length;i+=6){const price=v(i+2)*tile.header.priceWidth;if(v(i)>at||v(i+1)<=at||price<low||price>=high)continue;const layer=tile.header.layers[v(i+3)];if(selectedHeatmapLayer(layer,settings,quote))cells.push({...layer,low:price,high:price+tile.header.priceWidth,quantity:v(i+4),nativePrice:v(i+5)/v(i+4)});}return cells;
}

/** Historical crosshair profile uses the same exact interval lookup as cells;
 * it cannot fall back to the current profile or carry across an uncovered gap. */
export function heatmapColumnAt(view:import('./tile-client').HeatmapViewData,at:number,settings:MapSettings,quote:string,low=-Infinity,high=Infinity):import('./model').MapColumn|undefined{
 const coverage=view.manifest.coverage.find(c=>c.from<=at&&c.to>at);if(!coverage)return;
 const cells=view.tiles.flatMap(t=>inspectHeatmapTile(t.tile,at,low,high,settings,quote));
 return{at,availableAt:at,validUntil:Math.min(coverage.to,at+1),revision:view.manifest.sourceHead,cells:cells.map(c=>({...c,venue:c.venue as import('./model').MapVenue,retirementState:'Prepared aggregate · recorded stock boundaries'})),quality:view.manifest.qualityStates[coverage.state]?.quality??[],scenarioCatalog:view.manifest.scenarioCatalog.map(c=>({...c,venue:c.venue as import('./model').MapVenue}))};
}
