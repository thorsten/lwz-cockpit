import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ProgramsResponse, SettingsResponse, StateResponse } from '../shared/types.ts';
import { type App, type Config, createApp, loadConfig } from './app.ts';
import type { ParsedEntry, Source } from './source.ts';
import { createMock, type MockIsg } from './testing/mock-isg.ts';

const webDir = mkdtempSync(join(tmpdir(), 'lwz-web-'));
mkdirSync(join(webDir, 'assets'));
writeFileSync(join(webDir, 'index.html'), '<title>LWZ Cockpit</title>');
writeFileSync(join(webDir, 'assets', 'app.js'), `export const text = '${'x'.repeat(2000)}';`);
writeFileSync(join(webDir, 'data.bin'), 'x');

const apps: App[] = [];
const logs: string[] = [];
let mock: MockIsg;
let isgUrl: string;

async function boot(overrides: Partial<Config> = {}, source?: Source): Promise<{ app: App; url: string }> {
  const config: Config = { ...loadConfig({}), isgUrl, port: 0, dataDir: ':memory:', webDir, log: (...a) => logs.push(a.join(' ')), ...overrides };
  const app = source ? createApp(config, source) : createApp(config);
  apps.push(app);
  await app.start();
  return { app, url: `http://127.0.0.1:${(app.server.address() as AddressInfo).port}` };
}

const write = (url: string, path: string, body: unknown, init: RequestInit = {}) =>
  fetch(url + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'lwz-cockpit' },
    body: JSON.stringify(body),
    ...init,
  });
const error = async (res: Response) => ((await res.json()) as { error: string }).error;

beforeAll(async () => {
  mock = createMock();
  isgUrl = await mock.listen();
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.stop()));
  mock.down = false;
  mock.failing = [];
  mock.errorRow = '';
  mock.compressor = false;
});
afterAll(async () => {
  await mock.close();
  rmSync(webDir, { recursive: true });
});

describe('configuration', () => {
  it('chooses the source and refuses a configuration that cannot work', () => {
    expect(loadConfig({})).toMatchObject({ source: 'isg', foehnUrl: '' });
    expect(loadConfig({ SOURCE: 'foehn', FOEHN_URL: 'http://raspi:8580' })).toMatchObject({ source: 'foehn', foehnUrl: 'http://raspi:8580' });
    expect(() => loadConfig({ SOURCE: 'mqtt' })).toThrow('SOURCE=mqtt: erlaubt sind isg und foehn.');
    expect(() => loadConfig({ SOURCE: 'foehn' })).toThrow('SOURCE=foehn braucht FOEHN_URL, z. B. http://raspi:8580.');
  });

  it('has defaults and reads the environment', () => {
    expect(loadConfig({})).toMatchObject({
      isgUrl: 'http://192.168.2.147',
      port: 8080,
      pollSeconds: 60,
      dataDir: './data',
      rawDays: 30,
      readOnly: false,
      allowedHosts: [],
    });
    const config = loadConfig({
      ISG_URL: 'http://isg',
      PORT: '9000',
      POLL_SECONDS: '5',
      DATA_DIR: '/data',
      RAW_DAYS: '7',
      READ_ONLY: 'TRUE',
      WEB_DIR: '/srv/web',
      ALLOWED_HOSTS: 'Heizung.Example, nas.lan,',
    });
    expect(config.allowedHosts).toEqual(['heizung.example', 'nas.lan']);
    expect(config).toMatchObject({ isgUrl: 'http://isg', port: 9000, pollSeconds: 20, dataDir: '/data', rawDays: 7, readOnly: true, webDir: '/srv/web' });
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    config.log('hello');
    expect(spy).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-/), 'hello');
    spy.mockRestore();
  });
});

