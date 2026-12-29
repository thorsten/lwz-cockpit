import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildProgramPayload,
  formatNumber,
  Isg,
  parseErrors,
  parseInfoPage,
  parseNumber,
  parseProgram,
  parseSettings,
  parseStart,
  parseValue,
  saveable,
  slug,
  text,
} from './isg.ts';
import { createMock, type MockIsg } from './testing/mock-isg.ts';

let mock: MockIsg;
let isg: Isg;

beforeAll(async () => {
  mock = createMock();
  isg = new Isg(`${await mock.listen()}/`);
});
afterAll(() => mock.close());

// Mitschnitt eines echten ISG plus v12.1.2 (LWZ 304 Trend, 29.12.2026), gekürzt mit make fixtures
const fixture = (name: string): string => readFileSync(join(import.meta.dirname, 'testing/fixtures/isg', `${name}.html`), 'utf8');
const rows = (page: string): string[] =>
  parseSettings(fixture(`settings-${page}`)).map((s) => `${s.id} ${s.label}: ${s.value} ${s.unit} (${s.min}–${s.max}, ${s.step})`);
const numbered = (first: number): string[] => Array.from({ length: 21 }, (_, i) => `val${first + i}`);
const pair = (n: number): boolean => saveable({ name: `val${n}`, value: '0;96' });

describe('helpers', () => {
  it('strips tags and decodes entities', () => {
    expect(text('<p>R&Uuml;CKLAUF&nbsp;<b>ist</b></p><p>ok &unknown;</p>')).toBe('RÜCKLAUF ist ok &unknown;');
    expect(slug('ÜBERH. VERD. IST / Größe')).toBe('ueberh_verd_ist_groesse');
  });

  it('parses numbers and values with units', () => {
    expect(parseNumber(' 20,5 ')).toBe(20.5);
    expect(parseNumber('AUS')).toBeNull();
    expect(parseValue('20,0°C')).toEqual({ value: 20, unit: '°C' });
    expect(parseValue('54,390MWh')).toEqual({ value: 54.39, unit: 'MWh' });
    expect(parseValue('-3,5°C')).toEqual({ value: -3.5, unit: '°C' });
    expect(parseValue('OK')).toEqual({ value: null, unit: '', text: 'OK' });
    expect(formatNumber(46.5, 0.5)).toBe('46,5');
    expect(formatNumber(2, 1)).toBe('2');
  });
});

