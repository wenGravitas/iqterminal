import type { ChartSettingField, SettingsControl } from './schema';
const formatter=new Intl.NumberFormat('en-US',{maximumSignificantDigits:21,useGrouping:true});
export const formatSettingAmount=(value:number)=>formatter.format(value);
/** Grouping is display-only; never round or convert a threshold's stored units. */
export function parseSettingAmount(value:string){
  const text=value.trim();
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)&&!/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(text))return NaN;
  return Number(text.replaceAll(',',''));
}
export function amountControl(field:ChartSettingField,value:unknown,changed:()=>void):SettingsControl{
  const input=document.createElement('input');input.type='text';input.inputMode='decimal';input.autocomplete='off';input.maxLength=64;input.setAttribute('aria-label',field.label);let current=Number(value);
  const write=(value:unknown)=>{current=Number(value);input.value=Number.isFinite(current)?formatSettingAmount(current):'';};
  input.onfocus=()=>{if(Number.isFinite(current))input.value=String(current);};
  input.oninput=()=>{current=parseSettingAmount(input.value);changed();};
  input.onblur=()=>{if(Number.isFinite(current))input.value=formatSettingAmount(current);};write(value);
  return{element:input,read:()=>current,write,disable:next=>input.disabled=next};
}
