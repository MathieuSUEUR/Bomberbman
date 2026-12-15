import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
      // Équivalent de la règle SonarCloud S1848 (bug « majeur » qui fait échouer la Quality Gate) :
      // un objet créé sans être gardé cache un constructeur à effets de bord.
      'no-new': 'error'
    }
  },
  {
    ignores: [
      '**/dist/**',
      '**/dist-electron/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/build/**'
    ]
  }
);
