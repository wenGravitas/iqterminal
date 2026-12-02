import type { ChartSettingField as Field } from './schema';
/** Explicit adapter vocabulary. Unknown settings retain their declared control. */
export const opacity = (scale=100):Field['presentation'] => ({type:'opacity',scale,unit:'%'});
export const width:Field['presentation']={type:'width'};
export const pattern:Field['presentation']={type:'pattern'};
export const fontSize:Field['presentation']={type:'font-size'};
export const segmented:Field['presentation']={type:'segmented'};
export const plot=(id:string,label:string)=>({id,label});
export const linePatterns = [{value:'solid',label:'Solid'},{value:'dashed',label:'Dashed'},{value:'dotted',label:'Dotted'}] as const;