describe('state', () => {
  it('reports that nothing has been read yet, then the values', async () => {
    mock.down = true;
    const { app, url } = await boot();
    await app.poll();
    let state = (await (await fetch(`${url}/api/state`)).json()) as StateResponse;
    expect(state).toMatchObject({ ts: 0, ok: false, age: null, readOnly: false, pollSeconds: 60 });
    expect(state.error).toMatch(/ISG nicht erreichbar: ISG antwortet mit HTTP 500/);

    mock.down = false;
    mock.compressor = true;
    await app.poll();
    state = (await (await fetch(`${url}/api/state`)).json()) as StateResponse;
    expect(state).toMatchObject({ ok: true, error: null, mode: { value: 11, label: 'AUTOMATIK' }, errors: [] });
    expect(state.age).toBeLessThan(5);
    expect(state.values['anlage.vorlauftemp']).toMatchObject({ value: 25.9, unit: '°C', counter: false });
    expect(state.values['waermepumpe.wm_heizen_tag']?.counter).toBe(true);
    // 14,6 l/min bei 0,5 K Spreizung
    expect(state.values['berechnet.heizleistung']?.value).toBeCloseTo(0.51, 2);
    expect(state.flags.map((f) => f.key)).toContain('status.verdichter');
    expect(state.values['status.verdichter']).toBeUndefined();
  });

  it('shares a running poll and reads the error list', async () => {
    mock.errorRow = 'HD-Störung';
    const { app, url } = await boot();
    expect(app.poll()).toBe(app.poll());
    await app.poll();
    const state = (await (await fetch(`${url}/api/state`)).json()) as StateResponse;
    expect(state.errors).toEqual([['1', 'HD-Störung', '26.12.26']]);
  });

  it('reads the error list at most every ten minutes, unless a full poll is asked for', async () => {
    mock.down = true;
    const { app } = await boot();
    await app.poll();
    mock.down = false;
    // Die erste Abfrage ist gescheitert: Die nächste liest die Fehlerliste trotzdem
    mock.errorRow = 'HD-Störung';
    await app.poll();
    expect(app.state.errors).toHaveLength(1);
    mock.errorRow = '';
    mock.vals.val82 = '3';
    await app.poll();
    expect(app.state.errors).toHaveLength(1);
    const full = app.poll(true);
    expect(app.poll(true)).not.toBe(full);
    await full;
    expect(app.state.errors).toEqual([]);
    await app.poll();
    await app.poll(true);
    mock.vals.val82 = '2';
  });

  it('answers 500 without details when the app itself fails', async () => {
    const { app, url } = await boot();
    await app.poll();
    app.store.close();
    const res = await fetch(`${url}/api/daily`);
    expect([res.status, await error(res)]).toEqual([500, 'Interner Fehler der App, siehe Protokoll des Dienstes.']);
    expect(logs.at(-1)).toMatch(/^Fehler: .*\n\s+at /);
    // stop() schließt die Datenbank noch einmal
    vi.spyOn(app.store, 'close').mockImplementation(() => {});
  });

  it('serves history and daily values', async () => {
    const { app, url } = await boot();
    await app.poll();
    const history = (await (await fetch(`${url}/api/history?keys=anlage.vorlauftemp,nope`)).json()) as {
      series: Record<string, number[][]>;
      to: number;
      from: number;
    };
    expect(history.series['anlage.vorlauftemp']?.[0]?.[1]).toBe(25.9);
    expect(history.series.nope).toEqual([]);
    expect(history.to - history.from).toBe(86400);
    const bounded = (await (await fetch(`${url}/api/history?from=10&to=20`)).json()) as { from: number; to: number; series: object };
    expect(bounded).toMatchObject({ from: 10, to: 20, series: {} });
    const daily = (await (await fetch(`${url}/api/daily?days=2`)).json()) as { values: Record<string, { last: number }> }[];
    expect(daily[0]?.values['waermepumpe.wm_heizen_tag']?.last).toBe(9.292);
    expect(await (await fetch(`${url}/api/daily`)).json()).toHaveLength(1);
  });

  it('stays up when only the settings pages fail', async () => {
    mock.failing = ['4,0'];
    const { app } = await boot();
    await app.poll();
    expect(app.state.ok).toBe(true);
    expect(logs.at(-1)).toContain('Einstellungen konnten nicht aktualisiert werden: ISG antwortet mit HTTP 500');
  });
});

