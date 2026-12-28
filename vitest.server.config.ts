import { defineConfig } from 'vitest/config';

// Tests des Dienstes (Node): npm run test:server
export default defineConfig({
  test: {
    environment: 'node',
    include: ['server/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['server/**/*.ts'],
      // main.ts liest nur die Umgebung und startet; server/testing sind das nachgebaute ISG und das nachgebaute Föhn
      exclude: ['server/main.ts', 'server/testing/**', 'server/**/*.test.ts'],
      reportsDirectory: 'coverage/server',
      reporter: ['text-summary', 'text', 'lcov'],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 90 },
    },
  },
});
