import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * Five test projects, run separately because they need different
 * environments and different prerequisites:
 *
 *   unit         Pure logic — money, rates, dates, phone numbers, validation,
 *                permissions, logging. No database, no DOM. Fast enough to run
 *                on every save.
 *
 *   integration  Component rendering in jsdom, plus checks that cross module
 *                boundaries. No database.
 *
 *   db           Real PostgreSQL. Verifies the migrations apply to a clean
 *                database and that the schema behaves — constraints,
 *                triggers, RLS, grants, concurrency. Requires DATABASE_URL;
 *                see `npm run db:local:setup`.
 *
 *   seed         The demonstration seeder, run for real, twice. Its own
 *                project rather than a file in `db`, because the property it
 *                proves is about a *clean* database and because the data it
 *                writes is global: it publishes a policy version, and only
 *                one version may be in force, so every membership suite that
 *                publishes its own would collide with it. A project gets its
 *                own `globalSetup`, which rebuilds the database first — so
 *                the seeder meets the empty database it is specified
 *                against, and leaves nothing behind for anything else.
 *
 *   seed-reuse   The same seeder against a database that already holds a loan
 *                book, with borrower reuse opted in.
 *
 *   seed-member-loans
 *                The Phase 3 member loan demonstration, which needs a
 *                database of its own for two reasons: it publishes policy
 *                version 998.0 as the *only* version in force, and borrower
 *                reuse needs a database the synthetic seeder has never
 *                touched.
 *
 * `npm run test:run` runs unit + integration, so it needs no database and is
 * the gate for CI. `npm run test:db` runs the database suite, then the
 * seeder's.
 */
