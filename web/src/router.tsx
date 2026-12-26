import { type MouseEvent, type ReactNode, useEffect, useState } from 'react';

const EVENT = 'lwz:navigate';

export function navigate(path: string): void {
  if (path !== location.pathname) history.pushState(null, '', path);
  dispatchEvent(new Event(EVENT));
}

/** Aktueller Pfad; ändert sich bei Klicks auf <Link> und bei Vor/Zurück im Browser. */
export function usePath(): string {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const update = (): void => setPath(location.pathname);
    addEventListener('popstate', update);
    addEventListener(EVENT, update);
    return () => {
      removeEventListener('popstate', update);
      removeEventListener(EVENT, update);
    };
  }, []);
  return path;
}

export function Link({ to, current, className, children }: { to: string; current: boolean; className?: string; children: ReactNode }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>): void => {
    // Strg/Cmd-Klick soll weiter einen neuen Tab öffnen
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate(to);
  };
  return (
    <a href={to} onClick={onClick} aria-current={current ? 'page' : undefined} className={className}>
      {children}
    </a>
  );
}
