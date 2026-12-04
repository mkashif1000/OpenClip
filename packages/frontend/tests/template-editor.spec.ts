import { test, expect, type Page } from '@playwright/test';

async function openStudio(page: Page, query = '') {
  await page.goto(`/tests/template-editor.html${query}`);
  await expect(page.getByRole('region', { name: 'Settings' })).toBeVisible();
}

async function openSection(page: Page, label: string) {
  if (label === 'Templates') {
    await page.getByRole('button', { name: 'All kits with previews' }).first().click();
    return;
  }
  await page.getByRole('navigation', { name: 'Brand kit sections' }).getByRole('button', { name: label, exact: true }).click();
}
const state = (page: Page) => page.evaluate(() => (window as any).studio.state());
const saved = (page: Page) => page.evaluate(() => (window as any).studio.saved());

test('brand kits, caption looks, undo/redo, title, layout, auto edits, and custom kits all apply and show modified status', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openStudio(page);
  await expect(page.locator('video').first()).toBeVisible();

  // Pick a premade brand kit from the visual gallery.
  await openSection(page, 'Templates');
  await page.getByRole('button', { name: 'Use Blurred Frame', exact: true }).click();
  await expect.poll(async () => (await state(page)).clips.map((c: any) => c.edits?.layout)).toEqual(['boxed', 'boxed']);

  // Caption library + Reap collection + Edit caption style flow.
  await openSection(page, 'Captions');
  await expect.poll(() => page.getByRole('button', { name: /^Use caption style / }).count()).toBeGreaterThanOrEqual(100);
  await page.getByRole('tab', { name: 'Reap', exact: true }).click();
  await expect.poll(() => page.getByRole('button', { name: /^Use caption style / }).count()).toBe(66);
  await page.getByRole('button', { name: 'Use caption style Beasty', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle).toMatchObject({ preset: 'look', look_id: 'reap-beasty' });
  await page.screenshot({ path: info.outputPath('studio-reap-captions.png') });
  await page.getByRole('tab', { name: 'All', exact: true }).click();
  await page.getByRole('button', { name: 'Use caption style Comic', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle).toMatchObject({ preset: 'look', look_id: 'comic', font_name: 'Bangers' });
  await page.screenshot({ path: info.outputPath('studio-captions.png') });

  await page.getByRole('button', { name: 'Edit caption style', exact: true }).click();
  await page.getByRole('button', { name: /^Animation/ }).click();
  await page.getByRole('radiogroup', { name: 'Words on screen' }).getByRole('radio', { name: '1', exact: true }).click();
  const textSection = page.getByRole('button', { name: /^Text/ }).first();
  if (await textSection.getAttribute('aria-expanded') === 'false') await textSection.click();
  await page.getByLabel('Size value', { exact: true }).first().fill('90');
  await expect.poll(async () => (await state(page)).styles.subtitle).toMatchObject({ words_per_page: 1, font_size: 90 });
  await page.screenshot({ path: info.outputPath('studio-captions-edit.png') });

  // Undo walks back through the size change; redo restores.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle.font_size).not.toBe(90);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle.font_size).toBe(90);

  // KitStatus strip stays visible and shows the project is no longer using kit defaults.
  await expect(page.getByText(/changed in \d+ place/).first()).toBeVisible();

  // Back to presets and save a caption style; it shows under Yours.
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Save style', exact: false }).click();
  await page.getByLabel('Style name', { exact: true }).fill('My Comic');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Use caption style My Comic', exact: true })).toBeVisible();

  // Title style.
  await openSection(page, 'Text');
  // Ready-made looks come first, drawn on real shots like the shapes under them.
  await page.getByRole('radio', { name: 'Use the look Neon Pink', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.title).toMatchObject({ shadow_color: '#EC4899', font_name: 'Russo One' });

  // Layout: one section of layouts with real pictures; a frame for the whole video applies to every clip.
  await openSection(page, 'Layout');
  const frame = page.getByRole('switch', { name: 'Video in a frame' });
  if (await frame.isChecked()) await frame.click();
  await page.getByRole('button', { name: /2 people/ }).click();
  await expect.poll(async () => (await state(page)).styles.export.auto_layouts).toContain('split-2h');
  await frame.click();
  await page.getByRole('radio', { name: 'The whole video' }).click();
  await expect.poll(async () => (await state(page)).clips.map((c: any) => c.edits?.layout)).toEqual(['boxed', 'boxed']);
  await expect(page.getByRole('group', { name: 'Layouts' })).toHaveAttribute('disabled', '');
  await page.screenshot({ path: info.outputPath('studio-layout.png') });

  // Color & Filters tab replaces old Background label.
  await openSection(page, 'Color & Filters');
  await expect(page.getByRole('heading', { name: 'Filter', exact: true })).toBeVisible();

  // Auto edits grouped dropdowns.
  await openSection(page, 'Auto edits');
  await expect(page.getByText('Story', { exact: true })).toBeVisible();
  await expect(page.getByText('Camera and look', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('studio-auto-edits.png') });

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
  await expect.poll(async () => (await state(page)).clips[1].edits.layout).toBe('boxed');

  // Persisted to IndexedDB without a separate apply step.
  await expect.poll(async () => (await saved(page)).styles.subtitle.look_id).toBe('comic');
  const db = await saved(page);
  expect(db.templates.some((t: any) => t.name === 'Comic Studio' && t.layout === 'boxed')).toBe(true);
  expect(errors).toEqual([]);
});

test('phone layout and sample mode show real video footage without overflow', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await openStudio(page, '?sample');
  // Even without a project video, real sample footage renders in a live <video> player.
  await expect(page.locator('video').first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const v = document.querySelector('video');
    return !!v && v.readyState >= 2;
  })).toBe(true);
  // Clicking any Brand Kit in the left rail starts live playback (including across video swaps).
  await page.locator('aside[aria-label="Brand kits"]').getByRole('button', { name: /Podcast Shorts/ }).click();
  await expect.poll(() => page.evaluate(() => {
    const v = document.querySelector('video');
    return !!v && !v.paused && v.currentTime > 0.1;
  })).toBe(true);
  await page.locator('aside[aria-label="Brand kits"]').getByRole('button', { name: /Two Speakers/ }).click();
  await expect.poll(() => page.evaluate(() => {
    const v = document.querySelector('video');
    return !!v && v.src.includes('twoshot.mp4') && !v.paused && v.currentTime > 0.1;
  })).toBe(true);
  await page.locator('aside[aria-label="Brand kits"]').getByRole('button', { name: /Podcast Classic/ }).click();
  await expect.poll(() => page.evaluate(() => {
    const v = document.querySelector('video');
    return !!v && v.src.includes('studio.mp4') && !v.paused;
  })).toBe(true);
  await page.screenshot({ path: info.outputPath('studio-desktop-real-footage.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await openStudio(page, '?sample');
  await expect(page.locator('video').first()).toBeVisible();
  const preview = await page.getByRole('region', { name: 'Preview' }).boundingBox();
  expect(preview!.height).toBeGreaterThan(220);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await openSection(page, 'Captions');
  await page.getByRole('button', { name: 'Use caption style Sticker', exact: true }).click();
  await expect.poll(async () => (await state(page)).styles.subtitle).toMatchObject({ look_id: 'sticker' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('studio-mobile.png') });
});
