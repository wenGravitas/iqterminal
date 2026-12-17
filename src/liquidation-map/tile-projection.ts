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
 // Sorting packed rows must not repeatedly decode their timestamps. Encode
 // relative milliseconds and row identity in exact integer event keys instead.
 // The maximum admitted tile span and 100,000 rows fit well below 2^53.
 const width=displayTileWidth(tile.header.priceWidth,settings),group=width===tile.header.priceWidth?1:2;
 const stride=length/3+2,origin=tile.header.from;
 if(!Number.isSafeInteger((tile.header.to-origin+1)*stride))throw Error('Heatmap projection event capacity');
 for(let i=0;i<length;i+=6){if(!factors[v(i+3)])continue;const bin=Math.floor(v(i+2)/group);
  // Clip after grouping so both halves of a $50 band contribute. The
  // canonical numerical tile remains intact for crosshairs and navigation.
  if(pricesInView&&(bin*width>=pricesInView.max||bin*width+width<=pricesInView.min))continue;
  let list=prices.get(bin);if(!list){list=[];prices.set(bin,list);}
  list.push((v(i)-origin)*stride+i/3+1,(v(i+1)-origin)*stride+i/3);
 }
 const output:number[]=[];
 for(const[price,keys]of prices){const time=(event:number)=>origin+Math.floor(event/stride);const events=Float64Array.from(keys).sort();const active=new Map<number,number>();let index=0;
  while(index<events.length){const at=time(events[index]);while(index<events.length&&time(events[index])===at){const slot=events[index++]%stride,row=Math.floor(slot/2)*6;if(slot%2===0)active.delete(row);else active.set(row,v(row+(settings.units==='BTC'?4:5))*factors[v(row+3)]);}
   const end=index<events.length?time(events[index]):at;if(end<=at||!active.size)continue;
   let amount=0,correction=0;for(const value of active.values()){const adjusted=value-correction,next=amount+adjusted;correction=(next-amount)-adjusted;amount=next;}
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
