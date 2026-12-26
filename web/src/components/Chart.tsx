import { type PointerEvent, useEffect, useState } from 'react';
import type { HistoryResponse } from '../../../shared/types.ts';
import { api, errorText } from '../api.ts';
import { nf } from '../format.ts';
import { Notice } from './ui.tsx';

export interface Series {
  label: string;
  points: readonly (readonly number[])[];
}

export const SERIES_COLORS = ['var(--flow)', 'var(--return)', 'var(--air)', 'var(--warn)', 'var(--muted)'];
const W = 720;
const H = 240;
const LEFT = 44;
const RIGHT = 8;
const TOP = 10;
const BOTTOM = 26;

/** Punkt einer Reihe, der einem Zeitpunkt am nächsten liegt. */
export function nearest(points: Series['points'], t: number): readonly number[] | undefined {
  let best: readonly number[] | undefined;
  for (const p of points) if (!best || Math.abs((p[0] ?? 0) - t) < Math.abs((best[0] ?? 0) - t)) best = p;
  return best;
}

/** Wertebereich mit etwas Luft, damit die Linie nicht am Rand klebt. */
export function extent(series: Series[]): [number, number] {
  const values = series.flatMap((s) => s.points.map((p) => p[1] ?? 0));
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (hi - lo < 1) {
    hi += 0.5;
    lo -= 0.5;
  }
  const pad = (hi - lo) * 0.08;
  return [lo - pad, hi + pad];
}

/** Legende über dem Diagramm; ohne Zeitpunkt der jeweils letzte Wert. */
function Legend({ series, unit, at }: { series: Series[]; unit: string; at: number | null }) {
  return (
    <>
      {series.map((s, i) => {
        const p = at === null ? s.points.at(-1) : nearest(s.points, at);
        return (
          <span key={s.label} className="flex items-center gap-1.5 overflow-hidden whitespace-nowrap">
            <span aria-hidden="true" className="inline-block h-[3px] w-4" style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }} />
            {s.label}
            <strong className="font-semibold tabular-nums">
              {nf(p?.[1])} {unit}
            </strong>
          </span>
        );
      })}
    </>
  );
}

// Festes Raster statt Umbruch nach Textbreite: Die Höhe bleibt gleich, wenn Werte und Schrift nachgeladen sind
const CAPTION = 'mb-1 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3';

/** Gleiche Maße wie das fertige Diagramm, damit die Seite beim Laden nicht springt. */
function Placeholder({ series, unit, children }: { series: Series[]; unit: string; children: string }) {
  return (
    <figure className="m-0">
      <figcaption className={CAPTION}>
        <Legend series={series} unit={unit} at={null} />
      </figcaption>
      <p className="m-0 grid place-items-center px-6 text-center text-muted" style={{ aspectRatio: `${W} / ${H}` }}>
        {children}
      </p>
    </figure>
  );
}

export function LineChart({ title, series, from, to, unit }: { title: string; series: Series[]; from: number; to: number; unit: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (series.reduce((n, s) => n + s.points.length, 0) < 2) {
    return (
      <Placeholder series={series} unit={unit}>
        Noch keine Daten für diesen Zeitraum. Der Verlauf beginnt mit dem ersten Start der App.
      </Placeholder>
    );
  }

  const [lo, hi] = extent(series);
  const span = to - from;
  const x = (t: number): number => LEFT + ((t - from) / span) * (W - LEFT - RIGHT);
  const y = (v: number): number => TOP + (1 - (v - lo) / (hi - lo)) * (H - TOP - BOTTOM);
  const ticks = [0, 1, 2, 3, 4];
  const tickFormat: Intl.DateTimeFormatOptions = span > 3 * 86400 ? { day: '2-digit', month: '2-digit' } : { hour: '2-digit', minute: '2-digit' };
  // War die App aus, bleibt die Lücke offen, statt sie mit einer Geraden zu überbrücken
  const gap = Math.max(900, (span / 600) * 4);

  const onMove = (e: PointerEvent<SVGSVGElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    const t = from + ((((e.clientX - box.left) / box.width) * W - LEFT) / (W - LEFT - RIGHT)) * span;
    setHover(t >= from && t <= to ? t : null);
  };

  return (
    <figure className="m-0">
      <figcaption className={CAPTION}>
        <Legend series={series} unit={unit} at={hover} />
        {hover !== null && (
          <span className="text-muted tabular-nums">
            {new Date(hover * 1000).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
          </span>
        )}
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Verlauf ${title}`}
        className="block h-auto w-full touch-pan-y"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((i) => {
          const v = lo + ((hi - lo) * i) / 4;
          const t = from + (span * i) / 4;
          return (
            <g key={i} className="fill-muted text-[11px]">
              <line x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} stroke="var(--line)" />
              <text x={LEFT - 6} y={y(v) + 4} textAnchor="end">
                {nf(v, hi - lo < 10 ? 1 : 0)}
              </text>
              <text x={x(t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}>
                {new Date(t * 1000).toLocaleString('de-DE', tickFormat)}
              </text>
            </g>
          );
        })}
        {series.map((s, i) => (
          <path
            key={s.label}
            fill="none"
            stroke={SERIES_COLORS[i % SERIES_COLORS.length]}
            strokeWidth="2"
            strokeLinejoin="round"
            d={s.points
              .map((p, j) => `${j === 0 || (p[0] ?? 0) - (s.points[j - 1]?.[0] ?? 0) > gap ? 'M' : 'L'}${x(p[0] ?? 0).toFixed(1)},${y(p[1] ?? 0).toFixed(1)}`)
              .join('')}
          />
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={TOP} y2={H - BOTTOM} stroke="var(--muted)" strokeDasharray="3 3" />}
      </svg>
    </figure>
  );
}

export type ChartKeys = [key: string, label: string][];

/** Holt den Verlauf der Schlüssel für die letzten `seconds` Sekunden und zeichnet ihn. */
export function HistoryChart({ title, keys, seconds, unit }: { title: string; keys: ChartKeys; seconds: number; unit: string }) {
  const [result, setResult] = useState<{ data: HistoryResponse } | { error: string } | null>(null);
  const query = keys.map(([key]) => key).join(',');

  useEffect(() => {
    let alive = true;
    const to = Math.floor(Date.now() / 1000);
    // oxlint-disable-next-line react/set-state-in-effect -- beim Wechsel des Zeitraums sofort den Platzhalter zeigen
    setResult(null);
    api<HistoryResponse>(`/api/history?keys=${query}&from=${to - seconds}&to=${to}`)
      .then((data) => alive && setResult({ data }))
      .catch((err: unknown) => alive && setResult({ error: errorText(err) }));
    return () => {
      alive = false;
    };
  }, [query, seconds]);

  if (!result) {
    return (
      <Placeholder unit={unit} series={keys.map(([, label]) => ({ label, points: [] }))}>
        Lädt …
      </Placeholder>
    );
  }
  if ('error' in result) return <Notice>{result.error}</Notice>;
  const { data } = result;
  return <LineChart title={title} from={data.from} to={data.to} unit={unit} series={keys.map(([key, label]) => ({ label, points: data.series[key] ?? [] }))} />;
}
