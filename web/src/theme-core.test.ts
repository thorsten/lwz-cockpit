import { afterEach, expect, it } from 'vitest';
import { applyTheme, nextTheme, storedTheme } from './theme-core.ts';

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

it('cycles system, light, dark', () => {
  expect([nextTheme('system'), nextTheme('light'), nextTheme('dark')]).toEqual(['light', 'dark', 'system']);
});

it('stores a chosen theme and forgets system', () => {
  applyTheme('dark');
  expect([storedTheme(), document.documentElement.dataset.theme]).toEqual(['dark', 'dark']);
  applyTheme('system');
  expect([storedTheme(), document.documentElement.dataset.theme, localStorage.getItem('lwz-theme')]).toEqual(['system', undefined, null]);
});

it('ignores unknown stored values', () => {
  localStorage.setItem('lwz-theme', 'sepia');
  expect(storedTheme()).toBe('system');
});
