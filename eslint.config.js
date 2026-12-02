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
  { files: ['**/*.svelte'], languageOptions: { parserOptions: { parser: ts.parser } } },
  // Architecture de l'API : les dépendances pointent vers l'intérieur (domain <- application <- infrastructure/http)
  {
    files: ['apps/api/src/parcours/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/application/**', '**/infrastructure/**', '**/http/**'],
              message: 'Le domaine ne dépend d’aucune autre couche.',
            },
            {
              group: ['fastify', '@fastify/*', 'better-sqlite3', 'node:fs*'],
              message: 'Pas de technique dans le domaine.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/api/src/parcours/application/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/infrastructure/**', '**/http/**'],
              message: 'L’application dépend de ports, pas des implémentations.',
            },
            {
              group: ['fastify', '@fastify/*', 'better-sqlite3', 'node:fs*'],
              message: 'Pas de technique dans l’application.',
            },
          ],
        },
      ],
    },
  },
);
