import type {Locator} from '@playwright/test';
/** Exercise the visible interval control, including the preserved native fallback
 * when a damaged preference document prevents the extended selector loading. */
export async function selectChartInterval(panel:Locator,interval:string){
 await panel.locator('.interval-trigger,select[aria-label=Timeframe]').first().waitFor({state:'visible'});
 const trigger=panel.getByRole('button',{name:'Choose interval',exact:true});
 if(await trigger.count()){
  await trigger.click();
  await panel.page().getByRole('dialog',{name:'Candle interval',exact:true}).getByRole('button',{name:`Select ${interval}`,exact:true}).click();
 }else await panel.getByLabel('Timeframe',{exact:true}).selectOption(interval);
}
