import base from '../../playwright.config';
import {defineConfig} from '@playwright/test';
export default defineConfig({...base,testDir:'.',testMatch:['hyperliquid-trading.spec.ts','trading-foundation.spec.ts'],workers:1,
 globalSetup:'../../scripts/test-browser-i3-setup.mjs',outputDir:'../../artifacts/trading-layout-browser',
 use:{...base.use,baseURL:'http://127.0.0.1:5188',headless:true,launchOptions:{...base.use?.launchOptions,args:[...(base.use?.launchOptions?.args??[]).filter(a=>!a.startsWith('--ozone-platform=')),'--ozone-platform=headless']}},
 webServer:{command:'VITE_DIAGNOSTICS=1 pnpm exec vite --host 127.0.0.1 --port 5188 --strictPort',cwd:new URL('../../',import.meta.url).pathname,url:'http://127.0.0.1:5188',reuseExistingServer:false},reporter:[['list']],
});
