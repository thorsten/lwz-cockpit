// Homepage (site/) für GitHub Pages: statisch, ohne React, Build nach site-dist/. Screenshots vorher: make site.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';
import { fillSite, siteVersion } from './scripts/site-html.ts';

const file = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const pkg = JSON.parse(readFileSync(file('./package.json'), 'utf8')) as { version: string };

/** Setzt compose.nas.yaml und die Version in die Seiten ein (SITE_VERSION aus dem Tag, sonst package.json). */
function siteData(): Plugin {
  const data = { compose: readFileSync(file('./compose.nas.yaml'), 'utf8'), version: siteVersion(process.env.SITE_VERSION, pkg.version) };
  return { name: 'site-data', transformIndexHtml: (html) => fillSite(html, data) };
}

export default defineConfig({
  root: 'site',
  // Relativ, damit die Seite unter https://thorsten.github.io/lwz-cockpit/ und lokal gleich funktioniert
  base: './',
  plugins: [tailwindcss(), siteData()],
  build: {
    outDir: '../site-dist',
    emptyOutDir: true,
    rollupOptions: {
      input: { index: file('./site/index.html'), imprint: file('./site/imprint.html'), privacy: file('./site/privacy.html') },
    },
  },
  server: { port: 5174, strictPort: true },
  preview: { port: 4193, strictPort: true },
});
