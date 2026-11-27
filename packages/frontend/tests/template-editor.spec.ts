import { test, expect, type Page } from '@playwright/test';

async function openStudio(page: Page, query = '') {
  await page.goto(`/tests/template-editor.html${query}`);
  await expect(page.getByRole('region', { name: 'Template controls' })).toBeVisible();
}
/** Open a group of the Customize panel (Captions, Headline, Video, Sound, Brand), or go back to the gallery. */
async function tab(page: Page, name: string) {
  const panel = page.getByRole('region', { name: 'Template controls' });
  if (name === 'Templates') { const back = panel.getByRole('button', { name: 'All templates' }); if (await back.isVisible()) await back.click(); return; }
  const customize = panel.getByRole('button', { name: 'Customize this look' });
  if (await customize.isVisible()) await customize.click();
  const label = ({ Title: 'Headline', Layout: 'Video' } as Record<string, string>)[name] ?? name;
  const head = panel.getByRole('region', { name: label, exact: true }).getByRole('button', { name: new RegExp(`^${label}`) }).first();
  if (await head.getAttribute('aria-expanded') !== 'true') await head.click();
}
const state = (page: Page) => page.evaluate(() => (window as any).studio.state());
const saved = (page: Page) => page.evaluate(() => (window as any).studio.saved());

test('templates, caption looks, undo/redo, title, layout and saved templates all apply to the project', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openStudio(page);
  await expect(page.locator('video').first()).toBeVisible();

  // A ready-made template sets the look and every clip's layout.
  await page.getByRole('button', { name: 'Use Blurred Frame', exact: true }).click();
  await expect.poll(async () => (await state(page)).clips.map((c: any) => c.edits?.layout)).toEqual(['boxed', 'boxed']);
  await expect(page.getByRole('button', { name: 'Use Blurred Frame', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // Caption library + controls.
  await tab(page, 'Captions');
  await expect.poll(() => page.getByRole('button', { name: /^Use caption style / }).count()).toBeGreaterThanOrEqual(40);
  await page.getByRole('button', { name: 'Use caption style Comic', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle).toMatchObject({ preset: 'look', look_id: 'comic', font_name: 'Bangers' });
  // Sections open and close on their own (opening one leaves the others open).
  await page.getByRole('button', { name: /^Animation/ }).click();
  await page.getByRole('radiogroup', { name: 'Words on screen' }).getByRole('radio', { name: '1', exact: true }).click();
  const textSection = page.getByRole('button', { name: /^Text/ }).first();
  if (await textSection.getAttribute('aria-expanded') === 'false') await textSection.click();
  await page.getByLabel('Size value', { exact: true }).first().fill('90');
  await expect.poll(async () => (await state(page)).styles.subtitle).toMatchObject({ words_per_page: 1, font_size: 90 });
  await page.screenshot({ path: info.outputPath('studio-captions.png') });

  // Undo walks back through the size and the words-per-page change; redo restores.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle.font_size).not.toBe(90);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle.font_size).toBe(90);

  // Save a caption style; it shows under Yours.
  await page.getByRole('button', { name: 'Save style', exact: false }).click();
  await page.getByLabel('Style name', { exact: true }).fill('My Comic');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use caption style My Comic', exact: true })).toBeVisible();

  // Title text for this clip, and a title style.
  await tab(page, 'Title');
  await page.getByRole('button', { name: /^2\. Style/ }).click();
  await page.getByRole('button', { name: 'Use title style Neon Pink', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.title).toMatchObject({ shadow_color: '#EC4899', font_name: 'Russo One' });

  // Layout applies to every clip.
  await tab(page, 'Layout');
  await page.getByRole('region', { name: 'Video', exact: true }).getByRole('radio', { name: /Stacked/ }).click();
  await expect.poll(async () => (await state(page)).clips.map((c: any) => c.edits?.layout)).toEqual(['split-2h', 'split-2h']);

  // Save the whole look as a template, change it, then bring it back.
  await tab(page, 'Templates');
  await page.getByRole('button', { name: 'Save as my template' }).click();
  await page.getByLabel('Template name', { exact: true }).fill('Comic Studio');
  await page.getByRole('button', { name: 'Save template', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Saved');
  await page.getByRole('button', { name: 'Use Podcast Classic', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle.look_id).not.toBe('comic');
  await page.getByRole('button', { name: 'Use Comic Studio', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle).toMatchObject({ look_id: 'comic', words_per_page: 1 });
  await expect.poll(async () => (await state(page)).clips[1].edits.layout).toBe('split-2h');

  // Everything is saved to the project without an apply step.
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
  await tab(page, 'Captions');
  await page.getByRole('button', { name: 'Use caption style Sticker', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle.look_id).toBe('sticker');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('studio-mobile.png') });
});
