import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ToastProvider } from '../components/Toast.tsx';
import { KEYS } from '../../../shared/keys.ts';
import { daily, historyRoute, mockApi, programs, settings, state } from '../test/fixtures.ts';
import { Control } from './Control.tsx';
import { History } from './History.tsx';
import { Overview } from './Overview.tsx';
import { nextRange, Programs } from './Programs.tsx';
import { shown, Values } from './Values.tsx';

const confirmWith = (answer: boolean) => {
  const spy = vi.fn<(message?: string) => boolean>(() => answer);
  vi.stubGlobal('confirm', spy);
  return spy;
};
const table = (name: string) => screen.getByRole('table', { name });
const withToast = (ui: React.ReactNode) => render(<ToastProvider>{ui}</ToastProvider>);

it('overview: waits for the first values, then shows plant, today and the last day', async () => {
  mockApi({ 'GET /api/history': historyRoute });
  const { rerender } = render(<Overview state={null} />);
  expect(screen.getByText(/Warte auf die ersten Werte/)).toBeInTheDocument();
  rerender(<Overview state={state} />);
  expect(screen.getByRole('heading', { level: 1, name: 'Übersicht' })).toBeInTheDocument();
  expect(screen.getByText(/Ihr System arbeitet korrekt\. Keine Fehler\. Sunny Home Manager: letzter Kontakt 26\.12\.2026 14:54\./)).toBeInTheDocument();
  const today = screen.getByRole('heading', { name: 'Heute' }).closest('section') as HTMLElement;
  expect(within(today).getByText('Wärme Heizen').nextElementSibling).toHaveTextContent('11,9 kWhaus 4,1 kWh Strom');
  expect(within(today).getByText('Arbeitszahl').nextElementSibling).toHaveTextContent('2,46 seit Inbetriebnahme 2,40');
  await screen.findByRole('img', { name: /Vorlauf, Rücklauf und Außentemperatur/ });

  rerender(<Overview state={{ ...state, system: null, energyManagement: { text: '', lastContact: null, active: false }, values: {} }} />);
  expect(screen.getByText('Sunny Home Manager: letzter Kontakt unbekannt.')).toBeInTheDocument();
  expect(screen.getByText('noch zu wenig Strom verbraucht')).toBeInTheDocument();
  rerender(<Overview state={{ ...state, energyManagement: null }} />);
  expect(screen.queryByText(/Sunny Home Manager/)).toBeNull();
});

it('history: seven charts, a range switch and daily values with the work factor', async () => {
  const calls = mockApi({ 'GET /api/history': historyRoute, 'GET /api/daily': daily });
  render(<History />);
  expect(await screen.findAllByRole('img')).toHaveLength(7);
  const rows = within(await screen.findByRole('table')).getAllByRole('row');
  expect(rows[1]).toHaveTextContent(/Sa\., 26\.12\..*0,1 kWh.*–$/);
  expect(rows[2]).toHaveTextContent(/Fr\., 25\.12\.20,0 kWh8,5 kWh10,9 kWh0,0 kWh2,61/);
  const before = calls.length;
  await userEvent.click(screen.getByRole('button', { name: '7 Tage' }));
  await waitFor(() => expect(calls.length).toBe(before + 7));
  const url = new URL(calls.at(-1)?.url ?? '', 'http://x');
  expect(Number(url.searchParams.get('to')) - Number(url.searchParams.get('from'))).toBe(604800);
});

it('history: empty and failing daily values', async () => {
  mockApi({ 'GET /api/history': historyRoute, 'GET /api/daily': [] });
  const first = render(<History />);
  expect(await screen.findByText('Noch keine Tageswerte.')).toBeInTheDocument();
  first.unmount();
  mockApi({ 'GET /api/history': historyRoute, 'GET /api/daily': new Error('Datenbank gesperrt') });
  render(<History />);
  expect(await screen.findByText('Datenbank gesperrt')).toBeInTheDocument();
});

