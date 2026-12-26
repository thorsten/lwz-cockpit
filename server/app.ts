import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  HistoryResponse,
  ModeWriteResponse,
  Program,
  ProgramName,
  ProgramsResponse,
  ProgramWrite,
  Range,
  Setting,
  SettingChange,
  SettingsGroup,
  SettingsPage,
  SettingsResponse,
  SettingsWriteResponse,
  State,
  StateResponse,
} from '../shared/types.ts';
import { Store } from './db.ts';
import { HttpError, hostAllowed, json, readJson, serveStatic } from './http.ts';
import {
  buildProgramPayload,
  formatNumber,
  Isg,
  IsgError,
  MODE_FIELD,
  PAGES,
  type ParsedEntry,
  PROGRAMS,
  parseErrors,
  parseInfoPage,
  parseProgram,
  parseSettings,
  parseStart,
  type SaveField,
  SETTINGS_PAGES,
  WRITABLE,
} from './isg.ts';
import { toValues } from './values.ts';

export interface Config {
  isgUrl: string;
  port: number;
  pollSeconds: number;
  dataDir: string;
  rawDays: number;
  readOnly: boolean;
  /** Namen, unter denen die App zusätzlich erreichbar sein darf (ALLOWED_HOSTS), siehe hostAllowed */
  allowedHosts: string[];
  /** Ergebnis von "npm run build" */
  webDir: string;
  log: (...args: unknown[]) => void;
}

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');

