import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', 'functions/node_modules/', 'archive/', 'tools/', '.firebase/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended.map(config => ({ ...config, files: ['js/**/*.ts'] })),
  {
    rules: {
      // Undefined names and similar mistakes fail the lint; leftovers in older modules only warn.
      'no-unused-vars': ['warn', { caughtErrors: 'none', argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-useless-assignment': 'warn',
      'preserve-caught-error': 'warn'
    }
  },
  { files: ['js/**/*.{js,ts}'], languageOptions: { globals: globals.browser } },
  { files: ['scripts/**/*.mjs', 'functions/**/*.js', '*.config.js'], languageOptions: { globals: globals.node } },
  // Contains callbacks that run inside the browser page.
  { files: ['scripts/test-auth-e2e.mjs', 'scripts/test-pwa.mjs'], languageOptions: { globals: globals.browser } }
);