describe('settings', () => {
  it('lists writable settings from memory and re-reads on request', async () => {
    const { app, url } = await boot();
    await app.poll();
    const settings = (await (await fetch(`${url}/api/settings`)).json()) as SettingsResponse;
    expect(settings.groups.map((g) => [g.name, g.items.map((i) => i.id)])).toEqual([
      ['heizen', ['val5', 'val7', 'val58']],
      ['warmwasser', ['val17', 'val161', 'val102']],
      ['lueften', ['val82', 'val83', 'val84', 'val85']],
    ]);
    expect(settings.mode?.label).toBe('AUTOMATIK');
    mock.vals.val82 = '3';
    const cached = (await (await fetch(`${url}/api/settings`)).json()) as SettingsResponse;
    expect(cached.groups[2]?.items[0]?.value).toBe(2);
    const fresh = (await (await fetch(`${url}/api/settings?fresh`)).json()) as SettingsResponse;
    expect(fresh.groups[2]?.items[0]?.value).toBe(3);
    expect(fresh.readAt).toBeGreaterThanOrEqual(cached.readAt);
    mock.vals.val82 = '2';
  });

  it('reads the ISG once when two re-reads are asked for at the same time', async () => {
    const { app, url } = await boot();
    await app.poll();
    const seen: string[] = [];
    const count = (req: { url?: string }): void => void seen.push(req.url ?? '');
    mock.server.on('request', count);
    await Promise.all([
      fetch(`${url}/api/settings?fresh`),
      fetch(`${url}/api/settings?fresh`),
      fetch(`${url}/api/programs?fresh`),
      fetch(`${url}/api/programs?fresh`),
    ]);
    mock.server.off('request', count);
    expect(seen.toSorted()).toEqual(['/?s=3,0', '/?s=3,1', '/?s=3,2', '/?s=4,0', '/?s=4,1', '/?s=4,2']);
  });

  it('writes several values with one save and re-reads the pages', async () => {
    const { url } = await boot();
    const before = mock.saves.length;
    const res = await write(url, '/api/settings', {
      changes: [
        { id: 'val5', value: 20.52 },
        { id: 'val82', value: 3 },
      ],
    });
    expect(res.status).toBe(200);
    expect(mock.saves.slice(before)).toEqual([
      [
        { name: 'val5', value: '20,5' },
        { name: 'val82', value: '3' },
      ],
    ]);
    const { groups } = (await res.json()) as SettingsResponse;
    expect(groups[0]?.items[0]?.value).toBe(20.5);
    expect(groups[2]?.items[0]?.value).toBe(3);
    await write(url, '/api/settings', {
      changes: [
        { id: 'val5', value: 20 },
        { id: 'val82', value: 2 },
      ],
    });
  });

  it('rejects values it must not write', async () => {
    const { url } = await boot();
    const cases: [unknown, number, RegExp][] = [
      [{ changes: [] }, 400, /Keine Änderungen/],
      [null, 400, /Keine Änderungen/],
      [{ changes: [null] }, 400, /Kein gültiger Zahlenwert/],
      [{ changes: [{ id: 'val54', value: 30 }] }, 400, /nicht geändert/],
      [{ changes: [{ id: 'val39', value: 1 }] }, 400, /nicht geändert/],
      [{ changes: [{ id: 'val5', value: 'warm' }] }, 400, /Kein gültiger Zahlenwert/],
      [{ changes: [{ id: 'val5', value: 35 }] }, 400, /RAUMTEMP. TAG: erlaubt sind 10 bis 30 °C/],
      [{ changes: [{ id: 'val82', value: -1 }] }, 400, /STUFE-TAG: erlaubt sind 0 bis 3\.$/],
    ];
    const before = mock.saves.length;
    for (const [body, status, text] of cases) {
      const res = await write(url, '/api/settings', body);
      expect(res.status).toBe(status);
      expect(await error(res)).toMatch(text);
    }
    for (const body of [{ value: 99 }, { value: '5' }, null, [5]]) {
      const res = await write(url, '/api/mode', body, { method: 'PUT' });
      expect([res.status, await error(res)]).toEqual([400, 'Unbekannte Betriebsart.']);
    }
    expect(mock.saves).toHaveLength(before);
  });

  it('changes the mode, also before the first poll has finished', async () => {
    const { app, url } = await boot();
    const res = await write(url, '/api/mode', { value: 5 }, { method: 'PUT' });
    expect(await res.json()).toEqual({ mode: { value: 5, label: 'WARMWASSER' } });
    expect(mock.vals.val39).toBe('5');
    expect(app.state.mode?.value).toBe(5);
    await write(url, '/api/mode', { value: 11 }, { method: 'PUT' });
  });

  it('protects writes: header, origin, read-only mode, body', async () => {
    const { url } = await boot();
    const body = JSON.stringify({ changes: [{ id: 'val82', value: 3 }] });
    const plain = await fetch(`${url}/api/settings`, { method: 'POST', body });
    expect([plain.status, await error(plain)]).toEqual([403, 'Anfrage abgelehnt.']);
    const foreign = await write(url, '/api/settings', {}, { headers: { 'x-requested-with': 'lwz-cockpit', origin: 'http://evil.example' } });
    expect(foreign.status).toBe(403);
    const sandboxed = await write(url, '/api/settings', {}, { headers: { 'x-requested-with': 'lwz-cockpit', origin: 'null' } });
    expect(sandboxed.status).toBe(403);
    const sameOrigin = await write(url, '/api/settings', { changes: [] }, { headers: { 'x-requested-with': 'lwz-cockpit', origin: url } });
    expect(sameOrigin.status).toBe(400);
    const broken = await write(url, '/api/settings', null, { body: '{' });
    expect([broken.status, await error(broken)]).toEqual([400, 'Ungültiges JSON.']);
    const huge = await write(url, '/api/settings', null, { body: 'x'.repeat(100_001) });
    expect(huge.status).toBe(413);

    const readOnly = await boot({ readOnly: true });
    const refused = await write(readOnly.url, '/api/settings', { changes: [{ id: 'val82', value: 3 }] });
    expect([refused.status, await error(refused)]).toEqual([403, 'Die App läuft im Nur-Lese-Modus (READ_ONLY).']);
    expect(mock.vals.val82).toBe('2');
  });

  it('answers only under names a foreign page cannot take over (DNS rebinding)', async () => {
    const { url } = await boot({ allowedHosts: ['heizung.example'] });
    const get = (host: string): Promise<[number, string]> =>
      new Promise((done, fail) => {
        request(`${url}/api/state`, { headers: { host } }, (res) => {
          let body = '';
          res.on('data', (chunk) => (body += chunk));
          res.on('end', () => done([res.statusCode ?? 0, body]));
        })
          .on('error', fail)
          .end();
      });
    for (const host of ['192.168.2.10:8180', '[fd00::1]:8180', 'localhost:8080', 'nas', 'nas.local', 'heizung.home.arpa', 'HEIZUNG.example:8180']) {
      expect([host, (await get(host))[0]]).toEqual([host, 200]);
    }
    for (const host of ['evil.example', 'heizung.example.evil.test', 'local.evil.test:8180', 'a b']) {
      expect([host, (await get(host))[0]]).toEqual([host, 403]);
    }
    expect((await get('evil.example'))[1]).toContain('ALLOWED_HOSTS');
  });

  it('answers 502 when the ISG fails', async () => {
    const { url } = await boot();
    mock.down = true;
    const res = await fetch(`${url}/api/settings?fresh`);
    expect([res.status, await error(res)]).toEqual([502, 'ISG antwortet mit HTTP 500 auf ?s=4,0']);
    expect(logs.at(-1)).toContain('Fehler: ISG antwortet');
  });
});

