// SELBST GEBAUT: Beispielantworten des Dienstes für die Tests der Oberfläche. Schlüssel und Größenordnungen
// entsprechen dem, was der Dienst aus einem echten ISG plus v12.1.2 liest; es sind keine mitgeschnittenen Antworten.
import { vi } from 'vitest';
import type { DailyRow, Entry, HistoryResponse, ProgramsResponse, SettingsResponse, StateResponse } from '../../../shared/types.ts';

const entry = (key: string, group: string, label: string, raw: string): [string, Entry] => {
  const m = raw.match(/^(-?[\d,]+)(.*)$/);
  const page = key.split('.')[0] ?? '';
  return [
    key,
    m
      ? { key, page, group, label, value: Number(m[1]?.replace(',', '.')), unit: m[2] ?? '', raw }
      : { key, page, group, label, value: null, unit: '', raw, text: raw },
  ];
};

export const state: StateResponse = {
  ts: 1_798_300_000,
  ok: true,
  error: null,
  age: 12,
  readOnly: false,
  source: 'isg',
  pollSeconds: 60,
  mode: { value: 11, label: 'AUTOMATIK' },
  modes: [
    { value: 11, label: 'AUTOMATIK' },
    { value: 1, label: 'BEREITSCHAFT' },
    { value: 5, label: 'WARMWASSER' },
  ],
  energyManagement: { text: 'EMI aktiv', lastContact: '26.12.2026 14:54', active: true },
  system: { text: 'Ihr System arbeitet korrekt. Keine Fehler', ok: true },
  errors: [],
  flags: [
    { key: 'status.verdichter', page: 'status', group: 'BETRIEBSSTATUS', label: 'VERDICHTER' },
    { key: 'status.heizkreispumpe', page: 'status', group: 'BETRIEBSSTATUS', label: 'HEIZKREISPUMPE' },
    { key: 'status.evu_sperre', page: 'status', group: 'ANLAGENSTATUS', label: 'EVU-SPERRE' },
    { key: 'fachmann.hd_waechter', page: 'fachmann', group: 'PROZESSSTATUS', label: 'HD-WÄCHTER' },
  ],
  values: Object.fromEntries([
    entry('anlage.aussentemperatur', 'HEIZEN', 'AUSSENTEMPERATUR', '-1,8°C'),
    entry('anlage.raumisttemp_hk1', 'RAUMTEMPERATUR', 'RAUMISTTEMP. HK1', '20,0°C'),
    entry('anlage.raumsolltemp_hk1', 'RAUMTEMPERATUR', 'RAUMSOLLTEMP. HK1', '20,5°C'),
    entry('anlage.vorlauftemp', 'HEIZEN', 'VORLAUFTEMP.', '42,1°C'),
    entry('anlage.ruecklauftemp', 'HEIZEN', 'RÜCKLAUFTEMP.', '38,7°C'),
    entry('anlage.druck_heizkreis', 'HEIZEN', 'DRUCK HEIZKREIS', '1,7bar'),
    entry('anlage.ww_isttemp', 'WARMWASSER', 'WW-ISTTEMP.', '40,5°C'),
    entry('anlage.ww_solltemp', 'WARMWASSER', 'WW-SOLLTEMP.', '45,0°C'),
    entry('anlage.zuluft_soll_volumenstrom', 'LÜFTEN', 'ZULUFT SOLL VOLUMENSTROM', '162m³/h'),
    entry('anlage.zuluft_ist_luefterdrehzahl', 'LÜFTEN', 'ZULUFT IST LÜFTERDREHZAHL', '41Hz'),
    entry('anlage.abluft_ist_luefterdrehzahl', 'LÜFTEN', 'ABLUFT IST LÜFTERDREHZAHL', '26Hz'),
    entry('waermepumpe.heissgastemp', 'PROZESSWERTE', 'HEISSGASTEMP.', '76,9°C'),
    entry('waermepumpe.hochdruck', 'PROZESSWERTE', 'HOCHDRUCK', '17,89bar'),
    entry('waermepumpe.niederdruck', 'PROZESSWERTE', 'NIEDERDRUCK', '4,60bar'),
    entry('waermepumpe.verdampfertemp', 'PROZESSWERTE', 'VERDAMPFERTEMP.', '4,6°C'),
    entry('waermepumpe.wm_heizen_tag', 'WÄRMEMENGE', 'WM HEIZEN TAG', '11,919kWh'),
    entry('waermepumpe.wm_ww_tag', 'WÄRMEMENGE', 'WM WW TAG', '9,084kWh'),
    entry('waermepumpe.wm_wrg_tag', 'WÄRMEMENGE', 'WM WRG TAG', '8,996kWh'),
    entry('waermepumpe.wm_heizen_summe', 'WÄRMEMENGE', 'WM HEIZEN SUMME', '54,390MWh'),
    entry('waermepumpe.wm_ww_summe', 'WÄRMEMENGE', 'WM WW SUMME', '32,387MWh'),
    entry('waermepumpe.p_heizung_tag', 'LEISTUNGSAUFNAHME', 'P HEIZUNG TAG', '4,147kWh'),
    entry('waermepumpe.p_ww_tag', 'LEISTUNGSAUFNAHME', 'P WW TAG', '4,383kWh'),
    entry('waermepumpe.p_heizung_summe', 'LEISTUNGSAUFNAHME', 'P HEIZUNG SUMME', '20,726MWh'),
    entry('waermepumpe.p_ww_summe', 'LEISTUNGSAUFNAHME', 'P WW SUMME', '15,395MWh'),
    entry('fachmann.can_status', 'CAN', 'CAN-STATUS', 'OK'),
    [
      'berechnet.heizleistung',
      { key: 'berechnet.heizleistung', page: 'berechnet', group: 'BERECHNET', label: 'HEIZLEISTUNG THERMISCH', value: 5.33, unit: 'kW' },
    ],
  ]),
};

