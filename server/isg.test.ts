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
    expect(by['anlage.aussentemperatur']).toMatchObject({ value: -1.8, unit: '°C', group: 'HEIZEN', raw: '-1,8°C' });
    expect(by['anlage.ruecklauftemp']?.value).toBe(38.7);
    expect(by['anlage.emi_ok']?.flag).toBe(true);
    const status = parseInfoPage(await isg.get('?s=2,0'), 'status');
    expect(status.filter((e) => e.flag).map((e) => e.label)).toEqual(['EVU-SPERRE', 'SCHALTPROGRAMM AKTIV', 'VERDICHTER', 'HEIZEN', 'HEIZKREISPUMPE']);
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
    expect(start.energyManagement).toMatchObject({ lastContact: '26.12.2026 14:54', active: true });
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
    await expect(isg.save([{ name: 'val99999', value: '128;128' }])).rejects.toThrow('Fehler beim Speichern');
    mock.vals.val17 = '45,0';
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
