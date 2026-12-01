import { expect, test, type Page } from '@playwright/test';

async function headerFits(page: Page) {
  const h = page.locator('header').first();
  if ((await h.count()) === 0 || !(await h.isVisible())) {
    return {
      inside: true,
      overlap: false,
      pageFits: await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    };
  }
  return h.evaluate((header) => {
    const els = [...header.querySelectorAll('button, a')].filter((el) => el.getClientRects().length);
    const rects = els.map((el) => el.getBoundingClientRect());
    return {
      inside: rects.every((r) => r.left >= 0 && r.right <= window.innerWidth + 0.5),
      overlap: rects.some((a, i) => rects.slice(i + 1).some((b) =>
        a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1)),
      pageFits: document.documentElement.scrollWidth <= window.innerWidth,
    };
  });
}

test('landing opens the sidebar workspace with Home, Projects, Library, Brand kit, Models, API keys', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Turn one long video into a week of clips.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose a video' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Open workspace', exact: true }).click();

  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toBeVisible();
  for (const label of ['Home', 'Projects', 'Library', 'Brand kit', 'Models', 'API keys']) {
    await expect(nav.getByRole('button', { name: label, exact: true })).toBeVisible();
  }
  // No old top workspace tab bar.
  await expect(page.getByRole('navigation', { name: 'Workspace' })).toHaveCount(0);
  // Clean Home shows link input and Upload video button.
  await expect(page.getByRole('button', { name: 'Upload video' })).toBeVisible();

  // Navigate to Models Manager and verify hardware profiles + English-only models.
  await nav.getByRole('button', { name: 'Models', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Model profiles' })).toBeVisible();
  await expect(page.getByText('Recommended for this computer')).toBeVisible();

  // Navigate to API keys and Brand kit.
  await nav.getByRole('button', { name: 'API keys', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'API keys', exact: true })).toBeVisible();
  await nav.getByRole('button', { name: 'Brand kit', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Brand kit', exact: true })).toBeVisible();

  expect(errors).toEqual([]);
});

for (const width of [1440, 1024, 768, 390, 320]) {
  test(`landing and workspace fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    expect(await headerFits(page)).toEqual({ inside: true, overlap: false, pageFits: true });
    await page.getByRole('button', { name: 'Open workspace', exact: true }).click();
    if (width >= 1024) {
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    } else {
      await expect(page.getByRole('button', { name: 'Open menu', exact: true })).toBeVisible();
      expect(await headerFits(page)).toEqual({ inside: true, overlap: false, pageFits: true });
      await page.getByRole('button', { name: 'Open menu', exact: true }).click();
      await expect(page.getByRole('complementary', { name: 'Sidebar' })).toBeVisible();
      await page.getByRole('button', { name: 'Close menu', exact: true }).click();
      await expect(page.getByRole('complementary', { name: 'Sidebar' })).toHaveCount(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
