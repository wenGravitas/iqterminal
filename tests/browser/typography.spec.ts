import { expect, test } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

const FONTS = [
  ['default', 'Current default', ''],
  ['iosevka', 'Iosevka', 'Iosevka Web'],
  ['ibm-plex-mono', 'IBM Plex Mono', 'Basis Duo Mono Web'],
  ['terminus', 'Terminus', 'Basis Term Mono Web'],
  ['jetbrains-mono', 'JetBrains Mono', 'Basis Code Mono Web'],
  ['ibm-vga', 'IBM VGA / PxPlus', 'PxPlus IBM VGA8 Web'],
  ['share-tech-mono', 'Share Tech Mono', 'Basis Tech Mono Web'],
] as const;

async function openTypography(page: import('@playwright/test').Page) {
  await page.click('#application-menu');
  await page.click('#typography');
  return page.getByRole('dialog', { name: 'Typography settings', exact: true });
}

test('typography settings apply live, stay independent of theme, persist and keep feed state', async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  const fontRequests: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.url().includes('/fonts/')) fontRequests.push(new URL(request.url()).pathname); });
  await page.goto('/?fixture=1');
  await page.evaluate(() => localStorage.removeItem('basis.typography.v1'));
  await page.reload();
  await page.waitForFunction(() => Boolean((window as any).__terminal?.panels.size));
  await page.waitForTimeout(600);
  const before = await page.evaluate(() => {
    const panel = [...(window as any).__terminal.panels.values()][0] as any;
    return {
      bars: panel.diagnostics().bars,
      subscriptions: panel.feed.protocolDiagnostics().subscriptions,
      range: panel.engine.chart.timeScale.visibleRange(),
      axisFontSize: panel.engine.chart.theme().axisFontSize,
      interfaceSize: getComputedStyle(document.documentElement).getPropertyValue('--font-size-interface').trim(),
      marketSize: getComputedStyle(document.documentElement).getPropertyValue('--font-size-market-data').trim(),
    };
  });
  expect(fontRequests).toEqual([]);
  const dialog = await openTypography(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.typography-preview')).toContainText('BTCUSDT');
  await dialog.getByLabel('Interface font', { exact: true }).selectOption('iosevka');
  await dialog.getByLabel('Interface font size', { exact: true }).fill('14');
  await dialog.getByLabel('Market data font', { exact: true }).selectOption('jetbrains-mono');
  await dialog.getByLabel('Market data font size', { exact: true }).fill('13');
  await expect.poll(() => page.evaluate(() => document.fonts.check('12px "Iosevka Web"') && document.fonts.check('12px "Basis Code Mono Web"'))).toBe(true);
  const after = await page.evaluate(() => {
    const panel = [...(window as any).__terminal.panels.values()][0] as any;
    const scratch = document.createElement('canvas').getContext('2d')!;
    scratch.font = '11px ui-monospace, monospace';
    scratch.font = '11px ui-sans-serif, system-ui, sans-serif';
    return {
      bars: panel.diagnostics().bars,
      subscriptions: panel.feed.protocolDiagnostics().subscriptions,
      range: panel.engine.chart.timeScale.visibleRange(),
      axisFontSize: panel.engine.chart.theme().axisFontSize,
      interfaceSize: getComputedStyle(document.documentElement).getPropertyValue('--font-size-interface').trim(),
      marketSize: getComputedStyle(document.documentElement).getPropertyValue('--font-size-market-data').trim(),
      interfaceFont: getComputedStyle(document.documentElement).getPropertyValue('--font-interface').trim(),
      marketFont: getComputedStyle(document.documentElement).getPropertyValue('--font-market-data').trim(),
      canvasFont: scratch.font,
      headerFont: getComputedStyle(document.querySelector('#typography')!).fontFamily,
      stored: JSON.parse(localStorage.getItem('basis.typography.v1') ?? 'null'),
    };
  });
  expect(after.interfaceSize).toBe('14px');
  expect(after.marketSize).toBe('13px');
  expect(after.interfaceFont).toContain('Iosevka Web');
  expect(after.marketFont).toContain('Basis Code Mono Web');
  expect(after.canvasFont).toContain('Basis Code Mono Web');
  expect(after.headerFont).toContain('Iosevka Web');
  expect(fontRequests.some(path => path.includes('iosevka'))).toBe(true);
  expect(fontRequests.some(path => path.includes('jetbrains'))).toBe(true);
  expect(fontRequests.some(path => /ibm-plex|terminus|pxplus|share-tech/.test(path))).toBe(false);
  expect(after.axisFontSize).toBe(before.axisFontSize + 2);
  expect(after.bars).toBe(before.bars);
  expect(after.subscriptions).toEqual(before.subscriptions);
  expect(after.range).toEqual(before.range);
  expect(after.stored).toMatchObject({ interfaceFont: 'iosevka', interfaceSize: 14, marketFont: 'jetbrains-mono', marketSize: 13 });
  for (const themeName of ['terminal', 'ios'] as const) {
    await page.evaluate(name => { const theme = document.querySelector<HTMLSelectElement>('#theme')!; theme.value = name; theme.dispatchEvent(new Event('change', { bubbles: true })); }, themeName);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-size-interface').trim())).toBe('14px');
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('#commands')!).fontFamily)).toContain('Iosevka Web');
  }
  await page.evaluate(() => { const theme = document.querySelector<HTMLSelectElement>('#theme')!; theme.value = 'dark'; theme.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.reload();
  await page.waitForFunction(() => Boolean((window as any).__terminal?.panels.size));
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-size-market-data').trim())).toBe('13px');
  const restored = await openTypography(page);
  await expect(restored.getByLabel('Interface font', { exact: true })).toHaveValue('iosevka');
  await expect(restored.getByLabel('Market data font', { exact: true })).toHaveValue('jetbrains-mono');
  await restored.getByRole('button', { name: 'Reset all typography', exact: true }).click();
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-size-interface').trim())).toBe('11px');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('basis.typography.v1') ?? 'null'))).toEqual({ interfaceFont: 'default', interfaceSize: 11, marketFont: 'default', marketSize: 11, marketFollowsInterface: false });
  await restored.getByRole('button', { name: 'Done', exact: true }).click();
  expect(errors).toEqual([]);
});

