// Nachbau der Servicewelt für Tests und für die Entwicklung ohne Wärmepumpe.
// Die Seiten sind Mitschnitte eines echten ISG plus v12.1.2 (LWZ 304 Trend, 29.12.2026, Anlage im Leerlauf), gekürzt
// auf das Formular mit den Werten: fixtures/isg/, erzeugt mit make samples und make fixtures (scripts/samples.ts).
// Der Nachbau liefert sie aus und setzt nur ein, was save.php ändern würde: Sollwerte, Betriebsart, Schaltpaare.
// SELBST GEBAUT, weil der Mitschnitt es nicht enthält: die Zeilen für den laufenden Verdichter (compressor), die
// Fehlerliste mit Eintrag (errorRow), die Antworten von save.php, und dass die Anlagenseite einen neuen Sollwert
// sofort zeigt. Angenommen, nicht gesehen: Weitere Zeitfenster eines Tages stehen als weitere Zahlenpaare in values.
// Start: npm run mock (server/testing/run-mock.ts)
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import type { SaveField } from '../isg.ts';

export interface MockIsg {
  server: Server;
  /** Aktuelle Werte, wie sie save.php setzen würde */
  vals: Record<string, string>;
  /** Alle bisherigen save.php-Aufrufe */
  saves: SaveField[][];
  /** true: jede Anfrage endet mit HTTP 500 */
  down: boolean;
  /** Seiten (Wert von ?s=), die mit HTTP 500 enden, z. B. "4,0" */
  failing: string[];
  /** true: Verdichter und Heizen laufen (selbst gebaut, im Mitschnitt steht die Anlage) */
  compressor: boolean;
  /** Text der Fehlerliste, leer = keine Fehler */
  errorRow: string;
  /** Setzt Werte, Aufrufliste und Schalter auf den Anfang zurück */
  reset(): void;
  listen(port?: number): Promise<string>;
  close(): Promise<void>;
}

const fixture = (name: string): string => readFileSync(join(import.meta.dirname, 'fixtures/isg', `${name}.html`), 'utf8');
const PAGES = {
  start: fixture('start'),
  anlage: fixture('anlage'),
  waermepumpe: fixture('waermepumpe'),
  status: fixture('status'),
  fehler: fixture('fehler'),
  fachmann: fixture('fachmann'),
};
const SETTINGS = [fixture('settings-heizen'), fixture('settings-warmwasser'), fixture('settings-lueften')];
const PROGRAMS = [fixture('program-heizen'), fixture('program-warmwasser'), fixture('program-lueften')];

