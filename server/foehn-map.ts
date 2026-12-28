// Macht aus den Werten von Föhn das, was der Dienst sonst vom ISG liest: Messwerte unter den Schlüsseln aus
// shared/keys.ts, Zustände, Betriebsart und Fehlerliste. Beschriftungen, Gruppen und Einheiten sind die des ISG,
// damit Oberfläche und Verlauf nicht merken, woher ein Wert kommt. Die Namen links sind die Register der FHEM-Tabelle
// (Firmware 4.39 und 5.39). Die Zuordnung ist am Quelltext von Föhn geprüft, nicht an einer Anlage: siehe docs/DECISIONS.md.
import { KEYS } from '../shared/keys.ts';
import type { Mode } from '../shared/types.ts';
import type { FoehnReading } from './foehn.ts';
import type { ParsedEntry, Reading } from './source.ts';

interface Mapped {
  key: string;
  group: string;
  label: string;
  /** Einheit, wie das ISG sie zeigt */
  unit: string;
  /** Einheit, in der Föhn liefert, wenn sie umgerechnet wird. Dann muss Föhn genau diese Einheit nennen. */
  from?: string;
  factor?: number;
}

const plain = (key: string, group: string, label: string, unit: string): Mapped => ({ key, group, label, unit });
/** Tageszähler: Föhn in Wh, das ISG in kWh */
const day = (key: string, group: string, label: string): Mapped => ({ key, group, label, unit: 'kWh', from: 'Wh', factor: 0.001 });
/** Summenzähler: Föhn in kWh, das ISG in MWh */
const total = (key: string, group: string, label: string): Mapped => ({ key, group, label, unit: 'MWh', from: 'kWh', factor: 0.001 });

