import { expect, isg, test } from './helpers.ts';

test('shows the plant with live values and the last day', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Wärmepumpe' }).locator('..')).toContainText('Automatik');
  await expect(page.getByText('EVU-Sperre, Schaltprogramm aktiv, Heizkreispumpe')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Außenluft' }).locator('..')).toContainText('7,6');
  await expect(page.getByRole('heading', { name: 'Warmwasser', exact: true }).locator('..')).toContainText('Soll 45,0 °C');
  await expect(page.getByText('0,51 kW')).toBeVisible();
  await expect(page.getByText('seit Inbetriebnahme 2,40')).toBeVisible();
  await expect(page.getByRole('img', { name: /Vorlauf, Rücklauf und Außentemperatur/ })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('reaches every page through the navigation and by address', async ({ page }) => {
  await page.goto('/');
  const pages: [link: string, path: string, heading: string][] = [
    ['Verlauf', '/verlauf', 'Verlauf'],
    ['Steuern', '/steuern', 'Steuern'],
    ['Programme', '/programme', 'Zeitprogramme'],
    ['Werte', '/werte', 'Alle Werte'],
  ];
  for (const [link, path, heading] of pages) {
    await page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: link }).click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Zeitprogramme' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Zeitprogramme' })).toBeVisible();
});

test('keeps the chosen colour scheme', async ({ page }) => {
  await page.goto('/');
  const paper = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await paper();
  await page.getByRole('button', { name: 'Farbschema: System' }).click();
  await page.getByRole('button', { name: 'Farbschema: Hell' }).click();
  await expect(page.getByRole('button', { name: 'Farbschema: Dunkel' })).toBeVisible();
  expect(await paper()).not.toBe(light);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Farbschema: Dunkel' })).toBeVisible();
  expect(await paper()).not.toBe(light);
});

test('history shows seven charts and the daily values', async ({ page }) => {
  await page.goto('/verlauf');
  await expect(page.getByRole('img', { name: /^Verlauf / })).toHaveCount(7);
  await expect(page.getByRole('row', { name: /9,3 kWh.*2,5 kWh.*5,7 kWh.*2,08/ })).toBeVisible();
  await page.getByRole('button', { name: '7 Tage' }).click();
  await expect(page.getByRole('button', { name: '7 Tage' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('img', { name: 'Verlauf Heizkreis' })).toBeVisible();
});

test('lists all values and warns when the heat pump reports an error or cannot be reached', async ({ page }) => {
  await isg('error');
  await page.goto('/werte');
  await expect(page.getByRole('table', { name: 'Wärmepumpe: Prozesswerte' })).toContainText('10,26 bar');
  await expect(page.getByRole('table', { name: 'Aktive Zustände' })).toContainText('Heizkreispumpe');
  await expect(page.getByRole('alert')).toContainText('Die Fehlerliste der Wärmepumpe hat einen Eintrag');
  await expect(page.getByRole('table', { name: 'Fehlerliste' })).toContainText('HD-Störung');

  await isg('down');
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('ISG nicht erreichbar: ISG antwortet mit HTTP 500');
});