describe('pages', () => {
  it('reads info tables with groups, values and flags', async () => {
    const entries = parseInfoPage(await isg.get('?s=1,0'), 'anlage');
    const by = Object.fromEntries(entries.map((e) => [e.key, e]));
    expect(by['anlage.aussentemperatur']).toMatchObject({ value: 7.6, unit: '°C', group: 'HEIZEN', raw: '7,6°C' });
    expect(by['anlage.ruecklauftemp']?.value).toBe(25.4);
    expect(by['anlage.emi_ok']?.flag).toBe(true);
    const flags = async (): Promise<string[]> =>
      parseInfoPage(await isg.get('?s=2,0'), 'status')
        .filter((e) => e.flag)
        .map((e) => e.label);
    expect(await flags()).toEqual(['EVU-SPERRE', 'SCHALTPROGRAMM AKTIV', 'HEIZKREISPUMPE']);
    mock.compressor = true;
    expect(await flags()).toEqual(['EVU-SPERRE', 'SCHALTPROGRAMM AKTIV', 'VERDICHTER', 'HEIZEN', 'HEIZKREISPUMPE']);
    mock.compressor = false;
  });

  it('treats empty cells and "off" symbols as flags and skips rows without label', () => {
    const html =
      '<th>X</th><td class="key">A</td><td class="value"></td><td class="key">B</td><td class="value"><img src="symbol_aus.png"></td><td class="key"> </td><td class="value">1</td>';
    expect(parseInfoPage(html, 'p').map((e) => [e.label, e.flag])).toEqual([
      ['A', true],
      ['B', false],
    ]);
  });

  it('reads mode, energy management and system status from the start page', async () => {
    const start = parseStart(await isg.get('?s=0'));
    expect(start.mode).toEqual({ value: 11, label: 'AUTOMATIK' });
    expect(start.modes).toHaveLength(7);
    expect(start.energyManagement).toMatchObject({ lastContact: '29.12.2026 08:22', active: true });
    expect(start.system).toEqual({ text: 'Ihr System arbeitet korrekt. Keine Fehler', ok: true });
  });

  it('copes with a start page without status boxes', () => {
    const html = '<input type="radio" name="val39s" value="1" checked="checked" /><label>BEREITSCHAFT</label> ENERGIEMANAGEMENT </span> nie </div>';
    expect(parseStart(html)).toEqual({
      mode: { value: 1, label: 'BEREITSCHAFT' },
      modes: [{ value: 1, label: 'BEREITSCHAFT' }],
      energyManagement: { text: 'nie', lastContact: null, active: false },
      system: null,
    });
    expect(parseStart('').energyManagement).toBeNull();
  });

  it('reads the error list', () => {
    expect(parseErrors('<h3>KEINE FEHLER</h3>')).toEqual([]);
    expect(parseErrors('<tr><th>Nr</th></tr><tr><td>1</td><td>HD-Störung</td></tr><tr><td> </td></tr>')).toEqual([['1', 'HD-Störung']]);
  });

  it('reads settings with limits and skips fields without them', async () => {
    const settings = parseSettings(await isg.get('?s=4,0'));
    expect(settings.map((s) => s.id)).toEqual(['val5', 'val7', 'val58', 'val54']);
    expect(settings[0]).toEqual({ id: 'val5', label: 'RAUMTEMP. TAG', value: 20, min: 10, max: 30, step: 0.1, unit: '°C' });
    const noStep = `id="calval9"><h3 class="title">X</h3> valSettings['val9']['min'] = '0'; valSettings['val9']['max'] = '3'; jsvalues['9']['val']='2';`;
    expect(parseSettings(noStep)).toEqual([{ id: 'val9', label: 'X', value: 2, min: 0, max: 3, step: 1, unit: '' }]);
  });

  it('reads weekly programs', async () => {
    const days = parseProgram(await isg.get('?s=3,1'));
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({ day: 'Montag', ids: ['val298', 'val299', 'val300'], ranges: [[16, 88]] });
    const extra = '.slider({ ids: ["a"], values: [128,128, 8,4, 4,8] isChange .slider({ nothing isChange .slider({ ids: ["b"] isChange';
    expect(parseProgram(extra)).toEqual([
      { day: 'Montag', ids: ['a'], ranges: [[4, 8]] },
      { day: 'Dienstag', ids: ['b'], ranges: [] },
    ]);
    expect(parseProgram(Array.from({ length: 8 }, () => '.slider({ ids: ["x"] isChange').join(' '))[7]?.day).toBe('Tag 8');
  });
});

