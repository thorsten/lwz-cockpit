import { acceptDialogs, expect, saves, test } from './helpers.ts';

test('changes two settings with one write and shows what the heat pump took', async ({ page }) => {
  const dialogs = acceptDialogs(page);
  await page.goto('/steuern');
  await page.getByRole('button', { name: 'Warmwasser Tag erhöhen' }).click();
  await page.getByRole('button', { name: 'Warmwasser Tag erhöhen' }).click();
  await page.getByRole('button', { name: 'Stufe Tag erhöhen' }).click();
  await expect(page.getByRole('status', { name: 'Warmwasser Tag' })).toHaveText('46,0 °C');
  await page.getByRole('button', { name: 'Änderungen speichern' }).click();
  await expect(page.getByText('Gespeichert')).toBeVisible();
  expect(dialogs).toEqual(['Diese Werte in die Wärmepumpe schreiben?\n\nWarmwasser Tag: 46,0 °C\nStufe Tag: 3']);
  expect(await saves()).toEqual([
    [
      { name: 'val17', value: '46,0' },
      { name: 'val82', value: '3' },
    ],
  ]);
  await expect(page.getByRole('button', { name: 'Änderungen speichern' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Stufe Tag erhöhen' })).toBeDisabled();

  // Der Dienst fragt das ISG nach dem Schreiben gleich neu ab; die Übersicht zeigt den Sollwert, sobald das durch ist
  await expect(async () => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Warmwasser', exact: true }).locator('..')).toContainText('Soll 46,0 °C', { timeout: 1000 });
  }).toPass();
});

test('switches the mode', async ({ page }) => {
  acceptDialogs(page);
  await page.goto('/steuern');
  await expect(page.getByRole('button', { name: 'Automatik' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Warmwasser', exact: true }).click();
  await expect(page.getByText('Betriebsart: Warmwasser')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Warmwasser', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(await saves()).toEqual([[{ name: 'val39', value: '5' }]]);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Wärmepumpe' }).locator('..')).toContainText('Warmwasser');
});

test('edits a weekly program and keeps it after a reload', async ({ page }) => {
  acceptDialogs(page);
  await page.goto('/programme');
  await page.getByRole('button', { name: 'Lüfterprogramm' }).click();
  await expect(page.getByLabel('Montag Fenster 1 Beginn')).toHaveValue('24');
  await page.getByLabel('Montag Fenster 1 Beginn').selectOption('07:30');
  await page.getByRole('group', { name: 'Montag' }).getByRole('button', { name: 'Zeitfenster hinzufügen' }).click();
  await page.getByRole('button', { name: 'Montag auf alle Tage übertragen' }).click();
  await page.getByRole('button', { name: 'Lüfterprogramm speichern' }).click();
  await expect(page.getByText('Gespeichert')).toBeVisible();
  const [fields] = await saves();
  expect(fields).toHaveLength(21);
  expect(fields?.slice(0, 3)).toEqual([
    { name: 'val328', value: '30;88' },
    { name: 'val329', value: '92;96' },
    { name: 'val330', value: '128;128' },
  ]);

  await page.reload();
  await page.getByRole('button', { name: 'Lüfterprogramm' }).click();
  await expect(page.getByLabel('Sonntag Fenster 2 Ende')).toHaveValue('96');
});