const week = (first: [number, number][]) => ({ days: Array.from({ length: 7 }, (_, d) => ({ ranges: d === 0 ? first : [[24, 88]] })) });

describe('programs', () => {
  it('lists, writes and re-reads programs', async () => {
    const { url } = await boot();
    const list = (await (await fetch(`${url}/api/programs`)).json()) as ProgramsResponse;
    expect(list.programs.warmwasser.days[0]).toEqual({ day: 'Montag', ids: ['val298', 'val299', 'val300'], ranges: [[16, 88]] });
    expect(list.readOnly).toBe(false);
    const res = await write(
      url,
      '/api/programs/lueften',
      week([
        [72, 88],
        [20, 32],
      ]),
      { method: 'PUT' },
    );
    expect(((await res.json()) as { days: { ranges: number[][] }[] }).days[0]?.ranges).toEqual([
      [20, 32],
      [72, 88],
    ]);
    expect(mock.vals.val328).toBe('20;32');
    await write(url, '/api/programs/lueften', week([[24, 88]]), { method: 'PUT' });
    const fresh = (await (await fetch(`${url}/api/programs?fresh`)).json()) as ProgramsResponse;
    expect(fresh.programs.lueften.days[0]?.ranges).toEqual([[24, 88]]);
  });

  it('rejects unknown programs and invalid ranges', async () => {
    const { url } = await boot();
    const unknown = await write(url, '/api/programs/party', week([]), { method: 'PUT' });
    expect([unknown.status, await error(unknown)]).toEqual([404, 'Unbekanntes Programm.']);
    const invalid = await write(
      url,
      '/api/programs/heizen',
      week([
        [10, 20],
        [15, 30],
      ]),
      { method: 'PUT' },
    );
    expect([invalid.status, await error(invalid)]).toEqual([400, 'Montag: Zeitfenster überschneiden sich.']);
    for (const body of [null, { days: 7 }, { days: [null] }, { days: [{ ranges: [[1, '2']] }] }, { days: [{ ranges: [[1, 2, 3]] }] }]) {
      const res = await write(url, '/api/programs/heizen', body, { method: 'PUT' });
      expect([res.status, await error(res)]).toEqual([400, 'Kein gültiges Zeitprogramm.']);
    }
  });
});

