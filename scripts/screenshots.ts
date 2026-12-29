// Screenshots für die Homepage (site/public/shots/): der echte Dienst vor dem nachgebauten ISG (e2e/server.ts),
// aufgenommen mit Playwright. Die Werte sind die des Nachbaus, die Seite kennzeichnet sie als Beispieldaten.
// Aufruf: make site (baut vorher die App nach e2e/.build). Ohne Chromium von Playwright: CHROME_PATH=<Pfad>.
import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Browser, chromium, devices } from '@playwright/test';

const root = join(import.meta.dirname, '..');
const out = join(root, 'site/public/shots');
// Eigene Ports, damit ein laufendes make e2e (4173–4185) nicht stört; e2e/server.ts belegt port+1 und port+2 dazu
const port = 4273;
const base = `http://127.0.0.1:${port}`;

interface Shot {
  name: string;
  path: string;
  /** Überschrift, die erst mit Daten erscheint */
  ready: string;
}

const OVERVIEW: Shot = { name: 'overview', path: '/', ready: 'Wärmepumpe' };
const DESKTOP: Shot[] = [
  OVERVIEW,
  { name: 'history', path: '/verlauf', ready: 'Tageswerte und Arbeitszahl' },
  { name: 'control', path: '/steuern', ready: 'Betriebsart' },
  { name: 'programs', path: '/programme', ready: 'Zeitprogramme' },
];
const LOCALE = { locale: 'de-DE', timezoneId: 'Europe/Berlin' };

function startServer(): Promise<ChildProcess> {
  const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(root, 'e2e/server.ts')], {
    env: { ...process.env, E2E_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return new Promise((resolve, reject) => {
    server.stdout?.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('Testserver auf')) resolve(server);
    });
    server.once('exit', (code) => reject(new Error(`Testserver beendet (Code ${code})`)));
  });
}

async function shoot(browser: Browser, shot: Shot, file: string, options: Parameters<Browser['newContext']>[0]): Promise<void> {
  const context = await browser.newContext({ ...options, ...LOCALE });
  const page = await context.newPage();
  await page.goto(base + shot.path);
  await page.getByRole('heading', { name: shot.ready }).first().waitFor();
  // Der Kopf zeigt den Stand erst, wenn /api/state da ist; die Überschrift kann früher erscheinen. Ohne Daten wäre das
  // Bild leer: lieber laut scheitern (Zeitüberschreitung) als ein leeres Bild veröffentlichen.
  await page.getByText('warte auf Daten …').waitFor({ state: 'hidden', timeout: 15000 });
  await page.screenshot({ path: join(out, `${file}.jpg`), type: 'jpeg', quality: 70, animations: 'disabled' });
  console.log(`site/public/shots/${file}.jpg`);
  await context.close();
}

if (!existsSync(join(root, 'e2e/.build/index.html'))) throw new Error('Erst die App bauen: npx vite build --outDir ../e2e/.build --emptyOutDir');
mkdirSync(out, { recursive: true });
const server = await startServer();
const executablePath = process.env.CHROME_PATH;
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage'], ...(executablePath ? { executablePath } : {}) });
try {
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const shot of DESKTOP) {
      await shoot(browser, shot, `${shot.name}-${colorScheme}`, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, colorScheme });
      // Dasselbe Bild mit 720 px Breite fürs Telefon (srcset): spart dort zwei Drittel der Bytes
      await shoot(browser, shot, `${shot.name}-${colorScheme}-720`, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 0.5625, colorScheme });
    }
    await shoot(browser, OVERVIEW, `overview-mobile-${colorScheme}`, { ...devices['Pixel 7'], deviceScaleFactor: 2, colorScheme });
  }
} finally {
  await browser.close();
  server.kill();
}
