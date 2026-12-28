import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { KEYS } from '../shared/keys.ts';
import type { HistoryResponse, ProgramsResponse, SettingsResponse, StateResponse } from '../shared/types.ts';
import { type App, type Config, createApp, loadConfig } from './app.ts';
import { createFoehnMock, type MockFoehn } from './testing/mock-foehn.ts';

const webDir = mkdtempSync(join(tmpdir(), 'lwz-web-'));
writeFileSync(join(webDir, 'index.html'), '<title>LWZ Cockpit</title>');

const apps: App[] = [];
const logs: string[] = [];
let mock: MockFoehn;
let foehnUrl: string;

async function boot(overrides: Partial<Config> = {}): Promise<{ app: App; url: string }> {
  const config: Config = {
    ...loadConfig({ SOURCE: 'foehn', FOEHN_URL: foehnUrl }),
    port: 0,
    dataDir: ':memory:',
    webDir,
    log: (...a) => logs.push(a.join(' ')),
    ...overrides,
  };
  const app = createApp(config);
  apps.push(app);
  await app.start();
  return { app, url: `http://127.0.0.1:${(app.server.address() as AddressInfo).port}` };
}
const get = async <T>(url: string, path: string): Promise<T> => (await (await fetch(url + path)).json()) as T;
const write = (url: string, path: string, method: string, body: unknown) =>
  fetch(url + path, { method, headers: { 'content-type': 'application/json', 'x-requested-with': 'lwz-cockpit' }, body: JSON.stringify(body) });
const error = async (res: Response) => ((await res.json()) as { error: string }).error;

beforeAll(async () => {
  mock = createFoehnMock();
  foehnUrl = await mock.listen();
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.stop()));
  mock.reset();
  logs.length = 0;
});
afterAll(async () => {
  await mock.close();
  rmSync(webDir, { recursive: true });
});

