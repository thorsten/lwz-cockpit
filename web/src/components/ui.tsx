import type { ReactNode } from 'react';

/** Abschnitt mit Überschrift; die Linie darunter trennt wie die Schriftfeldlinie einer Zeichnung. */
export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-10">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b-[1.5px] border-ink pb-2">
        <h2 className="font-display text-xl font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-line bg-panel p-4 sm:p-5 ${className}`}>{children}</div>;
}

export function Notice({ children }: { children: ReactNode }) {
  return <p className="py-10 text-center text-muted">{children}</p>;
}

/** Hinweis, solange eine Seite auf ihre Daten wartet. Der Footer bleibt so lange unsichtbar (style.css). */
export function Loading({ children }: { children: ReactNode }) {
  return (
    <p data-loading className="py-10 text-center text-muted">
      {children}
    </p>
  );
}

export interface Choice<T extends string | number> {
  value: T;
  label: string;
}

/**
 * Umschalter für zwei bis vier gleichrangige Möglichkeiten.
 * equal: gleich breite Felder in einer Zeile; die Höhe hängt dann nicht davon ab, wie breit die Schrift läuft.
 */
export function Segmented<T extends string | number>({
  label,
  value,
  choices,
  onChange,
  equal = false,
}: {
  label: string;
  value: T;
  choices: Choice<T>[];
  onChange: (value: T) => void;
  equal?: boolean;
}) {
  return (
    <fieldset
      aria-label={label}
      className={`gap-1 rounded-xl border border-ink/40 bg-panel p-1 ${equal ? 'grid w-full sm:w-auto' : 'flex flex-wrap'}`}
      style={equal ? { gridTemplateColumns: `repeat(${choices.length}, minmax(0, 1fr))` } : undefined}
    >
      {choices.map((c) => (
        <button
          key={c.value}
          type="button"
          aria-pressed={c.value === value}
          onClick={() => onChange(c.value)}
          className={`min-h-9 cursor-pointer rounded-lg px-3.5 font-medium whitespace-nowrap ${c.value === value ? 'btn bg-ink text-paper' : 'text-ink hover:bg-paper'}`}
        >
          {c.label}
        </button>
      ))}
    </fieldset>
  );
}

const BUTTON = 'btn min-h-11 cursor-pointer rounded-lg px-5 font-semibold disabled:cursor-default disabled:opacity-45';

export function PrimaryButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...props} className={`${BUTTON} bg-ink text-paper hover:opacity-90`}>
      {children}
    </button>
  );
}

export function QuietButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...props} className={`${BUTTON} border border-ink/40 bg-panel text-ink hover:bg-paper`}>
      {children}
    </button>
  );
}

export function TextButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className="btn inline-flex min-h-9 cursor-pointer items-center rounded-lg border border-ink/40 bg-panel px-3 text-sm font-medium text-ink hover:bg-paper disabled:cursor-default disabled:opacity-45"
    >
      {children}
    </button>
  );
}
