import { defineConfig } from 'vitest/config';

// Config dédiée à Vitest : on n'utilise pas vite.config.ts pour éviter de
// charger le plugin Electron (qui déclenche un build main/preload) pendant les tests.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    passWithNoTests: true,
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/dist-electron/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'html'],
      include: ['src/**/*.ts'],
      // main.ts ne fait qu'assembler les composants, chacun testé séparément
      exclude: ['src/main.ts'],
      // Le build CI échoue si la couverture repasse sous ces seuils (mêmes valeurs que le serveur)
      thresholds: {
        statements: 90,
        branches: 80,
        functions: 90,
        lines: 90,
      },
    },
  },
});
