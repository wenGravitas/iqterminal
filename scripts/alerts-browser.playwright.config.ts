import base from '../playwright.config';
import { defineConfig } from '@playwright/test';
/** Explicit isolated service qualification; Pi startup/crypto checks need more than five seconds. */
export default defineConfig({
  ...base, testDir: '../tests/browser', globalSetup: './test-browser-i3-setup.mjs', webServer: undefined,
  timeout: 120000, expect: { timeout: 30000 },
  use: { ...base.use, baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:4198', actionTimeout: 15000, deviceScaleFactor: process.env.IQ_ALERTS_DPR === '2' ? 2 : 1 },
  reporter: [['list'], ['json', { outputFile: `../artifacts/alerts-r1-browser-${process.env.ALERTS_BROWSER_FIXTURE === '1' ? 'fixture' : 'regressions'}${process.env.IQ_ALERTS_DPR === '2' ? '-dpr2' : process.env.IQ_ALERTS_DESKTOP === '1' ? '-desktop' : ''}.json` }]],
});