describe('static files', () => {
  it('serves the built app, with index.html for every page', async () => {
    const { url } = await boot();
    for (const path of ['/', '/verlauf', '/steuern/irgendwas']) {
      const res = await fetch(url + path);
      expect([res.status, res.headers.get('content-type'), res.headers.get('cache-control')]).toEqual([200, 'text/html; charset=utf-8', 'no-cache']);
      expect(await res.text()).toContain('LWZ Cockpit');
    }
    const asset = await fetch(`${url}/assets/app.js`);
    expect([asset.headers.get('content-type'), asset.headers.get('cache-control')]).toEqual([
      'text/javascript; charset=utf-8',
      'public, max-age=31536000, immutable',
    ]);
    expect((await fetch(`${url}/data.bin`)).headers.get('content-type')).toBe('application/octet-stream');
  });

  it('gzips text from 1 kB on if the browser accepts it', async () => {
    const { app, url } = await boot();
    await app.poll();
    for (const path of ['/assets/app.js', '/assets/app.js', '/api/state']) {
      const packed = await fetch(url + path);
      expect([packed.headers.get('content-encoding'), packed.headers.get('vary')]).toEqual(['gzip', 'accept-encoding']);
      expect((await packed.text()).length).toBeGreaterThan(1024);
    }
    const plain = await fetch(`${url}/assets/app.js`, { headers: { 'accept-encoding': 'identity' } });
    expect(plain.headers.get('content-encoding')).toBeNull();
    expect((await fetch(`${url}/`)).headers.get('content-encoding')).toBeNull();
  });

  it('answers 404 for missing files, unknown API paths and paths outside the build', async () => {
    const { url } = await boot();
    expect((await fetch(`${url}/missing.png`)).status).toBe(404);
    const api = await fetch(`${url}/api/nope`);
    expect([api.status, await error(api)]).toEqual([404, 'Nicht gefunden.']);
    const outside = await fetch(`${url}/..%2f..%2fpackage.json`);
    expect(outside.status).toBe(404);
    const unbuilt = await boot({ webDir: join(webDir, 'missing') });
    expect(await error(await fetch(`${unbuilt.url}/`))).toMatch(/npm run build/);
  });
});

