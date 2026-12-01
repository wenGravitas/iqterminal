import {test,expect} from '@playwright/test';
import {addIndicator} from './indicator-actions';
test.use({storageState:{cookies:[],origins:[]}});
test('historical positioning follows the chart viewport and cached pans avoid repeat history reads',async({page})=>{
 const now=Math.floor(Date.now()/60000)*60000,older:string[]=[];
 await page.context().routeWebSocket('**/*',s=>s.close());
 await page.route('**/market-data/**',async route=>{const u=new URL(route.request().url());if(u.pathname.endsWith('/native-candles'))return route.fulfill({json:{source:'binance-native-kline',candles:Array.from({length:1000},(_,i)=>({t:now-(999-i)*60000,o:100,h:102,l:99,c:101,v:1,revision:1,closed:i<999}))}});
  if(!u.pathname.endsWith('/net-positioning'))return route.fulfill({status:503,json:{error:'Explicit test fixture'}});
  const from=Number(u.searchParams.get('from')),to=Number(u.searchParams.get('to')),method=u.searchParams.get('method'),venues=u.searchParams.get('venues')!.split(',');if(to<now-4*3600000)older.push(u.href);
  const intervals=venues.map(venue=>({version:1,method,status:'available',venue,market:'perpetual',nativeSymbol:venue==='hyperliquid'?'BTC':'BTCUSDT',units:'BTC',startTimeMs:to-60000,endTimeMs:to-30000,attributionTimeMs:to-30000,resolutionMs:30000,direction:1,oiDeltaBtcDecimal:'1',netLongsBtcDecimal:'1',netShortsBtcDecimal:'0',unclassifiedBtcDecimal:'0',qualityFlags:[],provenance:{}}));return route.fulfill({json:{version:1,method,market:'perpetual',nativeSymbol:'BTC',units:'BTC',from,to,venues,intervals,truncated:false,feeds:{},unitVerification:{},pendingIntervals:0,history:'Explicit fixture',semantics:'estimated-side-activity-from-observed-open-interest'}});
 });
 await page.goto('/');await page.waitForFunction(()=>(window as any).__terminal?.stats().panels[0]?.bars>=1000);const panel=page.locator('.candle-panel').first();await addIndicator(panel,'Net Longs & Shorts');await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.engine.setRange({from:30,to:90});});await expect.poll(()=>older.length,{timeout:15000}).toBeGreaterThan(0);await page.waitForTimeout(2500);const before=older.length;await page.evaluate(()=>{const p=[...(window as any).__terminal.panels.values()][0] as any;p.engine.setRange({from:35,to:85});});await page.waitForTimeout(1500);expect(older.length).toBe(before);expect(new Set(older).size).toBe(older.length);
});
