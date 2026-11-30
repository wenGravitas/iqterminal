import base from './trading-layout.playwright.config';
import {defineConfig} from '@playwright/test';
export default defineConfig({...base,testMatch:['lighter-onboarding.spec.ts'],outputDir:'../../artifacts/lighter-onboarding-browser',use:{...base.use,baseURL:'http://127.0.0.1:5189'},webServer:{command:'VITE_DIAGNOSTICS=1 pnpm exec vite --host 127.0.0.1 --port 5189 --strictPort',cwd:new URL('../../',import.meta.url).pathname,url:'http://127.0.0.1:5189',reuseExistingServer:false},reporter:[['list']]});
