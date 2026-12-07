import { readFile } from 'node:fs/promises';
import { test, expect } from '@playwright/test';
import { addWidget } from './footer-actions';

test('Jacktar Sound Lab edits, previews, exports and restores a custom sound and event rule', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?fixture=1&fixtureTime=now');
  await page.waitForFunction(() => Boolean((window as any).__terminal));
  expect(await page.evaluate(() => (window as any).__terminal.fixture)).toBe(true);

  await addWidget(page, 'Sound Lab');
  const lab = page.getByLabel('Jacktar Sound Lab', { exact: true });
  const status = lab.locator('.sound-lab-status');
  const presets = lab.getByRole('combobox', { name: 'Sound preset', exact: true });
  await expect(presets).toBeVisible();
  await expect(lab.getByRole('img', { name: 'Generated waveform preview', exact: true })).toBeVisible();
  await expect.poll(() => lab.locator('.sound-lab-wave-meta').innerText()).toContain('samples');

  await lab.getByRole('button', { name: 'New', exact: true }).click();
  await lab.getByLabel('Preset name', { exact: true }).fill('R1 browser tone');
  await lab.getByLabel('Waveform', { exact: true }).selectOption('5');
  await lab.getByLabel('Duration', { exact: true }).evaluate(element => {
    const input = element as HTMLInputElement;
    input.value = input.max;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect.poll(async () => {
    const meta = await lab.locator('.sound-lab-wave-meta').innerText();
    const samples = Number(meta.match(/([\d,]+) samples/)?.[1]?.replaceAll(',', ''));
    return Number.isFinite(samples) ? samples : 0;
  }).toBeGreaterThan(0);
  const waveformMeta = await lab.locator('.sound-lab-wave-meta').innerText();
  const durationSeconds = Number(waveformMeta.match(/^([\d.]+) s/)?.[1]);
  const sampleCount = Number(waveformMeta.match(/([\d,]+) samples/)?.[1]?.replaceAll(',', ''));
  expect(durationSeconds).toBeLessThanOrEqual(4);
  expect(sampleCount).toBeLessThanOrEqual(128_000);

  await lab.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(status).toContainText('Saved R1 browser tone');
  const presetId = await presets.inputValue();

  const exportPromise = page.waitForEvent('download');
  await lab.getByRole('button', { name: 'Export', exact: true }).click();
  const download = await exportPromise;
  expect(download.suggestedFilename()).toBe('r1-browser-tone.jacktar.json');
  const exportedPath = await download.path();
  expect(exportedPath).not.toBeNull();
  const exported = await readFile(exportedPath!, 'utf8');
  expect(JSON.parse(exported)).toMatchObject({ version: 1, schemaVersion: 1, synth: 'zzfx', factory: false, name: 'R1 browser tone' });

  await lab.getByLabel('Import preset or sound pack', { exact: true }).setInputFiles({
    name: download.suggestedFilename(),
    mimeType: 'application/json',
    buffer: Buffer.from(exported),
  });
  await expect(status).toContainText('Imported 1 preset');
  await expect(presets.locator('option').filter({ hasText: 'R1 browser tone copy' })).toHaveCount(1);

  const rulesSection = lab.locator('details').filter({ hasText: 'Event to sound rules' });
  await rulesSection.locator('summary').click();
  const buyRule = lab.locator('.sound-lab-rule').filter({ hasText: 'Buy tick' });
  await buyRule.getByLabel('Buy tick preset', { exact: true }).selectOption(presetId);
  await buyRule.getByLabel('Enable Buy tick', { exact: true }).uncheck();
  await expect.poll(() => page.evaluate(() => {
    const value = JSON.parse(localStorage.getItem('basis.sound-lab.rules.v1') ?? '{}');
    return value.rules?.['trade-buy'];
  })).toMatchObject({ presetId, enabled: false });

  const mixerSection = lab.locator('details').filter({ hasText: 'Mixer & audio output' });
  await mixerSection.locator('summary').click();
  await mixerSection.getByRole('button', { name: 'Enable audio', exact: true }).click();
  await expect(mixerSection.getByRole('button', { name: 'Audio enabled', exact: true })).toBeVisible();
  await presets.selectOption(presetId);
  await lab.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(status).toContainText('Previewing R1 browser tone');
  await expect.poll(() => page.evaluate(() => (window as any).__terminal.audioEngine.diagnostics().voices)).toBeGreaterThan(0);

  await page.reload();
  await expect(page.getByLabel('Jacktar Sound Lab', { exact: true })).toHaveCount(1);
  const restored = page.getByLabel('Jacktar Sound Lab', { exact: true });
  await expect(restored.getByRole('combobox', { name: 'Sound preset', exact: true }).getByRole('option', { name: 'R1 browser tone', exact: true })).toHaveCount(1);
  const restoredBuyRule = restored.locator('details').filter({ hasText: 'Event to sound rules' }).locator('.sound-lab-rule').filter({ hasText: 'Buy tick' });
  await restored.locator('details').filter({ hasText: 'Event to sound rules' }).locator('summary').click();
  await expect(restoredBuyRule.getByLabel('Enable Buy tick', { exact: true })).not.toBeChecked();
  await expect(restoredBuyRule.getByLabel('Buy tick preset', { exact: true })).toHaveValue(presetId);
  expect(errors).toEqual([]);
});
