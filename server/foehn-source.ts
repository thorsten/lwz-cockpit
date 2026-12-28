// Föhn als Quelle des Dienstes: Client (foehn.ts) plus Zuordnung (foehn-map.ts). Ohne writer: Über Föhn wird nicht
// geschrieben, app.ts lehnt deshalb jede schreibende Anfrage ab.
import { SOURCE_LABELS } from '../shared/types.ts';
import { type Foehn, FoehnError, type FoehnRegister } from './foehn.ts';
import { toErrors, toProgram, toReading, toSettings } from './foehn-map.ts';
import type { Source } from './source.ts';

// Föhn liest die Statusregister je nach Einstellung alle paar Sekunden bis Minuten. Ist auch der jüngste Wert älter,
// liest Föhn nicht mehr von der Wärmepumpe (Kabel ab, Anlage aus), auch wenn es sich selbst als verbunden meldet.
const STALE_MS = 15 * 60_000;

export function foehnSource(foehn: Foehn, log: (...args: unknown[]) => void): Source {
  // Auslassungen stehen einmal im Protokoll, nicht bei jeder Abfrage
  const warned = new Set<string>();
  const warn = (message: string): void => {
    if (warned.has(message)) return;
    warned.add(message);
    log(message);
  };
  // Die Registerliste ändert sich nur, wenn Föhn mit anderer Firmware neu startet
  let registers: FoehnRegister[] | null = null;

  return {
    id: 'foehn',
    label: SOURCE_LABELS.foehn,
    url: foehn.base,
    // Föhn antwortet aus dem Speicher: Sollwerte und Programme bei jeder Abfrage neu, dann fehlt nichts zehn Minuten lang
    refreshMs: 0,
    async read() {
      const readings = await foehn.readings();
      const newest = Math.max(...readings.filter((r) => r.register.startsWith('s')).map((r) => r.updated));
      if (Number.isFinite(newest) && Date.now() - newest > STALE_MS) {
        throw new FoehnError(
          `Föhn hat seit mehr als ${STALE_MS / 60_000} min keine neuen Werte von der Wärmepumpe gelesen (zuletzt ${new Date(newest).toISOString()}).`,
        );
      }
      const reading = toReading(readings, warn);
      if (!reading.entries.some((e) => e.flag === undefined && e.history !== false)) {
        throw new FoehnError('Föhn liefert keine Werte, die die App zuordnen kann (Firmware 4.39 oder 5.39 eingestellt?).');
      }
      return reading;
    },
    errors: async () => toErrors(await foehn.readings()),
    async settings(page) {
      registers ??= await foehn.registers();
      return toSettings(page, await foehn.readings(), registers);
    },
    program: async (name) => toProgram(name, await foehn.readings()),
  };
}
