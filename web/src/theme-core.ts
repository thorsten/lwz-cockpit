// Farbschema ohne React: benutzt von der App (theme.ts) und von der Homepage (site/theme.ts)
export type Theme = 'system' | 'light' | 'dark';
const KEY = 'lwz-theme';
const ORDER: Theme[] = ['system', 'light', 'dark'];

/** Gespeicherte Wahl; ohne Wahl oder ohne Zugriff auf den Speicher: System */
export function storedTheme(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

/** Setzt data-theme am Dokument und merkt sich die Wahl im Browser. */
export function applyTheme(theme: Theme): void {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  try {
    if (theme === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    // privater Modus: Die Wahl gilt dann nur bis zum Neuladen
  }
}

/** Reihenfolge des Umschalters: System, Hell, Dunkel */
export const nextTheme = (theme: Theme): Theme => ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length] ?? 'system';
