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
  /** Wann Föhn den Wert von der Wärmepumpe gelesen hat, ms seit 1970 */
  updated: number;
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
  const updated = typeof v.updated === 'string' ? Date.parse(v.updated) : Number.NaN;
  if (!Number.isFinite(updated)) return null;
  return { key: v.key, register: v.register, value, ...text(v.unit, 'unit'), updated };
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

  /**
   * Alle Werte aus dem Speicher von Föhn. Meldet Föhn die Verbindung zur Wärmepumpe als verloren: ein Fehler.
   * Föhn meldet aber auch „ok“, solange nur der Anschluss offen ist, und behält alte Werte: Wie alt ein Wert ist,
   * sagt allein updated (siehe foehn-source.ts).
   */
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
