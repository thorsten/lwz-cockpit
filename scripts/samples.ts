// Mitschnitt des echten ISG für die Fixtures (docs/DECISIONS.md): holt jede Seite, die der Dienst liest, und legt sie
// unverändert ab. Nur lesend, über die Warteschlange von Isg, also nacheinander. Aufruf: make samples ISG_URL=http://…
// Die Dateien sind roh und können Persönliches enthalten (Seriennummer, Adressen): erst kürzen und prüfen, dann einchecken.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Isg, PAGES, PROGRAMS, SETTINGS_PAGES } from '../server/isg.ts';

export interface Sample {
  file: string;
  page: string;
}

export interface FailedSample extends Sample {
  error: string;
}

export const SAMPLES: Sample[] = [
  ...Object.entries(PAGES).map(([name, page]) => ({ file: `${name}.html`, page })),
  ...Object.entries(SETTINGS_PAGES).map(([name, page]) => ({ file: `settings-${name}.html`, page })),
  ...Object.entries(PROGRAMS).map(([name, { page }]) => ({ file: `program-${name}.html`, page })),
];

/** Holt alle Seiten nach dir. Scheitert eine, laufen die übrigen weiter; sie steht dann in failed. */
export async function collectSamples(isg: Isg, dir: string): Promise<{ saved: string[]; failed: FailedSample[] }> {
  mkdirSync(dir, { recursive: true });
  const saved: string[] = [];
  const failed: FailedSample[] = [];
  for (const sample of SAMPLES) {
    try {
      writeFileSync(join(dir, sample.file), await isg.get(sample.page));
      saved.push(sample.file);
    } catch (err) {
      failed.push({ ...sample, error: (err as Error).message });
    }
  }
  return { saved, failed };
}
