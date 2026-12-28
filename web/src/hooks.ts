import { useCallback, useEffect, useRef, useState } from 'react';
import type { StateResponse } from '../../shared/types.ts';
import { api, errorText } from './api.ts';

const RETRY_MS = 20_000;

/**
 * Wann der Stand wieder geholt wird: kurz nachdem der Dienst die Quelle das nächste Mal gelesen haben sollte.
 * Öfter zu fragen bringt nichts Neues. Ohne frische Daten (Dienst oder Quelle weg) alle 20 s.
 */
export function nextRefreshMs(state: StateResponse | null): number {
  if (!state?.ok || state.age === null) return RETRY_MS;
  return Math.max(5, state.pollSeconds - state.age + 3) * 1000;
}

/** Aktueller Stand der Wärmepumpe; im Takt des Dienstes und beim Zurückkehren in den Tab neu geholt. */
export function useLiveState(): { state: StateResponse | null; offline: string | null; refresh: () => Promise<void> } {
  const [state, setState] = useState<StateResponse | null>(null);
  const [offline, setOffline] = useState<string | null>(null);

  /** Holt den Stand und nennt die Wartezeit bis zum nächsten Mal. */
  const load = useCallback(async (): Promise<number> => {
    try {
      const fresh = await api<StateResponse>('/api/state');
      setState(fresh);
      setOffline(null);
      return nextRefreshMs(fresh);
    } catch (err) {
      setOffline(`App-Dienst nicht erreichbar: ${errorText(err)}`);
      return RETRY_MS;
    }
  }, []);
  const refresh = useCallback(async (): Promise<void> => void (await load()), [load]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const loop = async (): Promise<void> => {
      const wait = await load();
      if (!stopped) timer = setTimeout(() => void loop(), wait);
    };
    // oxlint-disable-next-line react/set-state-in-effect -- Daten vom Dienst holen ist genau die Synchronisation mit einem äußeren System
    void loop();
    const onVisible = (): void => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load, refresh]);

  return { state, offline, refresh };
}

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  /** fresh: am Zwischenspeicher des Dienstes vorbei direkt von der Quelle lesen */
  reload: (fresh?: boolean) => Promise<void>;
  setData: (data: T) => void;
}

/** Lädt eine Ressource einmal beim Einhängen; reload() holt sie neu. */
export function useLoad<T>(path: string): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const alive = useRef(true);

  const reload = useCallback(
    async (fresh = false) => {
      setLoading(true);
      try {
        const result = await api<T>(fresh ? `${path}?fresh` : path);
        if (!alive.current) return;
        setData(result);
        setError(null);
      } catch (err) {
        if (alive.current) setError(errorText(err));
      } finally {
        if (alive.current) setLoading(false);
      }
    },
    [path],
  );

  useEffect(() => {
    alive.current = true;
    // oxlint-disable-next-line react/set-state-in-effect -- Daten vom Dienst holen ist genau die Synchronisation mit einem äußeren System
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  return { data, error, loading, reload, setData };
}
