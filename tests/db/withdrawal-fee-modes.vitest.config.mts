import { defineConfig } from 'vitest/config';

/**
 * A config of its own for the OD-5 withdrawal fee mode acceptance suite.
 *
 * Deliberately separate from `vitest.config.mts`. Track C's acceptance work
 * adds no project and changes no shared configuration, so nothing it carries
 * can alter what an existing gate runs or how long it takes. Claude 1 can
 * wire this in at integration by adding one project to the shared config; the
 * suite needs no change when they do.
 *
 * It commits providers, agent lines and posted transactions and then reverses
 * one, so it takes a throwaway database of its own and runs its files in
 * series, exactly as the other agency database projects do.
 *
 *   DATABASE_URL=postgresql://lending@127.0.0.1:5433/lending_test \
 *     npx vitest run --config tests/db/withdrawal-fee-modes.vitest.config.mts
 */
export default defineConfig({
  test: {
    name: 'withdrawal-fee-modes',
    environment: 'node',
    include: ['tests/db/withdrawal-fee-modes.acceptance.test.ts'],
    globalSetup: ['./tests/helpers/db-global-setup.ts'],
    fileParallelism: false,
    testTimeout: 180_000,
    hookTimeout: 180_000,
  },
});
