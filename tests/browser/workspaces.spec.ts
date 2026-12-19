import { writeFile } from 'node:fs/promises';
import {test,expect,type Page} from '@playwright/test';
import {twoChartWorkspaceState} from './workspace-state';
test.use({storageState:{cookies:[],origins:[]}});
async function ready(page:Page){await page.goto('/?fixture=1&fixtureTime=now');await expect.poll(()=>page.evaluate(()=>(window as any).__terminal?.workspaces?.active.name)).toBe('Main Workspace');}
async function workspace(page:Page,name:string,chart=true){await page.getByRole('button',{name:/^Workspace:/}).click();await page.getByRole('button',{name:'New Workspace',exact:true}).click();const form=page.getByRole('dialog',{name:'Workspace details',exact:true});await form.getByLabel('Workspace name',{exact:true}).fill(name);if(!chart)await form.getByLabel('Start with a chart',{exact:true}).uncheck();await form.getByRole('button',{name:'Create Workspace',exact:true}).click();await expect(page.getByRole('button',{name:`Workspace: ${name}`,exact:true})).toBeVisible();}
async function add(page:Page,label:string){await page.getByRole('button',{name:'Add Widget',exact:true}).click();const menu=page.getByRole('dialog',{name:'Add Widget',exact:true});await menu.getByLabel('Search widgets',{exact:true}).fill(label);await menu.getByRole('button',{name:`Add ${label}`,exact:true}).click();}
async function switchTo(page:Page,name:string){await page.getByRole('button',{name:/^Workspace:/}).click();await page.getByRole('dialog',{name:'Workspaces',exact:true}).getByRole('button',{name,exact:true}).click();}

test('migrates the original layout and sidecars idempotently with legacy recovery intact',async({page,baseURL})=>{
 const old=twoChartWorkspaceState(baseURL!),legacy=old.origins[0]!.localStorage[0]!.value;await page.addInitScript(({legacy})=>{if(!localStorage.getItem('migration-fixture')){localStorage.setItem('migration-fixture','1');localStorage.setItem('basis.layout.v1',legacy);localStorage.setItem('iqterminal:drawings:chart-binance:binance%3Aperpetual:BTCUSDT',JSON.stringify({version:2,drawings:[{id:'zone',tool:'rectangle',paneIndex:0,points:[{time:1790000000,price:83000},{time:1790000060,price:83100}],style:{color:'#8da9c1'}}]}));}}, {legacy});await ready(page);await expect(page.locator('.candle-panel')).toHaveCount(2);const registry=await page.evaluate(()=>JSON.parse(localStorage.getItem('iqterminal:workspaces:v1')!));expect(registry.workspaces).toHaveLength(1);expect(Object.keys(registry.workspaces[0].panelState)).toContain('iqterminal:drawings:chart-binance:binance%3Aperpetual:BTCUSDT');expect(await page.evaluate(()=>localStorage.getItem('basis.layout.v1'))).toBe(legacy);await page.reload();await expect(page.locator('.candle-panel')).toHaveCount(2);expect((await page.evaluate(()=>(window as any).__terminal.workspaces.registry.workspaces)).length).toBe(1);
});

