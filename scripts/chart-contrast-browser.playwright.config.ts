import {defineConfig} from '@playwright/test';
import base from './trade-size-browser.playwright.config';
export default defineConfig({...base,reporter:[['list'],['json',{outputFile:'../artifacts/chart-contrast-refinement/browser-results.json'}]]});
