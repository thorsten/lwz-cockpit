import { useCallback, useState } from 'react';

export type Theme = 'system' | 'light' | 'dark';
const KEY = 'lwz-theme';
const ORDER: Theme[] = ['system', 'light', 'dark'];
export const THEME_LABELS: Record<Theme, string> = { system: 'System', light: 'Hell', dark: 'Dunkel' };

function stored(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

function apply(theme: Theme): void {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  try {
    if (theme === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    // privater Modus: Die Wahl gilt dann nur bis zum Neuladen
  }
}

/** Farbschema: folgt dem System oder der Wahl des Nutzers (bleibt im Browser gespeichert). */
export function useTheme(): { theme: Theme; next: Theme; cycle: () => void } {
  const [theme, setTheme] = useState<Theme>(stored);
  const next = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length] ?? 'system';
  const cycle = useCallback(() => {
    apply(next);
    setTheme(next);
  }, [next]);
  return { theme, next, cycle };
}
