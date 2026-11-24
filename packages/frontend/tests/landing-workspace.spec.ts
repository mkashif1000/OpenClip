import { expect, test, type Page } from '@playwright/test';

async function headerFits(page: Page) {
  return page.locator('header').first().evaluate((header) => {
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

test('landing opens the workspace and the logo returns home', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Turn one podcast episode into a week of clips.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose a video' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Open workspace', exact: true }).click();
  const nav = page.getByRole('navigation', { name: 'Workspace' });
  await expect(nav).toBeVisible();
  for (const step of ['Import', 'Edit', 'Templates', 'Export']) {
    await expect(nav.getByRole('button', { name: new RegExp(step) })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: /Quick mode|Advanced mode/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'OpenClip home' }).click();
  await expect(page.getByRole('heading', { name: 'Turn one podcast episode into a week of clips.' })).toBeVisible();
  expect(errors).toEqual([]);
});

for (const width of [1440, 1024, 768, 390, 320]) {
  test(`landing and workspace headers fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    expect(await headerFits(page)).toEqual({ inside: true, overlap: false, pageFits: true });
    await page.getByRole('button', { name: 'Open workspace', exact: true }).click();
    await expect(page.getByRole('navigation', { name: 'Workspace' })).toBeVisible();
    expect(await headerFits(page)).toEqual({ inside: true, overlap: false, pageFits: true });
    // The projects drawer opens and closes from the header.
    await page.getByRole('button', { name: /^Projects/ }).click();
    await expect(page.getByRole('complementary', { name: 'Projects' })).toBeVisible();
    await page.getByRole('button', { name: 'Close projects' }).click();
    await expect(page.getByRole('complementary', { name: 'Projects' })).toHaveCount(0);
  });
}
