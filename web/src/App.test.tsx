import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { App, problems } from './App.tsx';
import { daily, historyRoute, mockApi, programs, settings, state } from './test/fixtures.ts';

const routes = {
  'GET /api/state': state,
  'GET /api/history': historyRoute,
  'GET /api/daily': daily,
  'GET /api/settings': settings,
  'GET /api/programs': programs,
};

it('shows every page behind the navigation and marks the current one', async () => {
  mockApi(routes);
  render(<App />);
  expect(await screen.findByRole('heading', { level: 1, name: 'Übersicht' })).toBeInTheDocument();
  expect(screen.getByText('aktuell')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /LWZ Cockpit/ })).toHaveTextContent('ISG · aktuell');
  expect(screen.queryByRole('alert')).toBeNull();
  const nav = screen.getByRole('navigation', { name: 'Bereiche' });
  const pages: [link: string, heading: string][] = [
    ['Verlauf', 'Verlauf'],
    ['Steuern', 'Steuern'],
    ['Programme', 'Zeitprogramme'],
    ['Werte', 'Alle Werte'],
  ];
  for (const [link, heading] of pages) {
    await userEvent.click(screen.getByRole('link', { name: link }));
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    expect(nav.querySelector('[aria-current=page]')).toHaveTextContent(link);
  }
  expect(location.pathname).toBe('/werte');
  await userEvent.click(screen.getByRole('link', { name: /LWZ Cockpit/ }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Übersicht' })).toBeInTheDocument();
});

it('refreshes the state after a change on the control page', async () => {
  history.replaceState(null, '', '/steuern');
  const calls = mockApi({ ...routes, 'PUT /api/mode': { mode: { value: 5, label: 'WARMWASSER' } } });
  globalThis.confirm = () => true;
  render(<App />);
  await userEvent.click(await screen.findByRole('button', { name: 'Warmwasser' }));
  await waitFor(() => expect(calls.filter((c) => c.url === '/api/state')).toHaveLength(2));
});

it('names author, licence and repository in the footer', () => {
  mockApi(routes);
  render(<App />);
  const footer = screen.getByRole('contentinfo');
  expect(footer).toHaveTextContent('© 2026 Thorsten Rinne | MIT-Lizenz | GitHub-Repository');
  expect(within(footer).getByRole('link', { name: 'MIT-Lizenz' })).toHaveAttribute('href', 'https://github.com/thorsten/lwz-cockpit/blob/main/LICENSE');
  expect(within(footer).getByRole('link', { name: 'GitHub-Repository' })).toHaveAttribute('href', 'https://github.com/thorsten/lwz-cockpit');
});

it('switches the colour scheme', async () => {
  mockApi(routes);
  render(<App />);
  const toggle = screen.getByRole('button', { name: 'Farbschema: System' });
  await userEvent.click(toggle);
  expect(toggle).toHaveAccessibleName('Farbschema: Hell');
  expect(document.documentElement.dataset.theme).toBe('light');
});

it('explains unknown pages and warns about problems', async () => {
  history.replaceState(null, '', '/nirgends');
  mockApi({ 'GET /api/state': { ...state, ts: 0, age: null, ok: false, error: 'ISG nicht erreichbar: fetch failed (EHOSTUNREACH)' } });
  render(<App />);
  expect(screen.getByText(/Diese Seite gibt es nicht/)).toBeInTheDocument();
  expect(await screen.findByRole('alert')).toHaveTextContent('ISG nicht erreichbar: fetch failed (EHOSTUNREACH)');
  expect(screen.getByText('warte auf Daten …')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /LWZ Cockpit/ })).toHaveTextContent('ISG · warte auf Daten …');
  await userEvent.click(screen.getByRole('link', { name: 'Zur Übersicht' }));
  expect(screen.getByText(/Warte auf die ersten Werte/)).toBeInTheDocument();
});

it('lists what is wrong', () => {
  expect(problems(null, null)).toEqual([]);
  expect(problems(state, null)).toEqual([]);
  expect(problems(null, 'App-Dienst nicht erreichbar: x')).toEqual(['App-Dienst nicht erreichbar: x']);
  expect(problems({ ...state, ok: false, error: null, system: { text: 'Störung', ok: false }, errors: [['1']] }, null)).toEqual([
    'Störung',
    'Die Fehlerliste der Wärmepumpe hat einen Eintrag, siehe „Werte“.',
  ]);
  expect(problems({ ...state, system: null, errors: [['1'], ['2']] }, null)).toEqual(['Die Fehlerliste der Wärmepumpe hat 2 Einträge, siehe „Werte“.']);
});

it('names the source in the header', async () => {
  mockApi({ ...routes, 'GET /api/state': { ...state, source: 'foehn' } });
  render(<App />);
  expect(await screen.findByText('Föhn ·')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /LWZ Cockpit/ })).toHaveTextContent('Föhn · aktuell');
});