describe('captured pages', () => {
  it('reads every value of the plant page', () => {
    const entries = parseInfoPage(fixture('anlage'), 'anlage');
    expect(entries.map((e) => `${e.group}: ${e.label} = ${e.raw ?? e.flag}`)).toEqual([
      'RAUMTEMPERATUR: RAUMISTTEMP. HK1 = 20,0°C',
      'RAUMTEMPERATUR: RAUMSOLLTEMP. HK1 = 20,0°C',
      'RAUMTEMPERATUR: RAUMFEUCHTE HK1 = 0,0%',
      'RAUMTEMPERATUR: RAUMISTTEMP. HK2 = 21,0°C',
      'RAUMTEMPERATUR: RAUMSOLLTEMP. HK2 = 21,0°C',
      'RAUMTEMPERATUR: RAUMFEUCHTE HK2 = 0,0%',
      'HEIZEN: AUSSENTEMPERATUR = 7,6°C',
      'HEIZEN: ISTWERT HK1 = 25,5°C',
      'HEIZEN: SOLLWERT HK1 = 27,7°C',
      'HEIZEN: ISTWERT HK2 = 25,5°C',
      'HEIZEN: SOLLWERT HK2 = 29,0°C',
      'HEIZEN: VORLAUFTEMP. = 25,9°C',
      'HEIZEN: RÜCKLAUFTEMP. = 25,4°C',
      'HEIZEN: DRUCK HEIZKREIS = 1,7bar',
      'HEIZEN: VOLUMENSTROM = 14,6l/min',
      'WARMWASSER: WW-ISTTEMP. = 45,5°C',
      'WARMWASSER: WW-SOLLTEMP. = 45,0°C',
      'LÜFTEN: ZULUFT IST LÜFTERDREHZAHL = 40Hz',
      'LÜFTEN: ZULUFT SOLL VOLUMENSTROM = 162m³/h',
      'LÜFTEN: ABLUFT IST LÜFTERDREHZAHL = 33Hz',
      'LÜFTEN: ABLUFT SOLL VOLUMENSTROM = 162m³/h',
      'WÄRMEERZEUGER: HEIZSTUFE = 0',
      'ENERGIEMANAGEMENT: EMI-OK = true',
    ]);
  });

  it('reads counters, process values and the idle status', () => {
    const pump = Object.fromEntries(parseInfoPage(fixture('waermepumpe'), 'waermepumpe').map((e) => [e.key, e]));
    expect(Object.keys(pump)).toHaveLength(23);
    expect(pump['waermepumpe.wm_heizen_tag']).toMatchObject({ value: 9.292, unit: 'kWh', group: 'WÄRMEMENGE' });
    expect(pump['waermepumpe.wm_heizen_summe']).toMatchObject({ value: 54.455, unit: 'MWh' });
    expect(pump['waermepumpe.p_ww_summe']).toMatchObject({ value: 15.411, unit: 'MWh', group: 'LEISTUNGSAUFNAHME' });
    expect(pump['waermepumpe.verdichter_heizen']).toMatchObject({ value: 11280, unit: 'h', group: 'LAUFZEITEN' });
    expect(pump['waermepumpe.hochdruck']).toMatchObject({ value: 10.26, unit: 'bar' });

    const expert = Object.fromEntries(parseInfoPage(fixture('fachmann'), 'fachmann').map((e) => [e.key, e]));
    expect(Object.keys(expert)).toHaveLength(26);
    expect(expert['fachmann.luefter_prz']).toMatchObject({ value: 0, unit: '%' });
    expect(expert['fachmann.ueberh_verd_ist']).toMatchObject({ value: 12.6, unit: 'K', group: 'ANALYSE' });
    expect(expert['fachmann.p_faktor']).toMatchObject({ value: 10, unit: '' });
    expect(expert['fachmann.hd_waechter']?.flag).toBe(true);

    expect(parseInfoPage(fixture('status'), 'status').map((e) => [e.key, e.group, e.flag])).toEqual([
      ['status.evu_sperre', 'ANLAGENSTATUS', true],
      ['status.schaltprogramm_aktiv', 'BETRIEBSSTATUS', true],
      ['status.heizkreispumpe', 'BETRIEBSSTATUS', true],
    ]);
  });

  it('reads the start page and the empty error list', () => {
    expect(parseStart(fixture('start'))).toEqual({
      mode: { value: 11, label: 'AUTOMATIK' },
      modes: [
        { value: 11, label: 'AUTOMATIK' },
        { value: 1, label: 'BEREITSCHAFT' },
        { value: 3, label: 'TAGBETRIEB' },
        { value: 4, label: 'ABSENKBETRIEB' },
        { value: 5, label: 'WARMWASSER' },
        { value: 14, label: 'HANDBETRIEB' },
        { value: 0, label: 'NOTBETRIEB' },
      ],
      energyManagement: {
        text: 'Letzter Kontakt mit Sunny Home Manager: 29.12.2026 | 08:22 EMI aktiv Keine Fehler',
        lastContact: '29.12.2026 08:22',
        active: true,
      },
      system: { text: 'Ihr System arbeitet korrekt. Keine Fehler', ok: true },
    });
    expect(parseErrors(fixture('fehler'))).toEqual([]);
  });

  it('reads all settings with their limits', () => {
    expect(rows('heizen')).toEqual([
      'val5 RAUMTEMP. TAG: 20 °C (10–30, 0.1)',
      'val7 RAUMTEMP. NACHT: 21 °C (10–30, 0.1)',
      'val58 RAUMTEMP. BEREITSCHAFT: 10 °C (10–30, 0.1)',
      'val54 HEIZKREISSOLL HAND: 32 °C (10–65, 0.5)',
    ]);
    expect(rows('warmwasser')).toEqual([
      'val17 WW SOLL TAG: 45 °C (10–55, 0.5)',
      'val161 WW SOLL NACHT: 45 °C (10–55, 0.5)',
      'val102 WW SOLL BEREITSCHAFT: 10 °C (10–55, 0.5)',
      'val101 WW SOLL HANDBETRIEB: 44 °C (10–55, 0.5)',
    ]);
    expect(rows('lueften')).toEqual([
      'val82 STUFE-TAG: 2  (0–3, 1)',
      'val83 STUFE-NACHT: 1  (0–3, 1)',
      'val84 STUFE-BEREITSCHAFT: 0  (0–3, 1)',
      'val85 STUFE-PARTY: 3  (0–3, 1)',
      'val188 STUFE-HAND: 1  (0–3, 1)',
    ]);
  });

  it('reads the three weekly programs with their field numbers', () => {
    const fields = (name: string): string[] => parseProgram(fixture(`program-${name}`)).flatMap((d) => d.ids);
    expect(fields('heizen')).toEqual(numbered(238));
    expect(fields('warmwasser')).toEqual(numbered(298));
    expect(fields('lueften')).toEqual(numbered(328));
    expect(parseProgram(fixture('program-heizen')).map((d) => [d.day, d.ranges])).toEqual(
      ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'].map((day) => [day, [[0, 96]]]),
    );
    // Mittwoch läuft bis Mitternacht, die anderen Tage bis 22:00
    expect(parseProgram(fixture('program-warmwasser')).map((d) => d.ranges[0])).toEqual([16, 16, 16, 16, 16, 16, 16].map((a, i) => [a, i === 2 ? 96 : 88]));
    expect(parseProgram(fixture('program-lueften')).every((d) => d.ranges.length === 1 && d.ranges[0]![0] === 24 && d.ranges[0]![1] === 88)).toBe(true);
  });
});