const entry = (key: string, extra: Partial<ParsedEntry> = {}): ParsedEntry => ({
  key,
  page: key.slice(0, key.indexOf('.')),
  group: 'G',
  label: key,
  value: 1,
  unit: '',
  ...extra,
});
// SELBST GEBAUT: eine Quelle ohne writer, wie Föhn
const readOnlySource = (): Source => ({
  id: 'foehn',
  label: 'Föhn',
  url: 'http://foehn.test',
  read: async () => ({
    entries: [entry('anlage.vorlauftemp'), entry('foehn.sGlobal.relHumidity', { history: false })],
    mode: null,
    modes: [],
    energyManagement: null,
    system: null,
  }),
  errors: async () => [],
  settings: async () => [],
  program: async (name) => ({ label: name, days: [] }),
});

describe('source', () => {
  it('names the ISG as source in state, settings and programs', async () => {
    const { app, url } = await boot();
    await app.poll(true);
    const state = (await (await fetch(`${url}/api/state`)).json()) as StateResponse;
    const settings = (await (await fetch(`${url}/api/settings`)).json()) as SettingsResponse;
    const programs = (await (await fetch(`${url}/api/programs`)).json()) as ProgramsResponse;
    expect([state.source, settings.source, programs.source]).toEqual(['isg', 'isg', 'isg']);
    expect([state.readOnly, settings.readOnly, programs.readOnly]).toEqual([false, false, false]);
  });

  it('refuses every write and reports read-only when the source has no writer', async () => {
    const { app, url } = await boot({ readOnly: false }, readOnlySource());
    await app.poll(true);
    const state = (await (await fetch(`${url}/api/state`)).json()) as StateResponse;
    expect([state.source, state.readOnly, state.ok]).toEqual(['foehn', true, true]);
    const refused = 'Mit Föhn läuft die App nur lesend.';
    const mode = await write(url, '/api/mode', { value: 11 }, { method: 'PUT' });
    const settings = await write(url, '/api/settings', { changes: [{ id: 'val5', value: 21 }] });
    const program = await write(url, '/api/programs/heizen', { days: [] }, { method: 'PUT' });
    expect([mode.status, await error(mode)]).toEqual([403, refused]);
    expect([settings.status, await error(settings)]).toEqual([403, refused]);
    expect([program.status, await error(program)]).toEqual([403, refused]);
    expect(logs.some((l) => l.includes('Föhn: http://foehn.test') && l.includes('nur lesend'))).toBe(true);
  });

  it('keeps values marked history: false out of the history', async () => {
    const { app, url } = await boot({}, readOnlySource());
    await app.poll();
    expect(Object.keys(app.state.values)).toEqual(['anlage.vorlauftemp', 'foehn.sGlobal.relHumidity']);
    const body = (await (await fetch(`${url}/api/history?keys=anlage.vorlauftemp,foehn.sGlobal.relHumidity`)).json()) as {
      series: Record<string, unknown[]>;
    };
    expect(body.series['anlage.vorlauftemp']).toHaveLength(1);
    expect(body.series['foehn.sGlobal.relHumidity']).toEqual([]);
  });

  it('names the source when it cannot be read', async () => {
    const failing: Source = { ...readOnlySource(), read: () => Promise.reject(new Error('kaputt')) };
    const { app } = await boot({}, failing);
    await app.poll();
    expect([app.state.ok, app.state.error]).toEqual([false, 'Föhn nicht erreichbar: kaputt']);
  });
});

describe('mode write', () => {
  it('logs the change even when the ISG cannot be re-read afterwards', async () => {
    const { app, url } = await boot();
    await app.poll(true);
    const before = logs.length;
    mock.failing = ['0'];
    const res = await write(url, '/api/mode', { value: 1 }, { method: 'PUT' });
    expect(res.status).toBe(502);
    expect(mock.vals.val39).toBe('1');
    expect(logs.slice(before)).toContain('Betriebsart -> BEREITSCHAFT');
  });
});
