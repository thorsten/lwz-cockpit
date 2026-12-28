import { useState } from 'react';
import type { Program, ProgramName, ProgramsResponse, ProgramWrite, Range } from '../../../shared/types.ts';
import { api, errorText } from '../api.ts';
import { useToast } from '../components/Toast.tsx';
import { Loading, Notice, Panel, PrimaryButton, QuietButton, Segmented, TextButton } from '../components/ui.tsx';
import { clockTime, quarterToTime, readFrom, readOnlyNote } from '../format.ts';
import { useLoad } from '../hooks.ts';

const COLORS: Record<ProgramName, string> = { heizen: 'var(--flow)', warmwasser: 'var(--return)', lueften: 'var(--air)' };
const HINTS: Record<ProgramName, string> = {
  heizen: 'In den Zeitfenstern gilt die Raumtemperatur Tag, außerhalb die Raumtemperatur Nacht.',
  warmwasser: 'In den Zeitfenstern gilt der Warmwasser-Sollwert Tag, außerhalb der Sollwert Nacht.',
  lueften: 'In den Zeitfenstern läuft die Lüftung auf Stufe Tag, außerhalb auf Stufe Nacht.',
};
const NAMES = Object.keys(COLORS) as ProgramName[];
const QUARTERS = Array.from({ length: 97 }, (_, q) => q);
type Week = Range[][];

/** Neues Fenster hinter das letzte setzen, zwei Stunden lang, höchstens bis Mitternacht. */
export function nextRange(ranges: Range[]): Range {
  const start = Math.min(92, ranges.length ? Math.max(...ranges.map((r) => r[1])) + 4 : 24);
  return [start, Math.min(96, start + 8)];
}

function TimeSelect({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="min-h-10 cursor-pointer rounded-lg border border-ink/40 bg-panel px-2 tabular-nums shadow-sm hover:bg-paper"
    >
      {QUARTERS.map((q) => (
        <option key={q} value={q}>
          {quarterToTime(q)}
        </option>
      ))}
    </select>
  );
}

export function Programs() {
  const { data, error, loading, reload, setData } = useLoad<ProgramsResponse>('/api/programs');
  const [name, setName] = useState<ProgramName>('heizen');
  const [edited, setEdited] = useState<Week | null>(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  if (error && !data) return <Notice>{error}</Notice>;
  if (!data) return <Loading>Liest Zeitprogramme …</Loading>;

  const program = data.programs[name];
  const week: Week = edited ?? program.days.map((d) => d.ranges);
  const locked = data.readOnly || saving;
  const update = (day: number, ranges: Range[]): void => setEdited(week.map((r, i) => (i === day ? ranges : r)));

  const pick = (next: ProgramName): void => {
    if (edited && !confirm('Ungespeicherte Änderungen verwerfen?')) return;
    setEdited(null);
    setName(next);
  };

  const save = async (): Promise<void> => {
    if (!confirm(`${program.label} in die Wärmepumpe schreiben?`)) return;
    setSaving(true);
    try {
      const saved = await api<Program>(`/api/programs/${name}`, 'PUT', { days: week.map((ranges) => ({ ranges })) } satisfies ProgramWrite);
      setData({ ...data, programs: { ...data.programs, [name]: saved }, readAt: Date.now() });
      setEdited(null);
      toast('Gespeichert');
    } catch (err) {
      toast(errorText(err), true);
    }
    setSaving(false);
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">Zeitprogramme</h1>
        <Segmented label="Programm" value={name} choices={NAMES.map((n) => ({ value: n, label: data.programs[n].label }))} onChange={pick} />
      </div>

      {program.error ? (
        <div className="mt-6">
          <Notice>{program.error}</Notice>
        </div>
      ) : (
        <Panel className="mt-6 py-1 sm:py-1">
          {program.days.map((day, d) => {
            const ranges = week[d] ?? [];
            return (
              <fieldset key={day.day} className="grid gap-x-4 gap-y-2 border-b border-line py-4 last:border-0 md:grid-cols-[7rem_1fr]">
                <legend className="float-left font-display text-lg font-semibold">{day.day}</legend>
                <div>
                  <div aria-hidden="true" className="relative h-5 overflow-hidden rounded-md border border-ink/40 bg-paper">
                    {ranges.map(([a, b]) => (
                      <span
                        key={`${a}-${b}`}
                        className="absolute inset-y-0"
                        style={{ left: `${(a / 96) * 100}%`, width: `${((b - a) / 96) * 100}%`, background: COLORS[name] }}
                      />
                    ))}
                  </div>
                  <div aria-hidden="true" className="flex justify-between text-xs text-muted">
                    <span>0</span>
                    <span>6</span>
                    <span>12</span>
                    <span>18</span>
                    <span>24</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                    {ranges.map((range, i) => (
                      <span key={i} className="inline-flex items-center gap-1.5">
                        <TimeSelect
                          label={`${day.day} Fenster ${i + 1} Beginn`}
                          value={range[0]}
                          onChange={(q) =>
                            update(
                              d,
                              ranges.map((r, j) => (j === i ? [q, r[1]] : r)),
                            )
                          }
                        />
                        bis
                        <TimeSelect
                          label={`${day.day} Fenster ${i + 1} Ende`}
                          value={range[1]}
                          onChange={(q) =>
                            update(
                              d,
                              ranges.map((r, j) => (j === i ? [r[0], q] : r)),
                            )
                          }
                        />
                        {!locked && (
                          <button
                            type="button"
                            aria-label={`${day.day} Fenster ${i + 1} entfernen`}
                            className="btn size-9 cursor-pointer rounded-full border border-ink/40 bg-panel text-sm text-ink hover:bg-paper"
                            onClick={() =>
                              update(
                                d,
                                ranges.filter((_, j) => j !== i),
                              )
                            }
                          >
                            ✕
                          </button>
                        )}
                      </span>
                    ))}
                    {!locked && ranges.length < day.ids.length && (
                      <TextButton onClick={() => update(d, [...ranges, nextRange(ranges)])}>Zeitfenster hinzufügen</TextButton>
                    )}
                    {!locked && (
                      <TextButton
                        aria-label={`${day.day} auf alle Tage übertragen`}
                        onClick={() => setEdited(week.map(() => ranges.map((r): Range => [r[0], r[1]])))}
                      >
                        Auf alle Tage übertragen
                      </TextButton>
                    )}
                  </div>
                </div>
              </fieldset>
            );
          })}
        </Panel>
      )}

      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <QuietButton disabled={!edited || saving} onClick={() => setEdited(null)}>
          Verwerfen
        </QuietButton>
        <PrimaryButton disabled={!edited || locked} onClick={() => void save()}>
          {saving ? 'Speichert …' : `${program.label} speichern`}
        </PrimaryButton>
      </div>
      <p className="mt-4 max-w-[70ch] text-sm text-muted">
        {HINTS[name]} Pro Tag sind bis zu drei Zeitfenster im 15-Minuten-Raster möglich. {readOnlyNote(data)} {readFrom(data.source)} gelesen um{' '}
        {clockTime(data.readAt)} Uhr.{' '}
        <TextButton disabled={loading} onClick={() => void reload(true).then(() => setEdited(null))}>
          {loading ? 'Liest …' : 'Neu lesen'}
        </TextButton>
      </p>
      {error && <p className="mt-2 text-sm text-bad">{error}</p>}
    </>
  );
}
