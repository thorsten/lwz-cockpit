// Schnittstelle zwischen dem Dienst (app.ts) und der Anlage. Dahinter liegt entweder das ISG (isg.ts) oder Föhn
// (foehn-source.ts). app.ts kennt nur diese Datei: Zwischenspeicher, Abfragetakt, Verlauf und die Prüfung der
// Anfragen sind für beide Quellen gleich.
import type {
  EnergyManagement,
  Entry,
  Mode,
  Program,
  ProgramDay,
  ProgramName,
  ProgramWrite,
  Setting,
  SettingsPage,
  SourceId,
  SystemStatus,
} from '../shared/types.ts';

/** Die Quelle ist nicht erreichbar oder antwortet nicht wie erwartet (für den Aufrufer: HTTP 502). */
export class SourceError extends Error {}

/** Die Quelle nimmt die Anfrage so nicht an, z. B. ein unmögliches Zeitprogramm (für den Aufrufer: HTTP 400). */
export class RefusedError extends Error {}

/** Gelesene Zeile: Messwert oder Zustand (flag). */
export interface ParsedEntry extends Entry {
  flag?: boolean;
}

/** Ein Lesedurchlauf: alle Messwerte und Zustände, dazu Betriebsart und Meldungen der Anlage. */
export interface Reading {
  entries: ParsedEntry[];
  mode: Mode | null;
  modes: Mode[];
  energyManagement: EnergyManagement | null;
  system: SystemStatus | null;
}

export type ModeState = Pick<Reading, 'mode' | 'modes'>;

/** Ein Sollwert, der geschrieben werden soll. value liegt schon im Raster und innerhalb der Grenzen von setting. */
export interface SettingWrite {
  setting: Setting;
  value: number;
}

export interface Writer {
  /** Betriebsarten lesen, wenn sie noch nicht bekannt sind */
  modes(): Promise<ModeState>;
  /** Betriebsart schreiben. Neu gelesen wird danach mit modes(). */
  mode(mode: Mode): Promise<void>;
  settings(writes: SettingWrite[]): Promise<void>;
  /** Zeitprogramm schreiben. Passt wanted nicht zu current: RefusedError. */
  program(current: ProgramDay[], wanted: ProgramWrite['days']): Promise<void>;
}

export interface Source {
  readonly id: SourceId;
  /** Name für Meldungen und Protokoll */
  readonly label: string;
  /** Adresse, nur für die Startmeldung */
  readonly url: string;
  read(): Promise<Reading>;
  /** Fehlerliste der Anlage, je Eintrag eine Zeile */
  errors(): Promise<string[][]>;
  /** urgent: Anfrage aus der Oberfläche, vor der Hintergrundabfrage */
  settings(page: SettingsPage, urgent: boolean): Promise<Setting[]>;
  program(name: ProgramName, urgent: boolean): Promise<Program>;
  /** Wie alt Sollwerte und Programme im Speicher des Dienstes werden dürfen, in ms. Fehlt: zehn Minuten. */
  readonly refreshMs?: number;
  /** Fehlt bei Quellen, über die nicht geschrieben wird */
  readonly writer?: Writer;
}

export const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
export const SETTINGS_PAGE_NAMES: SettingsPage[] = ['heizen', 'warmwasser', 'lueften'];
export const PROGRAM_NAMES: ProgramName[] = ['heizen', 'warmwasser', 'lueften'];
