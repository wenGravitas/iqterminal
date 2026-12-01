import{writeFile,readFile}from'node:fs/promises';
import{test as base,expect,type Page}from'@playwright/test';
import{foregroundSelected,verifyForegroundWindow,placeOwnedForegroundWindow}from'../../scripts/heatmap-foreground';
export{expect,foregroundSelected};
export const test=base.extend<{foregroundGuard:void}>({foregroundGuard:[async({page},use,testInfo)=>{
 if(!foregroundSelected()){await use();return;}
 const browserSession=await page.context().browser()!.newBrowserCDPSession();
 const processes=await browserSession.send('SystemInfo.getProcessInfo'),browserPid=processes.processInfo.find(p=>p.type==='browser')?.id;
 if(!browserPid)throw Error('Cannot verify owned foreground browser PID');
 await expect.poll(()=>{try{placeOwnedForegroundWindow(browserPid);return 'verified';}catch(error){return String(error);}},{timeout:10000}).toBe('verified');
 await page.waitForTimeout(1000);const placement=verifyForegroundWindow();
 const gpu=await browserSession.send('SystemInfo.getInfo');await browserSession.detach();
 const command=(await readFile(`/proc/${browserPid}/cmdline`,'utf8')).split('\0');
 const sandboxFlags=command.filter(a=>/sandbox/.test(a));if(sandboxFlags.includes('--no-sandbox'))throw Error('Browser sandbox disabled; refuse acceptance');
 const environment={placement,browserPid,sandboxFlags,gpu:gpu.gpu,browser:page.context().browser()!.version(),hardware:gpu.gpu.auxAttributes};
 await testInfo.attach('foreground-environment',{body:JSON.stringify(environment),contentType:'application/json'});
 const name=process.env.IQ_HEATMAP_ARTIFACT;if(!name||!/^[a-z0-9-]+$/.test(name))throw Error('Explicit foreground artifact name required');
 await writeFile(`artifacts/liquidation-heatmap-r1/${name}-environment.json`,JSON.stringify(environment,null,2));
 let failure:unknown;const timer=setInterval(()=>{try{verifyForegroundWindow(placement.windowId);}catch(error){failure??=error;}},1000);
 try{await use();if(failure)throw failure;verifyForegroundWindow(placement.windowId);}
 finally{clearInterval(timer);}
 },{auto:true}]});

/** Use RAF timestamps for both endpoints; mixing performance.now() with the
 * first callback timestamp can otherwise produce a negative first interval. */
export async function navigationFrames(page:Page,range:{from:number;to:number}){return page.evaluate(async r=>{const p=[...(window as any).__terminal.panels.values()][0] as any,result:number[]=[];let previous=await new Promise<number>(resolve=>requestAnimationFrame(resolve));for(let i=0;i<20;i++){const trim=1+i%5;p.engine.setRange({from:r.from+trim,to:r.to-trim});await new Promise<void>(resolve=>requestAnimationFrame(at=>{result.push(at-previous);previous=at;resolve();}));}return result;},range);}
