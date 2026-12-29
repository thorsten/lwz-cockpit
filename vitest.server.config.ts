import { defineConfig } from 'vitest/config';

// Tests des Dienstes (Node): npm run test:server
export default defineConfig({
  test: {
    environment: 'node',
    include: ['server/**/*.test.ts', 'scripts/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['server/**/*.ts', 'scripts/site-html.ts', 'scripts/samples.ts'],
      // scripts/: nur die Hilfen für den Build der Homepage und der Mitschnitt des ISG zählen; screenshots.ts steuert nur
      // Playwright, run-samples.ts ist ein Einstieg (docs/DECISIONS.md)
      // main.ts liest nur die Umgebung und startet; server/testing sind das nachgebaute ISG und das nachgebaute Föhn
      exclude: ['server/main.ts', 'server/testing/**', 'server/**/*.test.ts'],
      reportsDirectory: 'coverage/server',
      reporter: ['text-summary', 'text', 'lcov'],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 90 },
    },
  },
});
