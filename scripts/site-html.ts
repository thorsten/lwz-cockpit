// Hilfen für den Build der Homepage (vite.site.config.ts): setzt die Compose-Datei und die Version in die Seiten ein.
export interface SiteData {
  compose: string;
  version: string;
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

/** Version für die Seite: aus dem Tag (v1.2.3 oder 1.2.3), sonst aus package.json. Anderes bricht den Build ab. */
export function siteVersion(fromEnv: string | undefined, fallback: string): string {
  const raw = fromEnv?.trim() || fallback;
  const version = raw.replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`SITE_VERSION=${raw}: erwartet x.y.z oder vx.y.z`);
  return version;
}

/** Ersetzt {{compose}} und {{version}}; der Text wird für HTML maskiert. Ersatz als Funktion, sonst liest replaceAll
 *  $$, $& und $' im Text als Muster. */
export function fillSite(html: string, data: SiteData): string {
  const compose = escapeHtml(data.compose.trimEnd());
  const version = escapeHtml(data.version);
  return html.replaceAll('{{compose}}', () => compose).replaceAll('{{version}}', () => version);
}
