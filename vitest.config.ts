import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    passWithNoTests: true,
    // Les tests d'intégration WebSocket attendent de vraies explosions (~5 s).
    // Sans marge, la suite racine est instable sur une machine chargée.
    testTimeout: 15000,
    include: ['**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'json', 'html'],
    },
  },
});
