import { test, expect, type Page } from '@playwright/test';

async function openStudio(page: Page, query = '') {
  await page.goto(`/tests/template-editor.html${query}`);
  await expect(page.getByRole('region', { name: 'Settings' })).toBeVisible();
}

async function openSection(page: Page, label: string) {
  const panel = page.getByRole('region', { name: 'Settings' });
  const back = panel.getByRole('button', { name: 'Back to settings' });
  if (await back.isVisible()) await back.click();
  if (label === 'Templates') {
    await page.getByRole('button', { name: 'All kits with previews' }).click();
    return;
  }
  await panel.getByRole('button', { name: new RegExp(`^${label}`) }).click();
}
const state = (page: Page) => page.evaluate(() => (window as any).studio.state());
const saved = (page: Page) => page.evaluate(() => (window as any).studio.saved());

test('brand kits, caption looks, undo/redo, title, layout, and custom kits all apply and show modified status', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openStudio(page);
  await expect(page.locator('video').first()).toBeVisible();

  // Pick a premade brand kit from the gallery.
  await openSection(page, 'Templates');
  await page.getByRole('button', { name: 'Use Blurred Frame', exact: true }).click();
  await expect.poll(async () => (await state(page)).clips.map((c: any) => c.edits?.layout)).toEqual(['boxed', 'boxed']);

  // Caption library + controls.
  await openSection(page, 'Captions');
  await expect.poll(() => page.getByRole('button', { name: /^Use caption style / }).count()).toBeGreaterThanOrEqual(40);
  await page.getByRole('button', { name: 'Use caption style Comic', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle).toMatchObject({ preset: 'look', look_id: 'comic', font_name: 'Bangers' });
  await page.getByRole('button', { name: /^Animation/ }).click();
  await page.getByRole('radiogroup', { name: 'Words on screen' }).getByRole('radio', { name: '1', exact: true }).click();
  const textSection = page.getByRole('button', { name: /^Text/ }).first();
  if (await textSection.getAttribute('aria-expanded') === 'false') await textSection.click();
  await page.getByLabel('Size value', { exact: true }).first().fill('90');
  await expect.poll(async () => (await state(page)).styles.subtitle).toMatchObject({ words_per_page: 1, font_size: 90 });
  await page.screenshot({ path: info.outputPath('studio-captions.png') });

  // Undo walks back through the size change; redo restores.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle.font_size).not.toBe(90);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle.font_size).toBe(90);

  // Back to main settings list: KitStatus shows the project is no longer using kit defaults.
  await page.getByRole('button', { name: 'Back to settings' }).click();
  await expect(page.getByText(/not the kit’s default settings/)).toBeVisible();

  // Save a caption style; it shows under Yours.
  await openSection(page, 'Captions');
  await page.getByRole('button', { name: 'Save style', exact: false }).click();
  await page.getByLabel('Style name', { exact: true }).fill('My Comic');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use caption style My Comic', exact: true })).toBeVisible();

  // Title style.
  await openSection(page, 'Text on screen');
  await page.getByRole('button', { name: /^2\. Style/ }).click();
  await page.getByRole('button', { name: 'Use title style Neon Pink', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.title).toMatchObject({ shadow_color: '#EC4899', font_name: 'Russo One' });

  // Layout applies to every clip.
  await openSection(page, 'Layout and background');
  await page.getByRole('radio', { name: /Stacked/ }).click();
  await expect.poll(async () => (await state(page)).clips.map((c: any) => c.edits?.layout)).toEqual(['split-2h', 'split-2h']);

  // Save the whole brand kit, switch to another, then bring it back.
  await page.getByRole('button', { name: 'Save as kit' }).click();
  await page.getByLabel('Brand kit name', { exact: true }).fill('Comic Studio');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

  await page.getByLabel('Brand kit', { exact: true }).selectOption('pod_title_captions');
  await expect.poll(async () => (await state(page)).styles.subtitle.look_id).not.toBe('comic');

  await openSection(page, 'Templates');
  await page.getByRole('button', { name: 'Use Comic Studio', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle).toMatchObject({ look_id: 'comic', words_per_page: 1 });
  await expect.poll(async () => (await state(page)).clips[1].edits.layout).toBe('split-2h');

  // Persisted to IndexedDB without a separate apply step.
  await expect.poll(async () => (await saved(page)).styles.subtitle.look_id).toBe('comic');
  const db = await saved(page);
  expect(db.templates.some((t: any) => t.name === 'Comic Studio' && t.layout === 'split-2h')).toBe(true);
  expect(errors).toEqual([]);
});

test('phone layout keeps the preview visible and nothing overflows', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openStudio(page, '?sample');
  const preview = await page.getByRole('region', { name: 'Preview' }).boundingBox();
  expect(preview!.height).toBeGreaterThan(220);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await openSection(page, 'Captions');
  await page.getByRole('button', { name: 'Use caption style Sticker', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle).toMatchObject({ look_id: 'sticker' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('studio-mobile.png') });
});
