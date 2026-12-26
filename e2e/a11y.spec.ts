import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from './helpers.ts';

const pages: [path: string, ready: string][] = [
  ['/', 'Wärmepumpe'],
  ['/verlauf', 'Tageswerte und Arbeitszahl'],
  ['/steuern', 'Betriebsart'],
  ['/programme', 'Zeitprogramme'],
  ['/werte', 'Alle Werte'],
];

for (const scheme of ['light', 'dark'] as const) {
  for (const [path, ready] of pages) {
    test(`${path} has no accessibility violations (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(path);
      await expect(page.getByRole('heading', { name: ready })).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    });
  }
}
