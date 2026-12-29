import { SOURCE_LABELS, type StateResponse } from '../../shared/types.ts';
import { ToastProvider } from './components/Toast.tsx';
import { Notice } from './components/ui.tsx';
import { ageText } from './format.ts';
import { useLiveState } from './hooks.ts';
import { Link, usePath } from './router.tsx';
import { THEME_LABELS, useTheme } from './theme.ts';
import { Control } from './views/Control.tsx';
import { History } from './views/History.tsx';
import { Overview } from './views/Overview.tsx';
import { Programs } from './views/Programs.tsx';
import { Values } from './views/Values.tsx';

const REPOSITORY = 'https://github.com/thorsten/lwz-cockpit';

const PAGES = [
  { path: '/', label: 'Übersicht' },
  { path: '/verlauf', label: 'Verlauf' },
  { path: '/steuern', label: 'Steuern' },
  { path: '/programme', label: 'Programme' },
  { path: '/werte', label: 'Werte' },
];

/** Was oben als Warnung steht: Dienst weg, Quelle weg, Störung der Anlage, Einträge in der Fehlerliste. */
export function problems(state: StateResponse | null, offline: string | null): string[] {
  const list: string[] = [];
  if (offline) list.push(offline);
  if (state && !state.ok && state.error) list.push(state.error);
  if (state?.system && !state.system.ok) list.push(state.system.text);
  if (state?.errors.length)
    list.push(`Die Fehlerliste der Wärmepumpe hat ${state.errors.length === 1 ? 'einen Eintrag' : `${state.errors.length} Einträge`}, siehe „Werte“.`);
  return list;
}

function Page({ path, state, refresh }: { path: string; state: StateResponse | null; refresh: () => void }) {
  switch (path) {
    case '/':
      return <Overview state={state} />;
    case '/verlauf':
      return <History />;
    case '/steuern':
      return <Control onChanged={refresh} />;
    case '/programme':
      return <Programs />;
    case '/werte':
      return <Values state={state} />;
    default:
      return (
        <Notice>
          Diese Seite gibt es nicht.{' '}
          <Link to="/" current={false} className="underline">
            Zur Übersicht
          </Link>
        </Notice>
      );
  }
}

export function App() {
  const path = usePath();
  const { state, offline, refresh } = useLiveState();
  const { theme, next, cycle } = useTheme();
  const warnings = problems(state, offline);

  return (
    <ToastProvider>
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 pt-5 pb-4 sm:px-6">
        <Link to="/" current={false} className="leading-tight no-underline">
          <span className="block font-display text-2xl font-semibold">LWZ Cockpit</span>
          <span className="block text-sm text-muted">
            {state && <span>{SOURCE_LABELS[state.source]} · </span>}
            <span>{ageText(state?.ts ? state.age : null)}</span>
          </span>
        </Link>
        <div className="flex items-center gap-3">
          <nav
            aria-label="Bereiche"
            className="fixed inset-x-0 bottom-0 z-10 flex justify-around border-t-[1.5px] border-ink bg-panel pb-[env(safe-area-inset-bottom)] gap-1 px-1 pt-1 md:static md:border-0 md:bg-transparent md:p-0"
          >
            {PAGES.map((p) => (
              <Link
                key={p.path}
                to={p.path}
                current={p.path === path}
                className="flex min-h-12 flex-1 items-center justify-center rounded-lg px-2 font-medium text-ink no-underline hover:bg-paper md:hover:bg-panel aria-[current=page]:bg-ink aria-[current=page]:text-paper md:min-h-10 md:flex-none md:px-3.5"
              >
                {p.label}
              </Link>
            ))}
          </nav>
          <button
            type="button"
            onClick={cycle}
            aria-label={`Farbschema: ${THEME_LABELS[theme]}`}
            title={`Farbschema wechseln zu ${THEME_LABELS[next]}`}
            className="btn min-h-10 cursor-pointer rounded-lg border border-ink/40 bg-panel px-3 font-medium whitespace-nowrap hover:bg-paper"
          >
            {THEME_LABELS[theme]}
          </button>
        </div>
      </header>
      {warnings.length > 0 && (
        <div role="alert" className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="rounded-xl border-[1.5px] border-bad bg-panel px-4 py-3 font-medium text-bad">
            {warnings.map((w) => (
              <p key={w} className="m-0">
                {w}
              </p>
            ))}
          </div>
        </div>
      )}
      <main className="mx-auto max-w-6xl px-4 pt-4 pb-8 sm:px-6">
        <Page path={path} state={state} refresh={() => void refresh()} />
      </main>
      {/* Unten Platz für die feste Navigation auf dem Telefon. Solange die Seite lädt, ist der Footer unsichtbar (style.css). */}
      <footer className="mx-auto max-w-6xl px-4 pb-28 text-sm text-muted sm:px-6 md:pb-12">
        <p className="m-0 border-t border-line pt-4">
          © 2026 Thorsten Rinne | <a href={`${REPOSITORY}/blob/main/LICENSE`}>MIT-Lizenz</a> | <a href={REPOSITORY}>GitHub-Repository</a>
        </p>
      </footer>
    </ToastProvider>
  );
}
