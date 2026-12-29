import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import type { Entry } from '../shared/types.ts';
import { Store } from './db.ts';

const entry = (key: string, value: number | null, counter = false): Entry => ({ key, page: 'p', group: 'G', label: key, unit: '°C', value, counter });
const now = 1_800_000_000;

it('records values, compacts old ones and returns a thinned series', () => {
  const store = new Store(':memory:', { rawDays: 1 });
  for (let i = 0; i < 120; i++) store.record(now - 3 * 86400 + i * 60, '2027-01-12', [entry('vl', 30 + (i % 10))]);
  store.record(now - 60, '2027-01-15', [entry('vl', 40), entry('text', null), entry('inf', Number.POSITIVE_INFINITY)]);
  expect(store.compact(now)).toBe(120);
  const { step, series } = store.history(['vl', 'unknown'], now - 4 * 86400, now);
  expect(step).toBe(600);
  expect(series.unknown).toEqual([]);
  expect(series.vl?.at(-1)?.[1]).toBe(40);
  expect(series.vl?.[0]?.slice(2)).toEqual([30, 39]);
});

it('keeps first and last counter value per day', () => {
  const store = new Store(':memory:');
  store.record(now - 120, '2027-01-15', [entry('wm', 3, true)]);
  store.record(now, '2027-01-15', [entry('wm', 5, true)]);
  store.record(now, '2027-01-16', [entry('wm', 6, true), entry('p', 2, true)]);
  expect(store.daily('2027-01-15')).toEqual([
    { day: '2027-01-15', values: { wm: { first: 3, last: 5 } } },
    { day: '2027-01-16', values: { p: { first: 2, last: 2 }, wm: { first: 6, last: 6 } } },
  ]);
  expect(store.daily('2027-01-17')).toEqual([]);
});

// Lokale Zeit wie im Dienst, damit die Tests in jeder Zeitzone dasselbe prüfen
const at = (day: number, hour: number, minute: number): number => Math.floor(new Date(2027, 0, day, hour, minute).getTime() / 1000);

it('keeps the total a day counter reached before the plant reset it in the evening', () => {
  const store = new Store(':memory:');
  store.record(at(15, 23, 17), '2027-01-15', [entry('wm', 22.066, true)]);
  store.record(at(15, 23, 18), '2027-01-15', [entry('wm', 0.066, true)]);
  store.record(at(16, 0, 5), '2027-01-16', [entry('wm', 0.11, true)]);
  expect(store.daily('2027-01-15')).toEqual([
    { day: '2027-01-15', values: { wm: { first: 22.066, last: 0.066, total: 22.066 } } },
    { day: '2027-01-16', values: { wm: { first: 0.11, last: 0.11 } } },
  ]);
});

it('books a reset shortly after midnight on the day before', () => {
  const store = new Store(':memory:');
  store.record(at(15, 23, 59), '2027-01-15', [entry('wm', 22, true)]);
  store.record(at(16, 0, 5), '2027-01-16', [entry('wm', 22.1, true)]);
  store.record(at(16, 0, 10), '2027-01-16', [entry('wm', 0.1, true)]);
  expect(store.daily('2027-01-15')).toEqual([
    { day: '2027-01-15', values: { wm: { first: 22, last: 22, total: 22.1 } } },
    { day: '2027-01-16', values: { wm: { first: 22.1, last: 0.1 } } },
  ]);
});

it('fills in the totals of earlier days from the raw values when the schema is upgraded', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lwz-'));
  const db = new DatabaseSync(join(dir, 'lwz.sqlite'));
  db.exec(`CREATE TABLE keys (id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL);
    CREATE TABLE raw (k INTEGER NOT NULL, ts INTEGER NOT NULL, v REAL NOT NULL, PRIMARY KEY (k, ts)) WITHOUT ROWID;
    CREATE TABLE agg (k INTEGER NOT NULL, ts INTEGER NOT NULL, v REAL NOT NULL, lo REAL NOT NULL, hi REAL NOT NULL, PRIMARY KEY (k, ts)) WITHOUT ROWID;
    CREATE TABLE daily (day TEXT NOT NULL, key TEXT NOT NULL, first REAL NOT NULL, last REAL NOT NULL, PRIMARY KEY (day, key)) WITHOUT ROWID;
    INSERT INTO keys (id, key) VALUES (1, 'wm'), (2, 'vl');
    INSERT INTO daily (day, key, first, last) VALUES ('2027-01-15', 'wm', 17.49, 0.659), ('2027-01-16', 'wm', 0.659, 0.637);
    PRAGMA user_version = 1`);
  const raw = db.prepare('INSERT INTO raw (k, ts, v) VALUES (?, ?, ?)');
  for (const [ts, v] of [
    [at(15, 18, 0), 17.49],
    [at(15, 23, 17), 20.5],
    [at(15, 23, 18), 0.5],
    [at(16, 23, 17), 23.6],
    [at(16, 23, 18), 0.6],
  ] as const) {
    raw.run(1, ts, v);
  }
  // Kein Zähler: fällt, ohne dass daraus ein Tageswert wird
  raw.run(2, at(15, 12, 0), 40);
  raw.run(2, at(15, 13, 0), 30);
  db.close();

  const store = new Store(dir);
  expect(store.daily('2027-01-15')).toEqual([
    { day: '2027-01-15', values: { wm: { first: 17.49, last: 0.659, total: 20.5 } } },
    { day: '2027-01-16', values: { wm: { first: 0.659, last: 0.637, total: 23.6 } } },
  ]);
  store.close();
  rmSync(dir, { recursive: true });
});

it('rolls back a failed run and keeps the data on disk', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'lwz-')), 'nested');
  const store = new Store(dir);
  store.record(now, '2027-01-15', [entry('vl', 30)]);
  const broken = { ...entry('rl', 1), key: null } as unknown as Entry;
  expect(() => store.record(now + 60, '2027-01-15', [entry('vl', 99), broken])).toThrow(/NOT NULL/);
  expect(store.history(['vl'], now - 10, now + 100).series.vl).toEqual([[now, 30, 30, 30]]);
  store.close();

  const reopened = new Store(dir);
  reopened.record(now + 60, '2027-01-15', [entry('vl', 32)]);
  expect(reopened.history(['vl'], now - 10, now + 100).series.vl).toHaveLength(2);
  reopened.close();

  // Eine Datenbank von einer neueren Version der App wird nicht angefasst
  const db = new DatabaseSync(join(dir, 'lwz.sqlite'));
  expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 2 });
  db.exec('PRAGMA user_version = 99');
  db.close();
  expect(() => new Store(dir)).toThrow(/neueren Version der App \(Schema 99\)/);
  rmSync(join(dir, '..'), { recursive: true });
});