const VALUES: Record<string, Mapped> = {
  'sGlobal.insideTemp': plain(KEYS.roomActual, 'RAUMTEMPERATUR', 'RAUMISTTEMP. HK1', '°C'),
  'sHC1.roomSetTemp': plain(KEYS.roomTarget, 'RAUMTEMPERATUR', 'RAUMSOLLTEMP. HK1', '°C'),
  'sGlobal.outsideTemp': plain(KEYS.outside, 'HEIZEN', 'AUSSENTEMPERATUR', '°C'),
  'sHC1.heatTemp': plain(KEYS.circuitActual, 'HEIZEN', 'ISTWERT HK1', '°C'),
  'sHC1.heatSetTemp': plain(KEYS.circuitTarget, 'HEIZEN', 'SOLLWERT HK1', '°C'),
  'sGlobal.flowTemp': plain(KEYS.flow, 'HEIZEN', 'VORLAUFTEMP.', '°C'),
  'sGlobal.returnTemp': plain(KEYS.return, 'HEIZEN', 'RÜCKLAUFTEMP.', '°C'),
  'sGlobal.p_HCw': plain(KEYS.circuitPressure, 'HEIZEN', 'DRUCK HEIZKREIS', 'bar'),
  'sGlobal.flowRate': plain(KEYS.volumeFlow, 'HEIZEN', 'VOLUMENSTROM', 'l/min'),
  'sGlobal.dhwTemp': plain(KEYS.waterActual, 'WARMWASSER', 'WW-ISTTEMP.', '°C'),
  'sDHW.dhwSetTemp': plain(KEYS.waterTarget, 'WARMWASSER', 'WW-SOLLTEMP.', '°C'),
  'sGlobal.inputVentilatorSpeed': plain(KEYS.supplyFan, 'LÜFTEN', 'ZULUFT IST LÜFTERDREHZAHL', 'Hz'),
  'sFan.pFanstageXAirflowInlet': plain(KEYS.airflowTarget, 'LÜFTEN', 'ZULUFT SOLL VOLUMENSTROM', 'm³/h'),
  'sGlobal.outputVentilatorSpeed': plain(KEYS.exhaustFan, 'LÜFTEN', 'ABLUFT IST LÜFTERDREHZAHL', 'Hz'),
  'sGlobal.hotGasTemp': plain(KEYS.hotGas, 'PROZESSWERTE', 'HEISSGASTEMP.', '°C'),
  'sGlobal.P_Hd': plain(KEYS.highPressure, 'PROZESSWERTE', 'HOCHDRUCK', 'bar'),
  'sGlobal.P_Nd': plain(KEYS.lowPressure, 'PROZESSWERTE', 'NIEDERDRUCK', 'bar'),
  'sGlobal.evaporatorTemp': plain(KEYS.evaporator, 'PROZESSWERTE', 'VERDAMPFERTEMP.', '°C'),
  'sGlobal.condenserTemp': plain(KEYS.condenser, 'PROZESSWERTE', 'VERFLÜSSIGERTEMP.', '°C'),
  'sGlobal.mainVentilatorSpeed': plain(KEYS.outgoingFan, 'PROZESSWERTE', 'FORTLUFT IST LÜFTERDREHZAHL', 'Hz'),
  // Gruppen wie beim ISG: values.ts erkennt Zähler an der Gruppe
  sHeatHCDay: day(KEYS.heatHeatingDay, 'WÄRMEMENGE', 'WM HEIZEN TAG'),
  sHeatHCTotal: total(KEYS.heatHeatingTotal, 'WÄRMEMENGE', 'WM HEIZEN SUMME'),
  sHeatDHWDay: day(KEYS.heatWaterDay, 'WÄRMEMENGE', 'WM WW TAG'),
  sHeatDHWTotal: total(KEYS.heatWaterTotal, 'WÄRMEMENGE', 'WM WW SUMME'),
  sHeatRecoveredDay: day(KEYS.heatRecoveryDay, 'WÄRMEMENGE', 'WM WRG TAG'),
  sElectrHCDay: day(KEYS.powerHeatingDay, 'LEISTUNGSAUFNAHME', 'P HEIZUNG TAG'),
  sElectrHCTotal: total(KEYS.powerHeatingTotal, 'LEISTUNGSAUFNAHME', 'P HEIZUNG SUMME'),
  sElectrDHWDay: day(KEYS.powerWaterDay, 'LEISTUNGSAUFNAHME', 'P WW TAG'),
  sElectrDHWTotal: total(KEYS.powerWaterTotal, 'LEISTUNGSAUFNAHME', 'P WW SUMME'),
};

// Zustände: Das ISG listet nur aktive, deshalb entsteht nur bei true ein Eintrag
const FLAGS: Record<string, { key: string; label: string }> = {
  'sGlobal.compressor': { key: KEYS.compressor, label: 'VERDICHTER' },
  'sGlobal.heatingCircuitPump': { key: KEYS.circuitPump, label: 'HEIZKREISPUMPE' },
  'sGlobal.dhwPump': { key: 'status.warmwasserpumpe', label: 'WARMWASSERPUMPE' },
  'sGlobal.boosterStage1': { key: 'status.nhz_stufe_1', label: 'NHZ STUFE 1' },
  'sGlobal.boosterStage2': { key: 'status.nhz_stufe_2', label: 'NHZ STUFE 2' },
  'sGlobal.boosterStage3': { key: 'status.nhz_stufe_3', label: 'NHZ STUFE 3' },
  'sGlobal.diverterValve': { key: 'status.umschaltventil', label: 'UMSCHALTVENTIL' },
  'sGlobal.evuRelease': { key: 'status.evu_freigabe', label: 'EVU-FREIGABE' },
};