export function loadConfig(env: Record<string, string | undefined>): Config {
  return {
    isgUrl: env.ISG_URL ?? 'http://192.168.2.147',
    port: Number(env.PORT ?? 8080),
    pollSeconds: Math.max(20, Number(env.POLL_SECONDS ?? 60)),
    dataDir: env.DATA_DIR ?? './data',
    rawDays: Number(env.RAW_DAYS ?? 30),
    readOnly: /^(1|true|yes)$/i.test(env.READ_ONLY ?? ''),
    allowedHosts: (env.ALLOWED_HOSTS ?? '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
    webDir: resolve(env.WEB_DIR ?? join(root, 'dist')),
    log: (...args) => console.log(new Date().toISOString(), ...args),
  };
}

const localDay = (d = new Date()): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const INFO_PAGES = ['anlage', 'waermepumpe', 'status', 'fachmann'] as const;
// Was nicht bei jeder Abfrage gelesen wird, hat ein eigenes Alter
const REFRESH_MS = 10 * 60_000; // Einstellungen und Programme im Hintergrund frisch halten
const ERRORS_MS = 10 * 60_000; // Fehlerliste
const COMPACT_MS = 60 * 60_000; // alte Rohwerte verdichten

interface Cached<T> {
  /** Zeitpunkt des letzten Lesens in ms, 0 = noch nie */
  readonly readAt: number;
  /** Aus dem Speicher; nur beim allerersten Mal vom ISG */
  get(): Promise<T>;
  /** Neu vom ISG lesen. Läuft schon ein Lesen, bekommt der Aufrufer dessen Ergebnis statt eines zweiten. */
  refresh(urgent?: boolean): Promise<T>;
}

function cached<T extends object>(read: (urgent: boolean) => Promise<T>): Cached<T> {
  let value: T | null = null;
  let readAt = 0;
  let pending: Promise<T> | null = null;
  const refresh = (urgent = true): Promise<T> => {
    pending ??= read(urgent)
      .then((fresh) => {
        value = fresh;
        readAt = Date.now();
        return fresh;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  };
  return {
    get readAt() {
      return readAt;
    },
    get: async () => value ?? refresh(),
    refresh,
  };
}

// Anfragen sind ungeprüftes JSON: erst die Form prüfen, dann verwenden
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parseModeWrite(body: unknown): number {
  if (!isRecord(body) || typeof body.value !== 'number') throw new HttpError(400, 'Unbekannte Betriebsart.');
  return body.value;
}

function parseSettingsWrite(body: unknown): SettingChange[] {
  const changes = isRecord(body) ? body.changes : undefined;
  if (!Array.isArray(changes) || changes.length === 0 || changes.length > 20) throw new HttpError(400, 'Keine Änderungen übergeben.');
  return changes.map((c: unknown) => {
    if (!isRecord(c) || typeof c.id !== 'string' || typeof c.value !== 'number' || !Number.isFinite(c.value))
      throw new HttpError(400, 'Kein gültiger Zahlenwert.');
    return { id: c.id, value: c.value };
  });
}

const isRange = (r: unknown): r is Range => Array.isArray(r) && r.length === 2 && r.every((n) => typeof n === 'number');

function parseProgramWrite(body: unknown): ProgramWrite {
  const days = isRecord(body) ? body.days : undefined;
  if (!Array.isArray(days)) throw new HttpError(400, 'Kein gültiges Zeitprogramm.');
  return {
    days: days.map((d: unknown) => {
      const ranges = isRecord(d) ? d.ranges : undefined;
      if (!Array.isArray(ranges) || !ranges.every(isRange)) throw new HttpError(400, 'Kein gültiges Zeitprogramm.');
      return { ranges };
    }),
  };
}

export interface App {
  readonly server: Server;
  readonly state: State;
  readonly store: Store;
  /** Liest einmal alle Seiten vom ISG. full: auch das, was sonst nur alle zehn Minuten gelesen wird (Fehlerliste, Einstellungen, Programme). */
  poll(full?: boolean): Promise<void>;
  /** Startet den Webserver und die regelmäßige Abfrage. */
  start(): Promise<void>;
  stop(): Promise<void>;
}

export function createApp(config: Config): App {
  const { log } = config;
  const isg = new Isg(config.isgUrl, { readOnly: config.readOnly });
  const store = new Store(config.dataDir, { rawDays: config.rawDays });
  const state: State = {
    ts: 0,
    ok: false,
    error: 'Noch keine Daten vom ISG.',
    values: {},
    flags: [],
    mode: null,
    modes: [],
    energyManagement: null,
    system: null,
    errors: [],
  };

  const readSettingsPage = async (name: SettingsPage, urgent: boolean): Promise<Setting[]> =>
    parseSettings(await isg.get(SETTINGS_PAGES[name], { urgent })).filter((s) => WRITABLE[s.id]);
  const readProgram = async (name: ProgramName, urgent: boolean): Promise<Program> => ({
    label: PROGRAMS[name].label,
    days: parseProgram(await isg.get(PROGRAMS[name].page, { urgent })),
  });

  // Einstellungen und Zeitprogramme liegen immer im Speicher bereit, damit die Oberfläche
  // nicht auf das langsame ISG (rund 2 s je Seite) warten muss.
  const settings = cached(async (urgent): Promise<SettingsGroup[]> => {
    const groups: SettingsGroup[] = [];
    for (const name of Object.keys(SETTINGS_PAGES) as SettingsPage[]) groups.push({ name, items: await readSettingsPage(name, urgent) });
    return groups;
  });
  const programs = cached(async (urgent): Promise<Record<ProgramName, Program>> => {
    const out = {} as Record<ProgramName, Program>;
    for (const name of Object.keys(PROGRAMS) as ProgramName[]) out[name] = await readProgram(name, urgent);
    return out;
  });

  let errorsAt = 0;
  let compactedAt = 0;
  let running: Promise<void> | null = null;

  // Läuft schon eine Abfrage, bekommt der Aufrufer deren Ergebnis statt einer zweiten.
  // full wartet eine laufende Abfrage ab und liest danach alles.
  function poll(full = false): Promise<void> {
    if (running && full) return running.then(() => poll(true));
    running ??= pollOnce(full).finally(() => {
      running = null;
    });
    return running;
  }

  async function pollOnce(full: boolean): Promise<void> {
    try {
      const entries: ParsedEntry[] = [];
      for (const page of INFO_PAGES) entries.push(...parseInfoPage(await isg.get(PAGES[page]), page));
      if (entries.length === 0) throw new Error('Die ISG-Seiten enthielten keine Messwerte (Oberfläche geändert?).');
      const start = parseStart(await isg.get(PAGES.start));
      if (full || Date.now() - errorsAt > ERRORS_MS) {
        state.errors = parseErrors(await isg.get(PAGES.fehler));
        errorsAt = Date.now();
      }

      const { values, flags } = toValues(entries);
      const ts = Math.floor(Date.now() / 1000);
      store.record(ts, localDay(), Object.values(values));
      Object.assign(state, { ts, ok: true, error: null, values, flags, ...start } satisfies Partial<State>);
      if (Date.now() - compactedAt > COMPACT_MS) {
        const removed = store.compact(ts);
        compactedAt = Date.now();
        if (removed) log(`Historie verdichtet (${removed} Rohwerte)`);
      }
    } catch (err) {
      state.ok = false;
      state.error = `ISG nicht erreichbar: ${message(err)}`;
      log('Abfrage fehlgeschlagen:', message(err));
      return;
    }
    try {
      if (full || Date.now() - settings.readAt > REFRESH_MS) await settings.refresh(false);
      if (full || Date.now() - programs.readAt > REFRESH_MS) await programs.refresh(false);
    } catch (err) {
      log('Einstellungen konnten nicht aktualisiert werden:', message(err));
    }
  }

  function assertWritable(req: IncomingMessage): void {
    if (config.readOnly) throw new HttpError(403, 'Die App läuft im Nur-Lese-Modus (READ_ONLY).');
    // Schutz vor fremden Webseiten, die im Heimnetz Formulare an die App schicken
    if (req.headers['x-requested-with'] !== 'lwz-cockpit') throw new HttpError(403, 'Anfrage abgelehnt.');
    const origin = req.headers.origin;
    if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.host)) throw new HttpError(403, 'Anfrage abgelehnt.');
  }

  async function writeMode(value: number): Promise<ModeWriteResponse> {
    // Vor der ersten Abfrage sind die Betriebsarten noch nicht bekannt
    const modes = state.modes.length ? state.modes : parseStart(await isg.get(PAGES.start, { urgent: true })).modes;
    const mode = modes.find((m) => m.value === value);
    if (!mode) throw new HttpError(400, 'Unbekannte Betriebsart.');
    await isg.save([{ name: MODE_FIELD, value: String(mode.value) }]);
    log(`Betriebsart -> ${mode.label}`);
    const after = parseStart(await isg.get(PAGES.start, { urgent: true }));
    Object.assign(state, { mode: after.mode, modes: after.modes } satisfies Partial<State>);
    return { mode: after.mode };
  }

  /** Schreibt mehrere Sollwerte in einem Rutsch: ein save.php-Aufruf, danach jede betroffene Seite einmal neu lesen. */
  async function writeSettings(changes: SettingChange[]): Promise<SettingsWriteResponse> {
    const groups = await settings.get();
    const fields: SaveField[] = [];
    const pages = new Set<SettingsPage>();
    for (const { id, value } of changes) {
      const spec = WRITABLE[id];
      const current = spec?.kind === 'number' ? groups.find((g) => g.name === spec.page)?.items.find((x) => x.id === id) : undefined;
      if (spec?.kind !== 'number' || !current) throw new HttpError(400, 'Dieser Parameter kann nicht geändert werden.');
      const stepped = Math.round(value / current.step) * current.step;
      if (stepped < current.min || stepped > current.max) {
        throw new HttpError(400, `${current.label}: erlaubt sind ${current.min} bis ${current.max}${current.unit ? ` ${current.unit}` : ''}.`);
      }
      fields.push({ name: id, value: formatNumber(stepped, current.step) });
      pages.add(spec.page);
      log(`${current.label} (${id}): ${current.value} -> ${stepped}`);
    }
    await isg.save(fields);
    for (const name of pages) {
      const group = groups.find((g) => g.name === name);
      if (group) group.items = await readSettingsPage(name, true);
    }
    // Die Übersicht soll die neuen Sollwerte gleich zeigen, nicht erst nach der nächsten Abfrage
    void poll();
    return { groups };
  }

  async function writeProgram(name: string, wanted: ProgramWrite): Promise<Program> {
    if (!(name in PROGRAMS)) throw new HttpError(404, 'Unbekanntes Programm.');
    const key = name as ProgramName;
    const all = await programs.get();
    const current = all[key].days;
    if (current.length !== 7) throw new HttpError(502, 'Zeitprogramm konnte nicht vom ISG gelesen werden.');
    let fields: SaveField[];
    try {
      fields = buildProgramPayload(current, wanted.days);
    } catch (err) {
      throw new HttpError(400, message(err));
    }
    await isg.save(fields);
    log(`${PROGRAMS[key].label} gespeichert`);
    all[key] = await readProgram(key, true);
    return all[key];
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!hostAllowed(req.headers.host, config.allowedHosts)) {
      throw new HttpError(
        403,
        `Unter dem Namen „${req.headers.host ?? ''}“ ist die App nicht freigegeben. Per IP-Adresse aufrufen oder den Namen in ALLOWED_HOSTS eintragen.`,
      );
    }
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;
    const q = url.searchParams;
    if (!path.startsWith('/api/')) return serveStatic(config.webDir, path, req, res);

    if (req.method === 'GET' && path === '/api/state') {
      const body: StateResponse = {
        ...state,
        age: state.ts ? Math.floor(Date.now() / 1000) - state.ts : null,
        readOnly: config.readOnly,
        pollSeconds: config.pollSeconds,
      };
      return json(req, res, 200, body);
    }
    if (req.method === 'GET' && path === '/api/history') {
      const keys = (q.get('keys') ?? '').split(',').filter(Boolean).slice(0, 12);
      const to = Number(q.get('to')) || Math.floor(Date.now() / 1000);
      const from = Number(q.get('from')) || to - 86400;
      const body: HistoryResponse = { from, to, ...store.history(keys, from, to) };
      return json(req, res, 200, body);
    }
    if (req.method === 'GET' && path === '/api/daily') {
      const days = Math.min(400, Number(q.get('days')) || 30);
      return json(req, res, 200, store.daily(localDay(new Date(Date.now() - days * 86400_000))));
    }
    if (req.method === 'GET' && path === '/api/settings') {
      const groups = await (q.has('fresh') ? settings.refresh() : settings.get());
      const body: SettingsResponse = { groups, readAt: settings.readAt, mode: state.mode, modes: state.modes, readOnly: config.readOnly };
      return json(req, res, 200, body);
    }
    if (req.method === 'POST' && path === '/api/settings') {
      assertWritable(req);
      return json(req, res, 200, await writeSettings(parseSettingsWrite(await readJson(req))));
    }
    if (req.method === 'PUT' && path === '/api/mode') {
      assertWritable(req);
      return json(req, res, 200, await writeMode(parseModeWrite(await readJson(req))));
    }
    if (req.method === 'GET' && path === '/api/programs') {
      const all = await (q.has('fresh') ? programs.refresh() : programs.get());
      const body: ProgramsResponse = { programs: all, readAt: programs.readAt, readOnly: config.readOnly };
      return json(req, res, 200, body);
    }
    const prog = path.match(/^\/api\/programs\/([a-z]+)$/);
    if (req.method === 'PUT' && prog) {
      assertWritable(req);
      return json(req, res, 200, await writeProgram(prog[1]!, parseProgramWrite(await readJson(req))));
    }
    throw new HttpError(404, 'Nicht gefunden.');
  }

  const server = createServer((req, res) => {
    route(req, res).catch((err: unknown) => {
      // Eigene Absagen behalten ihren Status, Ärger mit dem ISG ist 502, alles andere ein Fehler der App
      const status = err instanceof HttpError ? err.status : err instanceof IsgError ? 502 : 500;
      if (status >= 500) log('Fehler:', err instanceof Error && status === 500 ? (err.stack ?? err.message) : message(err));
      json(req, res, status, { error: status === 500 ? 'Interner Fehler der App, siehe Protokoll des Dienstes.' : message(err) });
    });
  });
  let timer: NodeJS.Timeout | undefined;

  return {
    server,
    state,
    store,
    poll,
    start: () =>
      new Promise((done) => {
        server.listen(config.port, () => {
          log(`LWZ Cockpit läuft auf Port ${config.port}, ISG: ${config.isgUrl}, Abfrage alle ${config.pollSeconds} s${config.readOnly ? ', nur lesend' : ''}`);
          void poll();
          timer = setInterval(() => void poll(), config.pollSeconds * 1000);
          done();
        });
      }),
    stop: () =>
      new Promise((done) => {
        clearInterval(timer);
        server.close(() => {
          store.close();
          done();
        });
        server.closeAllConnections();
      }),
  };
}
