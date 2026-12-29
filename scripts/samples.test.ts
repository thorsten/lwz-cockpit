import { mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Isg, PAGES, PROGRAMS, SETTINGS_PAGES } from '../server/isg.ts';
import { createMock, type MockIsg } from '../server/testing/mock-isg.ts';
import { collectSamples, SAMPLES, trimSample, trimSamples } from './samples.ts';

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

describe('trimSample', () => {
  const page =
    '<html><head><title>STIEBEL ELTRON Reglersteuerung</title></head><body><ul><li>MENU</li></ul>\n' +
    '<form id="werte" action="#"><div id="content"><td class="key">A</td>\n<td class="value">1</td></div>  </form></div>\n' +
    '<div id="footer">Hotline <p style="margin-top:8px" class="right" id="versionsNummer">v12.1.2</p> &copy; 2020</div></body></html>';

  it('keeps the form and the version, drops head, menu and footer', () => {
    expect(trimSample(page)).toBe(
      '<html><body>\n<form id="werte" action="#"><div id="content"><td class="key">A</td>\n<td class="value">1</td></div>  </form>\n' +
        '<p style="margin-top:8px" class="right" id="versionsNummer">v12.1.2</p>\n</body></html>\n',
    );
  });

  it('copes with a page without version and refuses one without the form', () => {
    expect(trimSample('<form id="werte" ><b>x</b></form>')).toBe('<html><body>\n<form id="werte" ><b>x</b></form>\n</body></html>\n');
    expect(() => trimSample('<html><body>Login</body></html>')).toThrow('kein <form id="werte">');
  });
});

describe('trimSamples', () => {
  it('writes every captured page trimmed and reports what is missing or unreadable', async () => {
    await collectSamples(isg, dir);
    const out = join(dir, '..', 'fixtures');
    unlinkSync(join(dir, 'fehler.html'));

    const result = trimSamples(dir, out);

    expect(result.failed.map((f) => f.file)).toEqual(['fehler.html']);
    expect(result.failed[0]?.error).toMatch(/ENOENT/);
    expect(result.saved).toHaveLength(SAMPLES.length - 1);
    expect(readdirSync(out).toSorted()).toEqual(result.saved.toSorted());
    expect(readFileSync(join(out, 'settings-heizen.html'), 'utf8')).toBe(trimSample(readFileSync(join(dir, 'settings-heizen.html'), 'utf8')));
  });
});
