import { describe, expect, it } from 'vitest';
import { KEYS } from '../shared/keys.ts';
import type { FoehnReading, FoehnValue } from './foehn.ts';
import { toErrors, toReading } from './foehn-map.ts';
import { toValues } from './values.ts';

const r = (key: string, value: FoehnValue, unit?: string): FoehnReading => ({
  key,
  register: key.split('.')[0] ?? key,
  value,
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