describe('mock', () => {
  it('serves the captured pages unchanged until something is saved', async () => {
    mock.reset();
    expect(await isg.get('?s=0')).toBe(fixture('start'));
    expect(await isg.get('?s=1,0')).toBe(fixture('anlage'));
    expect(await isg.get('?s=2,0')).toBe(fixture('status'));
    expect(await isg.get('?s=2,2')).toBe(fixture('fehler'));
    expect(await isg.get('?s=4,1')).toBe(fixture('settings-warmwasser'));
    expect(await isg.get('?s=3,2')).toBe(fixture('program-lueften'));
  });

  it('shows what save.php changed', async () => {
    await isg.save([
      { name: 'val39', value: '5' },
      { name: 'val17', value: '46,5' },
      { name: 'val328', value: '20;32' },
      { name: 'val329', value: '72;88' },
    ]);
    expect(parseStart(await isg.get('?s=0')).mode).toEqual({ value: 5, label: 'WARMWASSER' });
    expect(parseSettings(await isg.get('?s=4,1'))[0]).toMatchObject({ id: 'val17', value: 46.5 });
    expect(parseInfoPage(await isg.get('?s=1,0'), 'anlage').find((e) => e.label === 'WW-SOLLTEMP.')?.raw).toBe('46,5°C');
    expect(parseProgram(await isg.get('?s=3,2'))[0]?.ranges).toEqual([
      [20, 32],
      [72, 88],
    ]);
    mock.errorRow = 'HD-Störung';
    expect(parseErrors(await isg.get('?s=2,2'))).toEqual([['1', 'HD-Störung', '26.12.26']]);
    mock.reset();
  });
});

describe('program payload', () => {
  const current = Array.from({ length: 2 }, (_, d) => ({ day: `Tag ${d}`, ids: [`a${d}`, `b${d}`], ranges: [] }));

  it('sorts ranges and fills unused pairs', () => {
    expect(
      buildProgramPayload(current, [
        {
          ranges: [
            [72, 88],
            [20, 32],
          ],
        },
        { ranges: [] },
      ]),
    ).toEqual([
      { name: 'a0', value: '20;32' },
      { name: 'b0', value: '72;88' },
      { name: 'a1', value: '128;128' },
      { name: 'b1', value: '128;128' },
    ]);
  });

  it('rejects invalid programs', () => {
    expect(() => buildProgramPayload(current, [{ ranges: [] }])).toThrow(/2 Tage/);
    expect(() =>
      buildProgramPayload(current, [
        {
          ranges: [
            [10, 20],
            [15, 30],
          ],
        },
        { ranges: [] },
      ]),
    ).toThrow(/überschneiden/);
    expect(() => buildProgramPayload(current, [{ ranges: [[10, 97]] }, { ranges: [] }])).toThrow(/ungültig/);
    expect(() => buildProgramPayload(current, [{ ranges: [[1.5, 4]] }, { ranges: [] }])).toThrow(/ungültig/);
    expect(() =>
      buildProgramPayload(current, [
        {
          ranges: [
            [0, 4],
            [8, 12],
            [16, 20],
          ],
        },
        { ranges: [] },
      ]),
    ).toThrow(/höchstens 2/);
  });
});

