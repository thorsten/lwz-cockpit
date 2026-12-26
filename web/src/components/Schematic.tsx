import type { ReactNode } from 'react';
import { KEYS } from '../../../shared/keys.ts';
import type { StateResponse } from '../../../shared/types.ts';
import { nf, sentence } from '../format.ts';

/** Leitung zwischen zwei Stationen: Name, Temperatur und Striche, die wandern, solange etwas fließt. */
function Pipe({ label, value, color, active, reverse = false }: { label: string; value: string; color: string; active: boolean; reverse?: boolean }) {
  return (
    <div className="flex items-center gap-2 md:flex-col md:items-stretch md:gap-1.5 md:self-center">
      <span className="w-20 shrink-0 text-sm text-muted md:w-auto md:text-center">{label}</span>
      <div className="pipe flex-1 md:w-full md:flex-none" data-active={active} data-reverse={reverse} style={{ '--pipe': color } as React.CSSProperties} />
      <span className="w-20 shrink-0 text-right font-display font-semibold tabular-nums md:w-auto md:text-center">{value}</span>
    </div>
  );
}

function Station({ title, children, inverted = false }: { title: string; children: ReactNode; inverted?: boolean }) {
  return (
    <div className={`flex flex-col justify-center rounded-2xl border-[1.5px] border-ink p-4 ${inverted ? 'bg-ink text-paper' : 'bg-panel'}`}>
      <h2 className="text-base font-medium">{title}</h2>
      {children}
    </div>
  );
}

function Reading({ value, unit, digits = 1 }: { value: number | null | undefined; unit: string; digits?: number }) {
  return (
    <p className="font-display text-4xl font-semibold tabular-nums leading-tight">
      {nf(value, digits)}
      <span className="ml-1 text-lg font-semibold">{unit}</span>
    </p>
  );
}

const sub = 'text-sm text-muted';

/** Die Anlage als Schema: Luft links, Wärmepumpe in der Mitte, Heizung und Warmwasser rechts. */
export function Schematic({ state }: { state: StateResponse }) {
  const v = (key: string): number | null => state.values[key]?.value ?? null;
  const on = (key: string): boolean => state.flags.some((f) => f.key === key);
  const active = state.flags.filter((f) => f.page === 'status').map((f) => sentence(f.label));
  const pumping = on(KEYS.circuitPump);
  const airflow = v(KEYS.airflowTarget);
  const tank = v(KEYS.waterActual);
  const tankTarget = v(KEYS.waterTarget);
  const fill = tank === null ? 0 : Math.max(4, Math.min(100, ((tank - 20) / ((tankTarget ?? 45) - 20)) * 100));

  return (
    <div className="grid gap-3 md:items-stretch md:grid-cols-[minmax(0,1fr)_minmax(6.5rem,0.5fr)_minmax(0,1.35fr)_minmax(7rem,0.55fr)_minmax(0,1fr)] md:gap-4">
      <div className="grid gap-3 md:grid-rows-2">
        <Station title="Außenluft">
          <Reading value={v(KEYS.outside)} unit="°C" />
        </Station>
        <Station title="Lüftung">
          <Reading value={airflow} unit="m³/h" digits={0} />
          <p className={sub}>
            Zuluft {nf(v(KEYS.supplyFan), 0)} Hz, Abluft {nf(v(KEYS.exhaustFan), 0)} Hz
          </p>
        </Station>
      </div>

      <Pipe label="Luft" value={`${nf(v(KEYS.evaporator))} °C`} color="var(--air)" active={(airflow ?? 0) > 0} />

      <Station title="Wärmepumpe" inverted>
        <p className="font-display text-3xl font-semibold leading-tight">{state.mode ? sentence(state.mode.label) : '–'}</p>
        <p className="mt-1 min-h-6 text-paper/80">{active.length ? active.join(', ') : 'Keine aktiven Zustände'}</p>
        <dl className="mt-4 grid grid-cols-3 gap-x-3 border-t border-paper/30 pt-3 [&_dd]:font-display [&_dd]:text-xl [&_dd]:font-semibold [&_dd]:tabular-nums [&_dt]:text-sm [&_dt]:text-paper/80">
          <div>
            <dt>Heizleistung</dt>
            <dd>{nf(v(KEYS.heatOutput), 2)} kW</dd>
          </div>
          <div>
            <dt>Heißgas</dt>
            <dd>{nf(v(KEYS.hotGas))} °C</dd>
          </div>
          <div>
            <dt>Drücke</dt>
            <dd>
              {nf(v(KEYS.highPressure))} / {nf(v(KEYS.lowPressure))} bar
            </dd>
          </div>
        </dl>
      </Station>

      <div className="grid content-center gap-3 md:gap-8">
        <Pipe label="Vorlauf" value={`${nf(v(KEYS.flow))} °C`} color="var(--flow)" active={pumping} />
        <Pipe label="Rücklauf" value={`${nf(v(KEYS.return))} °C`} color="var(--return)" active={pumping} reverse />
      </div>

      <div className="grid gap-3 md:grid-rows-2">
        <Station title="Raum">
          <Reading value={v(KEYS.roomActual)} unit="°C" />
          <p className={sub}>
            Soll {nf(v(KEYS.roomTarget))} °C, Heizkreis {nf(v(KEYS.circuitPressure))} bar
          </p>
        </Station>
        <Station title="Warmwasser">
          <div className="flex items-end justify-between gap-3">
            <div>
              <Reading value={tank} unit="°C" />
              <p className={sub}>Soll {nf(tankTarget)} °C</p>
            </div>
            {/* Speicher: je näher am Sollwert, desto voller; die Füllung bleibt innerhalb der runden Kuppe */}
            <div aria-hidden="true" className="flex h-16 w-9 items-end overflow-hidden rounded-t-full border-[1.5px] border-ink">
              <div className="w-full bg-flow/70" style={{ height: `${fill}%` }} />
            </div>
          </div>
        </Station>
      </div>
    </div>
  );
}
