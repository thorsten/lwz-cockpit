import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { nextRefreshMs, useLiveState, useLoad } from './hooks.ts';
import { mockApi, state } from './test/fixtures.ts';

function Live() {
  const { state: s, offline } = useLiveState();
  return <p>{offline ?? (s ? `ts ${s.ts}` : 'leer')}</p>;
}

it('asks again shortly after the service is due to read the ISG', () => {
  expect(nextRefreshMs({ ...state, pollSeconds: 60, age: 12 })).toBe(51_000);
  expect(nextRefreshMs({ ...state, pollSeconds: 60, age: 0 })).toBe(63_000);
  expect(nextRefreshMs({ ...state, pollSeconds: 60, age: 300 })).toBe(5_000);
  expect(nextRefreshMs({ ...state, ok: false })).toBe(20_000);
  expect(nextRefreshMs({ ...state, age: null })).toBe(20_000);
  expect(nextRefreshMs(null)).toBe(20_000);
});

it('polls the state in step with the service and when the tab becomes visible again', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
  const calls = mockApi({ 'GET /api/state': state });
  const { unmount } = render(<Live />);
  await screen.findByText(`ts ${state.ts}`);
  await act(() => vi.advanceTimersByTimeAsync(50_000));
  expect(calls).toHaveLength(1);
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(calls).toHaveLength(2);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  await waitFor(() => expect(calls).toHaveLength(3));
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  unmount();
  await act(() => vi.advanceTimersByTimeAsync(120_000));
  expect(calls).toHaveLength(3);
  vi.useRealTimers();
});

it('says so when the service does not answer, and recovers', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
  let fail = true;
  mockApi({ 'GET /api/state': () => (fail ? new Error('kaputt') : state) });
  render(<Live />);
  expect(await screen.findByText('App-Dienst nicht erreichbar: kaputt')).toBeInTheDocument();
  fail = false;
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  expect(await screen.findByText(`ts ${state.ts}`)).toBeInTheDocument();
  vi.useRealTimers();
});

function Load() {
  const { data, error, loading, reload, setData } = useLoad<{ n: number }>('/api/thing');
  return (
    <>
      <p>{loading ? 'lädt' : error ? `Fehler ${error}` : `n ${data?.n}`}</p>
      <button type="button" onClick={() => void reload(true)}>
        neu
      </button>
      <button type="button" onClick={() => setData({ n: 99 })}>
        setzen
      </button>
    </>
  );
}

it('loads once, reloads fresh on request and keeps data on errors', async () => {
  let n = 1;
  let fail = false;
  const calls = mockApi({ 'GET /api/thing': () => (fail ? new Error('weg') : { n: n++ }) });
  const { unmount } = render(<Load />);
  expect(screen.getByText('lädt')).toBeInTheDocument();
  await screen.findByText('n 1');
  await userEvent.click(screen.getByText('neu'));
  await screen.findByText('n 2');
  expect(calls.map((c) => c.url)).toEqual(['/api/thing', '/api/thing?fresh']);
  await userEvent.click(screen.getByText('setzen'));
  await screen.findByText('n 99');
  fail = true;
  await userEvent.click(screen.getByText('neu'));
  await screen.findByText('Fehler weg');
  unmount();
});

it('ignores answers that arrive after the component is gone', async () => {
  const pending: ((r: Response) => void)[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>((resolve) => pending.push(resolve))),
  );
  const first = render(<Load />);
  first.unmount();
  const second = render(<Load />);
  second.unmount();
  await act(async () => {
    pending[0]?.(Response.json({ n: 1 }));
    pending[1]?.(Response.json({ error: 'x' }, { status: 502 }));
    await Promise.resolve();
  });
  expect(pending).toHaveLength(2);
});
