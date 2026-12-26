// API-Vertrag zwischen Dienst (server/) und Oberfläche (web/). Beide Seiten importieren diese Typen.

/** Ein Messwert von einer ISG-Seite. */
export interface Entry {
  key: string;
  page: string;
  group: string;
  label: string;
  value: number | null;
  unit: string;
  /** Wert so, wie ihn das ISG anzeigt, z. B. "17,89bar" */
  raw?: string;
  /** Text bei nicht numerischen Werten */
  text?: string;
  /** Zähler (Wärmemenge, Leistungsaufnahme, Laufzeit) */
  counter?: boolean;
}

/** Aktiver Zustand, z. B. "VERDICHTER". Das ISG listet nur aktive Zustände. */
export interface Flag {
  key: string;
  page: string;
  group: string;
  label: string;
}

export interface Mode {
  value: number;
  label: string;
}

export interface EnergyManagement {
  text: string;
  lastContact: string | null;
  active: boolean;
}

export interface SystemStatus {
  text: string;
  ok: boolean;
}

export interface State {
  /** Unix-Zeit des letzten erfolgreichen Lesens, 0 = noch nie */
  ts: number;
  ok: boolean;
  error: string | null;
  values: Record<string, Entry>;
  flags: Flag[];
  mode: Mode | null;
  modes: Mode[];
  energyManagement: EnergyManagement | null;
  system: SystemStatus | null;
  errors: string[][];
}

export interface StateResponse extends State {
  age: number | null;
  readOnly: boolean;
  pollSeconds: number;
}

/** [Zeit, Mittel, Minimum, Maximum] */
export type Point = [t: number, v: number, lo: number, hi: number];

export interface HistoryResponse {
  from: number;
  to: number;
  step: number;
  series: Record<string, Point[]>;
}

export interface DailyRow {
  day: string;
  values: Record<string, { first: number; last: number }>;
}

export type SettingsPage = 'heizen' | 'warmwasser' | 'lueften';

export interface Setting {
  id: string;
  label: string;
  value: number | null;
  min: number;
  max: number;
  step: number;
  unit: string;
}

export interface SettingsGroup {
  name: SettingsPage;
  items: Setting[];
}

export interface SettingsResponse {
  groups: SettingsGroup[];
  readAt: number;
  mode: Mode | null;
  modes: Mode[];
  readOnly: boolean;
}

export interface SettingChange {
  id: string;
  value: number;
}

/** POST /api/settings: eine Liste von Sollwerten */
export interface SettingsWrite {
  changes: SettingChange[];
}
export interface SettingsWriteResponse {
  groups: SettingsGroup[];
}

/** PUT /api/mode: Betriebsart, value ist einer der Werte aus State.modes */
export interface ModeWrite {
  value: number;
}
export interface ModeWriteResponse {
  mode: Mode | null;
}
export type ProgramName = 'heizen' | 'warmwasser' | 'lueften';

/** Zeitfenster in Viertelstunden seit Mitternacht (0–96) */
export type Range = [start: number, end: number];

export interface ProgramDay {
  day: string;
  /** Feldnamen der Schaltpaare auf dem ISG; ihre Anzahl ist die Höchstzahl an Fenstern */
  ids: string[];
  ranges: Range[];
}

export interface Program {
  label: string;
  days: ProgramDay[];
}

export interface ProgramsResponse {
  programs: Record<ProgramName, Program>;
  readAt: number;
  readOnly: boolean;
}

export interface ProgramWrite {
  days: { ranges: Range[] }[];
}

export interface ApiError {
  error: string;
}
