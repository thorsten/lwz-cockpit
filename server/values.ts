// Macht aus den gelesenen Zeilen der Info-Seiten das, was die App zeigt und speichert: Messwerte, aktive Zustände
// und die berechnete Heizleistung.
import { KEYS } from '../shared/keys.ts';
import type { Entry, Flag } from '../shared/types.ts';
import type { ParsedEntry } from './source.ts';

const COUNTER_GROUPS = new Set(['WÄRMEMENGE', 'LEISTUNGSAUFNAHME', 'LAUFZEITEN']);

export function toValues(entries: ParsedEntry[]): { values: Record<string, Entry>; flags: Flag[] } {
  const values: Record<string, Entry> = {};
  const flags: Flag[] = [];
  for (const { flag, ...e } of entries) {
    if (flag !== undefined) {
      if (flag) flags.push({ key: e.key, label: e.label, group: e.group, page: e.page });
      continue;
    }
    values[e.key] = { ...e, counter: COUNTER_GROUPS.has(e.group) };
  }
  // Abgeleitet: thermische Leistung am Heizkreis aus Volumenstrom und Spreizung
  const flow = values[KEYS.volumeFlow]?.value;
  const vl = values[KEYS.flow]?.value;
  const rl = values[KEYS.return]?.value;
  if (typeof flow === 'number' && typeof vl === 'number' && typeof rl === 'number') {
    const kw = Math.max(0, (flow * (vl - rl) * 4.18) / 60);
    values[KEYS.heatOutput] = {
      key: KEYS.heatOutput,
      page: 'berechnet',
      group: 'BERECHNET',
      label: 'HEIZLEISTUNG THERMISCH',
      value: Math.round(kw * 100) / 100,
      unit: 'kW',
    };
  }
  return { values, flags };
}
