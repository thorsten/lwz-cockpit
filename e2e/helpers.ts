import { test as base, expect, type Page } from '@playwright/test';
import type { SaveField } from '../server/isg.ts';

const control = `http://127.0.0.1:${Number(process.env.E2E_PORT ?? 4173) + 2}`;

/** Schaltet das nachgebaute ISG um: reset = Ausgangszustand, down = nicht erreichbar, error = Eintrag in der Fehlerliste. */
export async function isg(action: 'reset' | 'down' | 'error'): Promise<void> {
  const res = await fetch(`${control}/${action}`, { method: 'POST' });
  expect(res.ok).toBe(true);
}

/** Alles, was die App seit dem letzten reset an save.php geschickt hat. */
export async function saves(): Promise<SaveField[][]> {
  return (await (await fetch(`${control}/saves`)).json()) as SaveField[][];
}

/** Bestätigt die Rückfragen der App ("in die Wärmepumpe schreiben?") und merkt sich deren Text. */
export function acceptDialogs(page: Page): string[] {
  const seen: string[] = [];
  page.on('dialog', (dialog) => {
    seen.push(dialog.message());
    void dialog.accept();
  });
  return seen;
}

// Jeder Test beginnt mit dem Ausgangszustand des nachgebauten ISG
export const test = base.extend<{ fresh: undefined }>({
  fresh: [
    async ({ page: _page }, use) => {
      await isg('reset');
      await use(undefined);
    },
    { auto: true },
  ],
});

export { expect };
