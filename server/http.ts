// Kleines HTTP-Handwerkszeug des Dienstes: Fehler mit Status, Antworten (gzip), JSON lesen, gebaute Oberfläche ausliefern.
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { extname, join, normalize, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, text: string) {
    super(text);
    this.status = status;
  }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

const zipped = new Map<string, Buffer>();

/** Schickt die Antwort, bei Text ab 1 kB gzip-gepackt. cacheKey: Die gepackte Fassung darf unter diesem Namen bleiben. */
export function send(req: IncomingMessage, res: ServerResponse, status: number, headers: Record<string, string>, body: Buffer, cacheKey?: string): void {
  const type = headers['content-type'] ?? '';
  const packable = body.length >= 1024 && /^(text|application\/json|image\/svg)/.test(type) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
  if (!packable) {
    res.writeHead(status, headers).end(body);
    return;
  }
  let packed = cacheKey ? zipped.get(cacheKey) : undefined;
  if (!packed) {
    packed = gzipSync(body);
    if (cacheKey) zipped.set(cacheKey, packed);
  }
  res.writeHead(status, { ...headers, 'content-encoding': 'gzip', vary: 'accept-encoding' }).end(packed);
}

export function json(req: IncomingMessage, res: ServerResponse, status: number, data: unknown): void {
  send(req, res, status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, Buffer.from(JSON.stringify(data)));
}

/** Liest den Rumpf als JSON. Das Ergebnis ist ungeprüft: Der Aufrufer prüft die Form, bevor er es verwendet. */
export async function readJson(req: IncomingMessage): Promise<unknown> {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 100_000) throw new HttpError(413, 'Anfrage zu groß.');
  }
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new HttpError(400, 'Ungültiges JSON.');
  }
}

/**
 * Schutz vor DNS-Rebinding: Eine fremde Webseite kann ihren eigenen Namen auf die Adresse der App zeigen lassen und
 * wäre dann für den Browser dieselbe Herkunft. Das geht nur mit einem öffentlichen DNS-Namen. Erlaubt sind deshalb
 * IP-Adressen, localhost, Namen ohne Punkt (nas), .local und .home.arpa sowie die Namen aus ALLOWED_HOSTS.
 */
export function hostAllowed(header: string | undefined, extra: readonly string[]): boolean {
  if (!header || !URL.canParse(`http://${header}`)) return false;
  const name = new URL(`http://${header}`).hostname.replace(/^\[|\]$/g, '');
  return isIP(name) !== 0 || name === 'localhost' || !name.includes('.') || name.endsWith('.local') || name.endsWith('.home.arpa') || extra.includes(name);
}

/** Liefert die gebaute Oberfläche aus webDir aus. */
export async function serveStatic(webDir: string, pathname: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  // Seiten der Oberfläche (/verlauf, /steuern …) haben keine Dateiendung und bekommen alle index.html
  const isPage = extname(pathname) === '';
  const file = join(webDir, isPage ? 'index.html' : normalize(pathname));
  if (!file.startsWith(webDir + sep)) throw new HttpError(404, 'Nicht gefunden.');
  let data: Buffer;
  try {
    data = await readFile(file);
  } catch {
    throw new HttpError(404, isPage ? 'Oberfläche nicht gebaut – bitte "npm run build" ausführen.' : 'Nicht gefunden.');
  }
  // Vite hängt an alles unter /assets/ einen Inhalts-Hash, das darf der Browser dauerhaft behalten:
  // lange cachen und die gepackte Fassung merken
  const hashed = pathname.startsWith('/assets/');
  send(
    req,
    res,
    200,
    { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache' },
    data,
    hashed ? file : undefined,
  );
}
