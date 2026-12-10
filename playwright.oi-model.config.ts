import {defineConfig} from '@playwright/test';
import {twoChartWorkspaceState} from './tests/browser/workspace-state';
const baseURL='http://127.0.0.1:4199';
export default defineConfig({testDir:'tests/browser',workers:1,testMatch:['oi-model.spec.ts','liquidation-map.spec.ts'],use:{baseURL,storageState:twoChartWorkspaceState(baseURL),viewport:{width:1366,height:768},launchOptions:{executablePath:'/usr/bin/chromium',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']}},webServer:{command:'pnpm exec vite preview --host 127.0.0.1 --port 4199 --strictPort --outDir /tmp/iq-oi-r2-ui',url:baseURL,reuseExistingServer:false},reporter:'list'});
