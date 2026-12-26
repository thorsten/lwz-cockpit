import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import type { DailyRow, Entry, Point } from '../shared/types.ts';

const BUCKET = 900; // 15 Minuten

// Schema-Schritte in Reihenfolge; PRAGMA user_version merkt sich, wie viele schon gelaufen sind.
// Ändert sich das Schema, kommt hier ein Schritt dazu – bestehende Schritte bleiben, wie sie sind.
const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS keys (id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL);
   CREATE TABLE IF NOT EXISTS raw (k INTEGER NOT NULL, ts INTEGER NOT NULL, v REAL NOT NULL, PRIMARY KEY (k, ts)) WITHOUT ROWID;
   CREATE TABLE IF NOT EXISTS agg (k INTEGER NOT NULL, ts INTEGER NOT NULL, v REAL NOT NULL, lo REAL NOT NULL, hi REAL NOT NULL, PRIMARY KEY (k, ts)) WITHOUT ROWID;
   CREATE TABLE IF NOT EXISTS daily (day TEXT NOT NULL, key TEXT NOT NULL, first REAL NOT NULL, last REAL NOT NULL, PRIMARY KEY (day, key)) WITHOUT ROWID;`,
];
const round = (n: number): number => Math.round(n * 1000) / 1000;

export class Store {
  #db: DatabaseSync;
  readonly rawDays: number;
  #keyIds: Map<string, number>;
  #insKey: StatementSync;
  #insRaw: StatementSync;
  #upDaily: StatementSync;

  constructor(dir: string, { rawDays = 30 }: { rawDays?: number } = {}) {
    if (dir !== ':memory:') mkdirSync(dir, { recursive: true });
    this.#db = new DatabaseSync(dir === ':memory:' ? dir : join(dir, 'lwz.sqlite'));
    this.rawDays = rawDays;
    this.#db.exec('PRAGMA journal_mode = WAL');
    this.#migrate();
    const rows = this.#db.prepare('SELECT id, key FROM keys').all() as { id: number; key: string }[];
    this.#keyIds = new Map(rows.map((r) => [r.key, r.id]));
    this.#insKey = this.#db.prepare('INSERT INTO keys (key) VALUES (?)');
    this.#insRaw = this.#db.prepare('INSERT OR REPLACE INTO raw (k, ts, v) VALUES (?, ?, ?)');
    this.#upDaily = this.#db.prepare('INSERT INTO daily (day, key, first, last) VALUES (?, ?, ?, ?) ON CONFLICT (day, key) DO UPDATE SET last = excluded.last');
  }

  #migrate(): void {
    const { user_version: version } = this.#db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (version > MIGRATIONS.length) throw new Error(`Die Datenbank stammt von einer neueren Version der App (Schema ${version}).`);
    MIGRATIONS.slice(version).forEach((sql, i) => {
      this.#transaction(() => this.#db.exec(`${sql}; PRAGMA user_version = ${version + i + 1}`));
    });
  }

  #keyId(key: string): number {
    let id = this.#keyIds.get(key);
    if (!id) {
      id = Number(this.#insKey.run(key).lastInsertRowid);
      this.#keyIds.set(key, id);
    }
    return id;
  }

  close(): void {
    this.#db.close();
  }

  #transaction<T>(fn: () => T): T {
    this.#db.exec('BEGIN');
    try {
      const result = fn();
      this.#db.exec('COMMIT');
      return result;
    } catch (err) {
      this.#db.exec('ROLLBACK');
      throw err;
    }
  }

  /** Speichert einen Messdurchlauf; Zähler landen zusätzlich in den Tageswerten. */
  record(ts: number, day: string, entries: Entry[]): void {
    this.#transaction(() => {
      for (const e of entries) {
        if (typeof e.value !== 'number' || !Number.isFinite(e.value)) continue;
        this.#insRaw.run(this.#keyId(e.key), ts, e.value);
        if (e.counter) this.#upDaily.run(day, e.key, e.value, e.value);
      }
    });
  }

  /** Verdichtet Rohdaten, die älter als rawDays sind, zu 15-Minuten-Mittelwerten. */
  compact(now: number): number {
    const limit = Math.floor((now - this.rawDays * 86400) / BUCKET) * BUCKET;
    return this.#transaction(() => {
      this.#db
        .prepare(
          `INSERT OR REPLACE INTO agg (k, ts, v, lo, hi)
           SELECT k, (ts / ${BUCKET}) * ${BUCKET}, AVG(v), MIN(v), MAX(v) FROM raw WHERE ts < ? GROUP BY k, ts / ${BUCKET}`,
        )
        .run(limit);
      return Number(this.#db.prepare('DELETE FROM raw WHERE ts < ?').run(limit).changes);
    });
  }

  /** Zeitreihe je Schlüssel, auf höchstens etwa maxPoints Punkte verdichtet. */
  history(keys: string[], from: number, to: number, maxPoints = 600): { step: number; series: Record<string, Point[]> } {
    const step = Math.max(60, Math.ceil((to - from) / maxPoints / 60) * 60);
    const q = this.#db.prepare(
      `SELECT (ts / ?) * ? AS t, AVG(v) AS v, MIN(lo) AS lo, MAX(hi) AS hi FROM (
         SELECT ts, v, v AS lo, v AS hi FROM raw WHERE k = ? AND ts BETWEEN ? AND ?
         UNION ALL
         SELECT ts, v, lo, hi FROM agg WHERE k = ? AND ts BETWEEN ? AND ?
       ) GROUP BY t ORDER BY t`,
    );
    const series: Record<string, Point[]> = {};
    for (const key of keys) {
      const id = this.#keyIds.get(key);
      const rows = id ? (q.all(step, step, id, from, to, id, from, to) as { t: number; v: number; lo: number; hi: number }[]) : [];
      series[key] = rows.map((r): Point => [r.t, round(r.v), round(r.lo), round(r.hi)]);
    }
    return { step, series };
  }

  daily(fromDay: string): DailyRow[] {
    const rows = this.#db.prepare('SELECT day, key, first, last FROM daily WHERE day >= ? ORDER BY day').all(fromDay) as {
      day: string;
      key: string;
      first: number;
      last: number;
    }[];
    const days = new Map<string, DailyRow>();
    for (const r of rows) {
      const d = days.get(r.day) ?? { day: r.day, values: {} };
      days.set(r.day, d);
      d.values[r.key] = { first: r.first, last: r.last };
    }
    return [...days.values()];
  }
}