test('workspace UI creates, names, icons, pins, duplicates drawings/tree and persists independent layouts',async({page})=>{
 test.setTimeout(90000);await ready(page);await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.stats().panels[0]?.bars)).toBe(5000);
 const source=await page.evaluate(()=>{const t=(window as any).__terminal,p=[...t.panels.values()][0];const d=p.engine.drawings.add({tool:'rectangle',paneIndex:0,points:[{time:p.candles.at(-20).t/1000,price:83300},{time:p.candles.at(-10).t/1000,price:83400}],style:{color:'#8da9c1'}});p.objectTreeCatalog={version:1,revision:1,entries:[{type:'folder',id:'zones',name:'Zones',children:[{type:'drawing',drawingId:d.id}],sidebarIcon:'A',showInSidebar:true}]};p.persistObjectTree();return{workspace:t.workspaces.active.id,panel:p.diagnostics().id,drawing:d.id};});
 await page.getByRole('button',{name:/^Workspace:/}).click();await page.getByRole('button',{name:'Duplicate Current',exact:true}).click();await expect(page.getByRole('button',{name:'Workspace: Main Workspace copy',exact:true})).toBeVisible();const copy=await page.evaluate(()=>{const t=(window as any).__terminal,p=[...t.panels.values()][0];return{panel:p.diagnostics().id,drawings:p.engine.drawings.drawings(),tree:p.objectTreeCatalog};});expect(copy.panel).not.toBe(source.panel);expect(copy.drawings[0].id).toBe(source.drawing);expect(JSON.stringify(copy.tree)).toContain('Zones');
 await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0];p.engine.drawings.remove(p.engine.drawings.drawings()[0].id);});await switchTo(page,'Main Workspace');expect(await page.evaluate(()=>[...(window as any).__terminal.panels.values()][0].engine.drawings.drawings().length)).toBe(1);
 await workspace(page,'Orderflow',false);await expect(page.locator('.candle-panel')).toHaveCount(0);await add(page,'Trade Ticker');await expect(page.locator('.trade-ticker')).toHaveCount(1);await page.getByRole('button',{name:/^Workspace:/}).click();await page.getByRole('button',{name:'Pin Orderflow',exact:true}).click();await expect(page.getByRole('button',{name:'Switch to Orderflow',exact:true})).toBeVisible();
 await page.getByRole('button',{name:/^Workspace:/}).click();await page.getByRole('button',{name:'Actions for Orderflow',exact:true}).click();await page.getByRole('button',{name:'Change Icon',exact:true}).click();await page.getByRole('button',{name:'Use B icon',exact:true}).click();await expect(page.getByRole('button',{name:'Switch to Orderflow',exact:true})).toContainText('B');
 await page.reload();await expect(page.getByRole('button',{name:'Workspace: Orderflow',exact:true})).toBeVisible();await expect(page.locator('.trade-ticker')).toHaveCount(1);await page.getByRole('button',{name:'Switch to Orderflow',exact:true}).click();await switchTo(page,'Main Workspace');await expect(page.locator('.candle-panel')).toHaveCount(1);
});

test('switching flushes pending changes, disposes subscriptions and retains global trading/status services',async({page})=>{
 test.setTimeout(90000);await ready(page);const first=await page.evaluate(()=>{const t=(window as any).__terminal;(window as any).__globalServices={feed:t.feed,trading:t.trading,notifications:t.notifications,library:t.library};return t.workspaces.active.id;});await workspace(page,'Alternate');const second=await page.evaluate(()=>(window as any).__terminal.workspaces.active.id);
 const resource=await page.evaluate(({first,second})=>{const t=(window as any).__terminal,old:any[]=[],started=performance.now();for(let i=0;i<12;i++){old.push(...[...t.panels.values()].map((p:any)=>p.engine));t.workspaces.switchTo(i%2?second:first);}const switchMs=performance.now()-started;t.addChart({venue:'hyperliquid',market:'perpetual',interval:'4h'});t.workspaces.switchTo(first);t.workspaces.switchTo(second);return {switches:12,synchronousSwitchMs:switchMs,disposedEngines:old.filter(e=>e.disposed).length,outgoingEngines:old.length};},{first,second});await expect(page.locator('.candle-panel')).toHaveCount(2);await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.stats().panels.every((p:any)=>p.bars===5000))).toBe(true);await page.evaluate(()=>(window as any).__terminal.feed.send({type:'diagnostics'}));await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.stats().feed.subscriptions)).toBe(2);expect(await page.evaluate(()=>{const t=(window as any).__terminal,s=(window as any).__globalServices;return t.feed===s.feed&&t.trading===s.trading&&t.notifications===s.notifications&&t.library===s.library;})).toBe(true);
 expect(resource.disposedEngines).toBe(resource.outgoingEngines);await writeFile('artifacts/workspaces-resources.json',JSON.stringify({environment:'Local Chromium SwiftShader, explicit fixtures; no live venue/account or frame-rate claim',...resource,activePanels:2,verifiedCandleSubscriptions:2,globalServicesRetained:true},null,2));
 await expect(page.getByRole('button',{name:'Hyperliquid trading status',exact:true})).toBeVisible();await page.locator('#connection-status-trigger').click();await expect(page.getByRole('dialog',{name:'Monitored feed connections',exact:true})).toBeVisible();await page.keyboard.press('Escape');await page.getByRole('button',{name:'Notifications',exact:true}).click();await expect(page.getByRole('dialog',{name:'Notifications settings',exact:true})).toBeVisible();
});

