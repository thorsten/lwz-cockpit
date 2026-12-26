// Nachbau der Servicewelt-Seiten für Tests und für die Entwicklung ohne Wärmepumpe.
// SELBST GEBAUT: Aufbau und Beispielwerte stammen von einem echten ISG plus v12.1.2 (LWZ 304 Trend, 26.12.2026),
// die Seiten sind aber von Hand auf das gekürzt, was die Parser lesen. Es sind keine mitgeschnittenen Antworten.
// Start: npm run mock (server/testing/run-mock.ts)
import { createServer, type Server } from 'node:http';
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
  /** true: Verdichter und Heizen laufen */
  compressor: boolean;
  /** Text der Fehlerliste, leer = keine Fehler */
  errorRow: string;
  /** Setzt Werte, Aufrufliste und Schalter auf den Anfang zurück */
  reset(): void;
  listen(port?: number): Promise<string>;
  close(): Promise<void>;
}

const MODES: [number, string][] = [
  [11, 'AUTOMATIK'],
  [1, 'BEREITSCHAFT'],
  [3, 'TAGBETRIEB'],
  [4, 'ABSENKBETRIEB'],
  [5, 'WARMWASSER'],
  [14, 'HANDBETRIEB'],
  [0, 'NOTBETRIEB'],
];
const DAY_NAMES = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const PROGRAM_START: Record<number, string> = { 238: '0;96', 298: '16;88', 328: '24;88' };

const initial = (): Record<string, string> => {
  const v: Record<string, string> = {
    val39: '11',
    val5: '20,0',
    val7: '21,0',
    val58: '10,0',
    val54: '32,0',
    val17: '45,0',
    val161: '45,0',
    val102: '10,0',
    val101: '44,0',
    val82: '2',
    val83: '1',
    val84: '0',
    val85: '3',
    val188: '1',
  };
  for (const [first, range] of Object.entries(PROGRAM_START)) {
    for (let d = 0; d < 7; d++) for (let i = 0; i < 3; i++) v[`val${Number(first) + d * 3 + i}`] = i === 0 ? range : '128;128';
  }
  return v;
};
const row = (k: string, v: string, cls: string): string => ` <tr class="${cls}">\n <td class="key">${k}</td>\n <td class="value">${v}</td>\n </tr>\n`;
const table = (title: string, rows: [string, string][]): string =>
  `<div class="span-11 append-1" style="float:left"><table class="info"><tr><th colspan="2" class="round-top">${title}</th></tr>${rows.map(([k, v], i) => row(k, v, i % 2 ? 'odd' : 'even')).join('')}</table></div>`;
const on = '<img height="15" src="./pics/ste-symbol_an-97b765.png" />';
const wrap = (content: string): string =>
  `<html><body><form id="werte" ><div id="content">\n${content}\n </div> </form><div id="footer"><p id="versionsNummer">v12.1.2</p></div></body></html>`;

