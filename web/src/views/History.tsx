import { useState } from 'react';
import { KEYS } from '../../../shared/keys.ts';
import type { DailyRow } from '../../../shared/types.ts';
import { type ChartKeys, HistoryChart } from '../components/Chart.tsx';
import { Loading, Notice, Panel, Section, Segmented } from '../components/ui.tsx';
import { nf, workFactor } from '../format.ts';
import { useLoad } from '../hooks.ts';

const CHARTS: [title: string, unit: string, keys: ChartKeys][] = [
  [
    'Heizkreis',
    '°C',
    [
      [KEYS.flow, 'Vorlauf'],
      [KEYS.return, 'Rücklauf'],
      [KEYS.circuitTarget, 'Sollwert HK1'],
      [KEYS.circuitActual, 'Istwert HK1'],
    ],
  ],
  [
    'Außen und Raum',
    '°C',
    [
      [KEYS.outside, 'Außen'],
      [KEYS.roomActual, 'Raum ist'],
      [KEYS.roomTarget, 'Raum soll'],
    ],
  ],
  [
    'Warmwasser',
    '°C',
    [
      [KEYS.waterActual, 'Ist'],
      [KEYS.waterTarget, 'Soll'],
    ],
  ],
  ['Heizleistung (thermisch, berechnet)', 'kW', [[KEYS.heatOutput, 'Leistung']]],
  [
    'Kältekreis',
    '°C',
    [
      [KEYS.hotGas, 'Heißgas'],
      [KEYS.condenser, 'Verflüssiger'],
      [KEYS.evaporator, 'Verdampfer'],
    ],
  ],
  [
    'Drücke',
    'bar',
    [
      [KEYS.highPressure, 'Hochdruck'],
      [KEYS.lowPressure, 'Niederdruck'],
      [KEYS.circuitPressure, 'Heizkreis'],
    ],
  ],
  [
    'Lüfter',
    'Hz',
    [
      [KEYS.supplyFan, 'Zuluft'],
      [KEYS.exhaustFan, 'Abluft'],
      [KEYS.outgoingFan, 'Fortluft'],
    ],
  ],
];

const RANGES = [
  { value: 21600, label: '6 h' },
  { value: 86400, label: '24 h' },
  { value: 604800, label: '7 Tage' },
  { value: 2592000, label: '30 Tage' },
];

function Daily() {
  const { data, error } = useLoad<DailyRow[]>('/api/daily?days=60');
  if (error) return <Notice>{error}</Notice>;
  if (!data) return <Loading>Lädt …</Loading>;
  if (!data.length) return <Notice>Noch keine Tageswerte.</Notice>;
  const th = 'px-2 py-2 text-right font-medium text-muted first:text-left';
  const td = 'px-2 py-2 text-right tabular-nums first:text-left';
  return (
    <section
      aria-label="Tageswerte"
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Die scrollbare Tabelle muss per Tastatur erreichbar sein (axe: scrollable-region-focusable)
      tabIndex={0}
      className="overflow-x-auto"
    >
      <table className="w-full min-w-[34rem] border-collapse">
        <thead>
          <tr className="border-b border-ink">
            <th className={th}>Tag</th>
            <th className={th}>Wärme Heizen</th>
            <th className={th}>Wärme Warmwasser</th>
            <th className={th}>Strom</th>
            <th className={th}>Rückgewinnung</th>
            <th className={th}>Arbeitszahl</th>
          </tr>
        </thead>
        <tbody>
          {data.toReversed().map((row) => {
            // Abgeschlossener Tag: Stand vor dem Zurücksetzen. Laufender Tag: der letzte Stand.
            const v = (key: string): number => row.values[key]?.total ?? row.values[key]?.last ?? 0;
            const power = v(KEYS.powerHeatingDay) + v(KEYS.powerWaterDay);
            return (
              <tr key={row.day} className="border-b border-line last:border-0">
                <td className={td}>{new Date(`${row.day}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' })}</td>
                <td className={td}>{nf(v(KEYS.heatHeatingDay))} kWh</td>
                <td className={td}>{nf(v(KEYS.heatWaterDay))} kWh</td>
                <td className={td}>{nf(power)} kWh</td>
                <td className={td}>{nf(v(KEYS.heatRecoveryDay))} kWh</td>
                <td className={`${td} font-semibold`}>{nf(workFactor(v(KEYS.heatHeatingDay) + v(KEYS.heatWaterDay), power), 2)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

export function History() {
  const [seconds, setSeconds] = useState(86400);
  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="font-display text-3xl font-semibold">Verlauf</h1>
        <Segmented label="Zeitraum" value={seconds} choices={RANGES} onChange={setSeconds} equal />
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {CHARTS.map(([title, unit, keys]) => (
          <Panel key={title}>
            <h2 className="mb-2 font-display text-lg font-semibold">{title}</h2>
            <HistoryChart title={title} keys={keys} seconds={seconds} unit={unit} />
          </Panel>
        ))}
      </div>
      <Section title="Tageswerte und Arbeitszahl">
        <Panel>
          <Daily />
        </Panel>
      </Section>
    </>
  );
}