test('Add Widget enforces chart limits and singleton focus; reset and deletion affect only the active workspace',async({page})=>{
 test.setTimeout(90000);await ready(page);await workspace(page,'Second',false);await add(page,'Positions');await add(page,'Positions');expect(await page.evaluate(()=>(window as any).__terminal.dock.panels.filter((p:any)=>p.view.contentComponent==='hyperliquid-trading-positions').length)).toBe(1);await page.evaluate(()=>{const t=(window as any).__terminal;for(let i=0;i<8;i++)t.addChart();});await page.getByRole('button',{name:'Add Widget',exact:true}).click();await expect(page.getByRole('dialog',{name:'Add Widget',exact:true}).getByRole('button',{name:'Add Chart',exact:true})).toBeDisabled();await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Application menu',exact:true}).click();page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Reset Current Workspace',exact:true}).click();await expect(page.locator('.candle-panel')).toHaveCount(1);await switchTo(page,'Main Workspace');await expect(page.locator('.candle-panel')).toHaveCount(1);await page.getByRole('button',{name:/^Workspace:/}).click();await page.getByRole('button',{name:'Actions for Second',exact:true}).click();page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Delete',exact:true}).click();expect(await page.evaluate(()=>(window as any).__terminal.workspaces.registry.workspaces.length)).toBe(1);
});

for(const theme of ['dark','light'])test(`footer/menu geometry and keyboard controls in ${theme} and narrow viewports`,async({page})=>{
 await ready(page);await page.getByRole('button',{name:'Application menu',exact:true}).click();await page.getByLabel('Theme',{exact:true}).selectOption(theme);await page.keyboard.press('Escape');for(const width of [1366,760,390]){await page.setViewportSize({width,height:860});for(const id of ['workspace-switcher','add-widget','trading-status','connection-status-trigger','notifications','market-pulse-trigger','application-menu']){const button=page.locator('#'+id);await expect(button).toBeVisible();const box=(await button.boundingBox())!;expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width+1);}expect(await page.evaluate(()=>document.querySelector('#commands')!.scrollWidth<=innerWidth)).toBe(true);await page.getByRole('button',{name:'Add Widget',exact:true}).click();const menu=page.getByRole('dialog',{name:'Add Widget',exact:true}),box=(await menu.boundingBox())!;expect(box.x+box.width).toBeLessThanOrEqual(width+1);expect(box.y).toBeGreaterThanOrEqual(0);await page.keyboard.press('Escape');await expect(page.getByRole('button',{name:'Add Widget',exact:true})).toBeFocused();if(width===390||width===1366)await page.screenshot({path:`artifacts/workspaces-${theme}-${width}.png`});}
});

test('pin reorder, rename, and active deletion persist through reload using keyboard and drag',async({page})=>{
 await ready(page);await workspace(page,'Alpha');await page.getByRole('button',{name:/^Workspace:/}).click();await page.getByRole('button',{name:'Pin Alpha',exact:true}).click();await workspace(page,'Beta');await page.getByRole('button',{name:/^Workspace:/}).click();await page.getByRole('button',{name:'Pin Beta',exact:true}).click();const alpha=page.getByRole('button',{name:'Switch to Alpha',exact:true}),beta=page.getByRole('button',{name:'Switch to Beta',exact:true});await beta.dragTo(alpha);expect(await page.locator('.workspace-pins button').allTextContents()).toHaveLength(2);expect(await page.locator('.workspace-pins button').first().getAttribute('aria-label')).toBe('Switch to Beta');await beta.focus();await page.keyboard.press('Alt+ArrowRight');expect(await page.locator('.workspace-pins button').first().getAttribute('aria-label')).toBe('Switch to Alpha');
 await page.getByRole('button',{name:/^Workspace:/}).click();await page.getByRole('button',{name:'Actions for Beta',exact:true}).click();await page.getByRole('button',{name:'Rename',exact:true}).click();await page.getByLabel('Workspace name',{exact:true}).fill('Beta Renamed');await page.getByRole('button',{name:'Save name',exact:true}).click();await expect(page.getByRole('button',{name:'Switch to Beta Renamed',exact:true})).toHaveAttribute('aria-current','true');await page.reload();await expect(page.getByRole('button',{name:'Workspace: Beta Renamed',exact:true})).toBeVisible();expect(await page.locator('.workspace-pins button').first().getAttribute('aria-label')).toBe('Switch to Alpha');await page.getByRole('button',{name:/^Workspace:/}).click();await page.getByRole('button',{name:'Actions for Beta Renamed',exact:true}).click();page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Delete',exact:true}).click();await expect(page.getByRole('button',{name:'Switch to Beta Renamed',exact:true})).toHaveCount(0);expect(await page.evaluate(()=>(window as any).__terminal.workspaces.registry.workspaces.length)).toBe(2);
});

