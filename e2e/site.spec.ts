import { readFileSync } from 'node:fs';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const REPO = 'https://github.com/thorsten/lwz-cockpit';
const PAGES = ['/', '/imprint.html', '/privacy.html'];

/** Scrollt einmal durch die Seite, damit auch die Bilder mit loading="lazy" laden. */
async function scrollThrough(page: Page): Promise<void> {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 400) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 50));
    }
  });
}

test('introduces the app, looks for testers and shows how to start', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'LWZ Cockpit' })).toBeVisible();
  await expect(page.getByText('So far tested on one LWZ 304 Trend. Looking for testers.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Report your plant' })).toHaveAttribute('href', `${REPO}/issues/new?template=plant-report.yml`);
  const compose = page.getByRole('region', { name: 'compose.nas.yaml' });
  await expect(compose).toContainText('image: ghcr.io/thorsten/lwz-cockpit:latest');
  await expect(compose).toContainText("READ_ONLY: 'false'");
  await expect(page.getByRole('link', { name: `v${version}` })).toHaveAttribute('href', `${REPO}/releases/tag/v${version}`);
  await expect(page.getByText('Example data from a simulated plant').first()).toBeVisible();
  await expect(page.getByRole('contentinfo')).toContainText('Not affiliated with Stiebel Eltron.');
});

test('buttons show their text in light and dark', async ({ page }) => {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/');
    for (const name of ['Get started', 'Report your plant']) {
      const link = page.getByRole('link', { name, exact: true }).last();
      const [color, background] = await link.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
      expect(color, `${name} (${scheme})`).not.toBe(background);
    }
  }
});

test('every screenshot loads and has a description', async ({ page }) => {
  await page.goto('/');
  await scrollThrough(page);
  const images = page.locator('.shot img:visible');
  // Hero, drei Kacheln und das Telefon: fünf sichtbare Bilder je Farbschema
  expect(await images.count()).toBe(5);
  for (const img of await images.all()) {
    await expect(img).toHaveAttribute('alt', /\S/);
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  }
});

test('loads only the screenshots of the current colour scheme', async ({ page }) => {
  const shots: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/shots/')) shots.push(req.url().split('/shots/')[1] ?? '');
  });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await scrollThrough(page);
  expect(shots.filter((s) => s.includes('-dark'))).toEqual([]);
  expect(shots).toContain('overview-light.jpg');
});

test('a phone gets the small screenshots, a desktop the large ones', async ({ browser, baseURL }) => {
  for (const [viewport, deviceScaleFactor, small] of [
    [{ width: 412, height: 839 }, 1.75, true],
    [{ width: 1280, height: 800 }, 1, false],
  ] as const) {
    const context = await browser.newContext({ viewport, deviceScaleFactor, colorScheme: 'light', ...(baseURL ? { baseURL } : {}) });
    const page = await context.newPage();
    const shots: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/shots/') && !req.url().includes('mobile')) shots.push(req.url().split('/shots/')[1] ?? '');
    });
    await page.goto('/');
    await scrollThrough(page);
    expect(shots.length, `${viewport.width}px`).toBe(4);
    expect(
      shots.every((s) => s.endsWith('-720.jpg')),
      `${viewport.width}px: ${shots.join(', ')}`,
    ).toBe(small);
    await context.close();
  }
});

test('loads nothing from other hosts', async ({ page, baseURL }) => {
  const foreign: string[] = [];
  page.on('request', (req) => {
    if (new URL(req.url()).origin !== new URL(baseURL ?? '').origin && !req.url().startsWith('data:')) foreign.push(req.url());
  });
  for (const path of PAGES) {
    await page.goto(path);
    await scrollThrough(page);
  }
  expect(foreign).toEqual([]);
});

test('footer leads to imprint and privacy and back', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Impressum' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Impressum' })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('Information according to § 5 DDG');
  await expect(page.getByRole('main')).toContainText('Hermann-Hesse-Straße 16');
  await expect(page.getByRole('main')).toContainText('thorsten@rinne.info');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('GitHub Pages');
  await expect(page.getByRole('main')).toContainText('no cookies');
  await page.getByRole('link', { name: 'LWZ Cockpit home' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'LWZ Cockpit' })).toBeVisible();
});

test('the theme switch also switches the screenshots and is remembered', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  // Hero: <picture>, der Browser wählt das Bild; Kacheln: zwei Bilder, CSS blendet eins aus
  const hero = page.getByRole('figure', { name: /Overview/ }).locator('img');
  const heroSrc = (): Promise<string> => hero.evaluate((el: HTMLImageElement) => el.currentSrc);
  const tile = page.getByRole('figure').filter({ hasText: 'History.' });
  await expect.poll(heroSrc).toContain('overview-light.jpg');
  await expect(tile.locator('img.shot-light')).toBeVisible();
  const toggle = page.getByRole('button', { name: /^Colour scheme/ });
  await expect(toggle).toHaveAccessibleName('Colour scheme: System');
  await toggle.click();
  await expect(toggle).toHaveAccessibleName('Colour scheme: Light');
  await toggle.click();
  await expect(toggle).toHaveAccessibleName('Colour scheme: Dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(heroSrc).toContain('overview-dark.jpg');
  await expect(tile.locator('img.shot-dark')).toBeVisible();
  await expect(tile.locator('img.shot-light')).toBeHidden();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(heroSrc).toContain('overview-dark.jpg');
  // Zurück auf System: Das System ist hell, also wieder das helle Bild
  await toggle.click();
  await expect(toggle).toHaveAccessibleName('Colour scheme: System');
  await expect.poll(heroSrc).toContain('overview-light.jpg');
});

test('works without JavaScript', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, ...(baseURL ? { baseURL } : {}) });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'LWZ Cockpit' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Colour scheme/ })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'compose.nas.yaml' })).toBeVisible();
  await context.close();
});

test('the theme switch takes its place before JavaScript runs, so nothing jumps', async ({ browser, baseURL }) => {
  const heights: number[] = [];
  for (const javaScriptEnabled of [false, true]) {
    const context = await browser.newContext({ javaScriptEnabled, viewport: { width: 412, height: 839 }, ...(baseURL ? { baseURL } : {}) });
    const page = await context.newPage();
    await page.goto('/');
    heights.push(await page.locator('body > header').evaluate((el) => el.getBoundingClientRect().height));
    await context.close();
  }
  expect(heights[1]).toBe(heights[0]);
});

test('fits a phone screen without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 839 });
  for (const path of PAGES) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

for (const scheme of ['light', 'dark'] as const) {
  for (const path of PAGES) {
    test(`${path} has no accessibility violations (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(path);
      await scrollThrough(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    });
  }
}
