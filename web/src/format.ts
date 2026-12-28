import type { Setting, SourceId } from '../../shared/types.ts';
import { SOURCE_FROM } from '../../shared/types.ts';

/** Zahl in deutscher Schreibweise, "–" wenn kein Wert da ist. */
export function nf(n: number | null | undefined, digits = 1): string {
  return typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '–';
}

const ABBREVIATIONS = /\b(evu|ww|hk1|hk2|emi|wrg|ne|exv|nd|hd|wm|iws|eve|prz|p|i|d)\b/gi;

/** Das ISG schreibt alles groß: "RAUMTEMP. TAG" -> "Raumtemp. tag", Abkürzungen bleiben groß. */
export function sentence(s: string): string {
  const lower = s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  return lower.replace(ABBREVIATIONS, (m) => m.toUpperCase()).replace('EVU-sperre', 'EVU-Sperre');
}

const SETTING_NAMES: Record<string, string> = {
  val5: 'Raumtemperatur Tag',
  val7: 'Raumtemperatur Nacht',
  val58: 'Raumtemperatur Bereitschaft',
  val17: 'Warmwasser Tag',
  val161: 'Warmwasser Nacht',
  val102: 'Warmwasser Bereitschaft',
  val82: 'Stufe Tag',
  val83: 'Stufe Nacht',
  val84: 'Stufe Bereitschaft',
  val85: 'Stufe Party',
};

export const settingName = (s: Pick<Setting, 'id' | 'label'>): string => SETTING_NAMES[s.id] ?? sentence(s.label);
export const settingDigits = (s: Pick<Setting, 'step'>): number => (s.step < 1 ? 1 : 0);

/** Viertelstunde seit Mitternacht als Uhrzeit: 26 -> "06:30" */
export const quarterToTime = (q: number): string => `${String(Math.floor(q / 4)).padStart(2, '0')}:${String((q % 4) * 15).padStart(2, '0')}`;

/** Uhrzeit eines Zeitpunkts in ms: "14:54" */
export const clockTime = (ms: number): string => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Satzanfang für "… gelesen um 14:54 Uhr": "Vom ISG", "Von Föhn" */
export function readFrom(source: SourceId): string {
  const from = SOURCE_FROM[source];
  return from.charAt(0).toUpperCase() + from.slice(1);
}

/** Warum sich nichts ändern lässt; leer, wenn geschrieben werden darf. */
export function readOnlyNote({ source, readOnly }: { source: SourceId; readOnly: boolean }): string {
  if (source === 'foehn') return 'Mit Föhn läuft die App nur lesend.';
  return readOnly ? 'Die App läuft im Nur-Lese-Modus.' : '';
}

/** Alter der Daten in Worten. */
export function ageText(age: number | null): string {
  if (age === null) return 'warte auf Daten …';
  if (age < 90) return 'aktuell';
  return age < 3600 ? `Stand vor ${Math.round(age / 60)} min` : `Stand vor ${Math.round(age / 3600)} h`;
}

/** Arbeitszahl = Wärme / Strom; unter 0,2 kWh Strom nicht aussagekräftig. */
export function workFactor(heat: number, power: number): number | null {
  return power > 0.2 ? heat / power : null;
}
