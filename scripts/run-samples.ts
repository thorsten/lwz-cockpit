// Einstieg für make samples: schneidet die Seiten des ISG unter ISG_URL nach var/samples/ mit (scripts/samples.ts).
import { join } from 'node:path';
import { Isg } from '../server/isg.ts';
import { collectSamples } from './samples.ts';

const url = process.env.ISG_URL;
if (!url) {
  console.error('ISG_URL fehlt: make samples ISG_URL=http://<Adresse des ISG>');
  process.exit(2);
}

const dir = join(import.meta.dirname, '../var/samples');
// readOnly: save() ist gesperrt, das Skript ruft ohnehin nur get() auf
const { saved, failed } = await collectSamples(new Isg(url, { readOnly: true }), dir);
console.log(`${saved.length} Seiten nach ${dir}`);
for (const f of failed) console.error(`fehlt: ${f.file} (${f.page}): ${f.error}`);
if (failed.length > 0) process.exit(1);
