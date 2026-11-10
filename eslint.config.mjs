// The one ESLint config for the six Nest and library packages (AUDIT E1): platform-core, connector-stubs,
// provider-common, use-case-config, http-logging and connector-contracts. Each runs `eslint .` from its own folder,
// and ESLint finds this file by walking up from there.
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['**/dist/**', '**/coverage/**']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // A leading underscore marks a parameter that is kept for the interface but deliberately unused.
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // Test doubles are partial by nature, so they cast to `any`.
    files: ['**/*.spec.ts', '**/*.e2e-spec.ts', '**/test/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
);
