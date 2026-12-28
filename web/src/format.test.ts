import { expect, it } from 'vitest';
import { ageText, clockTime, nf, quarterToTime, readFrom, readOnlyNote, sentence, settingDigits, settingName, workFactor } from './format.ts';

it('formats numbers the German way', () => {
  expect(nf(20)).toBe('20,0');
  expect(nf(1234.567, 2)).toBe('1.234,57');
  expect(nf(162, 0)).toBe('162');
  expect([nf(null), nf(undefined), nf(Number.NaN)]).toEqual(['–', '–', '–']);
});

it('turns ISG labels into readable text', () => {
  expect(sentence('RAUMTEMP. TAG')).toBe('Raumtemp. tag');
  expect(sentence('WM WW TAG')).toBe('WM WW tag');
  expect(sentence('EVU-SPERRE')).toBe('EVU-Sperre');
  expect(settingName({ id: 'val5', label: 'RAUMTEMP. TAG' })).toBe('Raumtemperatur Tag');
  expect(settingName({ id: 'val1', label: 'STUFE-HAND' })).toBe('Stufe-hand');
  expect([settingDigits({ step: 0.5 }), settingDigits({ step: 1 })]).toEqual([1, 0]);
});

it('formats times, age and the work factor', () => {
  expect([quarterToTime(0), quarterToTime(26), quarterToTime(96)]).toEqual(['00:00', '06:30', '24:00']);
  expect(clockTime(new Date(2026, 11, 26, 14, 54).getTime())).toBe('14:54');
  expect([ageText(null), ageText(30), ageText(600), ageText(7200)]).toEqual(['warte auf Daten …', 'aktuell', 'Stand vor 10 min', 'Stand vor 2 h']);
  expect(workFactor(21, 8.4)).toBeCloseTo(2.5);
  expect(workFactor(1, 0.1)).toBeNull();
});

it('names the source and why nothing can be written', () => {
  expect([readFrom('isg'), readFrom('foehn')]).toEqual(['Vom ISG', 'Von Föhn']);
  expect(readOnlyNote({ source: 'isg', readOnly: false })).toBe('');
  expect(readOnlyNote({ source: 'isg', readOnly: true })).toBe('Die App läuft im Nur-Lese-Modus.');
  expect(readOnlyNote({ source: 'foehn', readOnly: true })).toBe('Mit Föhn läuft die App nur lesend.');
});
