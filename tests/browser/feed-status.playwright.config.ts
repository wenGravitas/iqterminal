import base from '../../playwright.config';
import {defineConfig} from '@playwright/test';
export default defineConfig({...base,testDir:'.',testMatch:['connection-status.spec.ts'],workers:1,
 globalSetup:'../../scripts/test-browser-i3-setup.mjs',outputDir:'../../artifacts/feed-status-browser',
 use:{...base.use,baseURL:'http://127.0.0.1:5187',headless:true,launchOptions:{...base.use?.launchOptions,args:[...(base.use?.launchOptions?.args??[]).filter(a=>!a.startsWith('--ozone-platform=')),'--ozone-platform=headless']}},
 webServer:{command:'VITE_DIAGNOSTICS=1 pnpm exec vite --host 127.0.0.1 --port 5187 --strictPort',cwd:new URL('../../',import.meta.url).pathname,url:'http://127.0.0.1:5187',reuseExistingServer:false},
 reporter:[['list']],
});
