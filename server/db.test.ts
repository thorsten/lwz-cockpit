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
  store.record(now, '2027-01-16', [entry('wm', 1, true), entry('p', 2, true)]);
  expect(store.daily('2027-01-15')).toEqual([
    { day: '2027-01-15', values: { wm: { first: 3, last: 5 } } },
    { day: '2027-01-16', values: { p: { first: 2, last: 2 }, wm: { first: 1, last: 1 } } },
  ]);
  expect(store.daily('2027-01-17')).toEqual([]);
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
  expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 1 });
  db.exec('PRAGMA user_version = 99');
  db.close();
  expect(() => new Store(dir)).toThrow(/neueren Version der App \(Schema 99\)/);
  rmSync(join(dir, '..'), { recursive: true });
});
