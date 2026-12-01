/** Public UI observation only; no application source extraction. */
import{chromium}from'@playwright/test';import{writeFile}from'node:fs/promises';
import{verifyHeadedBrowser}from'./test-browser-i3-setup.mjs';
verifyHeadedBrowser({headless:true});const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,chromiumSandbox:true,args:['--ozone-platform=headless']});
try{const page=await browser.newPage({viewport:{width:1920,height:1080}}),requests=[];let phase='initial',opened=0;
 page.on('requestfinished',async request=>{if(['fetch','xhr'].includes(request.resourceType())){const response=await request.response();requests.push({phase,ms:opened?Date.now()-opened:null,url:request.url().split('?')[0],status:response?.status(),sizes:await request.sizes().catch(()=>null)});}});
 await page.goto('https://dmcharts.com/chart/',{waitUntil:'domcontentloaded',timeout:30000});await page.getByText('Indicators',{exact:true}).filter({visible:true}).first().click();
 phase='indicator';opened=Date.now();await page.getByText('Liquidation Heatmap V2 (model)',{exact:true}).filter({visible:true}).click();await page.keyboard.press('Escape');await page.waitForTimeout(15000);await page.screenshot({path:'artifacts/liquidation-heatmap-r1/reference-loaded.png'});
 const text=(await page.locator('body').innerText()).slice(0,5000);phase='pan';await page.mouse.move(900,400);await page.mouse.down();await page.mouse.move(1250,400,{steps:15});await page.mouse.up();await page.waitForTimeout(3000);
 phase='zoom';await page.mouse.move(900,400);await page.mouse.wheel(0,500);await page.waitForTimeout(5000);await page.screenshot({path:'artifacts/liquidation-heatmap-r1/reference-navigation.png'});
 await writeFile('artifacts/liquidation-heatmap-r1/reference-public-ui.json',JSON.stringify({kind:'public-reference-headless-Pi-observation',text,requests,limitations:'Wait-based screenshots do not measure exact complete heatmap paint or model equivalence.'},null,2));
}finally{await browser.close();}
