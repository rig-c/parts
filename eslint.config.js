/**
 * Three rules, on purpose — no recommended preset.
 *
 * CLAUDE.md says "no `any`, no `as any`, in `src/` or `cli.ts`", and issue
 * #1650 adds unused-variable/import and duplicate-import checks enforced at
 * pre-commit and by `bun run lint`. A rule that only a reader enforces is a
 * convention; this makes each one a gate.
 *
 * It is deliberately not `typescript-eslint`'s recommended set: a lint run that
 * is red on arrival teaches everyone to run it with their eyes closed. Add rules
 * when somebody is prepared to fix what they find.
 *
 * `selftest.ts` is the one file allowed to write `any`, and only between an
 * `eslint-disable @typescript-eslint/no-explicit-any` and the matching
 * `eslint-enable`: its negative controls forge malformed inputs on purpose. This
 * config is what makes those comments mean something, and the selftest's tree
 * control (`TY01`) is what checks that every `any` in the file sits between them.
 */
import tseslint from 'typescript-eslint';

export default [
  {
    ignores: [
      // Installed third-party packages.
      '**/node_modules/**',
      // Public example configs, snapshots, and fetched example inputs.
      'examples/**',
      // Local scratch, corpus, render, and nested agent worktree directories.
      'scratch/**',
      'corpus/**',
      'render/**',
      '.claude/**',
    ],
  },
  {
    files: [
      'cli.ts',
      'selftest.ts',
      'eslint.config.js',
      'src/**/*.{ts,js,mjs,cjs}',
      'fixtures/**/*.{ts,js,mjs,cjs}',
      'tools/**/*.{ts,js,mjs,cjs}',
      'scripts/**/*.{ts,js,mjs,cjs}',
      'bin/**/*.{ts,js,mjs,cjs}',
    ],
    languageOptions: {
      parser: tseslint.parser,
      ecmaVersion: 'latest',
      sourceType: 'module',
    },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrors: 'none',
        },
      ],
      'no-duplicate-imports': 'error',
    },
  },
];
