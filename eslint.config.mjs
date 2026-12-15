import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '.next/**',
      'node_modules/**',
      'coverage/**',
      'out/**',
      'build/**',
      '.pglocal/**',
      // The end-to-end harness's working directory: a seeded database, a
      // production build's logs, and Playwright's trace artifacts — which
      // contain the application's own bundled JavaScript, so linting them
      // reports the framework's rules against minified vendor code.
      '.e2e/**',
      'next-env.d.ts',
      // Verbatim Lovable redesign sources, kept for reference during the
      // integration. Not built, not imported; they import Lovable-only shims.
      'reference/**',
    ],
  },

  // Next.js recommended rules + core web vitals + jsx-a11y + typescript-eslint
  // (base/recommended). `core-web-vitals` already bundles `next/typescript`.
  ...nextCoreWebVitals,

  // Type-aware linting on top, for our own sources only.
  {
    files: ['**/*.ts', '**/*.tsx'],
    extends: [
      ...tseslint.configs.recommendedTypeChecked,
      ...tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // `any` defeats the purpose of using TypeScript for a financial system.
      '@typescript-eslint/no-explicit-any': 'error',

      // An unhandled promise in money-handling code means silent data loss.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',

      // Assertions that paper over wrong types are how bad data gets written.
      '@typescript-eslint/no-unsafe-assignment': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'error',
      '@typescript-eslint/no-unsafe-call': 'error',
      '@typescript-eslint/no-unsafe-return': 'error',
      '@typescript-eslint/no-unsafe-argument': 'error',

      // Unused code is dead weight; `_`-prefixed bindings stay allowed.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],

      // `console` bypasses the redaction in lib/logger.ts.
      'no-console': 'error',

      // No legitimate use in this codebase.
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',

      // Guard the server/client boundary. These modules read secrets or hold a
      // privileged client; pulling either into a Client Component would ship
      // their contents to the browser. The `server-only` package catches this
      // at build time too — this rule fails faster and explains why.
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/lib/env.server',
              message:
                'Server-only module. Read configuration in a Server Component, Server Action or Route Handler and pass plain values down.',
            },
            {
              name: '@/lib/supabase/admin',
              message:
                'Privileged server-only Supabase client. Never import this from client code.',
            },
          ],
        },
      ],
    },
  },

  // The server-only modules compose with each other. Each carries
  // `import 'server-only'`, which is the build-time guard that actually keeps
  // them out of the client bundle; the `no-restricted-imports` rule above is a
  // faster, friendlier signal for everything else. Exempting exactly these
  // files keeps the rule meaningful everywhere it matters.
  {
    files: [
      'lib/env.server.ts',
      'lib/supabase/admin.ts',
      'lib/supabase/server.ts',
      'lib/data/**/*.ts',
      // `'use server'` modules: Next.js compiles these for the server only,
      // and a Client Component importing one gets a network call rather than
      // the module. They are the sanctioned place to reach the privileged
      // client, which is why each use states its reason.
      'lib/auth/actions.ts',
      'lib/auth/admin-actions.ts',
      // Phase 3. Linking a client record to a portal login calls a
      // service_role-only database function, so this module reaches the
      // privileged client for that one operation and states its reason.
      'lib/clients/actions.ts',
      // Polytos Phase 3. Provisioning a customer's online account has to
      // reach Supabase Auth, which has no unprivileged equivalent. Every use
      // here happens after a database function running as the officer has
      // authorised the act, and each states its reason.
      'lib/clients/portal-accounts.ts',
      'lib/auth/context.ts',
      'lib/auth/guard.ts',
      // Polytos. The password-change freshness check reads one timestamp —
      // `last_sign_in_at` on the caller's own profile — and an account under a
      // forced password change holds no `current_profile_id()`, so it cannot
      // read its own row. It is the same privileged client, and the same
      // trust, that clearing the forced-change flag already requires on this
      // very path; the module states its reason and reads nothing else.
      'lib/auth/password-change-mode.ts',
      // Phase 9. The rate limiter reaches the privileged client for exactly
      // one case — a caller who has no session yet, at sign-in. The counter
      // function is not granted to `anon` on purpose: if an anonymous browser
      // could call it, anyone could exhaust a chosen account's sign-in budget
      // and lock that person out. It reads no data and writes no record.
      'lib/security/rate-limit.ts',
    ],
    rules: { 'no-restricted-imports': 'off' },
  },

  // types/database.types.ts mirrors the output of `supabase gen types
  // typescript`. Reformatting it to satisfy stylistic preferences would be
  // undone by the next regeneration, reintroducing the same errors, so the
  // generator's shape is preserved and these two rules are waived for it.
  // Type-safety rules still apply.
  {
    files: ['types/database.types.ts'],
    rules: {
      '@typescript-eslint/consistent-type-definitions': 'off',
      '@typescript-eslint/consistent-indexed-object-style': 'off',
    },
  },

  // Node-side tooling legitimately writes to stdout and reaches into env.
  {
    files: [
      'scripts/**/*.ts',
      'tests/**/*.ts',
      'tests/**/*.tsx',
      '*.config.ts',
      '*.config.mts',
    ],
    rules: {
      'no-console': 'off',
      'no-restricted-imports': 'off',
    },
  },

  // The logger is the single place allowed to touch `console`.
  {
    files: ['lib/logger.ts'],
    rules: { 'no-console': 'off' },
  },
);
