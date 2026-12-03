import base from '../playwright.config';
import {defineConfig} from '@playwright/test';
const baseURL=process.env.PLAYWRIGHT_BASE_URL??'http://127.0.0.1:4202';
export default defineConfig({...base,testDir:'../tests/browser',globalSetup:'./test-browser-i3-setup.mjs',webServer:undefined,timeout:180000,expect:{timeout:30000},use:{...base.use,baseURL,actionTimeout:30000,deviceScaleFactor:process.env.IQ_TSIZE_DPR==='2'?2:1},reporter:[['list'],['json',{outputFile:`../artifacts/trade-size-r1/browser-${process.env.IQ_TSIZE_DPR==='2'?'dpr2':'functional'}.json`}]]});
