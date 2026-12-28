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
  SettingChange,
  SettingsGroup,
  SettingsPage,
  SettingsResponse,
  SettingsWriteResponse,
  SourceId,
  State,
  StateResponse,
} from '../shared/types.ts';
import { SOURCE_FROM } from '../shared/types.ts';
import { Store } from './db.ts';
import { Foehn } from './foehn.ts';
import { foehnSource } from './foehn-source.ts';
import { HttpError, hostAllowed, json, readJson, serveStatic } from './http.ts';
import { Isg, isgSource } from './isg.ts';
import { PROGRAM_NAMES, RefusedError, SETTINGS_PAGE_NAMES, type SettingWrite, type Source, SourceError, type Writer } from './source.ts';
import { toValues } from './values.ts';

export interface Config {
  isgUrl: string;
  /** Woher gelesen wird (SOURCE). Mit foehn läuft die App nur lesend. */
  source: SourceId;
  /** Adresse von Föhn (FOEHN_URL), nur mit source "foehn" */
  foehnUrl: string;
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
  const source = env.SOURCE ?? 'isg';
  if (source !== 'isg' && source !== 'foehn') throw new Error(`SOURCE=${source}: erlaubt sind isg und foehn.`);
  const foehnUrl = env.FOEHN_URL ?? '';
  if (source === 'foehn' && !foehnUrl) throw new Error('SOURCE=foehn braucht FOEHN_URL, z. B. http://raspi:8580.');
  return {
    isgUrl: env.ISG_URL ?? 'http://192.168.2.147',
    source,
    foehnUrl,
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

// Was nicht bei jeder Abfrage gelesen wird, hat ein eigenes Alter
const REFRESH_MS = 10 * 60_000; // Einstellungen und Programme im Hintergrund frisch halten
const ERRORS_MS = 10 * 60_000; // Fehlerliste
const COMPACT_MS = 60 * 60_000; // alte Rohwerte verdichten

interface Cached<T> {
  /** Zeitpunkt des letzten Lesens in ms, 0 = noch nie */
  readonly readAt: number;
  /** Aus dem Speicher; nur beim allerersten Mal von der Quelle */
  get(): Promise<T>;
  /** Neu von der Quelle lesen. Läuft schon ein Lesen, bekommt der Aufrufer dessen Ergebnis statt eines zweiten. */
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
  /** Liest einmal alles von der Quelle. full: auch das, was sonst nur alle zehn Minuten gelesen wird (Fehlerliste, Einstellungen, Programme). */
  poll(full?: boolean): Promise<void>;
  /** Startet den Webserver und die regelmäßige Abfrage. */
  start(): Promise<void>;
  stop(): Promise<void>;
}

export function createSource(config: Config): Source {
  if (config.source === 'foehn') return foehnSource(new Foehn(config.foehnUrl), config.log);
  return isgSource(new Isg(config.isgUrl, { readOnly: config.readOnly }));
}

export function createApp(config: Config, source: Source = createSource(config)): App {
  const { log } = config;
  // Ohne writer gibt es nichts zu schreiben, egal was READ_ONLY sagt
  const readOnly = config.readOnly || !source.writer;
  const refreshMs = source.refreshMs ?? REFRESH_MS;
  const store = new Store(config.dataDir, { rawDays: config.rawDays });
  const state: State = {
    ts: 0,
    ok: false,
    error: `Noch keine Daten ${SOURCE_FROM[source.id]}.`,
    values: {},
    flags: [],
    mode: null,
    modes: [],
    energyManagement: null,
    system: null,
    errors: [],
  };

  // Einstellungen und Zeitprogramme liegen immer im Speicher bereit, damit die Oberfläche
  // nicht auf die Quelle warten muss (das ISG braucht rund 2 s je Seite).
  const settings = cached(async (urgent): Promise<SettingsGroup[]> => {
    const groups: SettingsGroup[] = [];
    for (const name of SETTINGS_PAGE_NAMES) groups.push({ name, items: await source.settings(name, urgent) });
    return groups;
  });
  const programs = cached(async (urgent): Promise<Record<ProgramName, Program>> => {
    const out = {} as Record<ProgramName, Program>;
    for (const name of PROGRAM_NAMES) out[name] = await source.program(name, urgent);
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
      const { entries, ...start } = await source.read();
      if (full || Date.now() - errorsAt > ERRORS_MS) {
        state.errors = await source.errors();
        errorsAt = Date.now();
      }

      const { values, flags } = toValues(entries);
      const ts = Math.floor(Date.now() / 1000);
      store.record(
        ts,
        localDay(),
        Object.values(values).filter((e) => e.history !== false),
      );
      Object.assign(state, { ts, ok: true, error: null, values, flags, ...start } satisfies Partial<State>);
      if (Date.now() - compactedAt > COMPACT_MS) {
        const removed = store.compact(ts);
        compactedAt = Date.now();
        if (removed) log(`Historie verdichtet (${removed} Rohwerte)`);
      }
    } catch (err) {
      state.ok = false;
      state.error = `${source.label} nicht erreichbar: ${message(err)}`;
      log('Abfrage fehlgeschlagen:', message(err));
      return;
    }
    try {
      if (full || Date.now() - settings.readAt >= refreshMs) await settings.refresh(false);
      if (full || Date.now() - programs.readAt >= refreshMs) await programs.refresh(false);
    } catch (err) {
      log('Einstellungen konnten nicht aktualisiert werden:', message(err));
    }
  }

  function writerFor(req: IncomingMessage): Writer {
    if (!source.writer) throw new HttpError(403, `Mit ${source.label} läuft die App nur lesend.`);
    if (config.readOnly) throw new HttpError(403, 'Die App läuft im Nur-Lese-Modus (READ_ONLY).');
    // Schutz vor fremden Webseiten, die im Heimnetz Formulare an die App schicken
    if (req.headers['x-requested-with'] !== 'lwz-cockpit') throw new HttpError(403, 'Anfrage abgelehnt.');
    const origin = req.headers.origin;
    if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.host)) throw new HttpError(403, 'Anfrage abgelehnt.');
    return source.writer;
  }

