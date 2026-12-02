import type { ChartSettingField, SettingsValues } from './schema';
import { width, pattern, linePatterns, plot } from './presentation';
export interface SeriesStyleItem { id: string; label: string; width: number }
/** One shared presentation contract for native line families. */
export function seriesStyleFields(series: readonly SeriesStyleItem[]): ChartSettingField[] {
  return series.flatMap(({id,label})=>{
    const shared={tab:'Style' as const,impact:'render' as const,section:'Series',plot:plot(id,label)};
    return [
      {...shared,key:`show:${id}`,label:`Show ${label}`,kind:'boolean' as const},
      {...shared,key:`color:${id}`,label:`${label} colour`,kind:'color' as const,allowEmpty:true},
      {...shared,key:`width:${id}`,label:`${label} thickness`,kind:'number' as const,min:1,max:4,presentation:width},
      {...shared,key:`pattern:${id}`,label:`${label} pattern`,kind:'select' as const,options:linePatterns,presentation:pattern},
    ];
  });
}
export function seriesStyleValues(source:SettingsValues, series:readonly SeriesStyleItem[]) {
  const colors=Object.assign(Object.create(null),source.colors) as Record<string,string>,lineStyles=Object.assign(Object.create(null),source.lineStyles) as Record<string,string>,lineWidths=Object.assign(Object.create(null),source.lineWidths) as Record<string,number>;let hidden=[...(source.hidden as string[]??[])];
  const fallback=String(source.lineStyle??'solid');
  for(const {id,width} of series){
    if(Object.hasOwn(source,`color:${id}`)){if(source[`color:${id}`])colors[id]=String(source[`color:${id}`]);else delete colors[id];}
    if(Object.hasOwn(source,`width:${id}`)){const value=Number(source[`width:${id}`]);if(value===width)delete lineWidths[id];else lineWidths[id]=value;}
    if(Object.hasOwn(source,`pattern:${id}`)){const value=String(source[`pattern:${id}`]);if(value===fallback)delete lineStyles[id];else lineStyles[id]=value;}
    if(Object.hasOwn(source,`show:${id}`)){hidden=hidden.filter(key=>key!==id);if(source[`show:${id}`]===false)hidden.push(id);}
  }
  return {...source,colors,lineStyles,lineWidths,hidden,...Object.fromEntries(series.flatMap(({id,width})=>[[`color:${id}`,colors[id]??''],[`width:${id}`,lineWidths[id]??width],[`pattern:${id}`,lineStyles[id]??fallback],[`show:${id}`,!hidden.includes(id)]]))};
}
export function serializeSeriesStyles(values:SettingsValues) { return Object.fromEntries(Object.entries(values).filter(([key])=>! /^(color|width|pattern|show):/.test(key))); }
