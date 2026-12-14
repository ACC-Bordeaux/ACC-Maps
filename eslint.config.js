import js from '@eslint/js';
import ts from 'typescript-eslint';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';

export default ts.config(
  { ignores: ['**/node_modules', '**/dist', '**/build', '**/.svelte-kit', 'coverage'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  ...svelte.configs['flat/recommended'],
  { languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: { parserOptions: { parser: ts.parser } },
  },
  // API architecture: dependencies point inwards (domain <- application <- infrastructure/http)
  {
    files: [
      'apps/api/src/routes/domain/**/*.ts',
      'apps/api/src/group-rides/domain/**/*.ts',
      'apps/api/src/slack/domain/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/application/**', '**/infrastructure/**', '**/http/**'],
              message: 'The domain depends on no other layer.',
            },
            {
              group: ['fastify', '@fastify/*', 'better-sqlite3', 'node:fs*'],
              message: 'No technical dependency in the domain.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'apps/api/src/routes/application/**/*.ts',
      'apps/api/src/group-rides/application/**/*.ts',
      'apps/api/src/slack/application/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/infrastructure/**', '**/http/**'],
              message: 'The application layer depends on ports, not implementations.',
            },
            {
              group: ['fastify', '@fastify/*', 'better-sqlite3', 'node:fs*'],
              message: 'No technical dependency in the application layer.',
            },
          ],
        },
      ],
    },
  },
);
