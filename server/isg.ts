// Client und Parser für die Servicewelt-Oberfläche des ISG (getestet gegen v12.1.2, LWZ 304 Trend).
// Das ISG hat keine API – wir lesen dieselben HTML-Seiten wie der Browser und
// speichern über dasselbe save.php wie die Originaloberfläche.
import type { EnergyManagement, Mode, ProgramDay, ProgramName, ProgramWrite, Range, Setting, SettingsPage, SystemStatus } from '../shared/types.ts';
import { SOURCE_LABELS } from '../shared/types.ts';
import { DAYS, type ModeState, type ParsedEntry, RefusedError, type Source, SourceError } from './source.ts';

export { DAYS };
export type { ParsedEntry };

export const PAGES = {
  start: '?s=0',
  anlage: '?s=1,0',
  waermepumpe: '?s=1,1',
  status: '?s=2,0',
  fehler: '?s=2,2',
  fachmann: '?s=2,3',
} as const;

export const SETTINGS_PAGES: Record<SettingsPage, string> = {
  heizen: '?s=4,0',
  warmwasser: '?s=4,1',
  lueften: '?s=4,2',
};

export const PROGRAMS: Record<ProgramName, { page: string; label: string }> = {
  heizen: { page: '?s=3,0', label: 'Heizprogramm' },
  warmwasser: { page: '?s=3,1', label: 'Warmwasserprogramm' },
  lueften: { page: '?s=3,2', label: 'Lüfterprogramm' },
};

// Felder der Schaltpaare: je Programm 7 Tage mal 3 Paare. Die Nummern nennt das ISG auf den Programmseiten
// (ISG plus v12.1.2, Mitschnitt vom 29.12.2026 in server/testing/fixtures/isg/). Nur in diese Felder gehen Schaltpaare.
const PROGRAM_FIELDS: Record<ProgramName, readonly [first: number, last: number]> = {
  heizen: [238, 258],
  warmwasser: [298, 318],
  lueften: [328, 348],
};
const programField = (name: string): boolean => {
  const n = /^val(\d+)$/.exec(name);
  return n !== null && Object.values(PROGRAM_FIELDS).some(([first, last]) => Number(n[1]) >= first && Number(n[1]) <= last);
};

const UNUSED = 128; // „kein Schaltpaar“ in den Zeitprogrammen
const SLOTS = 96; // Viertelstunden pro Tag

/** Feld der Betriebsart */
export const MODE_FIELD = 'val39';

type Writable = { kind: 'mode' } | { kind: 'number'; page: SettingsPage };

// Nur diese Parameter darf die App schreiben, dazu die Schaltpaare der Zeitprogramme (PROGRAM_FIELDS, siehe saveable).
// Die Grenzen kommen zusätzlich vom ISG. Isg.save() lehnt alles andere ab, egal wer es aufruft.
export const WRITABLE: Record<string, Writable> = {
  [MODE_FIELD]: { kind: 'mode' },
  val5: { kind: 'number', page: 'heizen' },
  val7: { kind: 'number', page: 'heizen' },
  val58: { kind: 'number', page: 'heizen' },
  val17: { kind: 'number', page: 'warmwasser' },
  val161: { kind: 'number', page: 'warmwasser' },
  val102: { kind: 'number', page: 'warmwasser' },
  val82: { kind: 'number', page: 'lueften' },
  val83: { kind: 'number', page: 'lueften' },
  val84: { kind: 'number', page: 'lueften' },
  val85: { kind: 'number', page: 'lueften' },
};

/** Ein Feld für save.php, z. B. { name: "val5", value: "20,5" } */
export interface SaveField {
  name: string;
  value: string;
}

/** Das ISG ist nicht erreichbar oder antwortet nicht wie erwartet (für den Aufrufer: HTTP 502). */
export class IsgError extends SourceError {}

/**
 * Darf dieses Feld mit diesem Wert an save.php gehen? Entweder ein Parameter aus WRITABLE mit einer Zahl oder ein
 * Schaltpaar ("26;88", unbenutzt "128;128") in einem Feld der drei Zeitprogramme (PROGRAM_FIELDS).
 */
export function saveable({ name, value }: SaveField): boolean {
  if (WRITABLE[name]) return /^-?\d+(,\d+)?$/.test(value);
  const pair = programField(name) ? value.match(/^(\d+);(\d+)$/) : null;
  if (!pair) return false;
  const a = Number(pair[1]);
  const b = Number(pair[2]);
  return (a === UNUSED && b === UNUSED) || (a < b && b <= SLOTS);
}

