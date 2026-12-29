// Umschalter für das Farbschema der Homepage. Ohne JavaScript bleibt er unsichtbar (hält aber seinen Platz, damit
// nichts springt), die Seite folgt dann dem System.
import { applyTheme, nextTheme, storedTheme, type Theme } from '../web/src/theme-core.ts';

const LABELS: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' };
// Wann die dunkle Source eines <picture> gilt: wie das System, immer oder nie
const DARK_MEDIA: Record<Theme, string> = { system: '(prefers-color-scheme: dark)', light: 'not all', dark: 'all' };
const pictures = (theme: Theme): void => {
  for (const source of document.querySelectorAll<HTMLSourceElement>('source[data-dark]')) source.media = DARK_MEDIA[theme];
};
const button = document.querySelector<HTMLButtonElement>('#theme');

let theme = storedTheme();
pictures(theme);

if (button) {
  const show = (): void => {
    button.textContent = LABELS[theme];
    button.setAttribute('aria-label', `Colour scheme: ${LABELS[theme]}`);
    button.title = `Switch to ${LABELS[nextTheme(theme)]}`;
  };
  show();
  button.classList.remove('invisible');
  button.addEventListener('click', () => {
    theme = nextTheme(theme);
    applyTheme(theme);
    pictures(theme);
    show();
  });
}
