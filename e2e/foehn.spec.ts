import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('shows the plant from Föhn readings', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Warmwasser', exact: true }).locator('..')).toContainText('Soll 45,0 °C');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.goto('/werte');
  await expect(page.getByRole('table', { name: 'Wärmepumpe: Prozesswerte' })).toContainText('17,89 bar');
  await expect(page.getByRole('table', { name: 'Wärmepumpe: Wärmemenge' })).toContainText('11,92 kWh');
  await expect(page.getByRole('table', { name: 'Aktive Zustände' })).toContainText('Verdichter');
  await expect(page.getByRole('table', { name: 'Föhn: sGlobal' })).toContainText('relHumidity');
  // -60 °C heißt: kein Fühler angeschlossen
  await expect(page.getByRole('table', { name: 'Föhn: sGlobal' }).getByRole('row', { name: /collectorTemp/ })).toContainText('–');
  await expect(page.getByRole('table', { name: 'Föhn: sGlobal' })).not.toContainText('-60');
});

test('shows setpoints and programs but lets nobody change them', async ({ page }) => {
  await page.goto('/steuern');
  await expect(page.getByText('Mit Föhn läuft die App nur lesend.')).toBeVisible();
  await expect(page.getByText(/Von Föhn gelesen um/)).toBeVisible();
  await expect(page.getByRole('status', { name: 'Warmwassertemp. tag' })).toHaveText('45,0 °C');
  await expect(page.getByRole('button', { name: 'Warmwassertemp. tag erhöhen' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Änderungen speichern' })).toBeDisabled();

  await page.goto('/programme');
  await expect(page.getByRole('heading', { name: 'Zeitprogramme' })).toBeVisible();
  await expect(page.getByText('Mit Föhn läuft die App nur lesend.')).toBeVisible();
  await expect(page.getByRole('button', { name: /speichern$/ })).toBeDisabled();
});

for (const scheme of ['light', 'dark'] as const) {
  for (const [path, ready] of [
    ['/steuern', 'Betriebsart'],
    ['/werte', 'Alle Werte'],
  ] as const) {
    test(`${path} has no accessibility violations with Föhn (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(path);
      await expect(page.getByRole('heading', { name: ready })).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    });
  }
}