test('quota denial retains a complete session workspace, while corrupt registry is preserved in recovery mode',async({page})=>{
 await page.addInitScript(()=>{const original=Storage.prototype.setItem;(window as any).__denyWorkspaces=false;Storage.prototype.setItem=function(key,value){if(key==='iqterminal:workspaces:v1'&&(window as any).__denyWorkspaces)throw new DOMException('Explicit quota fixture','QuotaExceededError');return original.call(this,key,value);};});await ready(page);const saved=await page.evaluate(()=>{(window as any).__denyWorkspaces=true;return localStorage.getItem('iqterminal:workspaces:v1');});await workspace(page,'Session workspace');await expect(page.getByRole('button',{name:'Session only',exact:true})).toBeVisible();expect(await page.evaluate(()=>localStorage.getItem('iqterminal:workspaces:v1'))).toBe(saved);await page.evaluate(()=>(window as any).__denyWorkspaces=false);await page.getByRole('button',{name:/^Workspace:/}).click();await page.getByRole('button',{name:'Retry saving',exact:true}).click();await expect(page.getByRole('button',{name:'Session only',exact:true})).toBeHidden();await page.reload();await expect(page.getByRole('button',{name:'Workspace: Session workspace',exact:true})).toBeVisible();await page.evaluate(()=>localStorage.setItem('iqterminal:workspaces:v1','{"version":99,"keep":"original"}'));await page.reload();await expect(page.getByRole('button',{name:'Session only',exact:true})).toBeVisible();expect(await page.evaluate(()=>localStorage.getItem('iqterminal:workspaces:v1'))).toBe('{"version":99,"keep":"original"}');
});

test('failed Dockview restore recovers the outgoing workspace without changing incoming data',async({page})=>{
 await ready(page);await workspace(page,'Destination',false);await switchTo(page,'Main Workspace');const result=await page.evaluate(()=>{const t=(window as any).__terminal,from=t.workspaces.active.id,to=t.workspaces.registry.workspaces.find((w:any)=>w.name==='Destination').id,before=JSON.stringify(t.workspaces.registry.workspaces.find((w:any)=>w.id===to)),original=t.dock.fromJSON.bind(t.dock);let failed=false;t.dock.fromJSON=(...args:any[])=>{if(!failed){failed=true;throw Error('Explicit restore fixture');}return original(...args);};let error='';try{t.workspaces.switchTo(to);}catch(e){error=String(e);}t.dock.fromJSON=original;return{from,active:t.workspaces.active.id,error,unchanged:before===JSON.stringify(t.workspaces.registry.workspaces.find((w:any)=>w.id===to))};});expect(result.active).toBe(result.from);expect(result.error).toContain('outgoing workspace was restored');expect(result.unchanged).toBe(true);await expect(page.locator('.candle-panel')).toHaveCount(1);await expect(page.getByRole('button',{name:'Workspace notice',exact:true})).toBeVisible();
});

test('storage read denial starts an explicit session workspace rather than failing app initialization',async({page})=>{
 await page.addInitScript(()=>{const original=Storage.prototype.getItem;Storage.prototype.getItem=function(key){if(key==='iqterminal:workspaces:v1'||key==='basis.layout.v1')throw new DOMException('Explicit storage denial','SecurityError');return original.call(this,key);};});await ready(page);await expect(page.getByRole('button',{name:'Session only',exact:true})).toBeVisible();await workspace(page,'Session recovery',false);await expect(page.locator('.candle-panel')).toHaveCount(0);await expect(page.getByRole('button',{name:'Session only',exact:true})).toBeVisible();
});

test('duplicate preserves composed indicators, floating toolbar, per-market drawings and sidebar settings',async({page})=>{
 test.setTimeout(90000);await ready(page);const {addIndicator}=await import('./indicator-actions');const panel=page.locator('.candle-panel').first();await addIndicator(panel,'Multi-Venue CVD');
 const source=await page.evaluate(()=>{const t=(window as any).__terminal,p=[...t.panels.values()][0],id=p.diagnostics().id;p.selection.floatingDrawingToolbar={...p.selection.floatingDrawingToolbar,visible:true,tools:['rectangle','path']};p.params.api.updateParameters(p.selection);p.objectTreeSidebarPreferences={version:1,width:333,collapsed:false};p.saveObjectTreeSidebarPreferences();t.workspaces.setItem(`iqterminal:drawings:${id}:binance%3Aspot:BTCUSDT`,JSON.stringify({version:2,drawings:[{id:'spot-only',tool:'horizontal-line',paneIndex:0,points:[{time:p.candles.at(-1).t/1000,price:83000}],style:{color:'#8da9c1'}}]}));t.workspaces.saveCurrent();return{workspace:t.workspaces.active.id,id,config:structuredClone(p.selection)};});await page.evaluate(()=>(window as any).__terminal.workspaces.duplicate());await expect.poll(()=>page.evaluate(()=>(window as any).__terminal.stats().panels[0]?.cvd?.paneIndex??-1)).toBeGreaterThan(0);const copy=await page.evaluate(()=>{const t=(window as any).__terminal,p=[...t.panels.values()][0],id=p.diagnostics().id;return{id,config:p.selection,sidebar:p.objectTreeSidebarPreferences,spot:t.workspaces.getItem(`iqterminal:drawings:${id}:binance%3Aspot:BTCUSDT`)};});expect(copy.id).not.toBe(source.id);expect(copy.config.indicators).toEqual(source.config.indicators);expect(copy.config.composition).toEqual(source.config.composition);expect(copy.config.floatingDrawingToolbar.tools).toEqual(['rectangle','path']);expect(copy.sidebar).toMatchObject({width:333,collapsed:false});expect(JSON.parse(copy.spot).drawings[0].id).toBe('spot-only');
});

