// Einstieg für make samples: schneidet die Seiten des ISG unter ISG_URL nach var/samples/ mit (scripts/samples.ts).
// Einstieg für make fixtures (Argument trim): kürzt die Mitschnitte nach server/testing/fixtures/isg/.
import { join } from 'node:path';
import { Isg } from '../server/isg.ts';
import { collectSamples, type FailedSample, trimSamples } from './samples.ts';

const dir = join(import.meta.dirname, '../var/samples');
const report = (failed: FailedSample[]): void => {
  for (const f of failed) console.error(`fehlt: ${f.file} (${f.page}): ${f.error}`);
  if (failed.length > 0) process.exit(1);
};

if (process.argv[2] === 'trim') {
  // make fixtures: kein Zugriff auf das ISG, nur Dateien
  const fixtures = join(import.meta.dirname, '../server/testing/fixtures/isg');
  const { saved, failed } = trimSamples(dir, fixtures);
  console.log(`${saved.length} Seiten gekürzt nach ${fixtures}. Vor dem Einchecken auf Persönliches prüfen (Seriennummer, MAC, Adressen).`);
  report(failed);
} else {
  const url = process.env.ISG_URL;
  if (!url) {
    console.error('ISG_URL fehlt: make samples ISG_URL=http://<Adresse des ISG>');
    process.exit(2);
  }
  // readOnly: save() ist gesperrt, das Skript ruft ohnehin nur get() auf
  const { saved, failed } = await collectSamples(new Isg(url, { readOnly: true }), dir);
  console.log(`${saved.length} Seiten nach ${dir}`);
  report(failed);
}