export const settings: SettingsResponse = {
  readAt: 1_798_300_000_000,
  readOnly: false,
  source: 'isg',
  mode: state.mode,
  modes: state.modes,
  groups: [
    { name: 'heizen', items: [{ id: 'val5', label: 'RAUMTEMP. TAG', value: 20, min: 10, max: 30, step: 0.1, unit: '°C' }] },
    { name: 'warmwasser', items: [{ id: 'val17', label: 'WW SOLL TAG', value: 45, min: 10, max: 55, step: 0.5, unit: '°C' }] },
    {
      name: 'lueften',
      items: [
        { id: 'val82', label: 'STUFE-TAG', value: 3, min: 0, max: 3, step: 1, unit: '' },
        { id: 'val999', label: 'STUFE-SONDER', value: null, min: 0, max: 3, step: 1, unit: '' },
      ],
    },
  ],
};

const days = (range: [number, number]) =>
  ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'].map((day, d) => ({
    day,
    ids: [`a${d}`, `b${d}`, `c${d}`],
    ranges: [range],
  }));

export const programs: ProgramsResponse = {
  readAt: 1_798_300_000_000,
  readOnly: false,
  source: 'isg',
  programs: {
    heizen: { label: 'Heizprogramm', days: days([0, 96]) },
    warmwasser: { label: 'Warmwasserprogramm', days: days([16, 88]) },
    lueften: { label: 'Lüfterprogramm', days: days([24, 88]) },
  },
};

export const daily: DailyRow[] = [
  {
    day: '2026-12-25',
    values: {
      'waermepumpe.wm_heizen_tag': { first: 0, last: 20 },
      'waermepumpe.wm_ww_tag': { first: 0, last: 8.5 },
      'waermepumpe.p_heizung_tag': { first: 0, last: 7 },
      'waermepumpe.p_ww_tag': { first: 0, last: 3.9 },
    },
  },
  // Die Anlage hat den Zähler am Abend zurückgesetzt: Es zählt der Stand davor
  { day: '2026-12-26', values: { 'waermepumpe.wm_heizen_tag': { first: 17.5, last: 0.1, total: 22.1 } } },
];

export const history = (keys: string[]): HistoryResponse => ({
  from: 1_798_213_600,
  to: 1_798_300_000,
  step: 180,
  series: Object.fromEntries(
    keys.map((k, i) => [
      k,
      [
        [1_798_220_000, 30 + i, 30, 31],
        [1_798_260_000, 35 + i, 35, 36],
        [1_798_299_000, 40 + i, 40, 41],
      ],
    ]),
  ),
});

type Handler = unknown | ((body: unknown, url: string) => unknown);
export interface Call {
  method: string;
  url: string;
  body: unknown;
}

/**
 * Ersetzt fetch durch feste Antworten. Schlüssel: "GET /api/state" (ohne Abfrageteil); ein Error als Antwort wird zu HTTP 502.
 * Rückgabe: die Liste aller Aufrufe.
 */
export function mockApi(routes: Record<string, Handler>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const body: unknown = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url: input, body });
      const handler = routes[`${method} ${input.split('?')[0]}`];
      const result: unknown = typeof handler === 'function' ? (handler as (b: unknown, u: string) => unknown)(body, input) : handler;
      if (result === undefined) return new Response('nope', { status: 404 });
      if (result instanceof Error) return Response.json({ error: result.message }, { status: 502 });
      return Response.json(result);
    }),
  );
  return calls;
}

export const historyRoute = (_body: unknown, url: string): HistoryResponse => history((new URL(url, 'http://x').searchParams.get('keys') ?? '').split(','));