it('control: changes values, saves them in one request and shows what the heat pump took', async () => {
  const onChanged = vi.fn<() => void>();
  const confirm = confirmWith(true);
  const saved = structuredClone(settings.groups);
  if (saved[1]?.items[0]) saved[1].items[0].value = 46;
  const calls = mockApi({ 'GET /api/settings': settings, 'POST /api/settings': { groups: saved } });
  withToast(<Control onChanged={onChanged} />);
  expect(screen.getByText(/Liest Einstellungen/)).toBeInTheDocument();
  const save = await screen.findByRole('button', { name: 'Änderungen speichern' });
  expect(save).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Stufe Tag erhöhen' })).toBeDisabled();
  expect(screen.getByLabelText('Stufe-sonder')).toHaveTextContent('–');

  await userEvent.click(screen.getByRole('button', { name: 'Warmwasser Tag erhöhen' }));
  await userEvent.click(screen.getByRole('button', { name: 'Warmwasser Tag erhöhen' }));
  await userEvent.click(screen.getByRole('button', { name: 'Raumtemperatur Tag verringern' }));
  await userEvent.click(screen.getByRole('button', { name: 'Raumtemperatur Tag erhöhen' }));
  await userEvent.click(screen.getByRole('button', { name: 'Stufe-sonder erhöhen' }));
  expect(screen.getByLabelText('Warmwasser Tag')).toHaveTextContent('46,0 °C');
  expect(screen.getByLabelText('Raumtemperatur Tag')).toHaveTextContent('20,0 °C');
  await userEvent.click(save);
  expect(confirm).toHaveBeenCalledWith('Diese Werte in die Wärmepumpe schreiben?\n\nWarmwasser Tag: 46,0 °C\nStufe-sonder: 1');
  await screen.findByText('Gespeichert');
  expect(calls.at(-1)).toMatchObject({
    method: 'POST',
    body: {
      changes: [
        { id: 'val17', value: 46 },
        { id: 'val999', value: 1 },
      ],
    },
  });
  expect(onChanged).toHaveBeenCalledOnce();
  expect(save).toBeDisabled();
});