// Screenshots of the actual menu hierarchy, alongside the responsive footer captures.
test('workspace and widget menus retain the terminal styling and expose their task hierarchy',async({page})=>{
 await ready(page);const {selectTheme}=await import('./footer-actions');await workspace(page,'BTC Orderflow');await page.getByRole('button',{name:/^Workspace:/}).click();await page.getByRole('button',{name:'Pin BTC Orderflow',exact:true}).click();
 for(const theme of ['dark','light']){await selectTheme(page,theme);await page.getByRole('button',{name:/^Workspace:/}).click();await page.screenshot({path:`artifacts/workspaces-menu-${theme}.png`});await page.keyboard.press('Escape');await page.getByRole('button',{name:'Add Widget',exact:true}).click();await page.screenshot({path:`artifacts/workspaces-widgets-${theme}.png`});await page.keyboard.press('Escape');await page.getByRole('button',{name:'Application menu',exact:true}).click();await page.screenshot({path:`artifacts/workspaces-application-${theme}.png`});await page.keyboard.press('Escape');}
});

test('toolbar overflow and main pane controls follow a resized restored workspace',async({page})=>{
 await ready(page);
 await page.setViewportSize({width:540,height:720});
 const first=page.locator('.candle-panel').first();
 const cue=first.locator('.toolbar-overflow-cue');
 await expect(cue).toBeVisible();
 await page.evaluate(()=>{
  const t=(window as any).__terminal,w=t.workspaces,id=w.active.id;
  w.create('Empty',false);w.switchTo(id);
 });
 await expect(cue).toBeVisible();
 await expect(first.locator('.chart-toolbar .pane-layout-controls-toolbar')).toBeVisible();
 await page.setViewportSize({width:2200,height:900});
 await expect(cue).toBeHidden();
 await page.setViewportSize({width:540,height:720});
 await expect(cue).toBeVisible();
});

test('restored charts paint while awaiting a snapshot and recover on delivery',async({page})=>{
 await ready(page);
 await page.evaluate(()=>{
  const t=(window as any).__terminal,w=t.workspaces,id=w.active.id;
  w.create('Empty',false);
  const worker:Worker=t.feed.worker, receive=worker.onmessage!;
  const pending:MessageEvent[]=[];
  worker.onmessage=event=>{
   if(event.data.type==='snapshot'||event.data.type==='patch')pending.push(event);
   else receive.call(worker,event);
  };
  (window as any).releaseCandles=()=>{
   worker.onmessage=receive;
   for(const event of pending)receive.call(worker,event);
  };
  // Dispose one restored panel in the same task as its initial layout.
  const empty=w.active.id;
  w.switchTo(id);
  w.switchTo(empty);
  w.switchTo(id);
 });
 // A slow worker must not be needed to reveal the panel or size its plot.
 await page.waitForFunction(()=>{
  const panels=[...(window as any).__terminal.panels.values()];
  return panels.length>0&&panels.every(p=>{
   const plot=p.engine.chart.plotRect(p.engine.chart.primaryPaneIndex());
   return p.engine.barCount===0&&p.engine.stats.draws>0&&p.element.style.display!=='none'
    &&p.element.clientWidth>0&&plot?.width>0&&plot.height>0;
  });
 });
 await expect(page.locator('.candle-panel .chart-toolbar').first()).toBeVisible();
 await page.evaluate(()=>(window as any).releaseCandles());
 await page.waitForFunction(()=>[...(window as any).__terminal.panels.values()].every(p=>p.engine.barCount===5000));
});
