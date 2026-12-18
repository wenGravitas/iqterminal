import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {focusPiOwnedWindow,verifyPiForeground} from '../g02/pi-foreground.mjs';
const {chromium}=createRequire(resolve('package.json'))('@playwright/test');
const pi=process.env.IQ_G02_PI_LOCAL==='1';
const spaces=()=>JSON.parse(execFileSync('i3-msg',['-t','get_workspaces']));
export async function fixtureBrowser(){
 const original=pi?spaces().find(s=>s.focused)?.num:undefined;
 if(pi&&(!(original>0)||spaces().some(s=>s.num===9)))throw Error('Require empty workspace 9');
 const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:!pi,
  args:pi?['--class=IQTerminalG02','--name=IQTerminalG02','--ozone-platform=x11']:[]});
 let target;
 try{
  if(pi)execFileSync('i3-msg',['workspace number 9']);
  const gpu=await browser.newBrowserCDPSession();
  const renderer=(await gpu.send('SystemInfo.getInfo')).gpu.auxAttributes.glRenderer;
  await gpu.detach();
  return {
   version:()=>browser.version(),renderer,pi,
   async newPage(options){
    const page=await browser.newPage(options);
    if(pi)target=(await focusPiOwnedWindow()).targetWindow;
    return page;
   },
   async verify(){if(pi)await verifyPiForeground(true,target);},
   async close(){
    try{await browser.close();}
    finally{if(pi&&spaces().find(s=>s.focused)?.num===9)execFileSync('i3-msg',['workspace number '+original]);}
   }
  };
 }catch(e){
  await browser.close();
  if(pi&&spaces().find(s=>s.focused)?.num===9)execFileSync('i3-msg',['workspace number '+original]);
  throw e;
 }
}