  async function writeMode(writer: Writer, value: number): Promise<ModeWriteResponse> {
    // Vor der ersten Abfrage sind die Betriebsarten noch nicht bekannt
    const modes = state.modes.length ? state.modes : (await writer.modes()).modes;
    const mode = modes.find((m) => m.value === value);
    if (!mode) throw new HttpError(400, 'Unbekannte Betriebsart.');
    await writer.mode(mode);
    // Erst protokollieren, dann neu lesen: Geschrieben ist es auch, wenn das Lesen danach scheitert
    log(`Betriebsart -> ${mode.label}`);
    const after = await writer.modes();
    Object.assign(state, { mode: after.mode, modes: after.modes } satisfies Partial<State>);
    return { mode: after.mode };
  }

  /** Schreibt mehrere Sollwerte in einem Rutsch, danach jede betroffene Seite einmal neu lesen. */
  async function writeSettings(writer: Writer, changes: SettingChange[]): Promise<SettingsWriteResponse> {
    const groups = await settings.get();
    const writes: SettingWrite[] = [];
    const pages = new Set<SettingsPage>();
    for (const { id, value } of changes) {
      const group = groups.find((g) => g.items.some((x) => x.id === id));
      const current = group?.items.find((x) => x.id === id);
      if (!group || !current) throw new HttpError(400, 'Dieser Parameter kann nicht geändert werden.');
      const stepped = Math.round(value / current.step) * current.step;
      if (stepped < current.min || stepped > current.max) {
        throw new HttpError(400, `${current.label}: erlaubt sind ${current.min} bis ${current.max}${current.unit ? ` ${current.unit}` : ''}.`);
      }
      writes.push({ setting: current, value: stepped });
      pages.add(group.name);
      log(`${current.label} (${id}): ${current.value} -> ${stepped}`);
    }
    await writer.settings(writes);
    for (const name of pages) {
      const group = groups.find((g) => g.name === name);
      if (group) group.items = await source.settings(name, true);
    }
    // Die Übersicht soll die neuen Sollwerte gleich zeigen, nicht erst nach der nächsten Abfrage
    void poll();
    return { groups };
  }

  async function writeProgram(writer: Writer, name: string, wanted: ProgramWrite): Promise<Program> {
    const key = PROGRAM_NAMES.find((n) => n === name);
    if (!key) throw new HttpError(404, 'Unbekanntes Programm.');
    const all = await programs.get();
    const current = all[key].days;
    if (current.length !== 7) throw new HttpError(502, `Zeitprogramm konnte nicht ${SOURCE_FROM[source.id]} gelesen werden.`);
    await writer.program(current, wanted.days);
    log(`${all[key].label} gespeichert`);
    all[key] = await source.program(key, true);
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
        readOnly,
        source: source.id,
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
      const body: SettingsResponse = { groups, readAt: settings.readAt, mode: state.mode, modes: state.modes, readOnly, source: source.id };
      return json(req, res, 200, body);
    }
    if (req.method === 'POST' && path === '/api/settings') {
      const writer = writerFor(req);
      return json(req, res, 200, await writeSettings(writer, parseSettingsWrite(await readJson(req))));
    }
    if (req.method === 'PUT' && path === '/api/mode') {
      const writer = writerFor(req);
      return json(req, res, 200, await writeMode(writer, parseModeWrite(await readJson(req))));
    }
    if (req.method === 'GET' && path === '/api/programs') {
      const all = await (q.has('fresh') ? programs.refresh() : programs.get());
      const body: ProgramsResponse = { programs: all, readAt: programs.readAt, readOnly, source: source.id };
      return json(req, res, 200, body);
    }
    const prog = path.match(/^\/api\/programs\/([a-z]+)$/);
    if (req.method === 'PUT' && prog) {
      const writer = writerFor(req);
      return json(req, res, 200, await writeProgram(writer, prog[1]!, parseProgramWrite(await readJson(req))));
    }
    throw new HttpError(404, 'Nicht gefunden.');
  }

  const server = createServer((req, res) => {
    route(req, res).catch((err: unknown) => {
      // Eigene Absagen behalten ihren Status, Ärger mit der Quelle ist 502, alles andere ein Fehler der App
      const status = err instanceof HttpError ? err.status : err instanceof RefusedError ? 400 : err instanceof SourceError ? 502 : 500;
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
          log(
            `LWZ Cockpit läuft auf Port ${config.port}, ${source.label}: ${source.url}, Abfrage alle ${config.pollSeconds} s${readOnly ? ', nur lesend' : ''}`,
          );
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
