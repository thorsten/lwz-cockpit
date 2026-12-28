// Testserver für Playwright und Lighthouse: der echte Dienst mit gebauter Oberfläche vor dem nachgebauten ISG
// (server/testing/mock-isg.ts), dazu ein kleiner Steuerkanal, über den die Tests den Nachbau umschalten.
// Mit E2E_SOURCE=foehn steht der Dienst stattdessen vor dem nachgebauten Föhn (server/testing/mock-foehn.ts), ohne Steuerkanal.
// Aufruf: node e2e/server.ts   (npm run e2e und npm run lighthouse starten ihn selbst)
import { createServer } from 'node:http';
import { join } from 'node:path';
import { createApp, loadConfig } from '../server/app.ts';
import { createFoehnMock } from '../server/testing/mock-foehn.ts';
import { createMock } from '../server/testing/mock-isg.ts';
import type { Entry } from '../shared/types.ts';

const port = Number(process.env.E2E_PORT ?? 4173);
const foehn = process.env.E2E_SOURCE === 'foehn';
const mock = createMock();
const upstream = foehn ? await createFoehnMock().listen(port + 1) : await mock.listen(port + 1);
const app = createApp({
  ...loadConfig(foehn ? { SOURCE: 'foehn', FOEHN_URL: upstream } : {}),
  isgUrl: upstream,
  port,
  dataDir: ':memory:',
  webDir: process.env.E2E_BUILD ?? join(import.meta.dirname, '.build'),
  log: () => undefined,
});

// SELBST GEBAUT: ein Tag Verlauf, damit die Diagramme etwas zeigen. Die Kurven sind ausgedacht (Sägezahn, Sinus).
const now = Math.floor(Date.now() / 1000);
const sample = (key: string, value: number): Entry => ({ key, page: key.split('.')[0] ?? '', group: 'E2E', label: key, unit: '', value });
for (let t = now - 86400; t < now - 120; t += 300) {
  const phase = (t % 7200) / 7200;
  const flow = phase < 0.6 ? 30 + phase * 20 : 42 - phase * 12;
  app.store.record(t, '2000-01-01', [
    sample('anlage.vorlauftemp', flow),
    sample('anlage.ruecklauftemp', flow - 3.4),
    sample('anlage.aussentemperatur', 2 + 6 * Math.sin(t / 13750)),
    sample('anlage.ww_isttemp', 47 - ((t % 43200) / 43200) * 8),
    sample('berechnet.heizleistung', phase < 0.6 ? 5.3 : 0),
  ]);
}

await app.start();
await app.poll(true);

if (foehn) {
  console.log(`Testserver auf http://127.0.0.1:${port}`);
} else {
  // Nach dem Umschalten alles neu lesen, auch Fehlerliste, Einstellungen und Programme (sonst nur alle zehn Minuten)
  const refresh = (): Promise<void> => app.poll(true);

  // Steuerkanal: POST /reset, POST /down, POST /error; GET /saves liefert alle save.php-Aufrufe
  createServer((req, res) => {
    const answer = (data: unknown): void => void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    if (req.url === '/saves') return answer(mock.saves);
    if (req.url === '/reset') mock.reset();
    if (req.url === '/down') mock.down = true;
    if (req.url === '/error') mock.errorRow = 'HD-Störung';
    refresh().then(
      () => answer({ ok: true }),
      (err: unknown) => answer({ ok: false, error: String(err) }),
    );
  }).listen(port + 2, '127.0.0.1', () => console.log(`Testserver auf http://127.0.0.1:${port}`));
}