// Werte der Tabelle "opmode" von Föhn, Beschriftung und Reihenfolge wie auf der Startseite des ISG
const MODES: (Mode & { name: string })[] = [
  { value: 11, label: 'AUTOMATIK', name: 'automatic' },
  { value: 1, label: 'BEREITSCHAFT', name: 'standby' },
  { value: 3, label: 'TAGBETRIEB', name: 'DAYmode' },
  { value: 4, label: 'ABSENKBETRIEB', name: 'setback' },
  { value: 5, label: 'WARMWASSER', name: 'DHWmode' },
  { value: 14, label: 'HANDBETRIEB', name: 'manual' },
  { value: 0, label: 'NOTBETRIEB', name: 'emergency' },
];

// Statusregister, deren Zahlen keine Messwerte sind
const NOT_MEASURED = new Set(['sTimedate', 'sFirmware', 'sFirmware-Id', 'sLast10errors', 'sDisplay']);
const FAULTS = 'sLast10errors';

const pageOf = (key: string): string => key.slice(0, key.indexOf('.'));
const round = (n: number): number => Math.round(n * 1000) / 1000;

function mapped(r: FoehnReading & { value: number }, map: Mapped, warn: (message: string) => void): ParsedEntry | null {
  const expected = map.from ?? map.unit;
  // Mit Umrechnung muss die Einheit stimmen; ohne darf sie fehlen (Föhn kennt z. B. für Drehzahlen keine)
  if (map.from ? r.unit !== expected : r.unit !== undefined && r.unit !== expected) {
    warn(`Föhn liefert ${r.key} ${r.unit === undefined ? 'ohne Einheit' : `in ${r.unit}`} statt ${expected}: Wert ausgelassen.`);
    return null;
  }
  return { key: map.key, page: pageOf(map.key), group: map.group, label: map.label, value: round(r.value * (map.factor ?? 1)), unit: map.unit };
}

/** Ein Lesedurchlauf aus den Werten von Föhn. warn bekommt jede Auslassung, die der Betreiber kennen sollte. */
export function toReading(readings: FoehnReading[], warn: (message: string) => void): Reading {
  const entries: ParsedEntry[] = [];
  for (const r of readings) {
    const flag = FLAGS[r.key];
    if (flag) {
      if (r.value === true) entries.push({ key: flag.key, page: 'status', group: 'BETRIEBSSTATUS', label: flag.label, value: null, unit: '', flag: true });
      continue;
    }
    const { value } = r;
    if (typeof value !== 'number') continue;
    const map = VALUES[r.key];
    if (map) {
      const entry = mapped({ ...r, value }, map, warn);
      if (entry) entries.push(entry);
      continue;
    }
    // Der Rest der Statusregister: sichtbar unter „Werte“, aber nicht im Verlauf
    if (!r.register.startsWith('s') || NOT_MEASURED.has(r.register)) continue;
    entries.push({
      key: `foehn.${r.key}`,
      page: 'foehn',
      group: r.register,
      label: r.key.slice(r.register.length + 1) || r.register,
      value,
      unit: r.unit ?? '',
      history: false,
    });
  }
  const name = readings.find((r) => r.key === 'pOpMode')?.value;
  const mode = MODES.find((m) => m.name === name);
  return {
    entries,
    mode: mode ? { value: mode.value, label: mode.label } : null,
    modes: MODES.map(({ value, label }) => ({ value, label })),
    // Beides kennt nur das ISG
    energyManagement: null,
    system: null,
  };
}

/** Fehlerliste: je Eintrag [Code, Datum, Zeit], so viele, wie Föhn zählt. */
export function toErrors(readings: FoehnReading[]): string[][] {
  const byKey = new Map(readings.map((r) => [r.key, r.value]));
  const cell = (field: string): string => String(byKey.get(`${FAULTS}.${field}`) ?? '');
  const count = byKey.get(`${FAULTS}.number_of_faults`);
  const rows: string[][] = [];
  if (typeof count !== 'number') return rows;
  for (let i = 0; i < count && byKey.has(`${FAULTS}.fault${i}CODE`); i++) {
    rows.push([cell(`fault${i}CODE`), cell(`fault${i}DATE`), cell(`fault${i}TIME`)]);
  }
  return rows;
}
