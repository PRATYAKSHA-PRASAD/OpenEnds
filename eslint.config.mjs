import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
export default [
  { ignores: ['work/**', 'node_modules/**', 'dist/**'] },
  js.configs.recommended,
  {
    files: ['public/app.js'],
    languageOptions: {
      globals: { renderThreads: 'readonly', startHere: 'readonly', drawMap: 'readonly' },
    },
  },
  {
    files: ['public/threads.js'],
    languageOptions: {
      globals: { el: 'readonly', link: 'readonly', date: 'readonly', $: 'readonly' },
    },
  },
  ...tseslint.configs.recommended.map((rule) => ({ ...rule, files: ['**/*.mts'] })),
  {
    files: ['public/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.browser, ...globals.serviceworker },
    },
  },
];
