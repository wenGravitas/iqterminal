import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
import {addWidget,selectTheme} from './footer-actions';

test('public Lighter ETH ticker receives genuine new native prints',async({page})=>{
 test.skip(process.env.IQ_LIGHTER_PUBLIC!=='1','Explicit public venue qualification only; no fixture fallback');test.setTimeout(90000);
 await page.goto('/');await addWidget(page,'Trade Ticker');await selectTheme(page,'dark');const ticker=page.locator('.trade-ticker');
 await ticker.getByRole('button',{name:'Select Lighter ticker market',exact:true}).click();const picker=page.getByRole('dialog',{name:'Ticker market',exact:true});await picker.getByRole('combobox',{name:'Search chart markets'}).fill('ETH');await picker.locator('[data-market-id="lighter:perpetual:0:USDC"] .chart-market-pick').click();
 await expect(ticker.locator('.ticker-row').first()).toContainText('ETH',{timeout:30000});await expect(ticker.locator('.ticker-status')).toContainText('live');const first=await ticker.locator('.ticker-row').first().getAttribute('data-execution-id');await expect.poll(()=>ticker.locator('.ticker-row').first().getAttribute('data-execution-id'),{timeout:30000}).not.toBe(first);
 const evidence=await page.evaluate(()=>{const panel=[...(window as any).__terminal.tickers.values()][0];return {checkedAt:new Date().toISOString(),mode:'genuine public mainnet; no fixture transport',...panel.diagnostics(),rows:[...document.querySelectorAll('.trade-ticker .ticker-row')].slice(0,5).map(row=>({id:(row as HTMLElement).dataset.executionId,text:row.textContent}))};});
 await writeFile('artifacts/lighter-ticker-public.json',JSON.stringify(evidence,null,2)+'\n');
});