it('control: discards, asks before writing and reports refusals', async () => {
  const confirm = confirmWith(false);
  const calls = mockApi({ 'GET /api/settings': settings, 'POST /api/settings': new Error('RAUMTEMP. TAG: erlaubt sind 10 bis 30 °C.') });
  withToast(<Control onChanged={() => undefined} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Raumtemperatur Tag erhöhen' }));
  await userEvent.click(screen.getByRole('button', { name: 'Verwerfen' }));
  expect(screen.getByLabelText('Raumtemperatur Tag')).toHaveTextContent('20,0 °C');

  await userEvent.click(screen.getByRole('button', { name: 'Raumtemperatur Tag erhöhen' }));
  await userEvent.click(screen.getByRole('button', { name: 'Änderungen speichern' }));
  await userEvent.click(screen.getByRole('button', { name: 'Warmwasser' }));
  expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);

  confirm.mockReturnValue(true);
  await userEvent.click(screen.getByRole('button', { name: 'Änderungen speichern' }));
  await screen.findByText('RAUMTEMP. TAG: erlaubt sind 10 bis 30 °C.');
  expect(screen.getByLabelText('Raumtemperatur Tag')).toHaveTextContent('20,1 °C');
  await userEvent.click(screen.getByRole('button', { name: 'Bereitschaft' }));
  await waitFor(() => expect(calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.url}`)).toEqual(['POST /api/settings', 'PUT /api/mode']));
});

it('control: switches the mode and re-reads from the ISG', async () => {
  const onChanged = vi.fn<() => void>();
  confirmWith(true);
  const calls = mockApi({ 'GET /api/settings': settings, 'PUT /api/mode': { mode: { value: 5, label: 'WARMWASSER' } } });
  withToast(<Control onChanged={onChanged} />);
  const auto = await screen.findByRole('button', { name: 'Automatik' });
  expect(auto).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(auto);
  expect(calls).toHaveLength(1);
  await userEvent.click(screen.getByRole('button', { name: 'Warmwasser' }));
  await screen.findByText('Betriebsart: Warmwasser');
  expect(calls[1]).toEqual({ method: 'PUT', url: '/api/mode', body: { value: 5 } });
  expect(screen.getByRole('button', { name: 'Warmwasser' })).toHaveAttribute('aria-pressed', 'true');
  expect(onChanged).toHaveBeenCalledOnce();

  await userEvent.click(screen.getByRole('button', { name: 'Raumtemperatur Tag erhöhen' }));
  await userEvent.click(screen.getByRole('button', { name: 'Neu lesen' }));
  await waitFor(() => expect(calls.at(-1)?.url).toBe('/api/settings?fresh'));
  await waitFor(() => expect(screen.getByLabelText('Raumtemperatur Tag')).toHaveTextContent('20,0 °C'));
});

it('control: read-only mode, load errors and errors on re-reading', async () => {
  mockApi({ 'GET /api/settings': { ...settings, readOnly: true, mode: null } });
  const first = withToast(<Control onChanged={() => undefined} />);
  await screen.findByText(/Nur-Lese-Modus/);
  expect(screen.getByRole('button', { name: 'Raumtemperatur Tag erhöhen' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Automatik' })).toBeDisabled();
  mockApi({ 'GET /api/settings': new Error('ISG antwortet nicht') });
  await userEvent.click(screen.getByRole('button', { name: 'Neu lesen' }));
  await screen.findByText('ISG antwortet nicht');
  expect(screen.getByRole('heading', { name: 'Steuern' })).toBeInTheDocument();
  first.unmount();
  withToast(<Control onChanged={() => undefined} />);
  await screen.findByText('ISG antwortet nicht');
  expect(screen.queryByRole('heading', { name: 'Steuern' })).toBeNull();
});

it('programs: edits windows, copies a day and saves the week', async () => {
  confirmWith(true);
  const calls = mockApi({
    'GET /api/programs': programs,
    'PUT /api/programs/heizen': (body: unknown) => ({
      label: 'Heizprogramm',
      days: programs.programs.heizen.days.map((d, i) => ({ ...d, ranges: (body as { days: { ranges: [number, number][] }[] }).days[i]?.ranges ?? [] })),
    }),
  });
  withToast(<Programs />);
  const save = await screen.findByRole('button', { name: 'Heizprogramm speichern' });
  expect(save).toBeDisabled();

  await userEvent.selectOptions(screen.getByLabelText('Montag Fenster 1 Beginn'), '06:00');
  await userEvent.selectOptions(screen.getByLabelText('Montag Fenster 1 Ende'), '09:00');
  await userEvent.click(within(screen.getByRole('group', { name: 'Montag' })).getByRole('button', { name: 'Zeitfenster hinzufügen' }));
  expect(screen.getByLabelText('Montag Fenster 2 Beginn')).toHaveValue('40');
  await userEvent.click(screen.getByRole('button', { name: 'Dienstag Fenster 1 entfernen' }));
  await userEvent.click(screen.getByRole('button', { name: 'Montag auf alle Tage übertragen' }));
  expect(screen.getByLabelText('Sonntag Fenster 2 Ende')).toHaveValue('48');
  await userEvent.click(screen.getByRole('button', { name: 'Sonntag Fenster 2 entfernen' }));

  await userEvent.click(save);
  await screen.findByText('Gespeichert');
  const body = calls.at(-1)?.body as { days: { ranges: number[][] }[] };
  expect(body.days.map((d) => d.ranges)).toEqual([
    ...Array.from({ length: 6 }, () => [
      [24, 36],
      [40, 48],
    ]),
    [[24, 36]],
  ]);
  expect(save).toBeDisabled();
  expect(screen.getByLabelText('Montag Fenster 1 Beginn')).toHaveValue('24');
});

it('programs: switches the program, asks before dropping edits, discards and re-reads', async () => {
  const confirm = confirmWith(false);
  const calls = mockApi({ 'GET /api/programs': programs, 'PUT /api/programs/warmwasser': new Error('Montag: ungültiges Zeitfenster.') });
  withToast(<Programs />);
  await userEvent.click(await screen.findByRole('button', { name: 'Warmwasserprogramm' }));
  expect(screen.getByLabelText('Montag Fenster 1 Beginn')).toHaveValue('16');
  expect(screen.getByText(/Warmwasser-Sollwert Tag/)).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Montag Fenster 1 entfernen' }));
  await userEvent.click(screen.getByRole('button', { name: 'Lüfterprogramm' }));
  expect(confirm).toHaveBeenCalledWith('Ungespeicherte Änderungen verwerfen?');
  expect(screen.getByRole('button', { name: 'Warmwasserprogramm' })).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(screen.getByRole('button', { name: 'Warmwasserprogramm speichern' }));
  expect(calls).toHaveLength(1);

  confirm.mockReturnValue(true);
  await userEvent.click(screen.getByRole('button', { name: 'Warmwasserprogramm speichern' }));
  await screen.findByText('Montag: ungültiges Zeitfenster.');
  await userEvent.click(screen.getByRole('button', { name: 'Verwerfen' }));
  expect(screen.getByLabelText('Montag Fenster 1 Beginn')).toHaveValue('16');

  await userEvent.click(screen.getByRole('button', { name: 'Montag Fenster 1 entfernen' }));
  await userEvent.click(screen.getByRole('button', { name: 'Neu lesen' }));
  await waitFor(() => expect(calls.at(-1)?.url).toBe('/api/programs?fresh'));
  await waitFor(() => expect(screen.getByLabelText('Montag Fenster 1 Beginn')).toHaveValue('16'));
  await userEvent.click(screen.getByRole('button', { name: 'Montag Fenster 1 entfernen' }));
  await userEvent.click(screen.getByRole('button', { name: 'Lüfterprogramm' }));
  expect(screen.getByLabelText('Montag Fenster 1 Beginn')).toHaveValue('24');
});

it('programs: read-only mode and load errors', async () => {
  mockApi({ 'GET /api/programs': { ...programs, readOnly: true } });
  const first = withToast(<Programs />);
  await screen.findByRole('heading', { name: 'Zeitprogramme' });
  expect(screen.queryByRole('button', { name: /hinzufügen|entfernen|übertragen/ })).toBeNull();
  mockApi({ 'GET /api/programs': new Error('ISG antwortet nicht') });
  await userEvent.click(screen.getByRole('button', { name: 'Neu lesen' }));
  await screen.findByText('ISG antwortet nicht');
  first.unmount();
  withToast(<Programs />);
  await screen.findByText('ISG antwortet nicht');
  expect(nextRange([])).toEqual([24, 32]);
  expect(nextRange([[80, 94]])).toEqual([92, 96]);
});

it('values: groups all readings, active states and the error list', () => {
  const { rerender } = render(<Values state={null} />);
  expect(screen.getByText('Warte auf Werte …')).toBeInTheDocument();
  rerender(<Values state={{ ...state, errors: [['1', 'HD-Störung', '26.12.26'], []] }} />);
  expect(within(table('Aktive Zustände')).getAllByRole('row')).toHaveLength(4);
  expect(within(table('Wärmepumpe: Prozesswerte')).getByRole('row', { name: /Hochdruck/ })).toHaveTextContent('Hochdruck17,89 bar');
  expect(within(table('Fachmann: Can')).getByRole('row', { name: /Can-status/ })).toHaveTextContent('OK');
  expect(table('Berechnet: Berechnet')).toHaveTextContent('5,33 kW');
  expect(within(table('Fehlerliste')).getByRole('row', { name: /HD-Störung/ })).toHaveTextContent('1HD-Störung 26.12.26');

  rerender(<Values state={{ ...state, flags: [], values: { 'x.y': { key: 'x.y', page: 'x', group: 'G', label: 'L', value: null, unit: '' } } }} />);
  expect(screen.queryByRole('table', { name: 'Aktive Zustände' })).toBeNull();
  expect(screen.getByRole('table', { name: 'x: G' })).toBeInTheDocument();
  expect(shown({ key: 'k', page: 'p', group: 'g', label: 'l', value: null, unit: '', text: 'AUS' })).toBe('AUS');
});

it('control and programs: with Föhn everything is shown but locked', async () => {
  const group = settings.groups[0]!;
  mockApi({
    'GET /api/settings': {
      ...settings,
      source: 'foehn',
      readOnly: true,
      groups: [{ ...group, items: [{ id: 'p01RoomTempDayHC1', label: 'RAUMTEMP. TAG', value: 20.5, min: 12, max: 30, step: 0.1, unit: '°C' }] }],
    },
    'GET /api/programs': { ...programs, source: 'foehn', readOnly: true },
  });
  const control = withToast(<Control onChanged={() => undefined} />);
  await screen.findByText(/Mit Föhn läuft die App nur lesend\./);
  expect(screen.getByText(/Von Föhn gelesen um/)).toBeInTheDocument();
  expect(screen.queryByText(/Vom ISG/)).toBeNull();
  expect(screen.getByLabelText('Raumtemp. tag')).toHaveTextContent('20,5 °C');
  expect(screen.getByRole('button', { name: 'Raumtemp. tag erhöhen' })).toBeDisabled();
  control.unmount();

  withToast(<Programs />);
  await screen.findByText(/Mit Föhn läuft die App nur lesend\./);
  expect(screen.getByText(/Von Föhn gelesen um/)).toBeInTheDocument();
});

it('programs: names the ISG and the read-only mode', async () => {
  mockApi({ 'GET /api/programs': { ...programs, readOnly: true } });
  withToast(<Programs />);
  await screen.findByText(/Die App läuft im Nur-Lese-Modus\./);
  expect(screen.getByText(/Vom ISG gelesen um/)).toBeInTheDocument();
});

it('values: shows unmapped Föhn readings under their register with their own names', () => {
  render(
    <Values
      state={{
        ...state,
        source: 'foehn',
        values: {
          'foehn.sGlobal.relHumidity': {
            key: 'foehn.sGlobal.relHumidity',
            page: 'foehn',
            group: 'sGlobal',
            label: 'relHumidity',
            value: 38.5,
            unit: '%',
            history: false,
          },
        },
      }}
    />,
  );
  expect(within(table('Föhn: sGlobal')).getByRole('row', { name: /relHumidity/ })).toHaveTextContent('relHumidity38,50 %');
});

it('overview: shows a dash, not zero, when a counter is missing', () => {
  mockApi({ 'GET /api/history': historyRoute });
  const { [KEYS.powerHeatingDay]: _gone, ...values } = state.values;
  render(<Overview state={{ ...state, values }} />);
  const today = screen.getByRole('heading', { name: 'Heute' }).closest('section') as HTMLElement;
  expect(within(today).getByText('Wärme Heizen').nextElementSibling).toHaveTextContent('11,9 kWhaus – kWh Strom');
  expect(within(today).getByText('Arbeitszahl').nextElementSibling).toHaveTextContent(/^–/);
});

it('programs: says why a program cannot be shown and still shows the others', async () => {
  const broken = { label: 'Lüfterprogramm', days: [], error: 'Lüfterprogramm, Samstag: programFan_Sa_1 ist nicht darstellbar (22:00 bis 06:00).' };
  mockApi({ 'GET /api/programs': { ...programs, source: 'foehn', readOnly: true, programs: { ...programs.programs, lueften: broken } } });
  withToast(<Programs />);
  await screen.findByRole('heading', { name: 'Zeitprogramme' });
  expect(screen.getByText('Montag')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Lüfterprogramm' }));
  expect(screen.getByText(/programFan_Sa_1 ist nicht darstellbar/)).toBeInTheDocument();
  expect(screen.queryByText('Montag')).toBeNull();
});
