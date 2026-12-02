import { defineConfig } from '@playwright/test';
export default defineConfig({
  globalSetup: './scripts/test-browser-i3-setup.mjs', testDir: 'tests/browser',
  testMatch: /(?:unified-settings.*|lazy-settings|drawing-tools|drawing-label-interaction)\.spec\.ts/, workers: 1, timeout: 90000,
  use: { baseURL: process.env.IQ_SETTINGS_URL ?? 'http://127.0.0.1:4198', viewport: { width: 1366, height: 900 },
    headless: true, launchOptions: { executablePath: '/usr/bin/chromium', chromiumSandbox: true,
      args: ['--ozone-platform=headless', '--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } }, reporter: 'list',
});
