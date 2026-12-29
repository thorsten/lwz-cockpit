import { describe, expect, it } from 'vitest';
import { KEYS } from '../shared/keys.ts';
import type { FoehnReading, FoehnRegister, FoehnValue } from './foehn.ts';
import { toErrors, toProgram, toReading, toSettings } from './foehn-map.ts';
import { toValues } from './values.ts';

const r = (key: string, value: FoehnValue, unit?: string): FoehnReading => ({
  key,
  register: key.split('.')[0] ?? key,
  value,
  updated: 0,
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

  it('shows sensors that read -60 °C as missing, not as a reading', () => {
    // Werte aus einer echten Antwort von Föhn 0.3.3 an einer LWZ ohne Raumfühler, Solar und zweiten Heizkreis
    const { entries } = toReading(
      [
        r('sGlobal.insideTemp', -60, '°C'),
        r('sGlobal.collectorTemp', -60, '°C'),
        r('sGlobal.flowTempHC2', -60, '°C'),
        r('sGlobal.outsideTemp', 7.6, '°C'),
        r('sHC1.integralHeat', -60),
      ],
      quiet,
    );
    expect(entries.map((e) => [e.key, e.value, e.text])).toEqual([
      [KEYS.roomActual, null, '–'],
      ['foehn.sGlobal.collectorTemp', null, '–'],
      ['foehn.sGlobal.flowTempHC2', null, '–'],
      [KEYS.outside, 7.6, undefined],
      ['foehn.sHC1.integralHeat', -60, undefined],
    ]);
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

// SELBST GEBAUT: eine Woche Schaltpaare; montags die übergebenen Fenster, sonst 06:00 bis 22:00
const week = (prefix: string, monday: [string, string][]): FoehnReading[] =>
  ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'So'].flatMap((code, d) =>
    [0, 1, 2].flatMap((slot) => {
      const [start, end] = (d === 0 ? monday[slot] : undefined) ?? (slot === 0 && d > 0 ? ['06:00', '22:00'] : ['n.a.', 'n.a.']);
      return [r(`${prefix}_${code}_${slot}.start`, start), r(`${prefix}_${code}_${slot}.end`, end)];
    }),
  );

describe('toProgram', () => {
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
  ])('shows no days and says why for %s', (_what, monday, message) => {
    expect(toProgram('heizen', week('programHC1', [monday]))).toEqual({ label: 'Heizprogramm', days: [], error: message });
  });

  it('says so when Föhn has not read the programs yet', () => {
    expect(toProgram('heizen', [])).toEqual({
      label: 'Heizprogramm',
      days: [],
      error: 'Heizprogramm: programHC1_Mo_0 fehlt in den Werten von Föhn (noch nicht gelesen?).',
    });
    const partial = week('programHC1', []).filter((x) => x.key !== 'programHC1_We_1.end');
    expect(toProgram('heizen', partial).error).toBe('Heizprogramm: programHC1_We_1 fehlt in den Werten von Föhn (noch nicht gelesen?).');
  });
});