const UNUSED = '128;128';
const SETTING_VALUE = /jsvalues\['(\d+)'\]\['val'\]='([^']*)'/g;
// Ein Slider je Wochentag: erst die Schaltpaare als Zahlenreihe, dann die Felder, in die sie gespeichert werden
const SLIDER = /values:\s*\[([^\]]*)\]([\s\S]*?ids:\s*\[([^\]]*)\])/g;
const MODE_RADIO = /(<input type="radio"[^>]*name="val39s"[^>]*value="(\d+)")( checked="checked")?/g;
const fieldIds = (list: string): string[] => list.split(',').map((id) => id.replace(/["'\s]/g, ''));

/** Der Zustand, den der Mitschnitt zeigt: Sollwerte, Betriebsart und Schaltpaare, wie save.php sie setzen würde. */
const initial = (): Record<string, string> => {
  const v: Record<string, string> = {};
  for (const page of SETTINGS) for (const m of page.matchAll(SETTING_VALUE)) v[`val${m[1]}`] = m[2]!;
  for (const m of PAGES.start.matchAll(MODE_RADIO)) if (m[3]) v.val39 = m[2]!;
  for (const page of PROGRAMS) {
    for (const m of page.matchAll(SLIDER)) {
      const nums = m[1]!.split(',').map((n) => n.trim());
      fieldIds(m[3]!).forEach((id, i) => (v[id] = nums[i * 2 + 1] === undefined ? UNUSED : `${nums[i * 2]};${nums[i * 2 + 1]}`));
    }
  }
  return v;
};

const on = '<img height="15" src="./pics/ste-symbol_an-97b765.png" />';
const flagRow = (label: string): string => `  <tr class="odd">\n    <td class="key">${label}</td>\n    <td class="value">${on}</td>\n  </tr>\n`;
/** Setzt den Wert einer Zeile der Info-Tabellen, z. B. WW-SOLLTEMP. auf 46,0°C */
const withValue = (html: string, label: string, value: string): string => {
  const cell = new RegExp(`(<td class="key[^"]*">${label.replace(/\./g, '\\.')}</td>\\s*<td class="value[^"]*">)[^<]*`);
  return html.replace(cell, `$1${value}`);
};

export function createMock({ delayMs = 0 }: { delayMs?: number } = {}): MockIsg {
  const vals = initial();

  const start = (): string =>
    PAGES.start
      .replace(MODE_RADIO, (_, input: string, value: string) => `${input}${value === vals.val39 ? ' checked="checked"' : ''}`)
      .replace(/(<input type="hidden" id="val39"[^>]*value=")\d+/, `$1${vals.val39}`);
  const anlage = (): string => withValue(withValue(PAGES.anlage, 'RAUMSOLLTEMP. HK1', `${vals.val5}°C`), 'WW-SOLLTEMP.', `${vals.val17}°C`);
  const status = (): string =>
    mock.compressor
      ? PAGES.status.replace(/ *<tr[^>]*>\s*<td class="key">HEIZKREISPUMPE/, (row) => flagRow('VERDICHTER') + flagRow('HEIZEN') + row)
      : PAGES.status;
  const fehler = (): string =>
    mock.errorRow
      ? PAGES.fehler.replace(/<tbody>[\s\S]*<\/tbody>/, `<tbody><tr><td>1</td><td>${mock.errorRow}</td><td>26.12.26</td></tr></tbody>`)
      : PAGES.fehler;
  const settings = (page: string): string => page.replace(SETTING_VALUE, (_, n: string) => `jsvalues['${n}']['val']='${vals[`val${n}`]}'`);
  const program = (page: string): string =>
    page.replace(SLIDER, (_, _values, rest: string, ids: string) => {
      const pairs = fieldIds(ids)
        .map((id) => vals[id] ?? UNUSED)
        .filter((pair) => pair !== UNUSED);
      return `values: [${pairs.join(',').replaceAll(';', ',')}]${rest}`;
    });

  const routes: Record<string, () => string> = {
    '0': start,
    '1,0': anlage,
    '1,1': () => PAGES.waermepumpe,
    '2,0': status,
    '2,2': fehler,
    '2,3': () => PAGES.fachmann,
    '4,0': () => settings(SETTINGS[0]!),
    '4,1': () => settings(SETTINGS[1]!),
    '4,2': () => settings(SETTINGS[2]!),
    '3,0': () => program(PROGRAMS[0]!),
    '3,1': () => program(PROGRAMS[1]!),
    '3,2': () => program(PROGRAMS[2]!),
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://isg');
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      setTimeout(() => {
        if (mock.down || mock.failing.includes(url.searchParams.get('s') ?? '')) {
          res.writeHead(500).end('down');
          return;
        }
        if (req.method === 'POST' && url.pathname === '/save.php') {
          const fields = JSON.parse(new URLSearchParams(body).get('data') ?? '[]') as SaveField[];
          mock.saves.push(fields);
          const errors: Record<string, string> = {};
          for (const f of fields) {
            if (f.name in vals) vals[f.name] = f.value;
            else errors[f.name.replace('val', '')] = 'Unbekannter Wert';
          }
          const failed = Object.keys(errors).length > 0;
          res.writeHead(200, { 'content-type': 'text/html' });
          res.end(
            JSON.stringify(failed ? { success: false, message: 'Fehler beim Speichern', errors } : { success: true, message: 'Die Werte wurden gespeichert.' }),
          );
          return;
        }
        const make = routes[url.searchParams.get('s') ?? '0'];
        res.writeHead(make ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
        res.end(make ? make() : 'not found');
      }, delayMs);
    });
  });

  const mock: MockIsg = {
    server,
    vals,
    saves: [],
    down: false,
    failing: [],
    compressor: false,
    errorRow: '',
    reset: () => {
      for (const key of Object.keys(vals)) delete vals[key];
      Object.assign(vals, initial());
      Object.assign(mock, { down: false, failing: [], compressor: false, errorRow: '' });
      mock.saves.length = 0;
    },
    listen: (port = 0) =>
      new Promise((done) => {
        server.listen(port, '127.0.0.1', () => {
          const address = server.address();
          done(`http://127.0.0.1:${typeof address === 'object' && address ? address.port : port}`);
        });
      }),
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
  return mock;
}
