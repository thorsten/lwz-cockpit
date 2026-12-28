// Föhn als Quelle des Dienstes: Client (foehn.ts) plus Zuordnung (foehn-map.ts). Ohne writer: Über Föhn wird nicht
// geschrieben, app.ts lehnt deshalb jede schreibende Anfrage ab.
import { SOURCE_LABELS } from '../shared/types.ts';
import { type Foehn, FoehnError, type FoehnRegister } from './foehn.ts';
import { toErrors, toProgram, toReading, toSettings } from './foehn-map.ts';
import type { Source } from './source.ts';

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
    async read() {
      const reading = toReading(await foehn.readings(), warn);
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
