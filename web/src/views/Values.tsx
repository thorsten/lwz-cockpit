import type { Entry, StateResponse } from '../../../shared/types.ts';
import { Loading, Panel } from '../components/ui.tsx';
import { nf, sentence } from '../format.ts';

const PAGE_TITLES: Record<string, string> = { anlage: 'Anlage', waermepumpe: 'Wärmepumpe', fachmann: 'Fachmann', berechnet: 'Berechnet', foehn: 'Föhn' };

/** Wert so, wie ihn das ISG schreibt, nur mit Leerzeichen vor der Einheit: "17,89bar" -> "17,89 bar" */
export function shown(e: Entry): string {
  if (e.raw) return e.raw.replace(/^(-?[\d,]+)(?=\D)/, '$1 ');
  return e.value === null ? (e.text ?? '') : `${nf(e.value, 2)} ${e.unit}`;
}

function Table({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <Panel>
      <table className="w-full border-collapse">
        <caption className="mb-1 text-left font-display text-lg font-semibold">{title}</caption>
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label} className="border-b border-line last:border-0">
              <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                {label}
              </th>
              <td className="py-1.5 text-right font-medium tabular-nums whitespace-nowrap">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

export function Values({ state }: { state: StateResponse | null }) {
  if (!state?.ts) return <Loading>Warte auf Werte …</Loading>;
  const groups = new Map<string, [string, string][]>();
  for (const e of Object.values(state.values)) {
    // Was Föhn liefert und die App nicht zuordnet, behält Register- und Feldnamen: Danach sucht man in dessen Doku
    const own = e.page === 'foehn';
    const title = `${PAGE_TITLES[e.page] ?? e.page}: ${own ? e.group : sentence(e.group)}`;
    groups.set(title, [...(groups.get(title) ?? []), [own ? e.label : sentence(e.label), shown(e)]]);
  }
  return (
    <>
      <h1 className="font-display text-3xl font-semibold">Alle Werte</h1>
      <div className="mt-6 grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        {state.flags.length > 0 && <Table title="Aktive Zustände" rows={state.flags.map((f) => [sentence(f.label), 'aktiv'])} />}
        {[...groups].map(([title, rows]) => (
          <Table key={title} title={title} rows={rows} />
        ))}
        {state.errors.length > 0 && <Table title="Fehlerliste" rows={state.errors.map((row) => [row[0] ?? '', row.slice(1).join(' ')])} />}
      </div>
    </>
  );
}
