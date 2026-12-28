# Föhn als zweite Datenquelle: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** LWZ Cockpit liest mit `SOURCE=foehn` alle Daten aus der REST-API von Föhn statt vom ISG, nur lesend.

**Architecture:** `server/app.ts` spricht nur noch mit einer Schnittstelle `Source` (`server/source.ts`). Das ISG wird eine Umsetzung davon (`isgSource` in `server/isg.ts`, Verhalten unverändert), Föhn die zweite (`server/foehn.ts` Client, `server/foehn-map.ts` Zuordnung, `server/foehn-source.ts` Zusammenbau). Föhn-Werte werden auf die vorhandenen Schlüssel aus `shared/keys.ts` abgebildet, damit Oberfläche und Verlauf gleich bleiben.

**Tech Stack:** Node 26 (führt `.ts` direkt aus), TypeScript strict, Vitest, Playwright, React 19. Keine neuen Abhängigkeiten.

**Spec:** `docs/superpowers/specs/2026-12-28-foehn-source-design.md`

## Global Constraints

- Sprache: UI-Texte und Doku deutsch; Code, Bezeichner, Testnamen und Commits englisch.
- Commits: Conventional Commits, nur die Scopes `api`, `isg`, `store`, `frontend`, `ui`, `e2e`, `docker`, `deploy`, `deps`, sonst ohne Scope. Keine `Co-Authored-By`-Zeile, kein „Generated with Claude Code“.
- Vor jedem Commit `make precommit`. Vor „fertig“ `make check`.
- Fehlt in der Umgebung die Git-Identität: nicht `git config` ändern, sondern für den einzelnen Commit `GIT_AUTHOR_NAME`/`GIT_AUTHOR_EMAIL`/`GIT_COMMITTER_NAME`/`GIT_COMMITTER_EMAIL` aus `git log -1 --format='%an|%ae' a5c72a5` setzen.
- Nur löschbare Typ-Syntax: keine Enums, keine Parameter-Properties. Kein `any`.
- `noUncheckedIndexedAccess` und `exactOptionalPropertyTypes` sind an: optionale Felder per bedingtem Spread setzen, nicht mit `undefined`.
- Abdeckung ≥ 90 % (Zeilen, Anweisungen, Funktionen, Zweige) für Dienst und Oberfläche. `server/testing/` ist ausgenommen.
- Über Föhn wird nie geschrieben: kein Aufruf von `PUT`, `POST …/refresh` oder `GET /api/v1/raw`. Der Föhn-Client hat dafür keine Methode.
- `Isg.save()`, `saveable` und `WRITABLE` bleiben unverändert.
- Kein Test und kein Agent spricht mit einem echten ISG oder einem echten Föhn. Nur die Nachbauten in `server/testing/`.
- Keine Daten erfinden: fehlt ein Wert, fehlt der Eintrag (Oberfläche zeigt „–“).
- Schlüssel von Messwerten stehen nur in `shared/keys.ts` (Tests ausgenommen).
- Branch: `feat/foehn-source`. Nicht auf `main` pushen.

## Abweichungen von der Spec (mit Task 8 in der Spec nachgezogen)

Beim Lesen des Föhn-Quelltexts (`src/api.rs`, `src/store.rs`, `src/registers.rs`, `src/codec.rs`, Stand 28.12.2026) gefunden:

1. Ein Schaltpaar ist kein Text `06:00--22:00`, sondern zwei Werte: `programHC1_Mo_0.start` und `programHC1_Mo_0.end`, je `"06:00"` oder `"n.a."`.
2. Die Tage heißen bei Föhn `Mo`, `Tu`, `We`, `Th`, `Fr`, `Sa`, `So`.
3. Die Grenzen heißen in `/api/v1/registers` `min` und `max` (Text), nicht `argMin`/`argMax`. Die Schrittweite folgt aus `layout`: `5temp` → 0,1, `1clean` → 1.
4. Die Fehlerliste hat vier Plätze (`fault0…` bis `fault3…`).
5. `FoehnSource` liegt in einer eigenen Datei `server/foehn-source.ts`, damit `foehn.ts` (Client) und `foehn-map.ts` (Zuordnung) sich nicht gegenseitig importieren.
6. Ladetexte, die erscheinen, bevor die Oberfläche die Quelle kennt, nennen keine Quelle mehr („Liest Einstellungen …“ statt „… vom ISG …“).
7. Zeitfenster über Mitternacht (Beginn ≥ Ende) kann `Range` nicht darstellen: Das Programm gilt dann als nicht lesbar (502), es wird nichts umgedeutet.
8. `Source` hat zusätzlich `url` (für die Startmeldung), und `Writer` ist anders geschnitten als in der Spec skizziert (siehe Task 1).

## Review Focus

1. **Föhn ist gerade gestartet und hat Parameter und Programme noch nicht gelesen.** Erwartet: Sollwerte ohne Wert zeigen „–“, ein Programm ohne Werte antwortet mit 502 und einer Meldung, die das sagt; die Übersicht läuft trotzdem. Test: Task 4 (`toSettings` mit fehlendem Wert, `toProgram` mit fehlendem Schaltpaar) und Task 5 (Übersicht bleibt `ok`).
2. **Föhn läuft, die Wärmepumpe ist abgezogen (`health` 503).** Erwartet: Warnung „Föhn nicht erreichbar: Föhn hat keine Verbindung zur Wärmepumpe …“, alte Werte bleiben mit Alter stehen, kein Absturz. Test: Task 2 (Client) und Task 5 (App).
3. **Föhn liefert eine Zählereinheit anders als erwartet oder ohne Einheit.** Erwartet: Der Wert entfällt, statt um den Faktor 1000 falsch im Verlauf zu landen; das Protokoll nennt es einmal, nicht jede Minute. Test: Task 3 und Task 5.
4. **Zeitprogramm mit Fenster über Mitternacht oder außerhalb des Viertelstundenrasters.** Erwartet: 502 mit Tag und Registername, keine gerundete oder umgedeutete Anzeige. Test: Task 4.
5. **Jemand schickt bei `SOURCE=foehn` eine Schreibanfrage, auch mit `READ_ONLY=false`.** Erwartet: 403, und bei Föhn kommt keine Anfrage an, die nicht `GET` ist. Test: Task 5 (`mock.writes` bleibt leer).

---

### Task 1: Schnittstelle `Source`, ISG dahinter

Reiner Umbau ohne Verhaltensänderung am ISG, dazu drei kleine neue Fähigkeiten in `app.ts`: Quelle in den Antworten, 403 ohne `writer`, `history: false`.

**Files:**

- Create: `server/source.ts`
- Modify: `shared/types.ts`, `server/isg.ts`, `server/values.ts`, `server/app.ts`, `web/src/test/fixtures.ts`
- Test: `server/app.test.ts`

**Interfaces:**

- Consumes: nichts.
- Produces (von späteren Tasks benutzt):
  - `shared/types.ts`: `type SourceId = 'isg' | 'foehn'`, `SOURCE_LABELS: Record<SourceId, string>`, `SOURCE_FROM: Record<SourceId, string>`, `Entry.history?: false`, Feld `source: SourceId` in `StateResponse`, `SettingsResponse`, `ProgramsResponse`.
  - `server/source.ts`: `SourceError`, `RefusedError`, `ParsedEntry`, `Reading`, `ModeState`, `SettingWrite`, `Writer`, `Source`, `DAYS`, `SETTINGS_PAGE_NAMES`, `PROGRAM_NAMES`.
  - `server/isg.ts`: `isgSource(isg: Isg): Source`.
  - `server/app.ts`: `createSource(config: Config): Source`, `createApp(config: Config, source?: Source): App`.

- [ ] **Step 1: Failing tests schreiben**

In `server/app.test.ts` den Import ergänzen und `boot` um die Quelle erweitern:

```ts
import type { ParsedEntry, Source } from './source.ts';
```

