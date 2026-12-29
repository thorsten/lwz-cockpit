import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Isg, PAGES, PROGRAMS, SETTINGS_PAGES } from '../server/isg.ts';
import { createMock, type MockIsg } from '../server/testing/mock-isg.ts';
import { collectSamples, SAMPLES } from './samples.ts';

let mock: MockIsg;
let isg: Isg;
let dir: string;

beforeAll(async () => {
  mock = createMock();
  isg = new Isg(await mock.listen(), { readOnly: true });
});
afterAll(() => mock.close());
beforeEach(() => {
  mock.reset();
  dir = join(mkdtempSync(join(tmpdir(), 'lwz-samples-')), 'samples');
  return () => rmSync(join(dir, '..'), { recursive: true, force: true });
});

describe('collectSamples', () => {
  it('covers every page the service reads', () => {
    const read = [...Object.values(PAGES), ...Object.values(SETTINGS_PAGES), ...Object.values(PROGRAMS).map((p) => p.page)];
    expect(SAMPLES.map((s) => s.page).toSorted()).toEqual(read.toSorted());
    expect(new Set(SAMPLES.map((s) => s.file)).size).toBe(SAMPLES.length);
  });

  it('writes each page unchanged into the directory', async () => {
    const result = await collectSamples(isg, dir);

    expect(result.failed).toEqual([]);
    expect(result.saved).toEqual(SAMPLES.map((s) => s.file));
    expect(readdirSync(dir).toSorted()).toEqual(SAMPLES.map((s) => s.file).toSorted());
    expect(readdirSync(dir)).toContain('start.html');
    expect(readdirSync(dir)).toContain('settings-heizen.html');
    expect(readdirSync(dir)).toContain('program-lueften.html');
    expect(readFileSync(join(dir, 'settings-heizen.html'), 'utf8')).toBe(await isg.get(SETTINGS_PAGES.heizen));
  });

  it('only reads, never saves', async () => {
    await collectSamples(isg, dir);

    expect(mock.saves).toEqual([]);
  });

  it('keeps going when a page fails and reports it', async () => {
    mock.failing = ['4,0'];

    const result = await collectSamples(isg, dir);

    expect(result.failed).toEqual([{ file: 'settings-heizen.html', page: '?s=4,0', error: 'ISG antwortet mit HTTP 500 auf ?s=4,0' }]);
    expect(result.saved).toHaveLength(SAMPLES.length - 1);
    expect(readdirSync(dir)).not.toContain('settings-heizen.html');
    expect(readdirSync(dir)).toContain('program-lueften.html');
  });
});
