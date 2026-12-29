// Mitschnitt des echten ISG für die Fixtures (docs/DECISIONS.md): holt jede Seite, die der Dienst liest, und legt sie
// unverändert ab. Nur lesend, über die Warteschlange von Isg, also nacheinander. Aufruf: make samples ISG_URL=http://…
// Die Dateien sind roh und können Persönliches enthalten (Seriennummer, Adressen): erst kürzen und prüfen, dann einchecken.
// Das Kürzen macht trimSamples() (make fixtures): Aus var/samples/ werden die Fixtures in server/testing/fixtures/isg/.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

/**
 * Kürzt eine mitgeschnittene Seite auf das, was die Parser lesen: das Formular mit den Werten und die Versionsnummer.
 * Kopf, Menü und Fuß der Servicewelt (Skripte, Hotline, Copyright) fallen weg. Am Formular selbst ändert sich nichts.
 */
export function trimSample(html: string): string {
  const form = html.match(/<form id="werte"[\s\S]*?<\/form>/);
  if (!form) throw new Error('kein <form id="werte"> auf der Seite (Anmeldeseite? andere Version?)');
  const version = html.match(/<p[^>]*id="versionsNummer"[^>]*>[^<]*<\/p>/);
  return `<html><body>\n${form[0]}\n${version ? `${version[0]}\n` : ''}</body></html>\n`;
}

/** Kürzt alle Mitschnitte aus from nach to. Fehlt eine Seite oder ist sie unlesbar, laufen die übrigen weiter. */
export function trimSamples(from: string, to: string): { saved: string[]; failed: FailedSample[] } {
  mkdirSync(to, { recursive: true });
  const saved: string[] = [];
  const failed: FailedSample[] = [];
  for (const sample of SAMPLES) {
    try {
      writeFileSync(join(to, sample.file), trimSample(readFileSync(join(from, sample.file), 'utf8')));
      saved.push(sample.file);
    } catch (err) {
      failed.push({ ...sample, error: (err as Error).message });
    }
  }
  return { saved, failed };
}
