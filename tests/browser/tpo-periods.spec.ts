import {selectChartInterval} from './interval-actions';
import { expect,test } from '@playwright/test';
import { mkdir,writeFile } from 'node:fs/promises';
import { addIndicator } from './indicator-actions';
import { selectTheme } from './footer-actions';
import { tpoWindows,type TpoPeriod } from '../../src/indicators/tpo-periods';
test.use({storageState:{cookies:[],origins:[]},timezoneId:'America/New_York'});

test('TPO period selection follows Market Pulse, preserves its source and survives presets/reload',async({page})=>{
 test.setTimeout(120000);await page.setViewportSize({width:1600,height:900});
 await page.goto('/?fixture=1&fixtureTime=now');await page.waitForFunction(()=> (window as any).__terminal?.stats().panels[0]?.bars>0);
 const panel=page.locator('.candle-panel').first();await selectChartInterval(panel,'15m');await addIndicator(panel,'TPO Profile');
 await expect.poll(()=>page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].tpoSessions.size)).toBeGreaterThan(0);
 await page.waitForFunction(()=>[...(window as any).__terminal.panels.values()][0].tpoStatus.state!=='loading');
 await page.evaluate(()=>{const f=(window as any).__terminal.feed;f.send({type:'diagnostics'});});await page.waitForFunction(()=>(window as any).__terminal.feed.diagnostics.tpo);
 const pagesBefore=await page.evaluate(()=>(window as any).__terminal.feed.diagnostics.tpo.pagesFetched);
 const states=[];
 const dialog=panel.locator('dialog.tpo-settings');
 for(const period of ['weekly','monthly','asian','london','ny','daily'] as TpoPeriod[]){
  await panel.getByRole('button',{name:'TPO Profile settings',exact:true}).click();await dialog.getByRole('tab',{name:'Inputs',exact:true}).click();
  await expect(dialog.getByLabel('Profile period',{exact:true})).toBeVisible();await dialog.getByLabel('Profile period',{exact:true}).selectOption(period);await dialog.getByRole('button',{name:'OK',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].tpoSessions.size)).toBeGreaterThan(0);
  await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.stats().panels[0].tpo.profiles)).toBeGreaterThan(0);
  await expect.poll(()=>page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0],g=(window as any).__terminal.stats().panels[0].tpo.geometry.sessions;return g.length>0&&g.every((entry:any)=>{const s=p.tpoSessions.get(entry.dayStart);return s&&entry.dayEnd===(s.end??s.day+86400000);});})).toBe(true);
  const state=await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0];return{period:p.engine.tpoDiagnostics().settings.period,status:p.tpoStatus,sessions:[...p.tpoSessions.values()].map((s:any)=>({start:s.day,end:s.end??s.day+86400000})),geometry:(window as any).__terminal.stats().panels[0].tpo.geometry};});
  expect(state.period).toBe(period);const expected=tpoWindows(period,state.status.coverageFrom,state.status.coverageTo).windows;
  expect(state.sessions.every((s:any)=>expected.some(w=>w.start===s.start&&w.end===s.end))).toBe(true);
  expect(state.geometry.sessions.every((s:any)=>Number.isFinite(s.left)&&Number.isFinite(s.right)&&s.dayEnd>s.dayStart)).toBe(true);
  states.push({period,sessions:state.sessions,geometry:state.geometry});
 }
 await page.evaluate(()=>(window as any).__terminal.feed.send({type:'diagnostics'}));
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.feed.diagnostics.tpo.pagesFetched)).toBe(pagesBefore);
 await panel.getByRole('button',{name:'TPO Profile settings',exact:true}).click();await dialog.getByRole('tab',{name:'Inputs',exact:true}).click();await dialog.getByLabel('Profile period',{exact:true}).selectOption('monthly');
 page.once('dialog',prompt=>prompt.accept('Monthly TPO'));await dialog.getByLabel('Template',{exact:true}).selectOption('save-preset');await dialog.getByRole('button',{name:'OK',exact:true}).click();
 await panel.getByRole('button',{name:'TPO Profile settings',exact:true}).click();await dialog.getByLabel('Profile period',{exact:true}).selectOption('ny');await dialog.getByRole('button',{name:'OK',exact:true}).click();
 await panel.getByRole('button',{name:'TPO Profile settings',exact:true}).click();await dialog.getByLabel('Template',{exact:true}).selectOption({label:'Monthly TPO'});await expect(dialog.getByLabel('Profile period',{exact:true})).toHaveValue('monthly');await dialog.getByRole('button',{name:'OK',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.stats().panels[0].tpo.settings.period)).toBe('monthly');
 await mkdir('artifacts/tpo-periods',{recursive:true});await selectTheme(page,'dark');await panel.screenshot({path:'artifacts/tpo-periods/monthly-dark.png'});
 await panel.getByRole('button',{name:'TPO Profile settings',exact:true}).click();
 await page.screenshot({path:'artifacts/tpo-periods/period-settings.png'});await dialog.getByRole('button',{name:'OK',exact:true}).click();
 await page.waitForTimeout(400);await page.reload();await page.waitForFunction(()=>(window as any).__terminal?.stats().panels[0]?.tpo?.settings?.period==='monthly');await expect.poll(()=>page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].tpoSessions.size)).toBeGreaterThan(0);
 await page.setViewportSize({width:390,height:844});await panel.getByRole('button',{name:'TPO Profile settings',exact:true}).click();await expect(dialog.getByLabel('Profile period',{exact:true})).toHaveValue('monthly');
 const size=await dialog.evaluate(root=>({width:root.clientWidth,scroll:root.scrollWidth}));expect(size.scroll).toBeLessThanOrEqual(size.width+1);await page.screenshot({path:'artifacts/tpo-periods/narrow-settings.png'});
 await writeFile('artifacts/tpo-periods/fixture-geometry.json',JSON.stringify(states,null,2));
});
