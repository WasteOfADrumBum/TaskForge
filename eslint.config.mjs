import js from '@eslint/js';
import globals from 'globals';
import importPlugin from 'eslint-plugin-import';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import { createRequire } from 'node:module';

// eslint-plugin-react 7.37's `version: 'detect'` calls context.getFilename(), which
// ESLint 10 removed. Read the installed React version ourselves instead, so the
// plugin never takes the detect path. Recheck when eslint-plugin-react ships
// ESLint 10 support, then go back to 'detect' and drop the package.json override.
const reactVersion = createRequire(import.meta.url)('react/package.json').version;

export default tseslint.config(
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/build/**', '**/coverage/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['client/src/**/*.{js,jsx,ts,tsx}'],
    plugins: {
      import: importPlugin,
      react,
      'react-hooks': reactHooks,
    },
    languageOptions: {
      globals: globals.browser,
    },
    settings: {
      react: { version: reactVersion },
      'import/resolver': { typescript: true },
    },
    rules: {
      ...react.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      'react/react-in-jsx-scope': 'off',
      'react/jsx-uses-react': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'no-console': 'warn',
    },
  },
  {
    files: ['server/src/**/*.ts', 'server/*.ts'],
    languageOptions: {
      globals: globals.node,
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      'no-console': 'off',
    },
  },
  {
    files: [
      'scripts/**/*.mjs',
      'e2e/**/*.ts',
      'playwright.config.ts',
      'playwright.a11y.config.ts',
      'server/integration/**/*.ts',
    ],
    languageOptions: { globals: globals.node },
  },
  prettier,
);
