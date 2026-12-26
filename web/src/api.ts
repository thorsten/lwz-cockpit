import type { ApiError } from '../../shared/types.ts';

export type Method = 'GET' | 'POST' | 'PUT';

/** Ruft den Dienst auf und wirft bei Fehlern dessen Meldung. */
export async function api<T>(path: string, method: Method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    // Der Dienst nimmt Schreibzugriffe nur mit diesem Kopf an (Schutz vor fremden Seiten im Heimnetz)
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json', 'x-requested-with': 'lwz-cockpit' }, body: JSON.stringify(body) }),
  });
  const data: unknown = await res.json().catch(() => ({ error: `Antwort nicht lesbar (HTTP ${res.status})` }));
  if (!res.ok) throw new Error((data as ApiError).error ?? `HTTP ${res.status}`);
  return data as T;
}

export const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