describe('the app in front of Föhn', () => {
  it('shows the values of Föhn under the keys of the ISG', async () => {
    const { app, url } = await boot();
    await app.poll(true);
    const state = await get<StateResponse>(url, '/api/state');
    expect([state.ok, state.error, state.source, state.readOnly]).toEqual([true, null, 'foehn', true]);
    expect(state.values[KEYS.flow]).toMatchObject({ value: 42.1, unit: '°C', label: 'VORLAUFTEMP.' });
    expect(state.values[KEYS.heatHeatingDay]).toMatchObject({ value: 11.919, unit: 'kWh', counter: true });
    expect(state.values[KEYS.heatOutput]).toMatchObject({ value: 5.33, unit: 'kW' });
    expect(state.values['foehn.sGlobal.relHumidity']).toMatchObject({ value: 38.5, unit: '%', history: false });
    expect(state.flags.map((f) => f.key)).toEqual([KEYS.compressor, KEYS.circuitPump, 'status.evu_freigabe']);
    expect(state.mode).toEqual({ value: 11, label: 'AUTOMATIK' });
    expect([state.energyManagement, state.system, state.errors]).toEqual([null, null, []]);
    expect(logs.some((l) => l.includes(`Föhn: ${foehnUrl}`) && l.includes('nur lesend'))).toBe(true);
  });

  it('records mapped values only', async () => {
    const { app, url } = await boot();
    await app.poll();
    const history = await get<HistoryResponse>(url, `/api/history?keys=${KEYS.flow},foehn.sGlobal.relHumidity`);
    expect(history.series[KEYS.flow]).toHaveLength(1);
    expect(history.series['foehn.sGlobal.relHumidity']).toEqual([]);
    const daily = await get<{ values: Record<string, { last: number }> }[]>(url, '/api/daily');
    expect(daily[0]?.values[KEYS.heatHeatingDay]?.last).toBe(11.919);
  });

  it('shows setpoints and programs read-only', async () => {
    const { app, url } = await boot();
    await app.poll(true);
    const settings = await get<SettingsResponse>(url, '/api/settings');
    expect([settings.source, settings.readOnly]).toEqual(['foehn', true]);
    expect(settings.groups.map((g) => [g.name, g.items.map((s) => s.id)])).toEqual([
      ['heizen', ['p01RoomTempDayHC1', 'p02RoomTempNightHC1', 'p03RoomTempStandbyHC1']],
      ['warmwasser', ['p04DHWsetDayTemp', 'p05DHWsetNightTemp', 'p06DHWsetStandbyTemp']],
      ['lueften', ['p07FanStageDay', 'p08FanStageNight', 'p09FanStageStandby', 'p99FanStageParty']],
    ]);
    expect(settings.groups[1]?.items[0]).toEqual({ id: 'p04DHWsetDayTemp', label: 'WARMWASSERTEMP. TAG', value: 45, min: 10, max: 55, step: 0.1, unit: '°C' });
    const programs = await get<ProgramsResponse>(url, '/api/programs');
    expect([programs.source, programs.readOnly]).toEqual(['foehn', true]);
    expect(programs.programs.warmwasser.days[6]).toEqual({
      day: 'Sonntag',
      ids: ['programDHW_So_0', 'programDHW_So_1', 'programDHW_So_2'],
      ranges: [[16, 88]],
    });
  });

  it('never writes, whatever READ_ONLY says, and Föhn sees nothing but GET', async () => {
    const { app, url } = await boot({ readOnly: false });
    await app.poll(true);
    const refused = 'Mit Föhn läuft die App nur lesend.';
    for (const [path, method, body] of [
      ['/api/mode', 'PUT', { value: 1 }],
      ['/api/settings', 'POST', { changes: [{ id: 'p01RoomTempDayHC1', value: 21 }] }],
      ['/api/programs/heizen', 'PUT', { days: Array.from({ length: 7 }, () => ({ ranges: [[24, 88]] })) }],
    ] as const) {
      const res = await write(url, path, method, body);
      expect([path, res.status, await error(res)]).toEqual([path, 403, refused]);
    }
    expect(mock.writes).toEqual([]);
    expect(mock.values.p01RoomTempDayHC1).toBe(20);
  });

  it('lists the faults Föhn reports', async () => {
    mock.fault = 'F08_HotGasTemperatureTooHigh';
    const { app, url } = await boot();
    await app.poll(true);
    expect((await get<StateResponse>(url, '/api/state')).errors).toEqual([['F08_HotGasTemperatureTooHigh', '26.12', '14:54']]);
  });

  it('keeps the last values and says why when Föhn or the heat pump is gone', async () => {
    const { app, url } = await boot();
    await app.poll();
    mock.disconnected = true;
    await app.poll();
    const lost = await get<StateResponse>(url, '/api/state');
    expect([lost.ok, lost.error]).toEqual([false, 'Föhn nicht erreichbar: Föhn hat keine Verbindung zur Wärmepumpe (serial port closed)']);
    expect(lost.values[KEYS.flow]?.value).toBe(42.1);
    mock.disconnected = false;
    mock.down = true;
    await app.poll();
    expect((await get<StateResponse>(url, '/api/state')).error).toBe('Föhn nicht erreichbar: Föhn antwortet mit HTTP 500 auf /api/v1/health');
    const settings = await fetch(`${url}/api/settings?fresh`);
    expect([settings.status, await error(settings)]).toEqual([502, 'Föhn antwortet mit HTTP 500 auf /api/v1/health']);
  });

  it('fails the poll when nothing Föhn sends can be mapped', async () => {
    mock.values = { 'sGlobal.relHumidity': 38.5, 'sGlobal.compressor': true, pOpMode: 'automatic' };
    const { app } = await boot();
    await app.poll();
    expect([app.state.ok, app.state.error]).toEqual([
      false,
      'Föhn nicht erreichbar: Föhn liefert keine Werte, die die App zuordnen kann (Firmware 4.39 oder 5.39 eingestellt?).',
    ]);
  });

  it('still shows the overview when Föhn has not read parameters and programs yet, and catches up on the next poll', async () => {
    for (const key of Object.keys(mock.values)) if (/^(p\d|program)/.test(key)) delete mock.values[key];
    const { app, url } = await boot();
    await app.poll(true);
    expect([app.state.ok, app.state.values[KEYS.flow]?.value]).toEqual([true, 42.1]);
    const settings = await get<SettingsResponse>(url, '/api/settings');
    expect(settings.groups[0]?.items.map((s) => s.value)).toEqual([null, null, null]);
    const programs = await get<ProgramsResponse>(url, '/api/programs');
    expect(programs.programs.heizen).toEqual({
      label: 'Heizprogramm',
      days: [],
      error: 'Heizprogramm: programHC1_Mo_0 fehlt in den Werten von Föhn (noch nicht gelesen?).',
    });

    mock.reset();
    await app.poll();
    expect((await get<SettingsResponse>(url, '/api/settings')).groups[0]?.items.map((s) => s.value)).toEqual([20, 21, 10]);
    const later = await get<ProgramsResponse>(url, '/api/programs');
    expect([later.programs.heizen.error, later.programs.heizen.days.length]).toEqual([undefined, 7]);
  });

  it('shows the other programs when one cannot be shown, and never an older version of that one', async () => {
    const { app, url } = await boot();
    await app.poll(true);
    expect((await get<ProgramsResponse>(url, '/api/programs')).programs.lueften.days).toHaveLength(7);
    mock.values['programFan_Sa_1.start'] = '22:00';
    mock.values['programFan_Sa_1.end'] = '06:00';
    await app.poll();
    const { programs } = await get<ProgramsResponse>(url, '/api/programs');
    expect(programs.lueften).toEqual({
      label: 'Lüfterprogramm',
      days: [],
      error: 'Lüfterprogramm, Samstag: programFan_Sa_1 ist nicht darstellbar (22:00 bis 06:00).',
    });
    expect([programs.heizen.days.length, programs.warmwasser.days.length]).toEqual([7, 7]);
    expect(logs.filter((l) => l.includes('konnten nicht aktualisiert werden'))).toEqual([]);
  });

  it('does not pass off old values as current when Föhn stopped reading the heat pump', async () => {
    const { app, url } = await boot();
    mock.updated = '2026-12-01T00:00:00Z';
    await app.poll();
    expect([app.state.ok, app.state.error]).toEqual([
      false,
      'Föhn nicht erreichbar: Föhn hat seit mehr als 15 min keine neuen Werte von der Wärmepumpe gelesen (zuletzt 2026-12-01T00:00:00.000Z).',
    ]);
    const history = await get<HistoryResponse>(url, `/api/history?keys=${KEYS.flow}`);
    expect(history.series[KEYS.flow]).toEqual([]);
    mock.updated = new Date(Date.now() - 5 * 60_000).toISOString();
    await app.poll();
    expect(app.state.ok).toBe(true);
  });

  it('drops a counter in the wrong unit and logs that once, not every poll', async () => {
    mock.units.sHeatHCDay = 'kWh';
    const { app } = await boot();
    await app.poll();
    await app.poll();
    expect(app.state.values[KEYS.heatHeatingDay]).toBeUndefined();
    expect(app.state.values[KEYS.heatWaterDay]?.value).toBe(9.084);
    expect(logs.filter((l) => l.includes('sHeatHCDay'))).toEqual(['Föhn liefert sHeatHCDay in kWh statt Wh: Wert ausgelassen.']);
  });
});
