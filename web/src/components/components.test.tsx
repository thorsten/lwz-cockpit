import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { historyRoute, mockApi, state } from '../test/fixtures.ts';
import { extent, HistoryChart, LineChart, nearest } from './Chart.tsx';
import { Schematic } from './Schematic.tsx';
import { ToastProvider, useToast } from './Toast.tsx';
import { Segmented } from './ui.tsx';

const points = [
  [100, 10],
  [200, 20],
  [300, 15],
];

it('finds the nearest point and a padded value range', () => {
  expect(nearest(points, 190)).toEqual([200, 20]);
  expect(nearest([], 1)).toBeUndefined();
  expect(extent([{ label: 'a', points }])).toEqual([9.2, 20.8]);
  expect(
    extent([
      {
        label: 'flat',
        points: [
          [1, 5],
          [2, 5.2],
        ],
      },
    ]),
  ).toEqual([4.5 - 0.096, 5.7 + 0.096].map((n) => expect.closeTo(n, 5)));
});

it('draws a line per series and shows the values under the pointer', () => {
  render(
    <LineChart
      title="Heizkreis"
      unit="°C"
      from={100}
      to={300}
      series={[
        { label: 'Vorlauf', points },
        {
          label: 'Rücklauf',
          points: [
            [100, 8],
            [2000, 9],
          ],
        },
      ]}
    />,
  );
  const svg = screen.getByRole('img', { name: 'Verlauf Heizkreis' });
  expect(svg.querySelectorAll('path')).toHaveLength(2);
  expect(svg.querySelectorAll('path')[1]?.getAttribute('d')).toMatch(/^M.+M/);
  expect(screen.getByText('15,0 °C')).toBeInTheDocument();

  vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 720 } as DOMRect);
  fireEvent.pointerMove(svg, { clientX: 378 });
  expect(screen.getByText('20,0 °C')).toBeInTheDocument();
  expect(svg.querySelector('line[stroke-dasharray]')).not.toBeNull();
  fireEvent.pointerMove(svg, { clientX: 5 });
  expect(screen.getByText('15,0 °C')).toBeInTheDocument();
  fireEvent.pointerMove(svg, { clientX: 378 });
  fireEvent.pointerLeave(svg);
  expect(svg.querySelector('line[stroke-dasharray]')).toBeNull();
});

it('uses dates on the axis for long ranges and explains an empty chart', () => {
  const { rerender } = render(
    <LineChart
      title="Lang"
      unit="bar"
      from={0}
      to={7 * 86400}
      series={[
        {
          label: 'a',
          points: [
            [0, 1],
            [86400, 30],
          ],
        },
      ]}
    />,
  );
  expect(screen.getAllByText(/^\d{2}\.\d{2}\.$/).length).toBeGreaterThan(0);
  rerender(<LineChart title="Leer" unit="bar" from={0} to={10} series={[{ label: 'a', points: [[0, 1]] }]} />);
  expect(screen.getByText(/Noch keine Daten/)).toBeInTheDocument();
});

it('loads the history for its keys and reports errors', async () => {
  const calls = mockApi({ 'GET /api/history': historyRoute });
  const { rerender, unmount } = render(
    <HistoryChart
      title="Warmwasser"
      unit="°C"
      seconds={3600}
      keys={[
        ['anlage.ww_isttemp', 'Ist'],
        ['anlage.ww_solltemp', 'Soll'],
      ]}
    />,
  );
  expect(screen.getByText('Lädt …')).toBeInTheDocument();
  await screen.findByRole('img', { name: 'Verlauf Warmwasser' });
  expect(calls[0]?.url).toMatch(/keys=anlage\.ww_isttemp,anlage\.ww_solltemp&from=\d+&to=\d+/);
  expect(screen.getByText('41,0 °C')).toBeInTheDocument();

  mockApi({ 'GET /api/history': new Error('Datenbank gesperrt') });
  rerender(<HistoryChart title="Warmwasser" unit="°C" seconds={7200} keys={[['x', 'X']]} />);
  await screen.findByText('Datenbank gesperrt');
  mockApi({ 'GET /api/history': { from: 0, to: 1, step: 60, series: {} } });
  rerender(<HistoryChart title="Warmwasser" unit="°C" seconds={60} keys={[['y', 'Y']]} />);
  await screen.findByText(/Noch keine Daten/);
  unmount();
});

it('draws the plant with its readings and moving pipes', () => {
  const { container, rerender } = render(<Schematic state={state} />);
  expect(screen.getByRole('heading', { name: 'Wärmepumpe' }).parentElement).toHaveTextContent('Automatik');
  expect(screen.getByText('Verdichter, Heizkreispumpe, EVU-Sperre')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Außenluft' }).parentElement).toHaveTextContent('-1,8°C');
  expect(screen.getByText('Soll 20,5 °C, Heizkreis 1,7 bar')).toBeInTheDocument();
  expect(screen.getByText('5,33 kW')).toBeInTheDocument();
  expect([...container.querySelectorAll('.pipe')].map((p) => p.getAttribute('data-active'))).toEqual(['true', 'true', 'true']);

  rerender(<Schematic state={{ ...state, mode: null, flags: [], values: {} }} />);
  expect(screen.getByText('Keine aktiven Zustände')).toBeInTheDocument();
  expect([...container.querySelectorAll('.pipe')].map((p) => p.getAttribute('data-active'))).toEqual(['false', 'false', 'false']);
  expect(screen.getByText('Soll – °C')).toBeInTheDocument();
});

function Toaster() {
  const toast = useToast();
  return (
    <>
      <button type="button" onClick={() => toast('Gespeichert')}>
        ok
      </button>
      <button type="button" onClick={() => toast('Abgelehnt', true)}>
        schlecht
      </button>
    </>
  );
}

it('shows a toast, errors for longer', () => {
  vi.useFakeTimers();
  render(
    <ToastProvider>
      <Toaster />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByText('ok'));
  expect(screen.getByRole('status')).toHaveTextContent('Gespeichert');
  act(() => void vi.advanceTimersByTime(2600));
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  fireEvent.click(screen.getByText('schlecht'));
  act(() => void vi.advanceTimersByTime(2600));
  expect(screen.getByRole('status')).toHaveTextContent('Abgelehnt');
  act(() => void vi.advanceTimersByTime(5000));
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});

it('does nothing when a toast is shown without a provider', () => {
  render(<Toaster />);
  fireEvent.click(screen.getByText('ok'));
  expect(screen.queryByRole('status')).toBeNull();
});

it('marks the chosen segment', async () => {
  const onChange = vi.fn<(value: number) => void>();
  render(
    <Segmented
      label="Zeitraum"
      value={1}
      choices={[
        { value: 1, label: 'eins' },
        { value: 2, label: 'zwei' },
      ]}
      onChange={onChange}
    />,
  );
  expect(screen.getByRole('button', { name: 'eins' })).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(screen.getByRole('button', { name: 'zwei' }));
  expect(onChange).toHaveBeenCalledWith(2);
});
