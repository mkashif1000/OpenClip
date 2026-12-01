import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const fixture = resolve('packages/frontend/tests/fixtures/grid.mp4');

async function openFixture(page: Page) {
  await page.goto('/tests/import-template.html');
  // Loaded projects land on the Clips panel (with "Video and setup" to view/edit setup steps).
  await expect(page.getByRole('heading', { name: /\d+ clips?$/ })).toBeVisible();
}

async function openSetupView(page: Page) {
  const btn = page.getByRole('button', { name: 'Video and setup', exact: true });
  if (await btn.isVisible()) await btn.click();
  await expect(page.locator('.advanced-import')).toBeVisible();
}

async function dropFiles(page: Page, files: Array<{ name: string; type: string; bytes: number[] }>) {
  const transfer = await page.evaluateHandle(items => {
    const data = new DataTransfer();
    for (const item of items) data.items.add(new File([new Uint8Array(item.bytes)], item.name, { type: item.type }));
    return data;
  }, files);
  await page.locator('.import-source-card').dispatchEvent('drop', { dataTransfer: transfer });
  await transfer.dispose();
}

async function expectContentFits(page: Page) {
  const violations = await page.locator('.advanced-import').evaluate(root => {
    const bounds = root.getBoundingClientRect();
    return [...root.querySelectorAll('button, select, textarea, .advanced-step-card, .advanced-side-panel, .import-source-card')]
      .filter(element => element.getClientRects().length)
      .filter(element => {
        const rect = element.getBoundingClientRect();
        return rect.left < bounds.left - 1 || rect.right > bounds.right + 1;
      })
      .map(element => element.getAttribute('aria-label') || element.className);
  });
  expect(violations).toEqual([]);
}

for (const width of [320, 390, 768, 1440]) {
  test(`empty and loaded Import layouts fit ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 1050 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openFixture(page);
    await page.evaluate(() => (window as any).importTest.emptyProject());
    await expect(page.getByRole('button', { name: 'Choose video', exact: true })).toBeVisible();
    await expect(page.locator('.advanced-step-card[data-state="pending"]')).toHaveCount(2);
    await expectContentFits(page);
    await page.screenshot({ path: info.outputPath(`import-empty-${width}.png`) });

    await openFixture(page);
    // Loaded project lands on the Clips panel with Export all, virality scores, and Edit buttons.
    await expect(page.getByRole('button', { name: /^Export all / })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await openSetupView(page);
    await expect(page.locator('.import-step-compact')).toHaveCount(3);
    await expectContentFits(page);
    await expect(page.getByRole('button', { name: 'Replace Video', exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath(`import-loaded-${width}.png`), fullPage: true });
  });
}

test('validates drops, imports once, and keeps SRT/JSON and provider controls working', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1050 });
  await openFixture(page);
  await page.evaluate(() => (window as any).importTest.emptyProject());
  await page.evaluate(() => (window as any).importTest.watchImports());
  const invalid = { name: 'notes.txt', type: 'text/plain', bytes: [65] };
  await dropFiles(page, [invalid]);
  await expect(page.getByRole('alert')).toContainText('Choose an MP4');
  await dropFiles(page, [invalid, invalid]);
  await expect(page.getByRole('alert')).toContainText('Choose MP4, MOV, MKV');
  expect(await page.evaluate(() => (window as any).importTest.importCalls())).toBe(0);
  await dropFiles(page, [{ name: 'recording.mp4', type: 'video/mp4', bytes: Array.from(readFileSync(fixture)) }]);
  await expect(page.getByRole('heading', { name: 'Video', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).importTest.importCalls())).toBe(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('.advanced-step-card[data-state="active"]')).toContainText('Get clips');
  await page.getByRole('button', { name: /AssemblyAI.*Cloud processing/ }).click();
  await expect(page.getByText('Audio is sent to AssemblyAI for transcription.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get clips', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: /AI On-device Whisper/ }).click();
  // Local speech model picker works and reveals language selector for multilingual models.
  await page.getByRole('combobox', { name: 'Local speech model', exact: true }).click();
  await page.getByRole('option', { name: /Whisper Base \(99 languages\)/ }).click();
  await page.getByRole('combobox', { name: 'Transcript language', exact: true }).click();
  await page.getByRole('option', { name: 'English', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Transcript language', exact: true })).toContainText('English');
  const srtChooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload SRT', exact: true }).click();
  await (await srtChooser).setFiles({ name: 'new-transcript.srt', mimeType: 'text/plain', buffer: Buffer.from('1\n00:00:00,000 --> 00:00:04,000\nA moment worth sharing.\n') });
  await expect(page.getByLabel('AI clip reply', { exact: true })).toBeVisible();
  await page.getByText('Or upload a JSON file instead').click();
  const jsonChooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose JSON File', exact: true }).click();
  await (await jsonChooser).setFiles({ name: 'clips.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify([{ title: 'First moment', start: '00:00:00', end: '00:00:04' }])) });
  await expect(page.getByRole('heading', { name: /1 clip$/ })).toBeVisible();
  expect(await page.evaluate(() => (window as any).importTest.importCalls())).toBe(3);
});

test('replacement shows progress, locks repeated drops, and saves only once', async ({ page }) => {
  await openFixture(page);
  await openSetupView(page);
  await page.evaluate(() => (window as any).importTest.watchImports('paused'));
  const video = { name: 'replacement.mp4', type: 'video/mp4', bytes: Array.from(readFileSync(fixture)) };
  await dropFiles(page, [video]);
  await expect(page.getByRole('progressbar', { name: 'video import progress' })).toHaveAttribute('aria-valuenow', '37');
  await expect(page.getByRole('button', { name: 'Replace Video', exact: true })).toBeDisabled();
  await dropFiles(page, [video]);
  expect(await page.evaluate(() => (window as any).importTest.importCalls())).toBe(1);
  await page.evaluate(() => (window as any).importTest.releaseImport());
  await expect(page.getByRole('button', { name: 'Replace Video', exact: true })).toBeEnabled();
  await expect(page.locator('.import-source-card .import-compact-summary')).toContainText('replacement.mp4');
  await expect(page.getByRole('progressbar', { name: 'video import progress' })).toHaveCount(0);
});

test('quota feedback retains the original source and allows retry', async ({ page }) => {
  await openFixture(page);
  await openSetupView(page);
  await page.evaluate(() => (window as any).importTest.watchImports('quota'));
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Replace Video', exact: true }).click();
  await (await chooser).setFiles(fixture);
  await expect(page.getByRole('alert')).toContainText('Browser storage is full.');
  await expect(page.getByRole('alert')).toContainText('1.00 GB');
  await expect(page.locator('.import-source-card .import-compact-summary')).toContainText('grid.mp4');
  await expect(page.getByRole('button', { name: 'Replace Video', exact: true })).toBeEnabled();
  await page.evaluate(() => (window as any).importTest.watchImports());
  const retry = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Replace Video', exact: true }).click();
  await (await retry).setFiles(fixture);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Replace Video', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => (window as any).importTest.importCalls())).toBe(1);
});