export interface StartPage {
  mode: Mode | null;
  modes: Mode[];
  energyManagement: EnergyManagement | null;
  system: SystemStatus | null;
}

const ENTITIES: Record<string, string> = {
  '&nbsp;': ' ',
  '&amp;': '&',
  '&auml;': 'ä',
  '&ouml;': 'ö',
  '&uuml;': 'ü',
  '&Auml;': 'Ä',
  '&Ouml;': 'Ö',
  '&Uuml;': 'Ü',
  '&szlig;': 'ß',
  '&deg;': '°',
  '&lt;': '<',
  '&gt;': '>',
};

export function text(html: string): string {
  return html
    .replace(/<br\s*\/?>|<\/(p|h\d|div|li)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&[a-zA-Z]+;/g, (e) => ENTITIES[e] ?? e)
    .replace(/\s+/g, ' ')
    .trim();
}

export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function parseNumber(s: string): number | null {
  const m = s.trim().match(/^-?\d+(?:[.,]\d+)?$/);
  return m ? Number(m[0].replace(',', '.')) : null;
}

/** "20,0°C" -> { value: 20, unit: "°C" }, "OK" -> { value: null, text: "OK" } */
export function parseValue(raw: string): { value: number | null; unit: string; text?: string } {
  const m = raw.match(/^(-?\d+(?:,\d+)?)\s*(.*)$/);
  if (m) return { value: Number(m[1]!.replace(',', '.')), unit: m[2]!.trim() };
  return { value: null, unit: '', text: raw };
}

/** Liest die Info-Tabellen (<table class="info">) einer Seite. */
export function parseInfoPage(html: string, page: string): ParsedEntry[] {
  const out: ParsedEntry[] = [];
  const re = /<th[^>]*>([\s\S]*?)<\/th>|<td class="key[^"]*">([\s\S]*?)<\/td>\s*<td class="value[^"]*">([\s\S]*?)<\/td>/g;
  let group = '';
  for (const m of html.matchAll(re)) {
    if (m[1] !== undefined) {
      group = text(m[1]);
      continue;
    }
    const label = text(m[2]!);
    const cell = m[3]!;
    if (!label) continue;
    const base = { key: `${page}.${slug(label)}`, page, group, label };
    if (/<img/i.test(cell)) {
      // Statussymbol: Die Zeile ist nur vorhanden bzw. "an", wenn der Zustand aktiv ist
      out.push({ ...base, value: null, unit: '', flag: !/symbol_aus|_off/i.test(cell) });
    } else {
      const raw = text(cell);
      // leere Zelle = reiner Statuseintrag
      out.push({ ...base, ...parseValue(raw), raw, ...(raw === '' ? { flag: true } : {}) });
    }
  }
  return out;
}

/** Startseite: Betriebsart, Energiemanagement, Systemstatus. */
export function parseStart(html: string): StartPage {
  const modes: Mode[] = [];
  const re = /<input type="radio"[^>]*name="val39s"[^>]*value="(\d+)"([^>]*)\/?>\s*<label[^>]*>([\s\S]*?)<\/label>/g;
  let mode: Mode | null = null;
  for (const m of html.matchAll(re)) {
    const o = { value: Number(m[1]), label: text(m[3]!) };
    modes.push(o);
    if (/checked/.test(m[2]!)) mode = o;
  }
  const hidden = html.match(/id="val39"[^>]*value="(\d+)"/);
  if (hidden) mode = modes.find((o) => o.value === Number(hidden[1])) ?? mode;

  const box = (id: string): string | null => {
    const i = html.indexOf(`id="${id}"`);
    if (i < 0) return null;
    const end = html.indexOf('</div>', html.indexOf('<h3', i));
    return text(html.slice(html.indexOf('>', i) + 1, end)).replace(/^\S+status\s*/i, '');
  };
  const energyManagement = ((): EnergyManagement | null => {
    // "ENERGIEMANAGEMENT" steht auch im Menü – nur den Kasten auf der Bühne nehmen
    const em = html.match(/ENERGIEMANAGEMENT\s*<\/span>([\s\S]*?)<\/div>/);
    if (!em) return null;
    const t = text(em[1]!);
    const contact = t.match(/(\d{2}\.\d{2}\.\d{4})\s*\|\s*(\d{2}:\d{2})/);
    return { text: t, lastContact: contact ? `${contact[1]} ${contact[2]}` : null, active: /EMI aktiv/i.test(t) };
  })();
  const sys = box('box_start_status_system');
  const sysHtml = html.slice(html.indexOf('box_start_status_system'), html.indexOf('box_start_status_portal'));
  return { mode, modes, energyManagement, system: sys ? { text: sys, ok: /icon_status_ok/.test(sysHtml) } : null };
}