```ts
async function boot(overrides: Partial<Config> = {}, source?: Source): Promise<{ app: App; url: string }> {
  const config: Config = { ...loadConfig({}), isgUrl, port: 0, dataDir: ':memory:', webDir, log: (...a) => logs.push(a.join(' ')), ...overrides };
  const app = source ? createApp(config, source) : createApp(config);
  apps.push(app);
  await app.start();
  return { app, url: `http://127.0.0.1:${(app.server.address() as AddressInfo).port}` };
}
```

Am Ende der Datei:

```ts
describe('source', () => {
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
```

- [ ] **Step 2: Tests laufen lassen, sie müssen scheitern**

Run: `npx vitest run --config vitest.server.config.ts server/app.test.ts -t source`
Expected: FAIL. `./source.ts` gibt es nicht (Importfehler).

- [ ] **Step 3: `shared/types.ts` erweitern**

Direkt unter dem Kopfkommentar einfügen:

```ts
/** Woher der Dienst liest: das ISG oder Föhn (https://github.com/thorsten/foehn). */
export type SourceId = 'isg' | 'foehn';
/** Name der Quelle für Meldungen */
export const SOURCE_LABELS: Record<SourceId, string> = { isg: 'ISG', foehn: 'Föhn' };
/** Im Satz: "gelesen vom ISG", "gelesen von Föhn" */
export const SOURCE_FROM: Record<SourceId, string> = { isg: 'vom ISG', foehn: 'von Föhn' };
```

In `Entry` nach `counter?`:

```ts
  /** false: steht unter „Werte“, kommt aber nicht in den Verlauf (nicht zugeordnete Werte von Föhn) */
  history?: false;
```

In `StateResponse`, `SettingsResponse` und `ProgramsResponse` je eine Zeile ergänzen:

```ts
source: SourceId;
```

Den Kommentar von `readOnly` gibt es nicht; in `StateResponse` über `readOnly` ergänzen:

```ts
/** READ_ONLY gesetzt oder eine Quelle, über die nicht geschrieben wird */
```

In `web/src/test/fixtures.ts` in `state`, `settings` und `programs` jeweils nach `readOnly: false,` die Zeile `source: 'isg',` einfügen.

- [ ] **Step 4: `server/source.ts` anlegen**

```ts
// Schnittstelle zwischen dem Dienst (app.ts) und der Anlage. Dahinter liegt entweder das ISG (isg.ts) oder Föhn
// (foehn-source.ts). app.ts kennt nur diese Datei: Zwischenspeicher, Abfragetakt, Verlauf und die Prüfung der
// Anfragen sind für beide Quellen gleich.
import type {
  EnergyManagement,
  Entry,
  Mode,
  Program,
  ProgramDay,
  ProgramName,
  ProgramWrite,
  Setting,
  SettingsPage,
  SourceId,
  SystemStatus,
} from '../shared/types.ts';

/** Die Quelle ist nicht erreichbar oder antwortet nicht wie erwartet (für den Aufrufer: HTTP 502). */
export class SourceError extends Error {}

/** Die Quelle nimmt die Anfrage so nicht an, z. B. ein unmögliches Zeitprogramm (für den Aufrufer: HTTP 400). */
export class RefusedError extends Error {}

/** Gelesene Zeile: Messwert oder Zustand (flag). */
export interface ParsedEntry extends Entry {
  flag?: boolean;
}

/** Ein Lesedurchlauf: alle Messwerte und Zustände, dazu Betriebsart und Meldungen der Anlage. */
export interface Reading {
  entries: ParsedEntry[];
  mode: Mode | null;
  modes: Mode[];
  energyManagement: EnergyManagement | null;
  system: SystemStatus | null;
}

export type ModeState = Pick<Reading, 'mode' | 'modes'>;

/** Ein Sollwert, der geschrieben werden soll. value liegt schon im Raster und innerhalb der Grenzen von setting. */
export interface SettingWrite {
  setting: Setting;
  value: number;
}

export interface Writer {
  /** Betriebsarten lesen, wenn sie noch nicht bekannt sind */
  modes(): Promise<ModeState>;
  /** Betriebsart schreiben und neu lesen */
  mode(mode: Mode): Promise<ModeState>;
  settings(writes: SettingWrite[]): Promise<void>;
  /** Zeitprogramm schreiben. Passt wanted nicht zu current: RefusedError. */
  program(current: ProgramDay[], wanted: ProgramWrite['days']): Promise<void>;
}

export interface Source {
  readonly id: SourceId;
  /** Name für Meldungen und Protokoll */
  readonly label: string;
  /** Adresse, nur für die Startmeldung */
  readonly url: string;
  read(): Promise<Reading>;
  /** Fehlerliste der Anlage, je Eintrag eine Zeile */
  errors(): Promise<string[][]>;
  /** urgent: Anfrage aus der Oberfläche, vor der Hintergrundabfrage */
  settings(page: SettingsPage, urgent: boolean): Promise<Setting[]>;
  program(name: ProgramName, urgent: boolean): Promise<Program>;
  /** Fehlt bei Quellen, über die nicht geschrieben wird */
  readonly writer?: Writer;
}

export const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
export const SETTINGS_PAGE_NAMES: SettingsPage[] = ['heizen', 'warmwasser', 'lueften'];
export const PROGRAM_NAMES: ProgramName[] = ['heizen', 'warmwasser', 'lueften'];
```

- [ ] **Step 5: `server/isg.ts` umstellen**

Importe am Dateianfang ersetzen bzw. ergänzen:

```ts
import type { EnergyManagement, Mode, ProgramDay, ProgramName, ProgramWrite, Range, Setting, SettingsPage, SystemStatus } from '../shared/types.ts';
import { SOURCE_LABELS } from '../shared/types.ts';
import { DAYS, type ModeState, type ParsedEntry, RefusedError, type Source, SourceError } from './source.ts';

export { DAYS };
export type { ParsedEntry };
```

Die bisherige Zeile `export const DAYS = [...]` und das bisherige `export interface ParsedEntry extends Entry { flag?: boolean }` samt Kommentar löschen (`Entry` wird in `isg.ts` danach nicht mehr importiert).

`IsgError` ändern:

```ts
/** Das ISG ist nicht erreichbar oder antwortet nicht wie erwartet (für den Aufrufer: HTTP 502). */
export class IsgError extends SourceError {}
```

Am Dateiende anfügen:

```ts
const INFO_PAGES = ['anlage', 'waermepumpe', 'status', 'fachmann'] as const;

/** Das ISG als Quelle des Dienstes. Geschrieben wird ausschließlich über Isg.save() und dessen Schranke. */
export function isgSource(isg: Isg): Source {
  const start = async (): Promise<ModeState> => parseStart(await isg.get(PAGES.start, { urgent: true }));
  return {
    id: 'isg',
    label: SOURCE_LABELS.isg,
    url: isg.base,
    async read() {
      const entries: ParsedEntry[] = [];
      for (const page of INFO_PAGES) entries.push(...parseInfoPage(await isg.get(PAGES[page]), page));
      if (entries.length === 0) throw new Error('Die ISG-Seiten enthielten keine Messwerte (Oberfläche geändert?).');
      return { entries, ...parseStart(await isg.get(PAGES.start)) };
    },
    errors: async () => parseErrors(await isg.get(PAGES.fehler)),
    // Nur Zahlenwerte aus WRITABLE: Die Betriebsart hat ihren eigenen Weg (writer.mode)
    settings: async (page, urgent) => parseSettings(await isg.get(SETTINGS_PAGES[page], { urgent })).filter((s) => WRITABLE[s.id]?.kind === 'number'),
    program: async (name, urgent) => ({ label: PROGRAMS[name].label, days: parseProgram(await isg.get(PROGRAMS[name].page, { urgent })) }),
    writer: {
      modes: start,
      async mode(mode) {
        await isg.save([{ name: MODE_FIELD, value: String(mode.value) }]);
        return start();
      },
      settings: (writes) => isg.save(writes.map(({ setting, value }) => ({ name: setting.id, value: formatNumber(value, setting.step) }))),
      async program(current, wanted) {
        let fields: SaveField[];
        try {
          fields = buildProgramPayload(current, wanted);
        } catch (err) {
          throw new RefusedError(err instanceof Error ? err.message : String(err), { cause: err });
        }
        await isg.save(fields);
      },
    },
  };
}
```

In `server/values.ts` den Import von `ParsedEntry` auf `./source.ts` umstellen:

```ts
import type { ParsedEntry } from './source.ts';
```

- [ ] **Step 6: `server/app.ts` umstellen**

Importblock ab `import { Store } from './db.ts';` ersetzen durch:

```ts
import { SOURCE_FROM } from '../shared/types.ts';
import { Store } from './db.ts';
import { HttpError, hostAllowed, json, readJson, serveStatic } from './http.ts';
import { Isg, isgSource } from './isg.ts';
import { PROGRAM_NAMES, RefusedError, SETTINGS_PAGE_NAMES, type SettingWrite, type Source, SourceError, type Writer } from './source.ts';
import { toValues } from './values.ts';
```

Im Typ-Import oben `Setting` entfernen (wird nicht mehr gebraucht); alles andere bleibt. Die Konstante `INFO_PAGES` in `app.ts` löschen.

Im Kommentar von `Cached` „vom ISG“ durch „von der Quelle“ ersetzen (zwei Stellen).

Vor `createApp` einfügen und die Signatur ändern:

```ts
export function createSource(config: Config): Source {
  return isgSource(new Isg(config.isgUrl, { readOnly: config.readOnly }));
}

export function createApp(config: Config, source: Source = createSource(config)): App {
  const { log } = config;
  // Ohne writer gibt es nichts zu schreiben, egal was READ_ONLY sagt
  const readOnly = config.readOnly || !source.writer;
  const store = new Store(config.dataDir, { rawDays: config.rawDays });
```

Die Zeile `const isg = new Isg(...)` entfällt. Im Anfangszustand:

```ts
    error: `Noch keine Daten ${SOURCE_FROM[source.id]}.`,
```

`readSettingsPage` und `readProgram` löschen; `settings` und `programs` werden:

```ts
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
```

In `pollOnce` den ersten `try`-Block bis einschließlich `Object.assign` ersetzen:

```ts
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
```

und im zugehörigen `catch`:

```ts
state.error = `${source.label} nicht erreichbar: ${message(err)}`;
```

`assertWritable` wird zu `writerFor` und gibt den `Writer` zurück:

```ts
function writerFor(req: IncomingMessage): Writer {
  if (!source.writer) throw new HttpError(403, `Mit ${source.label} läuft die App nur lesend.`);
  if (config.readOnly) throw new HttpError(403, 'Die App läuft im Nur-Lese-Modus (READ_ONLY).');
  // Schutz vor fremden Webseiten, die im Heimnetz Formulare an die App schicken
  if (req.headers['x-requested-with'] !== 'lwz-cockpit') throw new HttpError(403, 'Anfrage abgelehnt.');
  const origin = req.headers.origin;
  if (origin && (!URL.canParse(origin) || new URL(origin).host !== req.headers.host)) throw new HttpError(403, 'Anfrage abgelehnt.');
  return source.writer;
}
```

Die drei Schreibfunktionen:

```ts
async function writeMode(writer: Writer, value: number): Promise<ModeWriteResponse> {
  // Vor der ersten Abfrage sind die Betriebsarten noch nicht bekannt
  const modes = state.modes.length ? state.modes : (await writer.modes()).modes;
  const mode = modes.find((m) => m.value === value);
  if (!mode) throw new HttpError(400, 'Unbekannte Betriebsart.');
  const after = await writer.mode(mode);
  log(`Betriebsart -> ${mode.label}`);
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
```

In `route`:

```ts
const body: StateResponse = {
  ...state,
  age: state.ts ? Math.floor(Date.now() / 1000) - state.ts : null,
  readOnly,
  source: source.id,
  pollSeconds: config.pollSeconds,
};
```

```ts
const body: SettingsResponse = { groups, readAt: settings.readAt, mode: state.mode, modes: state.modes, readOnly, source: source.id };
```

```ts
if (req.method === 'POST' && path === '/api/settings') {
  const writer = writerFor(req);
  return json(req, res, 200, await writeSettings(writer, parseSettingsWrite(await readJson(req))));
}
if (req.method === 'PUT' && path === '/api/mode') {
  const writer = writerFor(req);
  return json(req, res, 200, await writeMode(writer, parseModeWrite(await readJson(req))));
}
```

```ts
const body: ProgramsResponse = { programs: all, readAt: programs.readAt, readOnly, source: source.id };
```

```ts
if (req.method === 'PUT' && prog) {
  const writer = writerFor(req);
  return json(req, res, 200, await writeProgram(writer, prog[1]!, parseProgramWrite(await readJson(req))));
}
```

Fehlerzuordnung im `createServer`-Callback:

```ts
// Eigene Absagen behalten ihren Status, Ärger mit der Quelle ist 502, alles andere ein Fehler der App
const status = err instanceof HttpError ? err.status : err instanceof RefusedError ? 400 : err instanceof SourceError ? 502 : 500;
```

Startmeldung:

```ts
log(`LWZ Cockpit läuft auf Port ${config.port}, ${source.label}: ${source.url}, Abfrage alle ${config.pollSeconds} s${readOnly ? ', nur lesend' : ''}`);
```

Im Kommentar von `App.poll` „vom ISG“ durch „von der Quelle“ ersetzen.

- [ ] **Step 7: Alle Tests des Dienstes laufen lassen**

Run: `npx vitest run --config vitest.server.config.ts`
Expected: PASS, auch alle bestehenden Tests in `app.test.ts` und `isg.test.ts` ohne Änderung an deren Erwartungen. Scheitert ein bestehender Test, ist der Umbau falsch, nicht der Test. Einzige zulässige Anpassung: ein Test, der die Startmeldung wörtlich prüft (`ISG: http://…/`), weil `isg.base` mit `/` endet.

- [ ] **Step 8: Checks und Commit**

Run: `make precommit && npx vitest run`
Expected: beide grün (der zweite Lauf prüft, dass die Fixtures der Oberfläche zum Vertrag passen).

```bash
git add shared/types.ts server/source.ts server/isg.ts server/values.ts server/app.ts server/app.test.ts web/src/test/fixtures.ts
git commit -m "refactor(api): put the isg behind a source interface"
```

---

### Task 2: Nachgebautes Föhn und Client

**Files:**

- Create: `server/testing/mock-foehn.ts`, `server/foehn.ts`
- Test: `server/foehn.test.ts`

**Interfaces:**

- Consumes: `SourceError` aus `server/source.ts`.
- Produces:
  - `server/foehn.ts`: `class FoehnError extends SourceError`, `type FoehnValue = number | boolean | string`, `interface FoehnReading { key: string; register: string; value: FoehnValue; unit?: string }`, `interface FoehnRegister { name: string; layout?: string; min?: string; max?: string; unit?: string }`, `class Foehn { readonly base: string; constructor(baseUrl: string, options?: { timeoutMs?: number }); readings(): Promise<FoehnReading[]>; registers(): Promise<FoehnRegister[]> }`.
  - `server/testing/mock-foehn.ts`: `createFoehnMock(options?: { delayMs?: number }): MockFoehn` mit `values`, `down`, `disconnected`, `garbled`, `fault`, `writes`, `reset()`, `listen(port?)`, `close()`.

- [ ] **Step 1: Nachbau anlegen**

`server/testing/mock-foehn.ts`:

```ts
// SELBST GEBAUT: nachgebautes Föhn (https://github.com/thorsten/foehn) für Tests und Entwicklung. Die Form der
// Antworten folgt src/api.rs und src/store.rs von Föhn (Stand 28.12.2026, v0.2), die Namen der Register der Tabelle
// data/thz-registers.json für Firmware 5.39. Es ist kein Mitschnitt; die Zahlen entsprechen denen des nachgebauten ISG.
import { createServer, type Server } from 'node:http';

export interface MockFoehn {
  server: Server;
  /** Aktuelle Werte nach Schlüssel ("sGlobal.flowTemp", "p01RoomTempDayHC1"). Tests dürfen sie ändern und löschen. */
  values: Record<string, unknown>;
  /** Einheiten nach Schlüssel, die von der Regel in unitOf abweichen sollen ('' = keine Einheit) */
  units: Record<string, string>;
  /** true: jede Anfrage endet mit HTTP 500 */
  down: boolean;
  /** true: Föhn läuft, hat aber keine Verbindung zur Wärmepumpe (health 503) */
  disconnected: boolean;
  /** 'text': readings ist kein JSON, 'shape': JSON, aber keine Liste */
  garbled: false | 'text' | 'shape';
  /** Code des einen Eintrags in der Fehlerliste, leer = keine Fehler */
  fault: string;
  /** Alle Anfragen, die nicht GET waren. Die App darf über Föhn nicht schreiben: Die Liste muss leer bleiben. */
  writes: string[];
  reset(): void;
  listen(port?: number): Promise<string>;
  close(): Promise<void>;
}

const PARAMETERS: Record<string, { layout: string; min: string; max: string; unit?: string }> = {
  p01RoomTempDayHC1: { layout: '5temp', min: '12', max: '30', unit: '°C' },
  p02RoomTempNightHC1: { layout: '5temp', min: '12', max: '30', unit: '°C' },
  p03RoomTempStandbyHC1: { layout: '5temp', min: '12', max: '30', unit: '°C' },
  p04DHWsetDayTemp: { layout: '5temp', min: '10', max: '55', unit: '°C' },
  p05DHWsetNightTemp: { layout: '5temp', min: '10', max: '55', unit: '°C' },
  p06DHWsetStandbyTemp: { layout: '5temp', min: '10', max: '55', unit: '°C' },
  p07FanStageDay: { layout: '1clean', min: '0', max: '3' },
  p08FanStageNight: { layout: '1clean', min: '0', max: '3' },
  p09FanStageStandby: { layout: '1clean', min: '0', max: '3' },
  p99FanStageParty: { layout: '1clean', min: '0', max: '3' },
};

const COUNTER_UNITS: Record<string, string> = {
  sHeatHCDay: 'Wh',
  sHeatDHWDay: 'Wh',
  sHeatRecoveredDay: 'Wh',
  sElectrHCDay: 'Wh',
  sElectrDHWDay: 'Wh',
  sHeatHCTotal: 'kWh',
  sHeatDHWTotal: 'kWh',
  sElectrHCTotal: 'kWh',
  sElectrDHWTotal: 'kWh',
};

/** Einheit wie Model::unit in src/registers.rs: bei einzelnen Registern aus der Tabelle, sonst aus dem Feldnamen. */
function unitOf(key: string): string {
  const [register = '', field = ''] = key.split('.');
  const single = COUNTER_UNITS[register] ?? PARAMETERS[register]?.unit;
  if (single) return single;
  const lower = field.toLowerCase();
  if (lower.includes('temp')) return '°C';
  if (lower.includes('humidity')) return '%';
  if (['P_Nd', 'P_Hd', 'p_HCw'].includes(field)) return 'bar';
  if (field === 'flowRate') return 'l/min';
  return '';
}

const DAY_CODES = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'So'];
const PROGRAM_START: Record<string, [string, string]> = {
  programHC1: ['00:00', '24:00'],
  programDHW: ['04:00', '22:00'],
  programFan: ['06:00', '22:00'],
};

function initial(): Record<string, unknown> {
  const values: Record<string, unknown> = {
    'sGlobal.outsideTemp': -1.8,
    'sGlobal.flowTemp': 42.1,
    'sGlobal.returnTemp': 38.7,
    'sGlobal.hotGasTemp': 76.9,
    'sGlobal.dhwTemp': 40.5,
    'sGlobal.evaporatorTemp': 4.6,
    'sGlobal.condenserTemp': 40.6,
    'sGlobal.insideTemp': 20,
    'sGlobal.flowRate': 22.5,
    'sGlobal.p_HCw': 1.7,
    'sGlobal.P_Hd': 17.89,
    'sGlobal.P_Nd': 4.6,
    'sGlobal.inputVentilatorSpeed': 41,
    'sGlobal.outputVentilatorSpeed': 26,
    'sGlobal.mainVentilatorSpeed': 18,
    'sGlobal.relHumidity': 38.5,
    'sGlobal.compressor': true,
    'sGlobal.heatingCircuitPump': true,
    'sGlobal.dhwPump': false,
    'sGlobal.boosterStage1': false,
    'sGlobal.boosterStage2': false,
    'sGlobal.boosterStage3': false,
    'sGlobal.diverterValve': false,
    'sGlobal.evuRelease': true,
    'sHC1.heatSetTemp': 26.6,
    'sHC1.heatTemp': 39.6,
    'sHC1.roomSetTemp': 20,
    'sDHW.dhwSetTemp': 45,
    'sFan.pFanstageXAirflowInlet': 162,
    'sTimedate.hour': 14,
    sHeatHCDay: 11919,
    sHeatHCTotal: 54390,
    sHeatDHWDay: 9084,
    sHeatDHWTotal: 32387,
    sHeatRecoveredDay: 8996,
    sElectrHCDay: 4147,
    sElectrHCTotal: 20726,
    sElectrDHWDay: 4383,
    sElectrDHWTotal: 15395,
    pOpMode: 'automatic',
    p01RoomTempDayHC1: 20,
    p02RoomTempNightHC1: 21,
    p03RoomTempStandbyHC1: 10,
    p04DHWsetDayTemp: 45,
    p05DHWsetNightTemp: 45,
    p06DHWsetStandbyTemp: 10,
    p07FanStageDay: 2,
    p08FanStageNight: 1,
    p09FanStageStandby: 0,
    p99FanStageParty: 3,
  };
  for (const [prefix, [start, end]] of Object.entries(PROGRAM_START)) {
    for (const day of DAY_CODES) {
      for (const slot of [0, 1, 2]) {
        values[`${prefix}_${day}_${slot}.start`] = slot === 0 ? start : 'n.a.';
        values[`${prefix}_${day}_${slot}.end`] = slot === 0 ? end : 'n.a.';
      }
    }
  }
  return values;
}

export function createFoehnMock({ delayMs = 0 }: { delayMs?: number } = {}): MockFoehn {
  const updated = '2026-12-28T08:00:00Z';

  const readings = (): unknown[] => {
    const all: Record<string, unknown> = {
      ...mock.values,
      'sLast10errors.number_of_faults': mock.fault ? 1 : 0,
      ...(mock.fault ? { 'sLast10errors.fault0CODE': mock.fault, 'sLast10errors.fault0TIME': '14:54', 'sLast10errors.fault0DATE': '26.12' } : {}),
    };
    return Object.entries(all).map(([key, value]) => {
      const [register = '', field] = key.split('.');
      const unit = mock.units[key] ?? unitOf(key);
      return { key, register, ...(field ? { field } : {}), value, ...(unit ? { unit } : {}), updated };
    });
  };
  const registers = (): unknown[] => {
    const names = new Set([...Object.keys(mock.values).map((key) => key.split('.')[0] ?? ''), ...Object.keys(PARAMETERS)]);
    return [...names].map((name) => ({
      name,
      cmd: '0A0000',
      layout: PARAMETERS[name]?.layout ?? null,
      ...(PARAMETERS[name] ? { min: PARAMETERS[name].min, max: PARAMETERS[name].max } : {}),
      ...(PARAMETERS[name]?.unit ? { unit: PARAMETERS[name].unit } : {}),
      writable: false,
      category: name.startsWith('program') ? 'program' : name.startsWith('p') ? 'parameter' : 'status',
      fields: [],
    }));
  };

  const server = createServer((req, res) => {
    const send = (status: number, body: unknown): void => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const answer = (): void => {
      if (req.method !== 'GET') {
        mock.writes.push(`${req.method} ${path}`);
        return send(405, { error: 'the mock is read-only' });
      }
      if (mock.down) return send(500, { error: 'down' });
      if (path === '/api/v1/health') {
        const connected = !mock.disconnected;
        return send(connected ? 200 : 503, {
          status: connected ? 'ok' : 'disconnected',
          version: '0.2.0',
          firmware: '5.39',
          tables: 'FHEM 00_THZ.pm v0.210',
          read_only: true,
          readings: Object.keys(mock.values).length,
          link: { connected, requests: 1, errors: connected ? 0 : 1, ...(connected ? {} : { last_error: 'serial port closed' }), unsupported: [] },
        });
      }
      if (path === '/api/v1/readings') {
        if (mock.garbled === 'text') return void res.writeHead(200, { 'content-type': 'text/html' }).end('<html>oops</html>');
        return send(200, mock.garbled === 'shape' ? { oops: true } : readings());
      }
      if (path === '/api/v1/registers') return send(200, registers());
      send(404, { error: `not found: ${path}` });
    };
    if (delayMs) setTimeout(answer, delayMs);
    else answer();
  });

  const mock: MockFoehn = {
    server,
    values: initial(),
    units: {},
    down: false,
    disconnected: false,
    garbled: false,
    fault: '',
    writes: [],
    reset() {
      mock.values = initial();
      mock.units = {};
      mock.down = false;
      mock.disconnected = false;
      mock.garbled = false;
      mock.fault = '';
      mock.writes = [];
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
```

- [ ] **Step 2: Failing tests für den Client schreiben**

`server/foehn.test.ts`:

```ts
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Foehn, FoehnError } from './foehn.ts';
import { SourceError } from './source.ts';
import { createFoehnMock, type MockFoehn } from './testing/mock-foehn.ts';

let mock: MockFoehn;
let url: string;

beforeAll(async () => {
  mock = createFoehnMock();
  url = await mock.listen();
});
afterEach(() => mock.reset());
afterAll(() => mock.close());

describe('Foehn client', () => {
  it('reads readings with key, register, value and unit', async () => {
    const readings = await new Foehn(`${url}/`).readings();
    expect(readings.find((r) => r.key === 'sGlobal.flowTemp')).toEqual({ key: 'sGlobal.flowTemp', register: 'sGlobal', value: 42.1, unit: '°C' });
    expect(readings.find((r) => r.key === 'sGlobal.compressor')).toEqual({ key: 'sGlobal.compressor', register: 'sGlobal', value: true });
    expect(readings.find((r) => r.key === 'pOpMode')).toEqual({ key: 'pOpMode', register: 'pOpMode', value: 'automatic' });
    expect(readings.find((r) => r.key === 'sHeatHCDay')).toEqual({ key: 'sHeatHCDay', register: 'sHeatHCDay', value: 11919, unit: 'Wh' });
  });

  it('reads registers with limits, layout and unit', async () => {
    const registers = await new Foehn(url).registers();
    expect(registers.find((r) => r.name === 'p01RoomTempDayHC1')).toEqual({ name: 'p01RoomTempDayHC1', layout: '5temp', min: '12', max: '30', unit: '°C' });
    expect(registers.find((r) => r.name === 'p07FanStageDay')).toEqual({ name: 'p07FanStageDay', layout: '1clean', min: '0', max: '3' });
    expect(registers.find((r) => r.name === 'sGlobal')).toEqual({ name: 'sGlobal' });
  });

  it('never sends anything but GET', async () => {
    const foehn = new Foehn(url);
    await foehn.readings();
    await foehn.registers();
    expect(mock.writes).toEqual([]);
  });

  it('reports a heat pump that Föhn has lost', async () => {
    mock.disconnected = true;
    const err = await new Foehn(url).readings().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FoehnError);
    expect(err).toBeInstanceOf(SourceError);
    expect((err as Error).message).toBe('Föhn hat keine Verbindung zur Wärmepumpe (serial port closed)');
  });

  it('reports HTTP errors', async () => {
    mock.down = true;
    await expect(new Foehn(url).readings()).rejects.toThrow('Föhn antwortet mit HTTP 500 auf /api/v1/health');
    await expect(new Foehn(url).registers()).rejects.toThrow('Föhn antwortet mit HTTP 500 auf /api/v1/registers');
  });

  it('reports answers that are not what Föhn should send', async () => {
    mock.garbled = 'text';
    await expect(new Foehn(url).readings()).rejects.toThrow('Föhn antwortet auf /api/v1/readings nicht mit JSON (HTTP 200)');
    mock.garbled = 'shape';
    await expect(new Foehn(url).readings()).rejects.toThrow('Unerwartete Antwort von Föhn auf /api/v1/readings');
    mock.garbled = false;
    mock.values['sGlobal.flowTemp'] = null;
    await expect(new Foehn(url).readings()).rejects.toThrow('Unerwartete Antwort von Föhn auf /api/v1/readings');
    mock.values['sGlobal.flowTemp'] = { nested: 1 };
    await expect(new Foehn(url).readings()).rejects.toThrow(FoehnError);
  });

  it('reports a Föhn that cannot be reached or does not answer in time', async () => {
    // Ein Port, an dem sicher niemand mehr lauscht (feste niedrige Ports wie 1 lehnt fetch schon selbst ab)
    const gone = createFoehnMock();
    const goneUrl = await gone.listen();
    await gone.close();
    const refused = await new Foehn(goneUrl).readings().catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(FoehnError);
    expect((refused as Error).message).toBe(`${goneUrl}/api/v1/health: fetch failed (ECONNREFUSED)`);

    const slow = createFoehnMock({ delayMs: 300 });
    const slowUrl = await slow.listen();
    try {
      await expect(new Foehn(slowUrl, { timeoutMs: 30 }).readings()).rejects.toThrow(`keine Antwort von ${slowUrl} nach 0.03 s`);
    } finally {
      await slow.close();
    }
  });
});
```

- [ ] **Step 3: Tests laufen lassen, sie müssen scheitern**

Run: `npx vitest run --config vitest.server.config.ts server/foehn.test.ts`
Expected: FAIL, `./foehn.ts` gibt es nicht.

- [ ] **Step 4: Client schreiben**

`server/foehn.ts`:

```ts
// Client für die REST-API von Föhn (https://github.com/thorsten/foehn, Form der Antworten nach v0.2).
// Föhn liest die LWZ über die Serviceschnittstelle und hält die Werte im eigenen Speicher; Anfragen sind deshalb
// schnell und brauchen keine Warteschlange. Die App liest nur: Hier gibt es bewusst keine Methode, die
// PUT /registers, POST /refresh oder GET /raw aufruft, also nichts, was Föhn an die Wärmepumpe weiterreicht.
import { SourceError } from './source.ts';

/** Föhn ist nicht erreichbar, hat keine Verbindung zur Wärmepumpe oder antwortet nicht wie erwartet (HTTP 502). */
export class FoehnError extends SourceError {}

export type FoehnValue = number | boolean | string;

/** Ein Wert aus GET /api/v1/readings. key ist "register" oder "register.feld". */
export interface FoehnReading {
  key: string;
  register: string;
  value: FoehnValue;
  unit?: string;
}

/** Ein Register aus GET /api/v1/registers. min und max sind Text, wie Föhn sie liefert. */
export interface FoehnRegister {
  name: string;
  layout?: string;
  min?: string;
  max?: string;
  unit?: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, name: string): Record<string, string> => (typeof v === 'string' ? { [name]: v } : {});

// Was von Föhn kommt, ist ungeprüft: erst die Form prüfen, dann verwenden
function parseReading(v: unknown): FoehnReading | null {
  if (!isRecord(v) || typeof v.key !== 'string' || typeof v.register !== 'string') return null;
  const value = v.value;
  if (typeof value !== 'number' && typeof value !== 'boolean' && typeof value !== 'string') return null;
  return { key: v.key, register: v.register, value, ...text(v.unit, 'unit') };
}

function parseRegister(v: unknown): FoehnRegister | null {
  if (!isRecord(v) || typeof v.name !== 'string') return null;
  return { name: v.name, ...text(v.layout, 'layout'), ...text(v.min, 'min'), ...text(v.max, 'max'), ...text(v.unit, 'unit') };
}

export class Foehn {
  readonly base: string;
  readonly timeoutMs: number;

  constructor(baseUrl: string, { timeoutMs = 10000 }: { timeoutMs?: number } = {}) {
    this.base = baseUrl.replace(/\/+$/, '');
    this.timeoutMs = timeoutMs;
  }

  // fetch meldet nur "fetch failed" – die eigentliche Ursache (ECONNREFUSED, EHOSTUNREACH …) steckt in err.cause
  async #get(path: string): Promise<{ status: number; body: unknown }> {
    let res: Response;
    try {
      res = await fetch(this.base + path, { signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (err) {
      const e = err as Error & { cause?: { code?: string; message?: string } };
      if (e.name === 'TimeoutError') throw new FoehnError(`keine Antwort von ${this.base} nach ${this.timeoutMs / 1000} s`, { cause: err });
      const cause = e.cause?.code ?? e.cause?.message;
      throw new FoehnError(`${this.base}${path}: ${e.message}${cause ? ` (${cause})` : ''}`, { cause: err });
    }
    try {
      return { status: res.status, body: await res.json() };
    } catch (err) {
      throw new FoehnError(`Föhn antwortet auf ${path} nicht mit JSON (HTTP ${res.status})`, { cause: err });
    }
  }

  async #list<T>(path: string, parse: (v: unknown) => T | null): Promise<T[]> {
    const { status, body } = await this.#get(path);
    if (status !== 200) throw new FoehnError(`Föhn antwortet mit HTTP ${status} auf ${path}`);
    const items = Array.isArray(body) ? body.map(parse) : [null];
    const out = items.filter((item): item is T => item !== null);
    if (out.length !== items.length) throw new FoehnError(`Unerwartete Antwort von Föhn auf ${path}`);
    return out;
  }

  /** Alle aktuellen Werte. Hat Föhn die Verbindung zur Wärmepumpe verloren, sind seine Werte alt: dann ein Fehler. */
  async readings(): Promise<FoehnReading[]> {
    const health = await this.#get('/api/v1/health');
    const body = isRecord(health.body) ? health.body : {};
    if (body.status === 'disconnected') {
      const reason = isRecord(body.link) && typeof body.link.last_error === 'string' ? ` (${body.link.last_error})` : '';
      throw new FoehnError(`Föhn hat keine Verbindung zur Wärmepumpe${reason}`);
    }
    if (health.status !== 200 || body.status !== 'ok') throw new FoehnError(`Föhn antwortet mit HTTP ${health.status} auf /api/v1/health`);
    return this.#list('/api/v1/readings', parseReading);
  }

  /** Alle Register mit Grenzen und Einheit. Ändert sich nur mit der Firmware-Einstellung von Föhn. */
  registers(): Promise<FoehnRegister[]> {
    return this.#list('/api/v1/registers', parseRegister);
  }
}
```

- [ ] **Step 5: Tests laufen lassen**

Run: `npx vitest run --config vitest.server.config.ts server/foehn.test.ts`
Expected: PASS (7 Tests). Meldet der Timeout-Test stattdessen „nicht mit JSON“, ist die Verzögerung des Nachbaus kürzer als das Zeitlimit: Zahlen wie oben verwenden.

- [ ] **Step 6: Checks und Commit**

Run: `make precommit`

```bash
git add server/foehn.ts server/foehn.test.ts server/testing/mock-foehn.ts
git commit -m "feat(api): add a read-only client for the foehn rest api"
```

---

### Task 3: Zuordnung der Messwerte, Zustände, Betriebsart, Fehlerliste

**Files:**

- Create: `server/foehn-map.ts`
- Modify: `shared/keys.ts`
- Test: `server/foehn-map.test.ts`

**Interfaces:**

- Consumes: `FoehnReading` aus `server/foehn.ts`; `ParsedEntry`, `Reading` aus `server/source.ts`; `KEYS`.
- Produces: `toReading(readings: FoehnReading[], warn: (message: string) => void): Reading`, `toErrors(readings: FoehnReading[]): string[][]`. Neue Schlüssel in `KEYS`: `compressor: 'status.verdichter'`.

- [ ] **Step 1: Failing tests schreiben**

`server/foehn-map.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { KEYS } from '../shared/keys.ts';
import type { FoehnReading, FoehnValue } from './foehn.ts';
import { toErrors, toReading } from './foehn-map.ts';
import { toValues } from './values.ts';

const r = (key: string, value: FoehnValue, unit?: string): FoehnReading => ({
  key,
  register: key.split('.')[0] ?? key,
  value,
  ...(unit === undefined ? {} : { unit }),
});
const quiet = (): void => undefined;

describe('toReading', () => {
  it('maps Föhn readings onto the keys, labels and units of the ISG', () => {
    const { entries } = toReading([r('sGlobal.flowTemp', 42.1, '°C'), r('sGlobal.P_Hd', 17.89, 'bar'), r('sGlobal.inputVentilatorSpeed', 41)], quiet);
    expect(entries).toEqual([
      { key: KEYS.flow, page: 'anlage', group: 'HEIZEN', label: 'VORLAUFTEMP.', value: 42.1, unit: '°C' },
      { key: KEYS.highPressure, page: 'waermepumpe', group: 'PROZESSWERTE', label: 'HOCHDRUCK', value: 17.89, unit: 'bar' },
      { key: KEYS.supplyFan, page: 'anlage', group: 'LÜFTEN', label: 'ZULUFT IST LÜFTERDREHZAHL', value: 41, unit: 'Hz' },
    ]);
  });

  it('covers every measured key of shared/keys.ts', () => {
    const all = [
      ['sGlobal.flowTemp', '°C'],
      ['sGlobal.returnTemp', '°C'],
      ['sGlobal.flowRate', 'l/min'],
      ['sGlobal.outsideTemp', '°C'],
      ['sHC1.heatSetTemp', '°C'],
      ['sHC1.heatTemp', '°C'],
      ['sGlobal.p_HCw', 'bar'],
      ['sGlobal.insideTemp', '°C'],
      ['sHC1.roomSetTemp', '°C'],
      ['sGlobal.dhwTemp', '°C'],
      ['sDHW.dhwSetTemp', '°C'],
      ['sGlobal.inputVentilatorSpeed', undefined],
      ['sGlobal.outputVentilatorSpeed', undefined],
      ['sGlobal.mainVentilatorSpeed', undefined],
      ['sFan.pFanstageXAirflowInlet', undefined],
      ['sGlobal.hotGasTemp', '°C'],
      ['sGlobal.condenserTemp', '°C'],
      ['sGlobal.evaporatorTemp', '°C'],
      ['sGlobal.P_Hd', 'bar'],
      ['sGlobal.P_Nd', 'bar'],
      ['sHeatHCDay', 'Wh'],
      ['sHeatHCTotal', 'kWh'],
      ['sHeatDHWDay', 'Wh'],
      ['sHeatDHWTotal', 'kWh'],
      ['sHeatRecoveredDay', 'Wh'],
      ['sElectrHCDay', 'Wh'],
      ['sElectrHCTotal', 'kWh'],
      ['sElectrDHWDay', 'Wh'],
      ['sElectrDHWTotal', 'kWh'],
    ] as const;
    const keys = toReading(
      all.map(([key, unit]) => r(key, 1, unit)),
      quiet,
    ).entries.map((e) => e.key);
    const { heatOutput: _computed, circuitPump: _pump, compressor: _compressor, ...measured } = KEYS;
    expect(keys.toSorted()).toEqual(Object.values(measured).toSorted());
  });

  it('converts counters to the units the ISG shows and marks them as counters', () => {
    const { entries } = toReading([r('sHeatHCDay', 11919, 'Wh'), r('sElectrHCTotal', 20726, 'kWh')], quiet);
    expect(entries.map((e) => [e.key, e.value, e.unit, e.group])).toEqual([
      [KEYS.heatHeatingDay, 11.919, 'kWh', 'WÄRMEMENGE'],
      [KEYS.powerHeatingTotal, 20.726, 'MWh', 'LEISTUNGSAUFNAHME'],
    ]);
    const { values } = toValues(entries);
    expect([values[KEYS.heatHeatingDay]?.counter, values[KEYS.powerHeatingTotal]?.counter]).toEqual([true, true]);
  });

  it('drops a value whose unit is not the expected one and says so', () => {
    const warnings: string[] = [];
    const { entries } = toReading(
      [r('sHeatHCDay', 11.9, 'kWh'), r('sElectrHCDay', 4147), r('sGlobal.flowTemp', 107.8, '°F'), r('sGlobal.returnTemp', 38.7, '°C')],
      (m) => warnings.push(m),
    );
    expect(entries.map((e) => e.key)).toEqual([KEYS.return]);
    expect(warnings).toEqual([
      'Föhn liefert sHeatHCDay in kWh statt Wh: Wert ausgelassen.',
      'Föhn liefert sElectrHCDay ohne Einheit statt Wh: Wert ausgelassen.',
      'Föhn liefert sGlobal.flowTemp in °F statt °C: Wert ausgelassen.',
    ]);
  });

  it('lets the service compute the heat output from mapped values', () => {
    const { entries } = toReading([r('sGlobal.flowRate', 22.5, 'l/min'), r('sGlobal.flowTemp', 42.1, '°C'), r('sGlobal.returnTemp', 38.7, '°C')], quiet);
    expect(toValues(entries).values[KEYS.heatOutput]?.value).toBe(5.33);
  });

  it('shows unmapped status values under foehn.* and keeps them out of the history', () => {
    const { entries } = toReading(
      [
        r('sGlobal.relHumidity', 38.5, '%'),
        r('sFlowRate', 2250, 'cl/min'),
        r('sGlobal.mixerOpen', false),
        r('sDisplay.switchingProg', true),
        r('sTimedate.hour', 14),
        r('sFirmware.version', 5.39),
        r('sLast10errors.number_of_faults', 2),
        r('p01RoomTempDayHC1', 20, '°C'),
        r('pClockDay', 28),
        r('programHC1_Mo_0.start', '06:00'),
        r('sGlobal.signalAnode', 'x'),
      ],
      quiet,
    );
    expect(entries).toEqual([
      { key: 'foehn.sGlobal.relHumidity', page: 'foehn', group: 'sGlobal', label: 'relHumidity', value: 38.5, unit: '%', history: false },
      { key: 'foehn.sFlowRate', page: 'foehn', group: 'sFlowRate', label: 'sFlowRate', value: 2250, unit: 'cl/min', history: false },
    ]);
  });

  it('turns active booleans into flags the schematic knows', () => {
    const { entries } = toReading(
      [
        r('sGlobal.compressor', true),
        r('sGlobal.heatingCircuitPump', true),
        r('sGlobal.dhwPump', false),
        r('sGlobal.boosterStage2', true),
        r('sGlobal.diverterValve', true),
        r('sGlobal.evuRelease', true),
      ],
      quiet,
    );
    expect(entries.map((e) => [e.key, e.label, e.page, e.flag])).toEqual([
      [KEYS.compressor, 'VERDICHTER', 'status', true],
      [KEYS.circuitPump, 'HEIZKREISPUMPE', 'status', true],
      ['status.nhz_stufe_2', 'NHZ STUFE 2', 'status', true],
      ['status.umschaltventil', 'UMSCHALTVENTIL', 'status', true],
      ['status.evu_freigabe', 'EVU-FREIGABE', 'status', true],
    ]);
    const { flags, values } = toValues(entries);
    expect(flags.map((f) => f.key)).toContain(KEYS.circuitPump);
    expect(values).toEqual({});
  });

  it('reads the mode and offers the modes of the ISG', () => {
    const reading = toReading([r('pOpMode', 'DHWmode')], quiet);
    expect(reading.mode).toEqual({ value: 5, label: 'WARMWASSER' });
    expect(reading.modes).toEqual([
      { value: 11, label: 'AUTOMATIK' },
      { value: 1, label: 'BEREITSCHAFT' },
      { value: 3, label: 'TAGBETRIEB' },
      { value: 4, label: 'ABSENKBETRIEB' },
      { value: 5, label: 'WARMWASSER' },
      { value: 14, label: 'HANDBETRIEB' },
      { value: 0, label: 'NOTBETRIEB' },
    ]);
    expect([reading.energyManagement, reading.system]).toEqual([null, null]);
    expect(toReading([r('pOpMode', 'party')], quiet).mode).toBeNull();
    expect(toReading([r('pOpMode', 11)], quiet).mode).toBeNull();
    expect(toReading([], quiet).mode).toBeNull();
  });
});

describe('toErrors', () => {
  it('lists as many faults as Föhn counts', () => {
    const readings = [
      r('sLast10errors.number_of_faults', 2),
      r('sLast10errors.fault0CODE', 'F08_HotGasTemperatureTooHigh'),
      r('sLast10errors.fault0TIME', '14:54'),
      r('sLast10errors.fault0DATE', '26.12'),
      r('sLast10errors.fault1CODE', 'F13_RefrigerantShortage'),
      r('sLast10errors.fault2CODE', 'n.a.'),
    ];
    expect(toErrors(readings)).toEqual([
      ['F08_HotGasTemperatureTooHigh', '26.12', '14:54'],
      ['F13_RefrigerantShortage', '', ''],
    ]);
  });

  it('is empty without faults, without the register and when the count is no number', () => {
    expect(toErrors([r('sLast10errors.number_of_faults', 0), r('sLast10errors.fault0CODE', 'n.a.')])).toEqual([]);
    expect(toErrors([])).toEqual([]);
    expect(toErrors([r('sLast10errors.number_of_faults', 'x')])).toEqual([]);
    expect(toErrors([r('sLast10errors.number_of_faults', 3)])).toEqual([]);
  });
});
```

- [ ] **Step 2: Tests laufen lassen, sie müssen scheitern**

Run: `npx vitest run --config vitest.server.config.ts server/foehn-map.test.ts`
Expected: FAIL, `./foehn-map.ts` gibt es nicht.

- [ ] **Step 3: Schlüssel ergänzen**

In `shared/keys.ts` nach `circuitPump`:

```ts
  /** Statussymbol (Flag), kein Messwert */
  compressor: 'status.verdichter',
```

Den Kopfkommentar um einen Satz ergänzen:

```ts
// Liest der Dienst aus Föhn statt vom ISG, bildet server/foehn-map.ts dessen Werte auf dieselben Schlüssel ab.
```

- [ ] **Step 4: Zuordnung schreiben**

`server/foehn-map.ts`:

```ts
// Macht aus den Werten von Föhn das, was der Dienst sonst vom ISG liest: Messwerte unter den Schlüsseln aus
// shared/keys.ts, Zustände, Betriebsart und Fehlerliste. Beschriftungen, Gruppen und Einheiten sind die des ISG,
// damit Oberfläche und Verlauf nicht merken, woher ein Wert kommt. Die Namen links sind die Register der FHEM-Tabelle
// (Firmware 4.39 und 5.39). Die Zuordnung ist am Quelltext von Föhn geprüft, nicht an einer Anlage: siehe docs/DECISIONS.md.
import { KEYS } from '../shared/keys.ts';
import type { Mode } from '../shared/types.ts';
import type { FoehnReading } from './foehn.ts';
import type { ParsedEntry, Reading } from './source.ts';

interface Mapped {
  key: string;
  group: string;
  label: string;
  /** Einheit, wie das ISG sie zeigt */
  unit: string;
  /** Einheit, in der Föhn liefert, wenn sie umgerechnet wird. Dann muss Föhn genau diese Einheit nennen. */
  from?: string;
  factor?: number;
}

const value = (key: string, group: string, label: string, unit: string): Mapped => ({ key, group, label, unit });
/** Tageszähler: Föhn in Wh, das ISG in kWh */
const day = (key: string, group: string, label: string): Mapped => ({ key, group, label, unit: 'kWh', from: 'Wh', factor: 0.001 });
/** Summenzähler: Föhn in kWh, das ISG in MWh */
const total = (key: string, group: string, label: string): Mapped => ({ key, group, label, unit: 'MWh', from: 'kWh', factor: 0.001 });

const VALUES: Record<string, Mapped> = {
  'sGlobal.insideTemp': value(KEYS.roomActual, 'RAUMTEMPERATUR', 'RAUMISTTEMP. HK1', '°C'),
  'sHC1.roomSetTemp': value(KEYS.roomTarget, 'RAUMTEMPERATUR', 'RAUMSOLLTEMP. HK1', '°C'),
  'sGlobal.outsideTemp': value(KEYS.outside, 'HEIZEN', 'AUSSENTEMPERATUR', '°C'),
  'sHC1.heatTemp': value(KEYS.circuitActual, 'HEIZEN', 'ISTWERT HK1', '°C'),
  'sHC1.heatSetTemp': value(KEYS.circuitTarget, 'HEIZEN', 'SOLLWERT HK1', '°C'),
  'sGlobal.flowTemp': value(KEYS.flow, 'HEIZEN', 'VORLAUFTEMP.', '°C'),
  'sGlobal.returnTemp': value(KEYS.return, 'HEIZEN', 'RÜCKLAUFTEMP.', '°C'),
  'sGlobal.p_HCw': value(KEYS.circuitPressure, 'HEIZEN', 'DRUCK HEIZKREIS', 'bar'),
  'sGlobal.flowRate': value(KEYS.volumeFlow, 'HEIZEN', 'VOLUMENSTROM', 'l/min'),
  'sGlobal.dhwTemp': value(KEYS.waterActual, 'WARMWASSER', 'WW-ISTTEMP.', '°C'),
  'sDHW.dhwSetTemp': value(KEYS.waterTarget, 'WARMWASSER', 'WW-SOLLTEMP.', '°C'),
  'sGlobal.inputVentilatorSpeed': value(KEYS.supplyFan, 'LÜFTEN', 'ZULUFT IST LÜFTERDREHZAHL', 'Hz'),
  'sFan.pFanstageXAirflowInlet': value(KEYS.airflowTarget, 'LÜFTEN', 'ZULUFT SOLL VOLUMENSTROM', 'm³/h'),
  'sGlobal.outputVentilatorSpeed': value(KEYS.exhaustFan, 'LÜFTEN', 'ABLUFT IST LÜFTERDREHZAHL', 'Hz'),
  'sGlobal.hotGasTemp': value(KEYS.hotGas, 'PROZESSWERTE', 'HEISSGASTEMP.', '°C'),
  'sGlobal.P_Hd': value(KEYS.highPressure, 'PROZESSWERTE', 'HOCHDRUCK', 'bar'),
  'sGlobal.P_Nd': value(KEYS.lowPressure, 'PROZESSWERTE', 'NIEDERDRUCK', 'bar'),
  'sGlobal.evaporatorTemp': value(KEYS.evaporator, 'PROZESSWERTE', 'VERDAMPFERTEMP.', '°C'),
  'sGlobal.condenserTemp': value(KEYS.condenser, 'PROZESSWERTE', 'VERFLÜSSIGERTEMP.', '°C'),
  'sGlobal.mainVentilatorSpeed': value(KEYS.outgoingFan, 'PROZESSWERTE', 'FORTLUFT IST LÜFTERDREHZAHL', 'Hz'),
  // Gruppen wie beim ISG: values.ts erkennt Zähler an der Gruppe
  sHeatHCDay: day(KEYS.heatHeatingDay, 'WÄRMEMENGE', 'WM HEIZEN TAG'),
  sHeatHCTotal: total(KEYS.heatHeatingTotal, 'WÄRMEMENGE', 'WM HEIZEN SUMME'),
  sHeatDHWDay: day(KEYS.heatWaterDay, 'WÄRMEMENGE', 'WM WW TAG'),
  sHeatDHWTotal: total(KEYS.heatWaterTotal, 'WÄRMEMENGE', 'WM WW SUMME'),
  sHeatRecoveredDay: day(KEYS.heatRecoveryDay, 'WÄRMEMENGE', 'WM WRG TAG'),
  sElectrHCDay: day(KEYS.powerHeatingDay, 'LEISTUNGSAUFNAHME', 'P HEIZUNG TAG'),
  sElectrHCTotal: total(KEYS.powerHeatingTotal, 'LEISTUNGSAUFNAHME', 'P HEIZUNG SUMME'),
  sElectrDHWDay: day(KEYS.powerWaterDay, 'LEISTUNGSAUFNAHME', 'P WW TAG'),
  sElectrDHWTotal: total(KEYS.powerWaterTotal, 'LEISTUNGSAUFNAHME', 'P WW SUMME'),
};

// Zustände: Das ISG listet nur aktive, deshalb entsteht nur bei true ein Eintrag
const FLAGS: Record<string, { key: string; label: string }> = {
  'sGlobal.compressor': { key: KEYS.compressor, label: 'VERDICHTER' },
  'sGlobal.heatingCircuitPump': { key: KEYS.circuitPump, label: 'HEIZKREISPUMPE' },
  'sGlobal.dhwPump': { key: 'status.warmwasserpumpe', label: 'WARMWASSERPUMPE' },
  'sGlobal.boosterStage1': { key: 'status.nhz_stufe_1', label: 'NHZ STUFE 1' },
  'sGlobal.boosterStage2': { key: 'status.nhz_stufe_2', label: 'NHZ STUFE 2' },
  'sGlobal.boosterStage3': { key: 'status.nhz_stufe_3', label: 'NHZ STUFE 3' },
  'sGlobal.diverterValve': { key: 'status.umschaltventil', label: 'UMSCHALTVENTIL' },
  'sGlobal.evuRelease': { key: 'status.evu_freigabe', label: 'EVU-FREIGABE' },
};

// Werte der Tabelle "opmode" von Föhn, Beschriftung und Reihenfolge wie auf der Startseite des ISG
const MODES: (Mode & { name: string })[] = [
  { value: 11, label: 'AUTOMATIK', name: 'automatic' },
  { value: 1, label: 'BEREITSCHAFT', name: 'standby' },
  { value: 3, label: 'TAGBETRIEB', name: 'DAYmode' },
  { value: 4, label: 'ABSENKBETRIEB', name: 'setback' },
  { value: 5, label: 'WARMWASSER', name: 'DHWmode' },
  { value: 14, label: 'HANDBETRIEB', name: 'manual' },
  { value: 0, label: 'NOTBETRIEB', name: 'emergency' },
];

// Statusregister, deren Zahlen keine Messwerte sind
const NOT_MEASURED = new Set(['sTimedate', 'sFirmware', 'sFirmware-Id', 'sLast10errors', 'sDisplay']);
const FAULTS = 'sLast10errors';

const pageOf = (key: string): string => key.slice(0, key.indexOf('.'));
const round = (n: number): number => Math.round(n * 1000) / 1000;

function mapped(r: FoehnReading & { value: number }, map: Mapped, warn: (message: string) => void): ParsedEntry | null {
  const expected = map.from ?? map.unit;
  // Mit Umrechnung muss die Einheit stimmen; ohne darf sie fehlen (Föhn kennt z. B. für Drehzahlen keine)
  if (map.from ? r.unit !== expected : r.unit !== undefined && r.unit !== expected) {
    warn(`Föhn liefert ${r.key} ${r.unit === undefined ? 'ohne Einheit' : `in ${r.unit}`} statt ${expected}: Wert ausgelassen.`);
    return null;
  }
  return { key: map.key, page: pageOf(map.key), group: map.group, label: map.label, value: round(r.value * (map.factor ?? 1)), unit: map.unit };
}

/** Ein Lesedurchlauf aus den Werten von Föhn. warn bekommt jede Auslassung, die der Betreiber kennen sollte. */
export function toReading(readings: FoehnReading[], warn: (message: string) => void): Reading {
  const entries: ParsedEntry[] = [];
  for (const r of readings) {
    const flag = FLAGS[r.key];
    if (flag) {
      if (r.value === true) entries.push({ key: flag.key, page: 'status', group: 'BETRIEBSSTATUS', label: flag.label, value: null, unit: '', flag: true });
      continue;
    }
    const { value } = r;
    if (typeof value !== 'number') continue;
    const map = VALUES[r.key];
    if (map) {
      const entry = mapped({ ...r, value }, map, warn);
      if (entry) entries.push(entry);
      continue;
    }
    // Der Rest der Statusregister: sichtbar unter „Werte“, aber nicht im Verlauf
    if (!r.register.startsWith('s') || NOT_MEASURED.has(r.register)) continue;
    entries.push({
      key: `foehn.${r.key}`,
      page: 'foehn',
      group: r.register,
      label: r.key.slice(r.register.length + 1) || r.register,
      value,
      unit: r.unit ?? '',
      history: false,
    });
  }
  const name = readings.find((r) => r.key === 'pOpMode')?.value;
  const mode = MODES.find((m) => m.name === name);
  return {
    entries,
    mode: mode ? { value: mode.value, label: mode.label } : null,
    modes: MODES.map(({ value, label }) => ({ value, label })),
    // Beides kennt nur das ISG
    energyManagement: null,
    system: null,
  };
}

/** Fehlerliste: je Eintrag [Code, Datum, Zeit], so viele, wie Föhn zählt. */
export function toErrors(readings: FoehnReading[]): string[][] {
  const byKey = new Map(readings.map((r) => [r.key, r.value]));
  const cell = (field: string): string => String(byKey.get(`${FAULTS}.${field}`) ?? '');
  const count = byKey.get(`${FAULTS}.number_of_faults`);
  const rows: string[][] = [];
  for (let i = 0; typeof count === 'number' && i < count && byKey.has(`${FAULTS}.fault${i}CODE`); i++) {
    rows.push([cell(`fault${i}CODE`), cell(`fault${i}DATE`), cell(`fault${i}TIME`)]);
  }
  return rows;
}
```

- [ ] **Step 5: Tests laufen lassen**

Run: `npx vitest run --config vitest.server.config.ts server/foehn-map.test.ts`
Expected: PASS. Der Test „covers every measured key“ scheitert, sobald jemand einen Schlüssel in `KEYS` ergänzt, ohne ihn hier zuzuordnen: Das ist gewollt.

- [ ] **Step 6: Checks und Commit**

Run: `make precommit`

```bash
git add shared/keys.ts server/foehn-map.ts server/foehn-map.test.ts
git commit -m "feat(api): map foehn readings onto the keys of the isg"
```

---

### Task 4: Sollwerte und Zeitprogramme aus Föhn

**Files:**

- Modify: `server/foehn-map.ts`
- Test: `server/foehn-map.test.ts`

**Interfaces:**

- Consumes: `FoehnReading`, `FoehnRegister`, `FoehnError` aus `server/foehn.ts`; `DAYS` aus `server/source.ts`.
- Produces: `toSettings(page: SettingsPage, readings: FoehnReading[], registers: FoehnRegister[]): Setting[]`, `toProgram(name: ProgramName, readings: FoehnReading[]): Program`.

- [ ] **Step 1: Failing tests schreiben**

In `server/foehn-map.test.ts` die Importe erweitern:

```ts
import { FoehnError, type FoehnReading, type FoehnRegister, type FoehnValue } from './foehn.ts';
import { toErrors, toProgram, toReading, toSettings } from './foehn-map.ts';
```

und anfügen:

```ts
describe('toSettings', () => {
  const registers: FoehnRegister[] = [
    { name: 'p01RoomTempDayHC1', layout: '5temp', min: '12', max: '30', unit: '°C' },
    { name: 'p02RoomTempNightHC1', layout: '5temp', min: '12', max: '30', unit: '°C' },
    { name: 'p07FanStageDay', layout: '1clean', min: '0', max: '3' },
    { name: 'p08FanStageNight', layout: '1clean', min: '', max: '3' },
    { name: 'p09FanStageStandby', layout: '7prog', min: '0', max: '3' },
    { name: 'p99FanStageParty', min: '0', max: '3' },
  ];

  it('shows the setpoints with the limits Föhn names', () => {
    expect(toSettings('heizen', [r('p01RoomTempDayHC1', 20.5, '°C'), r('p02RoomTempNightHC1', 18, '°C')], registers)).toEqual([
      { id: 'p01RoomTempDayHC1', label: 'RAUMTEMP. TAG', value: 20.5, min: 12, max: 30, step: 0.1, unit: '°C' },
      { id: 'p02RoomTempNightHC1', label: 'RAUMTEMP. NACHT', value: 18, min: 12, max: 30, step: 0.1, unit: '°C' },
    ]);
  });

  it('leaves out what Föhn does not describe well enough and never invents limits', () => {
    // p08: min leer, p09: unbekanntes Layout, p99: kein Layout, p03: kein Register
    expect(toSettings('lueften', [r('p07FanStageDay', 2), r('p08FanStageNight', 1)], registers)).toEqual([
      { id: 'p07FanStageDay', label: 'STUFE TAG', value: 2, min: 0, max: 3, step: 1, unit: '' },
    ]);
    expect(toSettings('warmwasser', [r('p04DHWsetDayTemp', 45, '°C')], registers)).toEqual([]);
  });

  it('shows a setpoint Föhn has not read yet without a value', () => {
    expect(toSettings('lueften', [r('p07FanStageDay', 'n.a.')], registers)[0]?.value).toBeNull();
    expect(toSettings('lueften', [], registers)[0]?.value).toBeNull();
  });
});

describe('toProgram', () => {
  const week = (prefix: string, monday: [string, string][]): FoehnReading[] =>
    ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'So'].flatMap((code, d) =>
      [0, 1, 2].flatMap((slot) => {
        const [start, end] = (d === 0 ? monday[slot] : undefined) ?? (slot === 0 && d > 0 ? ['06:00', '22:00'] : ['n.a.', 'n.a.']);
        return [r(`${prefix}_${code}_${slot}.start`, start), r(`${prefix}_${code}_${slot}.end`, end)];
      }),
    );

  it('reads seven days with up to three windows in quarter hours', () => {
    const program = toProgram(
      'heizen',
      week('programHC1', [
        ['17:30', '24:00'],
        ['n.a.', 'n.a.'],
        ['00:00', '06:15'],
      ]),
    );
    expect(program.label).toBe('Heizprogramm');
    expect(program.days.map((d) => d.day)).toEqual(['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']);
    expect(program.days[0]).toEqual({
      day: 'Montag',
      ids: ['programHC1_Mo_0', 'programHC1_Mo_1', 'programHC1_Mo_2'],
      ranges: [
        [0, 25],
        [70, 96],
      ],
    });
    expect(program.days[1]).toEqual({ day: 'Dienstag', ids: ['programHC1_Tu_0', 'programHC1_Tu_1', 'programHC1_Tu_2'], ranges: [[24, 88]] });
    expect(toProgram('warmwasser', week('programDHW', [])).days[0]?.ranges).toEqual([]);
    expect(toProgram('lueften', week('programFan', [])).label).toBe('Lüfterprogramm');
  });

  it.each<[string, [string, string], string]>([
    ['a window off the quarter-hour grid', ['06:10', '22:00'], 'Heizprogramm, Montag: programHC1_Mo_0 ist nicht darstellbar (06:10 bis 22:00).'],
    ['a window across midnight', ['22:00', '06:00'], 'Heizprogramm, Montag: programHC1_Mo_0 ist nicht darstellbar (22:00 bis 06:00).'],
    ['an empty window', ['08:00', '08:00'], 'Heizprogramm, Montag: programHC1_Mo_0 ist nicht darstellbar (08:00 bis 08:00).'],
    ['half a window', ['06:00', 'n.a.'], 'Heizprogramm, Montag: programHC1_Mo_0 ist nicht darstellbar (06:00 bis n.a.).'],
    ['a time that is none', ['25:00', '26:00'], 'Heizprogramm, Montag: programHC1_Mo_0 ist nicht darstellbar (25:00 bis 26:00).'],
    ['minutes that are none', ['06:75', '22:00'], 'Heizprogramm, Montag: programHC1_Mo_0 ist nicht darstellbar (06:75 bis 22:00).'],
  ])('refuses %s instead of showing something else', (_what, monday, message) => {
    const err = (() => {
      try {
        return toProgram('heizen', week('programHC1', [monday]));
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(FoehnError);
    expect((err as Error).message).toBe(message);
  });

  it('says so when Föhn has not read the programs yet', () => {
    expect(() => toProgram('heizen', [])).toThrow('Heizprogramm: programHC1_Mo_0 fehlt in den Werten von Föhn (noch nicht gelesen?).');
    const partial = week('programHC1', []).filter((x) => x.key !== 'programHC1_We_1.end');
    expect(() => toProgram('heizen', partial)).toThrow('Heizprogramm: programHC1_We_1 fehlt in den Werten von Föhn (noch nicht gelesen?).');
  });
});
```

- [ ] **Step 2: Tests laufen lassen, sie müssen scheitern**

Run: `npx vitest run --config vitest.server.config.ts server/foehn-map.test.ts`
Expected: FAIL, `toSettings` und `toProgram` gibt es nicht.

- [ ] **Step 3: Umsetzen**

In `server/foehn-map.ts` die Importe ersetzen:

```ts
import { KEYS } from '../shared/keys.ts';
import type { Mode, Program, ProgramDay, ProgramName, Range, Setting, SettingsPage } from '../shared/types.ts';
import { FoehnError, type FoehnReading, type FoehnRegister } from './foehn.ts';
import { DAYS, type ParsedEntry, type Reading } from './source.ts';
```

und am Dateiende anfügen:

```ts
// Dieselben Sollwerte, die die App am ISG zeigt (WRITABLE in isg.ts), unter ihren Namen bei Föhn. Nur zur Anzeige.
const SETTINGS: Record<SettingsPage, { id: string; label: string }[]> = {
  heizen: [
    { id: 'p01RoomTempDayHC1', label: 'RAUMTEMP. TAG' },
    { id: 'p02RoomTempNightHC1', label: 'RAUMTEMP. NACHT' },
    { id: 'p03RoomTempStandbyHC1', label: 'RAUMTEMP. BEREITSCHAFT' },
  ],
  warmwasser: [
    { id: 'p04DHWsetDayTemp', label: 'WARMWASSERTEMP. TAG' },
    { id: 'p05DHWsetNightTemp', label: 'WARMWASSERTEMP. NACHT' },
    { id: 'p06DHWsetStandbyTemp', label: 'WARMWASSERTEMP. BEREITSCHAFT' },
  ],
  lueften: [
    { id: 'p07FanStageDay', label: 'STUFE TAG' },
    { id: 'p08FanStageNight', label: 'STUFE NACHT' },
    { id: 'p09FanStageStandby', label: 'STUFE BEREITSCHAFT' },
    { id: 'p99FanStageParty', label: 'STUFE PARTY' },
  ],
};

// Schrittweite nach dem Aufbau des Registers: Temperaturen in Zehntelgrad, Stufen ganzzahlig
const STEPS: Record<string, number> = { '5temp': 0.1, '1clean': 1 };

/** "12" -> 12; leer oder fehlend ist keine Grenze (Number('') wäre 0) */
const limit = (s: string | undefined): number => (s === undefined || s.trim() === '' ? Number.NaN : Number(s));

/** Sollwerte einer Seite. Was Föhn nicht mit Grenzen und bekanntem Aufbau beschreibt, fehlt. */
export function toSettings(page: SettingsPage, readings: FoehnReading[], registers: FoehnRegister[]): Setting[] {
  const out: Setting[] = [];
  for (const { id, label } of SETTINGS[page]) {
    const register = registers.find((x) => x.name === id);
    const step = register?.layout === undefined ? undefined : STEPS[register.layout];
    const min = limit(register?.min);
    const max = limit(register?.max);
    if (!register || step === undefined || !Number.isFinite(min) || !Number.isFinite(max)) continue;
    const value = readings.find((x) => x.key === id)?.value;
    out.push({ id, label, value: typeof value === 'number' ? value : null, min, max, step, unit: register.unit ?? '' });
  }
  return out;
}

const PROGRAMS: Record<ProgramName, { prefix: string; label: string }> = {
  heizen: { prefix: 'programHC1', label: 'Heizprogramm' },
  warmwasser: { prefix: 'programDHW', label: 'Warmwasserprogramm' },
  lueften: { prefix: 'programFan', label: 'Lüfterprogramm' },
};
// Tage, wie die FHEM-Tabelle sie nennt, in der Reihenfolge von DAYS
const DAY_CODES = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'So'];
const WINDOWS = [0, 1, 2];

/** "06:30" -> 26, "24:00" -> 96, "n.a." -> null (kein Fenster). undefined: keine Zeit im Viertelstundenraster. */
function quarter(value: unknown): number | null | undefined {
  if (value === 'n.a.') return null;
  const m = typeof value === 'string' ? value.match(/^(\d{2}):(\d{2})$/) : null;
  if (!m) return undefined;
  const minutes = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[2]) < 60 && minutes <= 1440 && minutes % 15 === 0 ? minutes / 15 : undefined;
}

/**
 * Zeitprogramm aus den Schaltpaaren programXX_<Tag>_<0..2> (Felder start und end). Ein Fenster, das die App nicht
 * darstellen kann (außerhalb des Rasters, über Mitternacht), macht das Programm unlesbar: lieber ein Fehler als eine
 * Anzeige, die nicht stimmt.
 */
export function toProgram(name: ProgramName, readings: FoehnReading[]): Program {
  const { prefix, label } = PROGRAMS[name];
  const byKey = new Map(readings.map((r) => [r.key, r.value]));
  const days = DAY_CODES.map((code, d): ProgramDay => {
    const ids = WINDOWS.map((n) => `${prefix}_${code}_${n}`);
    const ranges: Range[] = [];
    for (const id of ids) {
      const from = byKey.get(`${id}.start`);
      const to = byKey.get(`${id}.end`);
      if (from === undefined || to === undefined) throw new FoehnError(`${label}: ${id} fehlt in den Werten von Föhn (noch nicht gelesen?).`);
      const start = quarter(from);
      const end = quarter(to);
      if (start === null && end === null) continue;
      if (typeof start !== 'number' || typeof end !== 'number' || start >= end) {
        throw new FoehnError(`${label}, ${DAYS[d]}: ${id} ist nicht darstellbar (${String(from)} bis ${String(to)}).`);
      }
      ranges.push([start, end]);
    }
    return { day: DAYS[d] ?? code, ids, ranges: ranges.toSorted((a, b) => a[0] - b[0]) };
  });
  return { label, days };
}
```

- [ ] **Step 4: Tests laufen lassen**

Run: `npx vitest run --config vitest.server.config.ts server/foehn-map.test.ts`
Expected: PASS.

- [ ] **Step 5: Checks und Commit**

Run: `make precommit`

```bash
git add server/foehn-map.ts server/foehn-map.test.ts
git commit -m "feat(api): read setpoints and weekly programs from foehn"
```

---

### Task 5: Föhn als Quelle des Dienstes, Konfiguration

**Files:**

- Create: `server/foehn-source.ts`
- Modify: `server/app.ts`
- Test: `server/app.foehn.test.ts`, `server/app.test.ts`

**Interfaces:**

- Consumes: `Foehn`, `FoehnError`, `FoehnRegister` (Task 2); `toReading`, `toErrors`, `toSettings`, `toProgram` (Task 3, 4); `Source` (Task 1); `createFoehnMock` (Task 2).
- Produces: `foehnSource(foehn: Foehn, log: (...args: unknown[]) => void): Source`; `Config.source: SourceId`, `Config.foehnUrl: string`; `loadConfig` wirft bei unbekanntem `SOURCE` oder fehlendem `FOEHN_URL`.

- [ ] **Step 1: Failing tests schreiben**

In `server/app.test.ts` im Block `describe('configuration', …)` ergänzen:

```ts
it('chooses the source and refuses a configuration that cannot work', () => {
  expect(loadConfig({})).toMatchObject({ source: 'isg', foehnUrl: '' });
  expect(loadConfig({ SOURCE: 'foehn', FOEHN_URL: 'http://raspi:8580' })).toMatchObject({ source: 'foehn', foehnUrl: 'http://raspi:8580' });
  expect(() => loadConfig({ SOURCE: 'mqtt' })).toThrow('SOURCE=mqtt: erlaubt sind isg und foehn.');
  expect(() => loadConfig({ SOURCE: 'foehn' })).toThrow('SOURCE=foehn braucht FOEHN_URL, z. B. http://raspi:8580.');
});
```

`server/app.foehn.test.ts`:

```ts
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

  it('still shows the overview when Föhn has not read parameters and programs yet', async () => {
    for (const key of Object.keys(mock.values)) if (/^(p\d|program)/.test(key)) delete mock.values[key];
    const { app, url } = await boot();
    await app.poll(true);
    expect([app.state.ok, app.state.values[KEYS.flow]?.value]).toEqual([true, 42.1]);
    const settings = await get<SettingsResponse>(url, '/api/settings');
    expect(settings.groups[0]?.items.map((s) => s.value)).toEqual([null, null, null]);
    const programs = await fetch(`${url}/api/programs`);
    expect([programs.status, await error(programs)]).toEqual([502, 'Heizprogramm: programHC1_Mo_0 fehlt in den Werten von Föhn (noch nicht gelesen?).']);
  });

  it('answers 502 for a program it cannot show', async () => {
    mock.values['programFan_Sa_1.start'] = '22:00';
    mock.values['programFan_Sa_1.end'] = '06:00';
    const { url } = await boot();
    const programs = await fetch(`${url}/api/programs`);
    expect([programs.status, await error(programs)]).toEqual([502, 'Lüfterprogramm, Samstag: programFan_Sa_1 ist nicht darstellbar (22:00 bis 06:00).']);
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
```

- [ ] **Step 2: Tests laufen lassen, sie müssen scheitern**

Run: `npx vitest run --config vitest.server.config.ts server/app.foehn.test.ts server/app.test.ts -t "source|Föhn"`
Expected: FAIL. `loadConfig` kennt `SOURCE` nicht, die App liest weiter vom ISG.

- [ ] **Step 3: `server/foehn-source.ts` schreiben**

```ts
// Föhn als Quelle des Dienstes: Client (foehn.ts) plus Zuordnung (foehn-map.ts). Ohne writer: Über Föhn wird nicht
// geschrieben, app.ts lehnt deshalb jede schreibende Anfrage ab.
import { SOURCE_LABELS } from '../shared/types.ts';
import { type Foehn, FoehnError, type FoehnRegister } from './foehn.ts';
import { toErrors, toProgram, toReading, toSettings } from './foehn-map.ts';
import type { Source } from './source.ts';

export function foehnSource(foehn: Foehn, log: (...args: unknown[]) => void): Source {
  // Auslassungen stehen einmal im Protokoll, nicht bei jeder Abfrage
  const warned = new Set<string>();
  const warn = (message: string): void => {
    if (warned.has(message)) return;
    warned.add(message);
    log(message);
  };
  // Die Registerliste ändert sich nur, wenn Föhn mit anderer Firmware neu startet
  let registers: FoehnRegister[] | null = null;

  return {
    id: 'foehn',
    label: SOURCE_LABELS.foehn,
    url: foehn.base,
    async read() {
      const reading = toReading(await foehn.readings(), warn);
      if (!reading.entries.some((e) => e.flag === undefined && e.history !== false)) {
        throw new FoehnError('Föhn liefert keine Werte, die die App zuordnen kann (Firmware 4.39 oder 5.39 eingestellt?).');
      }
      return reading;
    },
    errors: async () => toErrors(await foehn.readings()),
    async settings(page) {
      registers ??= await foehn.registers();
      return toSettings(page, await foehn.readings(), registers);
    },
    program: async (name) => toProgram(name, await foehn.readings()),
  };
}
```

- [ ] **Step 4: Konfiguration und Auswahl der Quelle in `server/app.ts`**

Importe ergänzen:

```ts
import type { SourceId } from '../shared/types.ts';
import { Foehn } from './foehn.ts';
import { foehnSource } from './foehn-source.ts';
```

(`SourceId` in den vorhandenen `import type { … } from '../shared/types.ts'` aufnehmen statt einer zweiten Zeile.)

In `Config` nach `isgUrl`:

```ts
/** Woher gelesen wird (SOURCE). Mit foehn läuft die App nur lesend. */
source: SourceId;
/** Adresse von Föhn (FOEHN_URL), nur mit source "foehn" */
foehnUrl: string;
```

`loadConfig` beginnt neu so:

```ts
export function loadConfig(env: Record<string, string | undefined>): Config {
  const source = env.SOURCE ?? 'isg';
  if (source !== 'isg' && source !== 'foehn') throw new Error(`SOURCE=${source}: erlaubt sind isg und foehn.`);
  const foehnUrl = env.FOEHN_URL ?? '';
  if (source === 'foehn' && !foehnUrl) throw new Error('SOURCE=foehn braucht FOEHN_URL, z. B. http://raspi:8580.');
  return {
    isgUrl: env.ISG_URL ?? 'http://192.168.2.147',
    source,
    foehnUrl,
```

`createSource`:

```ts
export function createSource(config: Config): Source {
  if (config.source === 'foehn') return foehnSource(new Foehn(config.foehnUrl), config.log);
  return isgSource(new Isg(config.isgUrl, { readOnly: config.readOnly }));
}
```

- [ ] **Step 5: Tests laufen lassen**

Run: `npx vitest run --config vitest.server.config.ts`
Expected: PASS, alle Dateien.

- [ ] **Step 6: Abdeckung prüfen**

Run: `npx vitest run --config vitest.server.config.ts --coverage`
Expected: alle vier Schwellen ≥ 90 %. Liegt ein Zweig in `foehn.ts`, `foehn-map.ts` oder `foehn-source.ts` offen, einen Test für genau diesen Fall ergänzen, nicht die Schwelle senken.

- [ ] **Step 7: Checks und Commit**

Run: `make precommit`

```bash
git add server/foehn-source.ts server/app.ts server/app.test.ts server/app.foehn.test.ts
git commit -m "feat(api): read from foehn with SOURCE=foehn, read-only"
```

---

### Task 6: Oberfläche nennt die Quelle

**Files:**

- Modify: `web/src/format.ts`, `web/src/views/Control.tsx`, `web/src/views/Programs.tsx`, `web/src/views/Overview.tsx`, `web/src/views/Values.tsx`
- Test: `web/src/format.test.ts`, `web/src/views/views.test.tsx`, `web/src/App.test.tsx`

**Interfaces:**

- Consumes: `SourceId`, `SOURCE_FROM`, Feld `source` in `SettingsResponse`/`ProgramsResponse` (Task 1); `Entry.page === 'foehn'` für nicht zugeordnete Werte (Task 3).
- Produces: `readFrom(source: SourceId): string`, `readOnlyNote(data: { source: SourceId; readOnly: boolean }): string` in `web/src/format.ts`.

- [ ] **Step 1: Failing tests schreiben**

`web/src/format.test.ts`: Import um `readFrom, readOnlyNote` erweitern, im Test „formats times, age and the work factor“ die Erwartung von `ageText(null)` auf `'warte auf Daten …'` ändern, und anfügen:

```ts
it('names the source and why nothing can be written', () => {
  expect([readFrom('isg'), readFrom('foehn')]).toEqual(['Vom ISG', 'Von Föhn']);
  expect(readOnlyNote({ source: 'isg', readOnly: false })).toBe('');
  expect(readOnlyNote({ source: 'isg', readOnly: true })).toBe('Die App läuft im Nur-Lese-Modus.');
  expect(readOnlyNote({ source: 'foehn', readOnly: true })).toBe('Mit Föhn läuft die App nur lesend.');
});
```

`web/src/App.test.tsx` Zeile 71: `'warte auf ISG …'` durch `'warte auf Daten …'` ersetzen.

`web/src/views/views.test.tsx` anfügen:

```ts
it('control and programs: with Föhn everything is shown but locked', async () => {
  const group = settings.groups[0]!;
  mockApi({
    'GET /api/settings': {
      ...settings,
      source: 'foehn',
      readOnly: true,
      groups: [{ ...group, items: [{ id: 'p01RoomTempDayHC1', label: 'RAUMTEMP. TAG', value: 20.5, min: 12, max: 30, step: 0.1, unit: '°C' }] }],
    },
    'GET /api/programs': { ...programs, source: 'foehn', readOnly: true },
  });
  const control = withToast(<Control onChanged={() => undefined} />);
  await screen.findByText(/Mit Föhn läuft die App nur lesend\./);
  expect(screen.getByText(/Von Föhn gelesen um/)).toBeInTheDocument();
  expect(screen.queryByText(/Vom ISG/)).toBeNull();
  expect(screen.getByLabelText('Raumtemp. tag')).toHaveTextContent('20,5 °C');
  expect(screen.getByRole('button', { name: 'Raumtemp. tag erhöhen' })).toBeDisabled();
  control.unmount();

  withToast(<Programs />);
  await screen.findByText(/Mit Föhn läuft die App nur lesend\./);
  expect(screen.getByText(/Von Föhn gelesen um/)).toBeInTheDocument();
});

it('programs: names the ISG and the read-only mode', async () => {
  mockApi({ 'GET /api/programs': { ...programs, readOnly: true } });
  withToast(<Programs />);
  await screen.findByText(/Die App läuft im Nur-Lese-Modus\./);
  expect(screen.getByText(/Vom ISG gelesen um/)).toBeInTheDocument();
});

it('values: shows unmapped Föhn readings under their register with their own names', () => {
  render(
    <Values
      state={{
        ...state,
        source: 'foehn',
        values: {
          'foehn.sGlobal.relHumidity': { key: 'foehn.sGlobal.relHumidity', page: 'foehn', group: 'sGlobal', label: 'relHumidity', value: 38.5, unit: '%', history: false },
        },
      }}
    />,
  );
  expect(within(table('Föhn: sGlobal')).getByRole('row', { name: /relHumidity/ })).toHaveTextContent('relHumidity38,50 %');
});
```

- [ ] **Step 2: Tests laufen lassen, sie müssen scheitern**

Run: `npx vitest run web/src/format.test.ts web/src/views/views.test.tsx web/src/App.test.tsx`
Expected: FAIL (`readFrom` fehlt, Texte nennen noch das ISG).

- [ ] **Step 3: `web/src/format.ts`**

Import ersetzen:

```ts
import type { Setting, SourceId } from '../../shared/types.ts';
import { SOURCE_FROM } from '../../shared/types.ts';
```

`ageText`: `'warte auf ISG …'` wird `'warte auf Daten …'`. Nach `clockTime` einfügen:

```ts
/** Satzanfang für "… gelesen um 14:54 Uhr": "Vom ISG", "Von Föhn" */
export function readFrom(source: SourceId): string {
  const from = SOURCE_FROM[source];
  return from.charAt(0).toUpperCase() + from.slice(1);
}

/** Warum sich nichts ändern lässt; leer, wenn geschrieben werden darf. */
export function readOnlyNote({ source, readOnly }: { source: SourceId; readOnly: boolean }): string {
  if (source === 'foehn') return 'Mit Föhn läuft die App nur lesend.';
  return readOnly ? 'Die App läuft im Nur-Lese-Modus.' : '';
}
```

- [ ] **Step 4: Ansichten**

`web/src/views/Control.tsx`: Import aus `../format.ts` um `readFrom, readOnlyNote` erweitern. Ladetext:

```tsx
if (!data) return <Loading>Liest Einstellungen …</Loading>;
```

Der Absatz unter den Schaltflächen:

```tsx
      <p className="mt-4 max-w-[70ch] text-sm text-muted">
        {readOnlyNote(data) ||
          'Änderungen werden direkt in die Wärmepumpe geschrieben. Solange das Energiemanagement aktiv ist, verschiebt der Sunny Home Manager die Solltemperaturen zeitweise selbst nach oben.'}{' '}
        {readFrom(data.source)} gelesen um {clockTime(data.readAt)} Uhr.{' '}
```

`web/src/views/Programs.tsx`: Import aus `../format.ts` um `readFrom, readOnlyNote` erweitern. Ladetext:

```tsx
if (!data) return <Loading>Liest Zeitprogramme …</Loading>;
```

Der Hinweisabsatz:

```tsx
        {HINTS[name]} Pro Tag sind bis zu drei Zeitfenster im 15-Minuten-Raster möglich. {readOnlyNote(data)} {readFrom(data.source)} gelesen um{' '}
        {clockTime(data.readAt)} Uhr.{' '}
```

`web/src/views/Overview.tsx`:

```tsx
if (!state?.ts) return <Loading>Warte auf die ersten Werte …</Loading>;
```

`web/src/views/Values.tsx`: Kommentar und Gruppierung:

```tsx
const PAGE_TITLES: Record<string, string> = { anlage: 'Anlage', waermepumpe: 'Wärmepumpe', fachmann: 'Fachmann', berechnet: 'Berechnet', foehn: 'Föhn' };
```

```tsx
for (const e of Object.values(state.values)) {
  // Was Föhn liefert und die App nicht zuordnet, behält Register- und Feldnamen: Danach sucht man in dessen Doku
  const own = e.page === 'foehn';
  const title = `${PAGE_TITLES[e.page] ?? e.page}: ${own ? e.group : sentence(e.group)}`;
  groups.set(title, [...(groups.get(title) ?? []), [own ? e.label : sentence(e.label), shown(e)]]);
}
```

In `web/src/hooks.ts`, `web/src/App.tsx` und `web/src/format.ts` in den Kommentaren „das ISG“ dort, wo die Quelle gemeint ist, durch „die Quelle“ ersetzen (Zeilen 8, 9, 62 in `hooks.ts`, Zeile 24 in `App.tsx`). Der Kommentar zu `sentence` („Das ISG schreibt alles groß“) bleibt.

- [ ] **Step 5: Tests und Abdeckung der Oberfläche**

Run: `npx vitest run --coverage`
Expected: PASS, Schwellen ≥ 90 %. Bestehende Tests, die `/Liest Einstellungen/` oder `/Warte auf die ersten Werte/` suchen, passen weiter (Regex ohne „vom ISG“).

- [ ] **Step 6: Checks und Commit**

Run: `make precommit`

```bash
git add web/src
git commit -m "feat(frontend): name the source and lock controls with foehn"
```

---

### Task 7: E2E gegen das nachgebaute Föhn, `make mock-foehn`

**Files:**

- Create: `server/testing/run-mock-foehn.ts`, `e2e/foehn.spec.ts`
- Modify: `e2e/server.ts`, `playwright.config.ts`, `Makefile`, `package.json`

**Interfaces:**

- Consumes: `createFoehnMock` (Task 2), `loadConfig` mit `SOURCE`/`FOEHN_URL` (Task 5).
- Produces: `E2E_SOURCE=foehn node e2e/server.ts` startet den Dienst vor dem Föhn-Nachbau; Playwright-Projekt `foehn` auf Port `E2E_PORT + 10`.

- [ ] **Step 1: Failing E2E-Spec schreiben**

`e2e/foehn.spec.ts` (bewusst mit `@playwright/test` statt `./helpers.ts`: dessen Fixture setzt das nachgebaute ISG zurück, das hier nicht läuft):

```ts
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('shows the plant from Föhn readings', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Warmwasser', exact: true }).locator('..')).toContainText('Soll 45,0 °C');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.goto('/werte');
  await expect(page.getByRole('table', { name: 'Wärmepumpe: Prozesswerte' })).toContainText('17,89 bar');
  await expect(page.getByRole('table', { name: 'Wärmepumpe: Wärmemenge' })).toContainText('11,92 kWh');
  await expect(page.getByRole('table', { name: 'Aktive Zustände' })).toContainText('Verdichter');
  await expect(page.getByRole('table', { name: 'Föhn: sGlobal' })).toContainText('relHumidity');
});

test('shows setpoints and programs but lets nobody change them', async ({ page }) => {
  await page.goto('/steuern');
  await expect(page.getByText('Mit Föhn läuft die App nur lesend.')).toBeVisible();
  await expect(page.getByText(/Von Föhn gelesen um/)).toBeVisible();
  await expect(page.getByRole('status', { name: 'Warmwassertemp. tag' })).toHaveText('45,0 °C');
  await expect(page.getByRole('button', { name: 'Warmwassertemp. tag erhöhen' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Änderungen speichern' })).toBeDisabled();

  await page.goto('/programme');
  await expect(page.getByRole('heading', { name: 'Zeitprogramme' })).toBeVisible();
  await expect(page.getByText('Mit Föhn läuft die App nur lesend.')).toBeVisible();
  await expect(page.getByRole('button', { name: /speichern$/ })).toBeDisabled();
});

for (const scheme of ['light', 'dark'] as const) {
  for (const [path, ready] of [
    ['/steuern', 'Betriebsart'],
    ['/werte', 'Alle Werte'],
  ] as const) {
    test(`${path} has no accessibility violations with Föhn (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(path);
      await expect(page.getByRole('heading', { name: ready })).toBeVisible();
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    });
  }
}
```

Die Namen der Bedienelemente (`role="status"` mit dem Namen des Sollwerts, „… erhöhen“) folgen `e2e/control.spec.ts`. Weicht eine Rolle in `web/src/views/Control.tsx` davon ab, die Spec an die Ansicht anpassen, nicht umgekehrt.

- [ ] **Step 2: Testserver und Playwright-Projekt**

`e2e/server.ts`: Kopfkommentar um einen Satz ergänzen („Mit `E2E_SOURCE=foehn` steht der Dienst stattdessen vor dem nachgebauten Föhn, ohne Steuerkanal.“), Import ergänzen und den Anfang bis `const app = createApp({...})` ersetzen:

```ts
import { createFoehnMock } from '../server/testing/mock-foehn.ts';
```

```ts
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
```

Nach `await app.poll();` den Steuerkanal nur für das ISG starten:

```ts
await app.start();
await app.poll(true);

if (foehn) {
  console.log(`Testserver auf http://127.0.0.1:${port}`);
} else {
  // (bisheriger Block ab "const refresh" bis zum Ende der Datei, unverändert, hier eingerückt)
}
```

Vorher stand dort `await app.poll();`. `poll(true)` liest zusätzlich Fehlerliste, Einstellungen und Programme; für das ISG macht der erste Durchlauf das ohnehin, weil alle drei noch nie gelesen wurden.

`playwright.config.ts`: `projects` und `webServer` ersetzen:

```ts
  projects: [
    { name: 'desktop', testIgnore: /foehn\.spec\.ts/, use: { ...devices['Desktop Chrome'], launchOptions } },
    { name: 'mobile', testIgnore: /foehn\.spec\.ts/, use: { ...devices['Pixel 7'], launchOptions } },
    // Derselbe Dienst vor dem nachgebauten Föhn statt vor dem nachgebauten ISG, auf eigenen Ports
    { name: 'foehn', testMatch: /foehn\.spec\.ts/, use: { ...devices['Desktop Chrome'], launchOptions, baseURL: `http://127.0.0.1:${port + 10}` } },
  ],
  webServer: [
    {
      command: 'node --disable-warning=ExperimentalWarning e2e/server.ts',
      url: `http://127.0.0.1:${port}/api/state`,
      reuseExistingServer: !process.env.CI,
      env: { E2E_PORT: String(port), ...build },
    },
    {
      command: 'node --disable-warning=ExperimentalWarning e2e/server.ts',
      url: `http://127.0.0.1:${port + 10}/api/state`,
      reuseExistingServer: !process.env.CI,
      env: { E2E_PORT: String(port + 10), E2E_SOURCE: 'foehn', ...build },
    },
  ],
```

und oberhalb von `export default`:

```ts
const build = process.env.E2E_BUILD ? { E2E_BUILD: process.env.E2E_BUILD } : {};
```

Den Kommentar über `export default` um „bzw. einem nachgebauten Föhn“ ergänzen.

- [ ] **Step 3: `make mock-foehn`**

`server/testing/run-mock-foehn.ts`:

```ts
// Startet das nachgebaute Föhn für die Entwicklung: make mock-foehn, dann
// SOURCE=foehn FOEHN_URL=http://localhost:8580 make dev
import { createFoehnMock } from './mock-foehn.ts';

const mock = createFoehnMock({ delayMs: Number(process.env.MOCK_DELAY_MS ?? 0) });
console.log(`Mock-Föhn auf ${await mock.listen(Number(process.env.MOCK_PORT ?? 8580))}`);
```

`Makefile`, nach dem Ziel `mock`:

```make
mock-foehn: ## Nachgebautes Föhn auf :8580 (SOURCE=foehn FOEHN_URL=http://localhost:8580 make dev)
	$(NODE) server/testing/run-mock-foehn.ts
```

`mock-foehn` in die `.PHONY`-Zeile des Makefiles aufnehmen, falls es eine gibt. `package.json`, nach dem Skript `mock`:

```json
    "mock:foehn": "node --disable-warning=ExperimentalWarning server/testing/run-mock-foehn.ts",
```

- [ ] **Step 4: E2E laufen lassen**

Run: `make e2e` (in einer Sandbox ohne geladenes Chromium: `CHROME_PATH=<Pfad zu Chrome> make e2e`)
Expected: PASS für `desktop`, `mobile` und `foehn`. Kann Chromium in der Umgebung nicht starten: im Bericht ausdrücklich nennen, dass `make e2e` nicht gelaufen ist, und stattdessen `E2E_SOURCE=foehn E2E_PORT=4183 node e2e/server.ts` starten und mit `curl -s http://127.0.0.1:4183/api/state` prüfen, dass `"source":"foehn"` und `"ok":true` kommen (vorher `npx vite build --outDir ../e2e/.build --emptyOutDir`).

- [ ] **Step 5: Checks und Commit**

Run: `make precommit`

```bash
git add e2e/foehn.spec.ts e2e/server.ts playwright.config.ts server/testing/run-mock-foehn.ts Makefile package.json
git commit -m "test(e2e): run the app in front of a mock foehn"
```

---

### Task 8: Dokumentation, Spec nachziehen, Gesamtprüfung

**Files:**

- Modify: `docs/DECISIONS.md`, `CLAUDE.md`, `README.md`, `compose.yaml`, `compose.nas.yaml`, `docs/superpowers/specs/2026-12-28-foehn-source-design.md`, `vitest.server.config.ts`

- [ ] **Step 1: `docs/DECISIONS.md`**

Unter `## Offen` oben einfügen:

```markdown
- **Föhn ist an keiner Anlage erprobt, die Zuordnung auch nicht.** `server/foehn-map.ts` bildet die Register von Föhn
  (Firmware 4.39 und 5.39) auf die Schlüssel des ISG ab. Geprüft ist das am Quelltext von Föhn 0.2 und an dessen
  Registertabelle, nicht an einer Wärmepumpe. Vor dem Vertrauen: Übersicht mit der Anzeige an der Anlage vergleichen.
  Besonders unsicher: die Einheit der Lüfterdrehzahlen (`sGlobal.*VentilatorSpeed`, hier als Hz gezeigt, Föhn nennt
  keine), welcher der drei Lüfter Zuluft, Abluft und Fortluft ist, und ob `sGlobal.insideTemp` der Raumfühler von HK1 ist.
- **Über Föhn wird nicht geschrieben.** Sollwerte, Betriebsart und Zeitprogramme sind mit `SOURCE=foehn` nur Anzeige.
  Schreiben kommt erst, wenn die gelesenen Werte an einer Anlage stimmen; dann braucht es ein eigenes `WRITABLE` für
  Föhn und das Token von Föhn als Secret.
- **Zeitfenster über Mitternacht zeigt die App mit Föhn nicht.** Die LWZ kennt Schaltpaare wie 22:00 bis 06:00, der
  Vertrag der App (`Range`) nicht. Ein solches Programm antwortet mit 502 statt mit einer umgedeuteten Anzeige.
- **Der Föhn-Nachbau ist selbst gebaut.** `server/testing/mock-foehn.ts` folgt `src/api.rs` und `src/store.rs` von Föhn
  (28.12.2026), ist aber kein Mitschnitt.
```

Unter `## Entscheidungen` oben einfügen:

```markdown
- **Föhn als zweite Quelle hinter einer Schnittstelle.** `SOURCE=foehn` liest aus der REST-API von
  [Föhn](https://github.com/thorsten/foehn) statt vom ISG. `server/app.ts` kennt nur `Source` (`server/source.ts`);
  das ISG (`isgSource`) und Föhn (`foehnSource`) setzen sie um. Abfragetakt, Zwischenspeicher, Verlauf und die Prüfung
  der Anfragen gibt es dadurch einmal. Entwurf: `docs/superpowers/specs/2026-12-28-foehn-source-design.md`.
- **Föhn-Werte unter den Schlüsseln des ISG.** Statt eigener Schlüssel je Quelle bildet `server/foehn-map.ts` die
  Register auf `shared/keys.ts` ab, mit Beschriftung, Gruppe und Einheit des ISG (Tageszähler Wh → kWh, Summen
  kWh → MWh). Oberfläche und Verlauf merken nicht, woher ein Wert kommt, und wer die Quelle wechselt, behält seinen
  Verlauf. Stimmt eine Einheit nicht, entfällt der Wert. Was nicht zugeordnet ist, steht unter „Werte“ als
  `foehn.<register>.<feld>` und kommt nicht in den Verlauf (`Entry.history`).
- **Mit Föhn nur lesend, und das an zwei Stellen.** `foehnSource` hat keinen `writer`, also lehnt `app.ts` jede
  schreibende Anfrage mit 403 ab, egal was `READ_ONLY` sagt. Und der Client `Foehn` hat keine Methode für `PUT`,
  `refresh` oder `raw`. Ein Token für Föhn braucht die App deshalb nicht.
- **Quelle falsch eingestellt: nicht starten.** Unbekanntes `SOURCE` oder `SOURCE=foehn` ohne `FOEHN_URL` beendet den
  Dienst beim Start mit einer Meldung, statt still vom ISG zu lesen.
```

- [ ] **Step 2: `CLAUDE.md`**

Im Abschnitt „Stack“ den Satz zu den Dateien des Dienstes ersetzen durch:

```markdown
`server/source.ts` ist die Schnittstelle zur Anlage, hinter der entweder das ISG oder Föhn liegt (`SOURCE`).
`server/isg.ts` liest und schreibt das ISG, `server/foehn.ts` liest die REST-API von Föhn, `server/foehn-map.ts`
bildet dessen Register auf die Schlüssel des ISG ab, `server/foehn-source.ts` fügt beides zur Quelle zusammen.
`server/db.ts` hält den Verlauf in SQLite (`node:sqlite`),
```

In den Regeln nach dem Absatz „**Das ISG ist eine echte Heizung.**“ einfügen:

```markdown
- **Über Föhn wird nicht geschrieben.** `foehnSource` hat keinen `writer`, und der Client `Foehn` bekommt keine
  Methode für `PUT /registers`, `POST /refresh` oder `GET /raw`. Tests und Agenten sprechen nur mit
  `server/testing/mock-foehn.ts` (`make mock-foehn`), nie mit einem Föhn an einer echten Anlage.
```

In der Regel zu externen HTTP-Calls „über `server/testing/mock-isg.ts`“ ergänzen um „bzw. `server/testing/mock-foehn.ts`“. In der Regel „Ändert sich, was die Parser lesen …“ ergänzen: „Dasselbe gilt für `foehn-map.ts` und `mock-foehn.ts`.“ In der Zeile „Lokal:“ `make mock-foehn` (nachgebautes Föhn :8580) ergänzen.

- [ ] **Step 3: `README.md`, `compose.yaml`, `compose.nas.yaml`**

`README.md`, Tabelle der Variablen, nach `ISG_URL`:

```markdown
| `SOURCE` | `isg` | `foehn`: aus Föhn lesen statt vom ISG, dann nur lesend |
| `FOEHN_URL` | leer | Adresse von Föhn, z. B. `http://raspi:8580` |
```

(Spaltenbreiten an die vorhandene Tabelle anpassen; `npx oxfmt README.md` richtet sie aus.)

Nach der Tabelle einen Abschnitt:

```markdown
### Ohne ISG: Föhn

Wer kein ISG hat, kann die Wärmepumpe mit [Föhn](https://github.com/thorsten/foehn) über die Serviceschnittstelle
lesen und das Cockpit davor stellen: `SOURCE=foehn` und `FOEHN_URL=http://<raspi>:8580`. Das Cockpit zeigt dann
Übersicht, Verlauf, Werte, Sollwerte und Zeitprogramme, ändert aber nichts. Föhn braucht dafür `read_only = true`
(seine Vorgabe) und kein Token. Die Zuordnung der Werte ist noch an keiner Anlage geprüft, siehe
[`docs/DECISIONS.md`](docs/DECISIONS.md).
```

Im Abschnitt zur Entwicklung nach der Zeile mit `make mock`:

```sh
make mock-foehn     # nachgebautes Föhn auf :8580
SOURCE=foehn FOEHN_URL=http://localhost:8580 make dev
```

`compose.yaml` und `compose.nas.yaml`, nach der Zeile `ISG_URL`:

```yaml
# Ohne ISG, mit Föhn (https://github.com/thorsten/foehn), dann nur lesend:
# SOURCE: 'foehn'
# FOEHN_URL: 'http://raspi:8580'
```

- [ ] **Step 4: Spec nachziehen**

In `docs/superpowers/specs/2026-12-28-foehn-source-design.md` die acht Punkte aus „Abweichungen von der Spec“ oben in diesem Plan einarbeiten:

- Abschnitt „Aufbau im Dienst“: den Code-Block von `source.ts` durch den aus Task 1 Step 4 ersetzen (ohne Importe); `FoehnSource` nach `server/foehn-source.ts`.
- Abschnitt „Sollwerte“: `argMin`/`argMax` durch `min`/`max` ersetzen; Schrittweite „aus `layout`: `5temp` 0,1, `1clean` 1“.
- Abschnitt „Zeitprogramme“: Schaltpaar als zwei Felder `…_<n>.start` und `…_<n>.end` (`06:00` bzw. `n.a.`), Tage `Mo`, `Tu`, `We`, `Th`, `Fr`, `Sa`, `So`, Fenster über Mitternacht nicht darstellbar (502).
- Abschnitt „Betriebsart, Störung, Fehlerliste“: vier Plätze `fault0…` bis `fault3…`.
- Abschnitt „API und Oberfläche“: Ladetexte ohne Quelle.
- Kopfzeile: `Status: umgesetzt`.

- [ ] **Step 5: Kommentar in `vitest.server.config.ts`**

```ts
// main.ts liest nur die Umgebung und startet; server/testing sind das nachgebaute ISG und das nachgebaute Föhn
```

- [ ] **Step 6: Gesamtprüfung**

Run: `make check`
Expected: alles grün (oxlint, oxfmt, tsc, Vitest mit Abdeckung ≥ 90 % für Dienst und Oberfläche, Vite-Build, Playwright, Lighthouse). Was in der Umgebung nicht laufen kann (Chromium, Lighthouse), mit dem nächstbesten Ersatz prüfen und im Bericht ausdrücklich nennen.

Run: `make commitlint FROM=main TO=HEAD`
Expected: keine Beanstandung.

- [ ] **Step 7: Commit**

```bash
git add docs CLAUDE.md README.md compose.yaml compose.nas.yaml vitest.server.config.ts
git commit -m "docs: describe foehn as second source and its open points"
```

Nicht pushen: Der Push auf `main` und ein Pull Request brauchen die ausdrückliche Zustimmung des Betreibers.
