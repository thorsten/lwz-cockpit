// Umschalter für das Farbschema der Homepage. Ohne JavaScript bleibt er unsichtbar (hält aber seinen Platz, damit
// nichts springt), die Seite folgt dann dem System.
import { applyTheme, nextTheme, storedTheme, type Theme } from '../web/src/theme-core.ts';

const LABELS: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' };
const button = document.querySelector<HTMLButtonElement>('#theme');

if (button) {
  let theme = storedTheme();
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
    show();
  });
}