test('captures every bundled font at 1366x768 and 1920x1080', async ({ page }) => {
  test.setTimeout(180000);
  await page.goto('/?fixture=1');
  await page.evaluate(() => localStorage.removeItem('basis.typography.v1'));
  await page.reload();
  await page.waitForFunction(() => Boolean((window as any).__terminal?.panels.size));
  await page.waitForTimeout(700);
  await mkdir('artifacts/typography-r1', { recursive: true });
  const captures: Array<{ font: string; label: string; viewport: string; file: string }> = [];
  for (const [width, height] of [[1366, 768], [1920, 1080]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    for (const [id, label, family] of FONTS) {
      const dialog = await openTypography(page);
      await dialog.getByLabel('Interface font', { exact: true }).selectOption(id);
      await dialog.getByLabel('Interface font size', { exact: true }).fill('13');
      await dialog.getByLabel('Market data font', { exact: true }).selectOption(id);
      await dialog.getByLabel('Market data font size', { exact: true }).fill('13');
      await dialog.getByRole('button', { name: 'Done', exact: true }).click();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(200);
      const rendered = await page.evaluate(family => {
        const scratch = document.createElement('canvas').getContext('2d')!;
        scratch.font = '11px ui-monospace, monospace';
        return {
          loaded: family ? document.fonts.check(`12px "${family}"`) : true,
          canvas: scratch.font,
          style: getComputedStyle(document.documentElement).getPropertyValue('--font-market-data').trim(),
        };
      }, family);
      expect(rendered.loaded, `${label} should load its local WOFF2`).toBe(true);
      expect(rendered.canvas, `${label} should drive canvas text`).toContain(family || 'ui-monospace');
      expect(rendered.style, `${label} should drive market data`).toContain(family || 'ui-monospace');
      const file = `artifacts/typography-r1/${id}-${width}x${height}.png`;
      await page.screenshot({ path: file });
      captures.push({ font: id, label, viewport: `${width}x${height}`, file });
    }
  }
  await writeFile('artifacts/typography-r1/font-comparison.json', JSON.stringify({
    evidence: 'Explicit development fixtures; screenshots for visual font inspection, not venue or performance acceptance.',
    clientSourceRevision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    clientWorkingTreeDirty: execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim().length > 0,
    captures,
  }, null, 2) + '\n');
});
