import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/auto-split.html');
  await expect.poll(() => page.evaluate(() => !!(window as any).splitFixture)).toBe(true);
});

test('layout choices persist, enable centred captions and lock during processing', async ({ page }) => {
  await page.getByText('Layouts in your videos', { exact: true }).click();
  const layouts = page.getByRole('group', { name: 'Layouts your videos have' });
  const two = layouts.getByRole('button', { name: /2 people/ });
  // The same switches as the brand kit: captions-in-the-middle shows once a split layout is on.
  const captions = page.getByRole('switch', { name: 'Captions in the middle while split' });
  const tracking = page.getByRole('switch', { name: /Follow the speaker/ });
  await expect(two).toHaveAttribute('aria-pressed', 'false');
  await expect(captions).toHaveCount(0);
  await expect(tracking).not.toBeChecked();
  await two.click();
  await expect(two).toHaveAttribute('aria-pressed', 'true');
  await captions.click();
  await expect(captions).toHaveAttribute('aria-checked', 'true');
  await expect(tracking).not.toBeChecked();
  await expect.poll(() => page.evaluate(async () => (await (window as any).splitFixture.saved()).auto_split_center_captions)).toBe(true);
  await expect.poll(() => page.evaluate(async () => (await (window as any).splitFixture.saved()).auto_layouts)).toEqual(['split-2h']);
  await two.click();
  await expect(captions).toHaveCount(0);
  await expect.poll(() => page.evaluate(async () => (await (window as any).splitFixture.saved()).auto_split_center_captions)).toBe(true);
  await two.click();
  await page.evaluate(() => (window as any).splitFixture.processing(true));
  await expect(page.locator('[aria-disabled="true"]').filter({ has: layouts })).toHaveCount(1);
});

test('screen share is its own choice and also enables the shared caption switch', async ({ page }) => {
  await page.getByText('Layouts in your videos', { exact: true }).click();
  const layouts = page.getByRole('group', { name: 'Layouts your videos have' });
  const screen = layouts.getByRole('button', { name: /Screen share/ });
  const two = layouts.getByRole('button', { name: /2 people/ });
  const captions = page.getByRole('switch', { name: 'Captions in the middle while split' });
  await expect(screen).toHaveAttribute('aria-pressed', 'false');
  await screen.click();
  await expect(two).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('switch', { name: /Follow the speaker/ })).not.toBeChecked();
  await captions.click();
  await expect.poll(() => page.evaluate(async () => (await (window as any).splitFixture.saved()).auto_split_screen_share)).toBe(true);
  await expect.poll(() => page.evaluate(async () => (await (window as any).splitFixture.saved()).auto_layouts)).toEqual(['screen']);
  await two.click(); await screen.click();
  await expect(captions).toBeVisible();
  await two.click();
  await expect(captions).toHaveCount(0);
  await expect.poll(() => page.evaluate(async () => (await (window as any).splitFixture.saved()).auto_split_center_captions)).toBe(true);
});

test('optional real screen-share reference detects inset and full document', async ({ page }, testInfo) => {
  test.skip(!process.env.OPENCLIP_SCREEN_REFERENCE, 'Set OPENCLIP_SCREEN_REFERENCE to a local screenshot; never copy it into the repo.');
  test.setTimeout(90_000);
  await page.route('**/tests/screen-reference.png', route => route.fulfill({ path: process.env.OPENCLIP_SCREEN_REFERENCE!, contentType: 'image/png' }));
  const { result, detections, preview } = await page.evaluate(() => (window as any).splitFixture.reference('/tests/screen-reference.png'));
  expect(detections.length).toBe(1);
  expect(result, JSON.stringify(detections)).not.toBeNull();
  expect(result.webcam.x).toBeLessThan(.1);
  expect(result.webcam.y).toBeGreaterThan(.55);
  expect(result.crops[0].x).toBeGreaterThan(.37);
  expect(result.crops[0].w).toBeLessThan(.3);
  expect(result.crops[0].x).toBeLessThanOrEqual(.397);
  expect(result.crops[0].x + result.crops[0].w).toBeGreaterThanOrEqual(.644);
  expect(result.splitRatio).toBe(.6);
  await writeFile(testInfo.outputPath('screen-share-preview.png'), Buffer.from(preview.split(',')[1], 'base64'));
});

for (const offscreen of [false, true]) {
  test(`stacked crops and actual seam-centered captions (${offscreen ? 'OffscreenCanvas' : 'HTMLCanvas'})`, async ({ page }) => {
    const result = await page.evaluate(offscreen => (window as any).splitFixture.render({ offscreen }), offscreen);
    expect(result.top).toEqual([180, 20, 20]);
    expect(result.bottom).toEqual([20, 40, 180]);
    expect(Math.abs(result.captionCenter - 320)).toBeLessThanOrEqual(2);
    expect(result.unchanged).toBe(true);
  });
}

for (const duo of [false, true]) {
  test(`caption position restores immediately and supports wrapping (duo=${duo})`, async ({ page }) => {
    const results = await page.evaluate(duo => {
      const f = (window as any).splitFixture.render;
      const text = 'everyone can learn something new today';
      return { split: f({ duo, text }), normal: f({ duo, text, split: false }),
        off: f({ duo, text, center: false }), stale: f({ duo, text, mismatch: true }),
        hidden: f({ duo, enabled: false }) };
    }, duo);
    expect(Math.abs(results.split.captionCenter - 320)).toBeLessThanOrEqual(2);
    expect(results.normal.captionCenter).toBeGreaterThan(430);
    expect(results.off.captionCenter).toEqual(results.normal.captionCenter);
    expect(results.stale.captionCenter).toEqual(results.normal.captionCenter);
    expect(results.hidden.captionCenter).toBeNull();
    expect(Object.values(results).every((result: any) => result.unchanged)).toBe(true);
  });
}
