/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Oberfläche: Quellen in web/, Build nach dist/ (liefert der Dienst aus). Tests der Oberfläche: npm run test:web
export default defineConfig({
  root: 'web',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
    // Der Dienst läuft bei der Entwicklung daneben auf :8080 (npm run dev)
    proxy: { '/api': 'http://localhost:8080' },
  },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      // Der Einstieg hängt nur die App ins Dokument und ist mit Playwright geprüft
      exclude: ['src/main.tsx', 'src/test/**', 'src/**/*.test.{ts,tsx}', 'src/vite-env.d.ts'],
      reportsDirectory: '../coverage/web',
      reporter: ['text-summary', 'text', 'lcov'],
      thresholds: { lines: 90, statements: 90, functions: 90, branches: 90 },
    },
  },
});