export function createMock({ delayMs = 0 }: { delayMs?: number } = {}): MockIsg {
  const vals = initial();

  const anlage = (): string =>
    wrap(
      table('RAUMTEMPERATUR', [
        ['RAUMISTTEMP. HK1', '20,0°C'],
        ['RAUMSOLLTEMP. HK1', `${vals.val5}°C`],
        ['RAUMFEUCHTE HK1', '0,0%'],
      ]) +
        table('HEIZEN', [
          ['AUSSENTEMPERATUR', '-1,8°C'],
          ['ISTWERT HK1', '39,6°C'],
          ['SOLLWERT HK1', '26,6°C'],
          ['VORLAUFTEMP.', '42,1°C'],
          ['R&Uuml;CKLAUFTEMP.', '38,7°C'],
          ['DRUCK HEIZKREIS', '1,7bar'],
          ['VOLUMENSTROM', '22,5l/min'],
        ]) +
        table('WARMWASSER', [
          ['WW-ISTTEMP.', '40,5°C'],
          ['WW-SOLLTEMP.', `${vals.val17}°C`],
        ]) +
        table('LÜFTEN', [
          ['ZULUFT IST LÜFTERDREHZAHL', '41Hz'],
          ['ZULUFT SOLL VOLUMENSTROM', '162m³/h'],
          ['ABLUFT IST LÜFTERDREHZAHL', '26Hz'],
          ['ABLUFT SOLL VOLUMENSTROM', '162m³/h'],
        ]) +
        table('WÄRMEERZEUGER', [['HEIZSTUFE', '2']]) +
        table('ENERGIEMANAGEMENT', [['EMI-OK', on]]),
    );
  const waermepumpe = (): string =>
    wrap(
      table('PROZESSWERTE', [
        ['HEISSGASTEMP.', '76,9°C'],
        ['HOCHDRUCK', '17,89bar'],
        ['NIEDERDRUCK', '4,60bar'],
        ['VERDAMPFERTEMP.', '4,6°C'],
        ['VERFLÜSSIGERTEMP.', '40,6°C'],
        ['FORTLUFT IST LÜFTERDREHZAHL', '18Hz'],
      ]) +
        table('WÄRMEMENGE', [
          ['WM HEIZEN TAG', '11,919kWh'],
          ['WM HEIZEN SUMME', '54,390MWh'],
          ['WM WW TAG', '9,084kWh'],
          ['WM WW SUMME', '32,387MWh'],
          ['WM WRG TAG', '8,996kWh'],
        ]) +
        table('LEISTUNGSAUFNAHME', [
          ['P HEIZUNG TAG', '4,147kWh'],
          ['P HEIZUNG SUMME', '20,726MWh'],
          ['P WW TAG', '4,383kWh'],
          ['P WW SUMME', '15,395MWh'],
        ]) +
        table('LAUFZEITEN', [
          ['VERDICHTER HEIZEN', '11269h'],
          ['VERDICHTER WW', '6597h'],
          ['ELEKTR. NE HEIZEN', '813h'],
        ]),
    );
  const status = (): string =>
    wrap(
      table('ANLAGENSTATUS', [['EVU-SPERRE', on]]) +
        table('BETRIEBSSTATUS', [
          ['SCHALTPROGRAMM AKTIV', on],
          ...(mock.compressor
            ? ([
                ['VERDICHTER', on],
                ['HEIZEN', on],
              ] as [string, string][])
            : []),
          ['HEIZKREISPUMPE', on],
        ]),
    );
  const fachmann = (): string =>
    wrap(
      table('PROZESSWERTE', [
        ['Lüfter (PRZ)', '60%'],
        ['AUSSENTEMPERATUR', '-1,9°C'],
        ['ÖFFNUNG EXV', '22,7%'],
      ]) +
        table('ANALYSE', [
          ['ÜBERH. VERD. IST', '5,6K'],
          ['P-FAKTOR', '9,86'],
        ]),
    );
  const fehler = (): string => wrap(mock.errorRow ? `<table><tr><td>1</td><td>${mock.errorRow}</td><td>26.12.26</td></tr></table>` : '<h3>KEINE FEHLER</h3>');

  const start =
    (): string => `<html><body><ul class="second"><li><a href="?s=4,3">ENERGIEMANAGEMENT</a></li><li><a href="?s=4,4">ZEIT/DATUM</a></li></ul><form id="werte" > <div id="buehne"> <div id="val39edit" class="buehne span-11 last">
 <div id ="Modus" class="grey round"> <div id="Infobox" style="float:right;"> <img src="./pics/icon_status_ok.gif"/><br> </div>
 <span style="color:#97b765;"> ENERGIEMANAGEMENT </span><br> Letzter Kontakt mit Sunny Home Manager: <br> 26.12.2026 | 14:54 <br> EMI aktiv <br> <b>Keine Fehler</b> <br> </div>
 <div class="values"> <input id="val39info" name="val39info" type="hidden" value="x" />
 ${MODES.map(([v, l]) => `<input type="radio" id="radioval39${v}" name="val39s" value="${v}" ${String(v) === vals.val39 ? 'checked="checked" ' : ''}/><label class="curpoi" for="radioval39${v}">${l}</label><br />`).join('')} <input type="hidden" id="val39" name="val39" value="${vals.val39}" />
 </div></div>
 <div id="box_start_status_system" class="grey round span-8 last"> <div class="span-6 curdef"><h3>Systemstatus</h3><p style="height:35px;">Ihr System arbeitet korrekt.</p><p class="info">Keine Fehler</p></div><div class="span-2 last"><img class="last" src="pics/icon_status_ok.gif" /></div> </div>
 <div id="box_start_status_portal" class="grey round span-8 last prepend-top"> <div class="span-6 curdef"><h3>Portalstatus</h3></div></div>
 </div><div id="content"></div></form></body></html>`;

  const cal = (
    n: number,
    title: string,
    min: number,
    max: number,
    step: number,
    unit: string,
  ): string => ` <div class="calibration round span-24 last" id="calval${n}">
 <div class="span-7 ialigned"> <h3 class="title">${title}</h3> </div>
 <div class="values span-7"> <div class="editors">
 <a onmousedown="change('val${n}','+',${min},${max},'${step}',true);return false;" href="javascript://"> <img src="./pics/button_higher.png"> </a>
 </div> <input type="text" tabindex="1" value="" name="val${n}" id="val${n}" class="edit upndown" style="width:3.6em">
 <script language="javascript" type="text/javascript">
 valSettings['val${n}'] = new Array();
 valSettings['val${n}']['type'] = 'float'; valSettings['val${n}']['min'] = '${min}';
 valSettings['val${n}']['max'] = '${max}';
 jsvalues['${n}'] = new Array();
 jsvalues['${n}']['id']='val${n}';
 jsvalues['${n}']['val']='${vals[`val${n}`]}';
 </script> </div>
 <div class="values span-1 append-1">${unit}</div>
 <div class="green round-right span-8 last"> <p>Gültige Werte: Eingabe zwischen<br />${min} ${unit} und ${max} ${unit}</p> </div> </div>`;
  // Auswahlfeld ohne Grenzen, wie die Zeile RAUMISTTEMP auf der echten Seite: Die Parser überspringen es
  const readOnly = ' <div class="calibration round span-24 last" id="calval14"> <div class="span-7 ialigned"> <h3 class="title">RAUMISTTEMP</h3> </div> </div>';

  const program = (first: number): string =>
    wrap(
      DAY_NAMES.map((name, d) => {
        const ids = [0, 1, 2].map((i) => `val${first + d * 3 + i}`);
        const values = ids
          .map((id) => (vals[id] ?? '128;128').split(';').map(Number))
          .filter(([a]) => a !== 128)
          .flat();
        return `<div class="span-24 slider round"> <div id="${first + d * 3 + 2}" class="SliderBoxHeadline round-top"> <h2 class="curdef">${name}</h2> </div>
 ${ids.map((id) => `<input id="${id}" type="hidden" value="0;0" name="${id}">`).join('\n ')} </div>
<script type="text/javascript">
$(function(){ $( "#slider${first + d * 3 + 2}" ).slider({ range: true, min: 0, max: 96, values: [${values.join(',')}], ranges: true,
 ids: [${ids.map((i) => `"${i}"`).join(',')}], puffer: [0,96], defaultValue: 128,
 isChange: function( values ){ valueChanged = true; } }); });
</script>`;
      }).join('\n'),
    );

  const routes: Record<string, () => string> = {
    '0': start,
    '1,0': anlage,
    '1,1': waermepumpe,
    '2,0': status,
    '2,2': fehler,
    '2,3': fachmann,
    '4,0': () =>
      wrap(
        cal(5, 'RAUMTEMP. TAG', 10, 30, 0.1, '°C') +
          cal(7, 'RAUMTEMP. NACHT', 10, 30, 0.1, '°C') +
          cal(58, 'RAUMTEMP. BEREITSCHAFT', 10, 30, 0.1, '°C') +
          cal(54, 'HEIZKREISSOLL HAND', 10, 65, 0.5, '°C') +
          readOnly,
      ),
    '4,1': () =>
      wrap(
        cal(17, 'WW SOLL TAG', 10, 55, 0.5, '°C') +
          cal(161, 'WW SOLL NACHT', 10, 55, 0.5, '°C') +
          cal(102, 'WW SOLL BEREITSCHAFT', 10, 55, 0.5, '°C') +
          cal(101, 'WW SOLL HANDBETRIEB', 10, 55, 0.5, '°C'),
      ),
    '4,2': () =>
      wrap(
        cal(82, 'STUFE-TAG', 0, 3, 1, '') +
          cal(83, 'STUFE-NACHT', 0, 3, 1, '') +
          cal(84, 'STUFE-BEREITSCHAFT', 0, 3, 1, '') +
          cal(85, 'STUFE-PARTY', 0, 3, 1, '') +
          cal(188, 'STUFE-HAND', 0, 3, 1, ''),
      ),
    '3,0': () => program(238),
    '3,1': () => program(298),
    '3,2': () => program(328),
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
    compressor: true,
    errorRow: '',
    reset: () => {
      for (const key of Object.keys(vals)) delete vals[key];
      Object.assign(vals, initial());
      Object.assign(mock, { down: false, failing: [], compressor: true, errorRow: '' });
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
