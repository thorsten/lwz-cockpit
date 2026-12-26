import { KEYS } from '../../../shared/keys.ts';
import type { StateResponse } from '../../../shared/types.ts';
import { HistoryChart } from '../components/Chart.tsx';
import { Schematic } from '../components/Schematic.tsx';
import { Loading, Panel, Section } from '../components/ui.tsx';
import { nf, workFactor } from '../format.ts';

const DAY_CHART: [string, string][] = [
  [KEYS.flow, 'Vorlauf'],
  [KEYS.return, 'Rücklauf'],
  [KEYS.outside, 'Außen'],
];

function Figure({ label, value, unit, note }: { label: string; value: string; unit: string; note: string }) {
  return (
    <div className="border-l-[1.5px] border-ink pl-4">
      <dt className="text-muted">{label}</dt>
      <dd className="m-0">
        <span className="font-display text-3xl font-semibold tabular-nums">{value}</span> <span className="font-medium">{unit}</span>
        <span className="block text-sm text-muted">{note}</span>
      </dd>
    </div>
  );
}

export function Overview({ state }: { state: StateResponse | null }) {
  if (!state?.ts) return <Loading>Warte auf die ersten Werte vom ISG …</Loading>;
  const v = (key: string): number => state.values[key]?.value ?? 0;
  const today = workFactor(v(KEYS.heatHeatingDay) + v(KEYS.heatWaterDay), v(KEYS.powerHeatingDay) + v(KEYS.powerWaterDay));
  const total = workFactor(v(KEYS.heatHeatingTotal) + v(KEYS.heatWaterTotal), v(KEYS.powerHeatingTotal) + v(KEYS.powerWaterTotal));
  const em = state.energyManagement;

  return (
    <>
      <h1 className="sr-only">Übersicht</h1>
      <Schematic state={state} />
      <p className="mt-3 text-sm text-muted">
        {state.system ? `${state.system.text}. ` : ''}
        {em ? `Sunny Home Manager: letzter Kontakt ${em.lastContact ?? 'unbekannt'}.` : ''}
      </p>

      <Section title="Heute">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-4">
          <Figure label="Wärme Heizen" value={nf(v(KEYS.heatHeatingDay))} unit="kWh" note={`aus ${nf(v(KEYS.powerHeatingDay))} kWh Strom`} />
          <Figure label="Wärme Warmwasser" value={nf(v(KEYS.heatWaterDay))} unit="kWh" note={`aus ${nf(v(KEYS.powerWaterDay))} kWh Strom`} />
          <Figure label="Wärmerückgewinnung" value={nf(v(KEYS.heatRecoveryDay))} unit="kWh" note="aus der Abluft" />
          <Figure label="Arbeitszahl" value={nf(today, 2)} unit="" note={total ? `seit Inbetriebnahme ${nf(total, 2)}` : 'noch zu wenig Strom verbraucht'} />
        </dl>
      </Section>

      <Section title="Letzte 24 Stunden">
        <Panel>
          <HistoryChart title="Vorlauf, Rücklauf und Außentemperatur" keys={DAY_CHART} seconds={86400} unit="°C" />
        </Panel>
      </Section>
    </>
  );
}