export function parseErrors(html: string): string[][] {
  if (/KEINE FEHLER/i.test(html)) return [];
  const rows: string[][] = [];
  for (const row of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...row[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => text(c[1]!));
    if (cells.length && cells.some(Boolean)) rows.push(cells);
  }
  return rows;
}

/** Einstellungsseite: alle "calval<ID>"-Blöcke mit Titel, Wert, Grenzen, Schrittweite, Einheit. */
export function parseSettings(html: string): Setting[] {
  const out: Setting[] = [];
  const parts = html.split(/id="calval(\d+)"/);
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const id = `val${parts[i]}`;
    const b = parts[i + 1]!;
    const title = b.match(/<h3 class="title">([\s\S]*?)<\/h3>/);
    const min = b.match(new RegExp(`valSettings\\['${id}'\\]\\['min'\\]\\s*=\\s*'([^']*)'`));
    const max = b.match(new RegExp(`valSettings\\['${id}'\\]\\['max'\\]\\s*=\\s*'([^']*)'`));
    const val = b.match(/jsvalues\['\d+'\]\['val'\]\s*=\s*'([^']*)'/);
    const step = b.match(new RegExp(`change\\('${id}','\\+',[^,]+,[^,]+,'?([0-9.]+)'?`));
    const unit = b.match(/<div class="values span-1 append-1">([\s\S]*?)<\/div>/);
    if (!title || !min || !max || !val) continue; // Auswahlfelder u. Ä. überspringen
    out.push({
      id,
      label: text(title[1]!),
      value: parseNumber(val[1]!),
      min: Number(min[1]),
      max: Number(max[1]),
      step: step ? Number(step[1]) : 1,
      unit: unit ? text(unit[1]!) : '',
    });
  }
  return out;
}

