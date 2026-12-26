import { expect, it, vi } from 'vitest';
import { api, errorText } from './api.ts';
import { mockApi } from './test/fixtures.ts';

it('returns the data and sends the write header only with a body', async () => {
  const calls = mockApi({ 'GET /api/state': { ok: true }, 'POST /api/settings': (body: unknown) => body });
  expect(await api('/api/state')).toEqual({ ok: true });
  expect(await api('/api/settings', 'POST', { changes: [] })).toEqual({ changes: [] });
  const [, init] = vi.mocked(fetch).mock.calls[1] ?? [];
  expect(init?.headers).toEqual({ 'content-type': 'application/json', 'x-requested-with': 'lwz-cockpit' });
  expect(vi.mocked(fetch).mock.calls[0]?.[1]).toEqual({ method: 'GET' });
  expect(calls).toHaveLength(2);
});

it('throws the message of the service, or the status', async () => {
  mockApi({ 'GET /api/a': new Error('ISG nicht erreichbar') });
  await expect(api('/api/a')).rejects.toThrow('ISG nicht erreichbar');
  await expect(api('/api/missing')).rejects.toThrow('Antwort nicht lesbar (HTTP 404)');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({}, { status: 500 })),
  );
  await expect(api('/api/x')).rejects.toThrow('HTTP 500');
  expect([errorText(new Error('a')), errorText('b')]).toEqual(['a', 'b']);
});