export default defineConfig({
  plugins: [react()],
  // Resolves the `@/*` alias from tsconfig.json natively, so the paths are
  // declared in exactly one place.
  resolve: { tsconfigPaths: true },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'node',
          include: ['tests/unit/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          environment: 'jsdom',
          setupFiles: ['./tests/helpers/setup-dom.ts'],
          include: ['tests/integration/**/*.test.{ts,tsx}'],
        },
      },
      {
        extends: true,
        test: {
          name: 'db',
          environment: 'node',
          include: ['tests/db/**/*.test.ts'],
          // Rebuilds the database from the migrations first, so every run
          // starts identical and re-proves that the migrations apply to an
          // empty database.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          // Schema assertions query the catalogue repeatedly, and the
          // concurrency tests depend on controlling who else is writing.
          fileParallelism: false,
          testTimeout: 30_000,
          // Each seeder suite has a project of its own; see their headers.
          // So does the agency foundation suite, for the same kind of reason:
          // it commits a second branch, and a second branch is global state.
          // `money-movement.test.ts` and `ledger-posting.test.ts` read
          // `branch_cash_position` with `queryOne`, which requires exactly one
          // row — so leaving it in this project made those two pass or fail on
          // file ordering alone. It did pass locally and failed in CI, which is
          // the definition of the problem rather than bad luck.
          exclude: [
            'tests/db/dashboard-financial-summary.test.ts',
            'tests/db/demo-seed.test.ts',
            'tests/db/demo-borrower-reuse.test.ts',
            'tests/db/member-loan-demo-seed.test.ts',
            'tests/db/benefit-demo-seed.test.ts',
            'tests/db/clean-slate.test.ts',
            'tests/db/agency-foundation.test.ts',
            'tests/db/agency-transaction-engine.test.ts',
            'tests/db/agency-security-closure.test.ts',
            'tests/db/agency-settlement.test.ts',
            'tests/db/shared-till-concurrency.test.ts',
            'tests/db/agency-money-foundation.test.ts',
            'tests/db/agency-money-commission.test.ts',
            'tests/db/agency-money-float.test.ts',
            'tests/db/agency-cash-banking.test.ts',
            'tests/db/agency-account-staff.test.ts',
            'tests/db/agency-banking-float.test.ts',
            'tests/db/agency-commission-daily.test.ts',
            'tests/db/agency-provider-provisioning.test.ts',
            // Integration, authorization §6. Track C's withdrawal fee mode
            // acceptance suite, which commits providers, agent lines and
            // posted transactions and then reverses one. It shipped with a
            // standalone config to keep it out of this project; that config
            // kept nothing out, because this project's glob is
            // `tests/db/**/*.test.ts` and exceptions are named here. Without
            // this line both run it and 37 unrelated suites fail.
            'tests/db/withdrawal-fee-modes.acceptance.test.ts',
            // Phase 7, F16. Its own project for the same reason as the
            // provisioning suite: it commits categories and the providers
            // registered into them, and a committed category cannot be
            // cleaned up afterwards — a trigger refuses every DELETE on
            // `agency_provider_categories`, which is the schema behaving
            // correctly. Left in `db`, it made the exhaustive schema and
            // security inventories in this project pass or fail on file
            // ordering, and it consumed reference numbers the client-number
            // assertions measure.
            'tests/db/agency-provider-categories.test.ts',
            // Phase 7, F17. Its own project for the same reasons, and a
            // stronger version of them: it commits cash kinds and payment
            // channels, neither of which can be cleaned up afterwards — a
            // BEFORE DELETE trigger refuses every delete on both registers,
            // which is the schema behaving correctly. The payment vocabulary
            // is global, so the exhaustive security and schema inventories in
            // this project would pass or fail on file ordering if a suite
            // registering channels shared their database.
            'tests/db/payment-channels.test.ts',
            // Phase 7, §5. Its own project for the same reason again: it
            // registers categories to hang its services off, and a category
            // cannot be deleted, so its `created_by` pinned the test profile
            // and refused `deleteTestUsers()` for every file after it.
            'tests/db/agency-service-registry.test.ts',
            'tests/db/capital-funding.test.ts',
            'tests/db/membership-settings.test.ts',
          ],
        },
      },
      {
        extends: true,
        test: {
          name: 'agency',
          environment: 'node',
          include: ['tests/db/agency-foundation.test.ts'],
          // Its own database, rebuilt from the migrations, because this suite
          // commits fixtures the rest of the database suite can see: a second
          // branch, a confirmed provider, and the float tills provisioned
          // against both. None of it can be cleaned up afterwards either —
          // `agency_provider_float_accounts` is append-only by trigger and
          // every reference to a branch is ON DELETE RESTRICT, which is the
          // schema behaving correctly.
          //
          // Keeping it here rather than in `db` is what makes the suite
          // honest: it needs two branches to prove that one branch cannot
          // reach the other's till, and it must not make another file's
          // single-branch assumption false to get them.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 30_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'agency-engine',
          environment: 'node',
          include: ['tests/db/agency-transaction-engine.test.ts'],
          // Its own database again, and for a stronger reason than the
          // foundation suite's: this one posts real journals. It funds float
          // and a till and then moves money through them, so any suite that
          // asserts a cash position, a trial balance or a ledger total would
          // be reading a book this one had written to. Sharing a database
          // would make those suites depend on file ordering, which is the
          // failure the foundation suite already hit once.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 60_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'agency-security',
          environment: 'node',
          include: ['tests/db/agency-security-closure.test.ts'],
          // Its own database, for the reason the other two agency projects
          // have one, and one more besides: this suite stages real races on
          // two open connections and commits them in a chosen order. A suite
          // sharing the database would see balances mid-race.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 90_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'agency-settlement',
          environment: 'node',
          include: ['tests/db/agency-settlement.test.ts'],
          // Its own database, like the other agency projects: this suite posts
          // real settlements and stages races on two connections, so a suite
          // sharing the database would read a book this one wrote to.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'agency-money',
          environment: 'node',
          include: [
            'tests/db/agency-money-foundation.test.ts',
            'tests/db/agency-money-commission.test.ts',
            'tests/db/agency-money-float.test.ts',
          ],
          // Its own database, like every other agency project. This suite
          // commits providers, agent lines and posted transactions, suspends
          // lines and changes service ceilings — all of it visible to anything
          // sharing the database, and none of it rollback-able.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'agency-cash-banking',
          environment: 'node',
          include: ['tests/db/agency-cash-banking.test.ts'],
          // Its own database, like every other agency project. This suite
          // commits posted bankings, reversals and a provider of its own, and
          // it funds the branch cash wallet by a quarter of a billion
          // shillings — a book any suite sharing the database would read.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'agency-staff',
          environment: 'node',
          include: ['tests/db/agency-account-staff.test.ts'],
          // Its own database, like every other agency project. This suite
          // commits providers, rosters, posted transactions and a float
          // model correction — all of it visible to anything sharing the
          // database, and none of it rollback-able.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'agency-banking-float',
          environment: 'node',
          include: ['tests/db/agency-banking-float.test.ts'],
          // Its own database, like every other agency project. This suite
          // commits four banking providers, four float accounts funded by
          // twenty million each, two posted float trades and a float-model
          // correction — and it asserts provider-level totals to the
          // shilling, which anything else writing an agency provider in the
          // same database would move.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'agency-commission-daily',
          environment: 'node',
          include: ['tests/db/agency-commission-daily.test.ts'],
          // Its own database, like every other agency project. It commits two
          // providers, posted transactions on three business dates, a payout
          // and a provider-level settlement, and it asserts commission totals
          // to the shilling — which anything else posting an agency
          // transaction in the same database would move.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'agency-provisioning',
          environment: 'node',
          include: ['tests/db/agency-provider-provisioning.test.ts'],
          // Its own database, like every other agency project, and for the
          // strongest version of their reason: this suite registers roughly
          // thirty providers, approves some of their terms, opens agent
          // accounts, approves float facilities and brings providers live.
          // A provider that is live is global state — the readiness gate and
          // the posting engine both read it — so any suite asserting that
          // the catalogue is provisional, or that a provider cannot post,
          // would pass or fail on file ordering if it shared this database.
          //
          // It also funds a till and posts real withdrawals, to measure the
          // approval threshold against the ledger rather than against the
          // column.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'agency-provider-categories',
          environment: 'node',
          include: ['tests/db/agency-provider-categories.test.ts'],
          // Its own database, for the same reason `agency-provisioning` has
          // one and a stronger version of it: this suite registers provider
          // categories and retires them. A category is global accounting
          // configuration — `agency_category_income_code()` reads it, and so
          // does every provider registration — so a suite asserting that the
          // seven baseline categories are the seven, or that a category is
          // offered, would pass or fail on file ordering if it shared a
          // database with this one.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'agency-services',
          environment: 'node',
          include: ['tests/db/agency-service-registry.test.ts'],
          // Phase 7, §5 and §11.8. Its own database, for exactly the reason
          // the two registry suites above have theirs, and the CI failure
          // that proved it: this suite registers provider categories to hang
          // its services off, and a committed category cannot be cleaned up —
          // a trigger refuses every DELETE on `agency_provider_categories`,
          // which is §8 behaving correctly. `agency_provider_categories
          // .created_by` is `on delete restrict`, so the category also pins
          // the test profile that wrote it, and the next file in the `db`
          // project to call `deleteTestUsers()` was refused the profile
          // delete. That left an active membership policy version behind as
          // well, and thirty-seven suites failed on the consequence rather
          // than on anything of their own. Isolated here, it pins only its
          // own database.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'payment-channels',
          environment: 'node',
          include: ['tests/db/payment-channels.test.ts'],
          // Its own database, for the reason above: this suite registers cash
          // account kinds and payment channels and retires them, and both are
          // global configuration — every payment form, every posting function
          // and `payment_method_cash_kind()` read them. A suite asserting
          // that the four baseline channels are the four would pass or fail
          // on file ordering if it shared a database with this one. It also
          // mints ledger accounts under new prefixes, which the trial-balance
          // and cash-position assertions elsewhere measure.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'dashboard-summary',
          environment: 'node',
          include: ['tests/db/dashboard-financial-summary.test.ts'],
          // Its own database, for the same reason as the suite below it: this
          // one disburses loans, takes repayments, pays expenses, introduces
          // capital and reverses several of those, then asserts identities
          // over the *whole* book — principal outstanding against GL 1200,
          // collected plus outstanding against what was ever expected. Both
          // directions of that sharing are a problem: another suite's loans
          // would be inside these identities, and these postings would be
          // inside another suite's cash position or trial balance.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'capital-funding',
          environment: 'node',
          include: ['tests/db/capital-funding.test.ts'],
          // Its own database: this suite credits equity and borrowings and
          // debits the branch bank account and till by tens of millions, and
          // it asserts the whole book's trial balance. Every suite that reads
          // a cash position, an equity figure or a trial balance would be
          // reading a book this one wrote to.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'shared-till',
          environment: 'node',
          include: ['tests/db/shared-till-concurrency.test.ts'],
          // Its own database: this suite disburses loans and posts payments,
          // and it stages lock contention on two connections. A suite sharing
          // the database would read a book this one wrote to.
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'seed',
          environment: 'node',
          include: ['tests/db/demo-seed.test.ts'],
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          // The seeder runs three times inside this suite, each a child
          // process applying a dated deposit history, so the budget is wider
          // than the database suite's.
          testTimeout: 180_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'seed-reuse',
          environment: 'node',
          include: ['tests/db/demo-borrower-reuse.test.ts'],
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          // Borrower reuse needs a database the synthetic seeder has never
          // touched: once the six scenario fee and deposit keys are spent on
          // synthetic clients, reuse correctly refuses to remap them. Hence a
          // separate project with its own rebuild rather than another file in
          // the `seed` one.
          //
          // It also builds a loan book first — two borrowers driven all the
          // way to disbursement — and then runs the seeder four times, so the
          // budget is wider again.
          testTimeout: 300_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'seed-member-loans',
          environment: 'node',
          include: ['tests/db/member-loan-demo-seed.test.ts'],
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          // The member loan demonstration publishes policy version 998.0 and
          // requires it to be the only version in force: a savings account is
          // frozen to the version it was opened under, so a second published
          // version would supersede the first and silently un-qualify every
          // account opened under it. Every membership suite in the `db`
          // project publishes its own version, and `seed` publishes 999.0, so
          // this needs a rebuild nobody else has written to.
          //
          // It builds a loan book first as well, and then runs the seeder
          // five times — three for the fixed point, two for the refusals — so
          // it gets the widest budget of the five projects.
          testTimeout: 400_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'seed-benefits',
          environment: 'node',
          include: ['tests/db/benefit-demo-seed.test.ts'],
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          // Polytos Phase 4. The benefit demonstration publishes policy
          // version 997.0 and requires it to be the only version in force,
          // for the reason `seed-member-loans` does: a savings account is
          // frozen to the version it was opened under, so a second published
          // version supersedes the first and silently un-qualifies every
          // account opened under it. It also back-dates the demonstration
          // memberships, which no other suite expects.
          //
          // It runs the seeder six times — three for the fixed point, three
          // for the refusals — each a child process, so it gets a budget as
          // wide as the member-loan suite's.
          testTimeout: 400_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'membership-settings',
          environment: 'node',
          include: ['tests/db/membership-settings.test.ts'],
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          // Polytos Phase 8. It returns every policy version to a draft and
          // the availability singleton to its shipped values, then configures
          // the business from there — which is global state no other suite
          // could survive sharing, the same reason the seeder suites and
          // `clean-slate` have projects of their own. A suite running beside
          // it would find its policy version retired mid-test.
          testTimeout: 180_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'withdrawal-fee-modes',
          environment: 'node',
          include: ['tests/db/withdrawal-fee-modes.acceptance.test.ts'],
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          // Integration, authorization §6. Decision OD-5's independent
          // acceptance, written by Track C against the correction Track B
          // made. Its own database and its own project for the same reason as
          // the provisioning and category suites: it commits providers, agent
          // lines and posted transactions and then reverses one, which is
          // global state no suite that counts providers or reads
          // `branch_cash_position` can tolerate.
          testTimeout: 180_000,
          hookTimeout: 180_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'clean-slate',
          environment: 'node',
          include: ['tests/db/clean-slate.test.ts'],
          globalSetup: ['./tests/helpers/db-global-setup.ts'],
          fileParallelism: false,
          // It truncates 62 tables and deletes every profile but one. That is
          // global state no other suite could survive sharing, which is the
          // same reason the four seeder suites above have projects of their
          // own. It builds a small loan book first — two loans driven to
          // disbursement and paid — then empties it and asserts the result, so
          // the budget is the database suite's rather than a seeder's.
          testTimeout: 180_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reportsDirectory: './coverage',
      include: ['lib/**/*.ts', 'config/**/*.ts', 'components/**/*.tsx'],
      exclude: ['lib/supabase/**', 'lib/data/**', '**/*.d.ts'],
    },
  },
});