/** Zeitprogramm: je Wochentag bis zu drei Schaltpaare in Viertelstunden (0–96). */
export function parseProgram(html: string): ProgramDay[] {
  const days: ProgramDay[] = [];
  for (const m of html.matchAll(/\.slider\(\{([\s\S]*?)isChange/g)) {
    const ids = m[1]!.match(/ids:\s*\[([^\]]*)\]/);
    const values = m[1]!.match(/values:\s*\[([^\]]*)\]/);
    if (!ids) continue;
    const nums = values
      ? values[1]!
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => !Number.isNaN(n))
      : [];
    const ranges: Range[] = [];
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const a = nums[i]!;
      const b = nums[i + 1]!;
      if (a !== UNUSED && b !== UNUSED && b > a) ranges.push([a, b]);
    }
    days.push({ day: DAYS[days.length] ?? `Tag ${days.length + 1}`, ids: ids[1]!.split(',').map((s) => s.replace(/["'\s]/g, '')), ranges });
  }
  return days;
}

/** Prüft ein Wochenprogramm und baut daraus die Felder für save.php. */
export function buildProgramPayload(current: ProgramDay[], wanted: ProgramWrite['days']): SaveField[] {
  if (!Array.isArray(wanted) || wanted.length !== current.length) throw new Error(`Erwartet werden ${current.length} Tage.`);
  const fields: SaveField[] = [];
  current.forEach((day, d) => {
    const ranges = (wanted[d]?.ranges ?? []).map(([a, b]): Range => [Number(a), Number(b)]).toSorted((x, y) => x[0] - y[0]);
    if (ranges.length > day.ids.length) throw new Error(`${day.day}: höchstens ${day.ids.length} Zeitfenster möglich.`);
    let last = -1;
    for (const [a, b] of ranges) {
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b > SLOTS || a >= b) throw new Error(`${day.day}: ungültiges Zeitfenster.`);
      if (a < last) throw new Error(`${day.day}: Zeitfenster überschneiden sich.`);
      last = b;
    }
    day.ids.forEach((id, i) => {
      const r = ranges[i];
      fields.push({ name: id, value: r ? `${r[0]};${r[1]}` : `${UNUSED};${UNUSED}` });
    });
  });
  return fields;
}

export function formatNumber(n: number, step: number): string {
  return n.toFixed(step < 1 ? 1 : 0).replace('.', ',');
}

interface Job {
  fn: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

export class Isg {
  readonly base: string;
  readonly timeoutMs: number;
  readonly readOnly: boolean;
  // Das ISG verträgt keine parallelen Anfragen: alles nacheinander,
  // Anfragen aus der Oberfläche (eilig) vor der Hintergrundabfrage.
  #urgent: Job[] = [];
  #normal: Job[] = [];
  #busy = false;

  constructor(baseUrl: string, { timeoutMs = 15000, readOnly = false }: { timeoutMs?: number; readOnly?: boolean } = {}) {
    this.base = `${baseUrl.replace(/\/+$/, '')}/`;
    this.timeoutMs = timeoutMs;
    this.readOnly = readOnly;
  }

  #serial<T>(fn: () => Promise<T>, urgent = false): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      (urgent ? this.#urgent : this.#normal).push({ fn, resolve: resolve as Job['resolve'], reject });
      void this.#next();
    });
  }

  async #next(): Promise<void> {
    if (this.#busy) return;
    const job = this.#urgent.shift() ?? this.#normal.shift();
    if (!job) return;
    this.#busy = true;
    try {
      job.resolve(await job.fn());
    } catch (err) {
      job.reject(err);
    } finally {
      // Erst im nächsten Durchlauf weitermachen: So kann der Aufrufer seine Folgeanfrage
      // (z. B. Seite 2 von 3) einreihen, bevor eine Hintergrundabfrage dazwischenrutscht.
      setImmediate(() => {
        this.#busy = false;
        void this.#next();
      });
    }
  }

  // fetch meldet nur "fetch failed" – die eigentliche Ursache (ECONNREFUSED, EHOSTUNREACH …) steckt in err.cause
  async #fetch(path: string, options: RequestInit): Promise<Response> {
    try {
      return await fetch(this.base + path, { ...options, signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (err) {
      const e = err as Error & { cause?: { code?: string; message?: string } };
      if (e.name === 'TimeoutError') throw new IsgError(`keine Antwort von ${this.base} nach ${this.timeoutMs / 1000} s`, { cause: err });
      const cause = e.cause?.code ?? e.cause?.message;
      throw new IsgError(`${this.base}${path}: ${e.message}${cause ? ` (${cause})` : ''}`, { cause: err });
    }
  }

  get(page: string, { urgent = false }: { urgent?: boolean } = {}): Promise<string> {
    return this.#serial(async () => {
      const res = await this.#fetch(page, {});
      if (!res.ok) throw new IsgError(`ISG antwortet mit HTTP ${res.status} auf ${page}`);
      return new TextDecoder('utf-8').decode(await res.arrayBuffer());
    }, urgent);
  }

  /** Schreibt über save.php. Letzte Schranke vor der Heizung: nie im Nur-Lese-Modus, nie etwas außerhalb von saveable(). */
  save(fields: SaveField[]): Promise<void> {
    if (this.readOnly) return Promise.reject(new Error('Nur-Lese-Modus: Es wird nichts auf das ISG geschrieben.'));
    const refused = fields.find((f) => !saveable(f));
    if (refused || fields.length === 0)
      return Promise.reject(new Error(`Nicht zum Schreiben freigegeben: ${refused ? `${refused.name}=${refused.value}` : 'leere Liste'}`));
    return this.#serial(async () => {
      const res = await this.#fetch('save.php', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: new URLSearchParams({ data: JSON.stringify(fields) }),
      });
      const body = await res.text();
      let json: { success?: boolean; warning?: boolean; message?: string; errors?: Record<string, string> };
      try {
        json = JSON.parse(body);
      } catch {
        throw new IsgError(`Unerwartete Antwort von save.php: ${body.slice(0, 120)}`);
      }
      if (json.success !== true && json.warning !== true) {
        const detail = json.errors ? Object.values(json.errors).map(text).join(' ') : '';
        throw new IsgError(text(String(json.message ?? '')) || detail || 'Das ISG hat die Änderung abgelehnt.');
      }
    }, true);
  }
}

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
      mode: (mode) => isg.save([{ name: MODE_FIELD, value: String(mode.value) }]),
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
