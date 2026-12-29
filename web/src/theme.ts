import { useCallback, useState } from 'react';
import { applyTheme, nextTheme, storedTheme, type Theme } from './theme-core.ts';

export type { Theme } from './theme-core.ts';
export const THEME_LABELS: Record<Theme, string> = { system: 'System', light: 'Hell', dark: 'Dunkel' };

/** Farbschema: folgt dem System oder der Wahl des Nutzers (bleibt im Browser gespeichert). */
export function useTheme(): { theme: Theme; next: Theme; cycle: () => void } {
  const [theme, setTheme] = useState<Theme>(storedTheme);
  const next = nextTheme(theme);
  const cycle = useCallback(() => {
    applyTheme(next);
    setTheme(next);
  }, [next]);
  return { theme, next, cycle };
}
