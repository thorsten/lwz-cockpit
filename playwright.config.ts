import { defineConfig, devices } from '@playwright/test';

// Port, Build und Ergebnisse lassen sich umlenken (E2E_PORT, E2E_BUILD, E2E_RESULTS)
const port = Number(process.env.E2E_PORT ?? 4173);
// Homepage (site/) aus site-dist/, gebaut von make site
const sitePort = port + 20;
// Docker (Alpine) und Sandbox: Chromium des Systems statt des von Playwright geladenen
const executablePath = process.env.CHROME_PATH;
const launchOptions = { args: ['--disable-dev-shm-usage'], ...(executablePath ? { executablePath } : {}) };

const build = process.env.E2E_BUILD ? { E2E_BUILD: process.env.E2E_BUILD } : {};

/**
 * E2E-Tests gegen den Vite-Build und den echten Dienst vor einem nachgebauten ISG bzw. einem nachgebauten Föhn
 * (e2e/server.ts). Aufruf: npm run e2e
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: process.env.E2E_RESULTS ?? './e2e/.results',
  // Alle Tests teilen sich einen Dienst und ein nachgebautes ISG, deshalb nacheinander
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', testIgnore: /(foehn|site)\.spec\.ts/, use: { ...devices['Desktop Chrome'], launchOptions } },
    { name: 'mobile', testIgnore: /(foehn|site)\.spec\.ts/, use: { ...devices['Pixel 7'], launchOptions } },
    // Derselbe Dienst vor dem nachgebauten Föhn statt vor dem nachgebauten ISG, auf eigenen Ports
    { name: 'site', testMatch: /site\.spec\.ts/, use: { ...devices['Desktop Chrome'], launchOptions, baseURL: `http://127.0.0.1:${sitePort}` } },
    { name: 'foehn', testMatch: /foehn\.spec\.ts/, use: { ...devices['Desktop Chrome'], launchOptions, baseURL: `http://127.0.0.1:${port + 10}` } },
  ],
  webServer: [
    {
      command: 'node --disable-warning=ExperimentalWarning e2e/server.ts',
      url: `http://127.0.0.1:${port}/api/state`,
      reuseExistingServer: !process.env.CI,
      env: { E2E_PORT: String(port), ...build },
    },
    {
      command: 'node --disable-warning=ExperimentalWarning e2e/server.ts',
      url: `http://127.0.0.1:${port + 10}/api/state`,
      reuseExistingServer: !process.env.CI,
      env: { E2E_PORT: String(port + 10), E2E_SOURCE: 'foehn', ...build },
    },
    {
      // Homepage (site/), gebaut von make site nach site-dist/
      command: `npx vite preview --config vite.site.config.ts --host 127.0.0.1 --port ${sitePort} --strictPort`,
      url: `http://127.0.0.1:${sitePort}/`,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