describe('client', () => {
  it('saves values and reports rejected ones', async () => {
    await isg.save([{ name: 'val17', value: '46,5' }]);
    expect(mock.vals.val17).toBe('46,5');
    // Ein freigegebenes Feld, das dieses ISG nicht kennt: Die Absage kommt dann von save.php
    delete mock.vals.val238;
    await expect(isg.save([{ name: 'val238', value: '128;128' }])).rejects.toThrow('Fehler beim Speichern');
    mock.reset();
  });

  it('only lets writable settings and program pairs through', async () => {
    expect(saveable({ name: 'val5', value: '20,5' })).toBe(true);
    expect(saveable({ name: 'val39', value: '11' })).toBe(true);
    expect(saveable({ name: 'val5', value: '20;30' })).toBe(false);
    expect(saveable({ name: 'val5', value: 'warm' })).toBe(false);
    expect(saveable({ name: 'val54', value: '30,0' })).toBe(false);
    expect(saveable({ name: 'val238', value: '26;88' })).toBe(true);
    expect(saveable({ name: 'val238', value: '128;128' })).toBe(true);
    expect(saveable({ name: 'val238', value: '88;26' })).toBe(false);
    expect(saveable({ name: 'val238', value: '0;97' })).toBe(false);
    expect(saveable({ name: 'reboot', value: '0;96' })).toBe(false);
    // Schaltpaare nur in den Feldern der drei Zeitprogramme, wie sie das ISG auf den Programmseiten nennt
    expect([238, 258, 298, 318, 328, 348].map(pair)).toEqual([true, true, true, true, true, true]);
    expect([237, 259, 297, 319, 327, 349, 39, 54, 99999].map(pair)).toEqual(Array.from({ length: 9 }, () => false));
    for (const name of ['heizen', 'warmwasser', 'lueften']) {
      const ids = parseProgram(fixture(`program-${name}`)).flatMap((d) => d.ids);
      expect(ids.every((id) => saveable({ name: id, value: '128;128' }))).toBe(true);
    }

    const before = mock.saves.length;
    await expect(
      isg.save([
        { name: 'val5', value: '20,0' },
        { name: 'val54', value: '30,0' },
      ]),
    ).rejects.toThrow('Nicht zum Schreiben freigegeben: val54=30,0');
    await expect(isg.save([])).rejects.toThrow('Nicht zum Schreiben freigegeben: leere Liste');
    const readOnly = new Isg(isg.base, { readOnly: true });
    await expect(readOnly.save([{ name: 'val5', value: '20,0' }])).rejects.toThrow('Nur-Lese-Modus');
    expect(mock.saves).toHaveLength(before);
  });

  it('reports HTTP errors, unreadable answers and unreachable hosts with their cause', async () => {
    await expect(isg.get('?s=9,9')).rejects.toThrow('HTTP 404');
    mock.down = true;
    await expect(isg.save([{ name: 'val5', value: '20,0' }])).rejects.toThrow('Unerwartete Antwort von save.php: down');
    mock.down = false;
    await expect(new Isg('http://127.0.0.1:1').get('?s=0')).rejects.toThrow(/127\.0\.0\.1:1\/\?s=0: fetch failed \(.+\)/);
  });

  it('gives up after the timeout', async () => {
    const slow = createMock({ delayMs: 300 });
    const client = new Isg(await slow.listen(), { timeoutMs: 50 });
    await expect(client.get('?s=0')).rejects.toThrow('keine Antwort');
    await slow.close();
  });

  it('runs one request at a time and urgent ones first', async () => {
    const order: string[] = [];
    const get = (page: string, urgent: boolean) => isg.get(page, { urgent }).then(() => order.push(page));
    await Promise.all([get('?s=1,0', false), get('?s=1,1', false), get('?s=2,0', true), get('?s=2,3', true)]);
    expect(order).toEqual(['?s=1,0', '?s=2,0', '?s=2,3', '?s=1,1']);
  });
});
