import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Static analysis of the migration files.
 *
 * These checks need no database, so they run in CI on every commit and catch
 * the mistakes that are easiest to make and most expensive to discover later:
 * a table added without Row Level Security, a money column declared as a
 * float, a `USING (true)` policy on financial data, a function missing its
 * `search_path` lock.
 *
 * `tests/db/` verifies the same properties against a real database. This file
 * is the fast gate; that one is the authoritative one.
 */

const MIGRATIONS_DIR = join(process.cwd(), 'supabase', 'migrations');

const migrationFiles = readdirSync(MIGRATIONS_DIR)
  .filter((name) => name.endsWith('.sql'))
  .sort();

const migrations = migrationFiles.map((name) => ({
  name,
  sql: readFileSync(join(MIGRATIONS_DIR, name), 'utf8'),
}));

const allSql = migrations.map((migration) => migration.sql).join('\n');

/** Strip `--` line comments so prose in a comment never matches a check. */
function withoutComments(sql: string): string {
  return sql.replace(/--[^\n]*/g, '');
}

/**
 * Strip comments AND single-quoted string literals.
 *
 * Needed for the column-type checks: the seeded company name is literally
 * 'Money Lending Management System', which would otherwise look like a column
 * declared with the `money` type.
 */
function declarationsOnly(sql: string): string {
  return withoutComments(sql).replace(/'(?:[^']|'')*'/g, "''");
}

const executableSql = withoutComments(allSql);

/** Tables created across all migrations, in the `public` schema. */
const createdTables = [...executableSql.matchAll(/create\s+table\s+public\.(\w+)/gi)].map(
  (match) => match[1]!,
);

describe('migration discipline', () => {
  it('has migrations to check', () => {
    expect(migrationFiles.length).toBeGreaterThan(0);
  });

  it('names every migration with a sortable timestamp prefix', () => {
    // The Supabase CLI applies migrations in filename order, so the prefix is
    // what guarantees `profiles` exists before `user_roles` references it.
    for (const name of migrationFiles) {
      expect(name, name).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
    }
  });

  it('gives every migration a distinct timestamp, so the order is unambiguous', () => {
    const timestamps = migrationFiles.map((name) => name.slice(0, 14));
    expect(new Set(timestamps).size).toBe(timestamps.length);
  });

  it('declares every table before it is referenced by a foreign key', () => {
    const seen = new Set<string>();

    for (const { name, sql } of migrations) {
      const body = withoutComments(sql);

      for (const match of body.matchAll(/create\s+table\s+public\.(\w+)/gi)) {
        seen.add(match[1]!);
      }

      for (const match of body.matchAll(/references\s+public\.(\w+)\s*\(/gi)) {
        const target = match[1]!;
        expect(
          seen.has(target),
          `${name} references public.${target} before it exists`,
        ).toBe(true);
      }
    }
  });
});

describe('row level security', () => {
  it('enables RLS on every table created', () => {
    // A table without RLS is readable by any signed-in user via the REST API,
    // regardless of what the application does.
    for (const table of createdTables) {
      expect(
        executableSql,
        `public.${table} is missing "alter table ... enable row level security"`,
      ).toMatch(
        new RegExp(
          `alter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security`,
          'i',
        ),
      );
    }
  });

  it('revokes default privileges from anon and authenticated on every table', () => {
    // Supabase grants broad table privileges to these roles by default, so RLS
    // alone is one control; revoking the grant is an independent second.
    for (const table of createdTables) {
      expect(
        executableSql,
        `public.${table} does not revoke privileges from anon/authenticated`,
      ).toMatch(
        new RegExp(
          `revoke\\s+[\\s\\S]{0,80}?on\\s+table\\s+public\\.${table}\\s+from`,
          'i',
        ),
      );
    }
  });

  it('uses USING (true) only on the non-sensitive lookup tables', () => {
    // A permissive policy on financial or personal data would defeat the
    // entire security model, so each one is enumerated deliberately.
    // The first three are vocabulary: role names, capability names, and which
    // role grants which. None holds personal or financial data, and none says
    // anything about a particular person.
    //
    // Phase 13 adds the guarantor undertaking, which is the business's own
    // published document and names nobody. The people most entitled to
    // re-read it are the guarantors who signed it — who hold a borrower's
    // portal login and nothing more — so gating it on a staff capability
    // would hide a contract from the person bound by it.
    //
    // Polytos Phase 4 adds two more vocabularies, and they belong here for
    // exactly the reason the first three do: one is a list of words for family
    // relationships, the other a list of document names. Neither names a
    // person or an amount, and every beneficiary and claim form has to render
    // both.
    //
    // `beneficiary_relationships.condolence_eligible` is the only column on
    // either that carries a *rule*, and it is NULL on every row — the client
    // has not defined an eligible family member — so reading the table
    // discloses no entitlement either.
    //
    // Polytos Phase 7, F17 adds the two payment registers, and they belong
    // here for the reason the first three do. `payment_channels` *is* the
    // payment-method dropdown and `cash_account_kinds` *is* the word on the
    // face of every cash account, so a staff capability on either would hide
    // a channel's name from a cashier entitled to take money through it —
    // and from the member reading their own receipt in the portal, who holds
    // a borrower's login and nothing more.
    //
    // Neither row says anything confidential: a code, a display name, a
    // description, which cash kind the money lands in, and three booleans
    // about how an account of that kind is opened. The figures that *are*
    // sensitive were deliberately kept out of them — the low-balance floors
    // live in `finance_low_balance_thresholds`, gated on `settings:view`,
    // and the change history in `payment_registry_revisions`, gated on
    // `finance:settings`. Splitting them is what lets this one be open.
    //
    // Neither carries a write policy, here or anywhere: a registration is a
    // SECURITY DEFINER function that checks `finance:settings`.
    const PERMITTED = new Set([
      'roles',
      'permissions',
      'role_permissions',
      'guarantor_consent_terms',
      'beneficiary_relationships',
      'benefit_document_kinds',
      'cash_account_kinds',
      'payment_channels',
    ]);

    const policies = [
      ...executableSql.matchAll(
        /create\s+policy\s+(\w+)\s+on\s+public\.(\w+)([\s\S]*?);/gi,
      ),
    ];

    for (const [, policyName, table, body] of policies) {
      if (/using\s*\(\s*true\s*\)/i.test(body ?? '')) {
        expect(
          PERMITTED.has(table!),
          `policy ${String(policyName)} on public.${String(table)} uses USING (true)`,
        ).toBe(true);
      }
    }
  });

  it('gates every policy on personal or financial data behind a capability', () => {
    // Phase 1 left these default-deny. Phase 2 opens them, and the rule is
    // that each policy must be conditional on a capability or on the caller's
    // own identity — never simply on being signed in.
    //
    // Routing through `user_has_permission` / `current_profile_id` is also what
    // makes disabling an account take effect at once: both resolve only active
    // profiles, so a still-valid token stops granting anything.
    const SENSITIVE = [
      'profiles',
      'user_roles',
      'company_settings',
      'business_settings',
      'audit_log',
      'repayment_frequencies',
    ];

    const policies = [
      ...executableSql.matchAll(
        /create\s+policy\s+(\w+)\s+on\s+public\.(\w+)([\s\S]*?);/gi,
      ),
    ];

    let checked = 0;

    for (const [, policyName, table, body] of policies) {
      if (!SENSITIVE.includes(table!)) continue;
      checked += 1;

      expect(
        /user_has_permission|current_profile_id|is_active/.test(body ?? ''),
        `policy ${String(policyName)} on public.${String(table)} is not gated on a capability or on the caller's own identity`,
      ).toBe(true);
    }

    // Guards against the matcher silently finding nothing and passing.
    expect(checked).toBeGreaterThan(5);
  });

  it('leaves the reference tables default-deny, with no policy at all', () => {
    // Nothing reads these from a session: references are issued by
    // next_reference(), which runs as service_role. Opening them would reveal
    // how many clients and loans exist.
    for (const table of ['reference_formats', 'reference_sequences']) {
      expect(
        executableSql,
        `public.${table} has a policy, but nothing should read it from a session`,
      ).not.toMatch(
        new RegExp(`create\\s+policy\\s+\\w+\\s+on\\s+public\\.${table}`, 'i'),
      );
    }
  });

  it('writes no policy that would let a user grant themselves a capability', () => {
    // The permission matrix is migration-managed. A user who could write it
    // could grant themselves anything, so neither table may have a write
    // policy of any kind.
    for (const table of ['permissions', 'role_permissions']) {
      for (const command of ['insert', 'update', 'delete']) {
        expect(
          executableSql,
          `public.${table} has an ${command.toUpperCase()} policy`,
        ).not.toMatch(
          new RegExp(
            `create\\s+policy\\s+\\w+\\s+on\\s+public\\.${table}\\s+for\\s+${command}`,
            'i',
          ),
        );
      }
    }
  });

  it('scopes every policy to a named role rather than leaving it open', () => {
    const policies = [
      ...executableSql.matchAll(
        /create\s+policy\s+(\w+)\s+on\s+public\.(\w+)([\s\S]*?);/gi,
      ),
    ];

    expect(policies.length).toBeGreaterThan(0);

    for (const [, policyName, , body] of policies) {
      expect(body ?? '', `policy ${String(policyName)} has no TO clause`).toMatch(
        /\bto\s+(authenticated|anon|service_role)/i,
      );
    }
  });
});

describe('column type discipline', () => {
  it('never stores money in a floating-point or locale-dependent type', () => {
    // 0.1 + 0.2 !== 0.3. Interest on a reducing balance compounds the error.
    // `money` is worse again: its output depends on the server's lc_monetary.
    for (const { name, sql } of migrations) {
      const body = declarationsOnly(sql);
      // Each alternative is bounded on both sides. `\breal` alone matched
      // `realised_amount` in the Phase 14 collateral table — a column name,
      // not a type, and the kind of false positive that teaches people to
      // rename honest columns to appease a regular expression.
      expect(body, `${name} uses a float type`).not.toMatch(
        /\b(real|double\s+precision|float4|float8|float)\b/i,
      );
      expect(body, `${name} uses the money type`).not.toMatch(/\bmoney\b/i);
    }
  });

  it('declares every amount column as bigint', () => {
    const amountColumns = [...executableSql.matchAll(/^\s*(\w*amount\w*)\s+(\w+)/gim)];

    expect(amountColumns.length).toBeGreaterThan(0);

    for (const [, column, type] of amountColumns) {
      expect(type?.toLowerCase(), `${String(column)} should be bigint`).toBe('bigint');
    }
  });

  it('declares every rate column as an integer of basis points', () => {
    const rateColumns = [...executableSql.matchAll(/^\s*(\w+_bps)\s+(\w+)/gim)];

    expect(rateColumns.length).toBeGreaterThan(0);

    for (const [, column, type] of rateColumns) {
      expect(type?.toLowerCase(), `${String(column)} should be integer`).toBe('integer');
    }
  });

  it('never uses timestamp without time zone', () => {
    // A bare `timestamp` means "whatever zone the reader assumes", which is
    // how a repayment gets filed against the wrong day.
    for (const { name, sql } of migrations) {
      const body = declarationsOnly(sql);
      expect(body, `${name} uses timestamp without time zone`).not.toMatch(
        /\btimestamp\s+without\s+time\s+zone\b/i,
      );
      // `timestamp` not followed by `tz` or `with time zone`.
      expect(body, `${name} uses a bare timestamp`).not.toMatch(
        /\btimestamp\b(?!tz)(?!\s+with\s+time\s+zone)/i,
      );
    }
  });

  it('records a creation instant on every table, and updated_at where the row is mutable', () => {
    /**
     * Two tables name their creation timestamp for the event it records,
     * which is clearer than a generic `created_at`:
     *
     *   audit_log.occurred_at  — when the audited action happened
     *   user_roles.granted_at  — when the role was granted
     */
    const CREATION_COLUMN: Readonly<Record<string, string>> = {
      audit_log: 'occurred_at',
      user_roles: 'granted_at',
      // Phase 4 snapshots record when they were *captured*, which is the fact
      // that matters about them: the moment the business fixed what it relied
      // on. `created_at` would be the same instant under a vaguer name.
      loan_client_snapshots: 'captured_at',
      loan_guarantor_snapshots: 'captured_at',
      loan_identity_snapshots: 'captured_at',
      // Phase 5. The row *is* the generation record, so its creation instant
      // is the moment the schedule was generated. `created_at` alongside
      // `generated_at` would be two columns holding one value, which is how
      // they eventually come to disagree.
      loan_schedules: 'generated_at',
      // Phase 12, for the same reason as the Phase 4 snapshots: the row
      // records the moment the product's terms were fixed onto the loan.
      loan_product_snapshots: 'captured_at',
      // Phase 15. A notification *is* the record that something occurred, and
      // a read receipt is the record that somebody read it, so in both cases
      // the creation instant already has a name that says what it means. A
      // `created_at` beside either would be two columns holding one value,
      // which is how they eventually come to disagree.
      notifications: 'occurred_at',
      notification_reads: 'read_at',
      // The legacy cutover. The row *is* the record that a source row was
      // imported, so its creation instant already has a name that says what it
      // means. A `created_at` beside `imported_at` would be two columns holding
      // one value, which is how they eventually come to disagree.
      legacy_loan_imports: 'imported_at',
      // F3. The row *is* the record that an agreed contractual total was
      // applied to a loan, so its creation instant already has a name that
      // says what it means. A `created_at` beside `recorded_at` would be two
      // columns holding one value.
      loan_agreed_total_variances: 'recorded_at',
      // F1 and F2. The same reasoning. The row *is* the record that a loan
      // record was withdrawn, or that an existing agreement was taken on, so
      // its creation instant is the instant that happened and already has a
      // name that says so.
      loan_restatements: 'restated_at',
      loan_take_ons: 'taken_on_at',
      // F6. The same reasoning again: the row *is* the record that two client
      // files were declared one person, so its creation instant is the instant
      // that happened.
      client_merges: 'merged_at',
      // Polytos Phase 1. The row *is* the record that a membership changed
      // status, so its creation instant already has a name that says what it
      // means. A `created_at` beside `occurred_at` would be two columns
      // holding one value, which is how they eventually come to disagree.
      membership_status_history: 'occurred_at',
      // Polytos Phase 3, for the same reason as the Phase 4 and Phase 12
      // snapshots: the row records the moment the business fixed what it
      // relied on. A `created_at` beside `captured_at` would be two columns
      // holding one value.
      member_loan_eligibility_snapshots: 'captured_at',
      // Polytos Phase 3. The row *is* the record that savings were pledged,
      // so its creation instant already has a name that says what it means.
      member_loan_savings_pledges: 'pledged_at',
      // Polytos Phase 7. The row *is* the record that a provider category was
      // changed, so its creation instant already has a name that says what it
      // means. A `created_at` beside `changed_at` would be two columns holding
      // one value, which is how they eventually come to disagree.
      agency_provider_category_revisions: 'changed_at',
      // Polytos Phase 7, F17, for the same reason: the row *is* the record
      // that a cash kind, a payment channel or a low-balance floor was
      // changed. One table for all three registries, so one audit trail
      // rather than three to keep in step.
      payment_registry_revisions: 'changed_at',
      // Polytos Phase 4, for the same reason as the Phase 3, 4 and 12
      // snapshots: the row records the moment the business fixed what it
      // relied on to decide a benefit. A `created_at` beside `captured_at`
      // would be two columns holding one value.
      benefit_assessment_snapshots: 'captured_at',
      // Polytos Phase 4. The row *is* the record that an attendance entry was
      // corrected, so its creation instant already has a name that says what
      // it means.
      meeting_attendance_corrections: 'corrected_at',
    };

    /**
     * Tables with no `updated_at`, because a row is never edited in place:
     *
     *   audit_log   append-only; UPDATE is blocked by trigger and privilege.
     *   user_roles  the primary key is (profile_id, role_key), so there is no
     *               non-key column to change — a role is granted or revoked,
     *               never amended.
     *   client_remarks
     *               append-only, like audit_log: UPDATE is refused by a
     *               statement-level trigger and the privilege is not granted.
     *               A mistake is corrected by appending a retraction, so an
     *               `updated_at` column would be a timestamp that can never
     *               advance — worse than absent, because it would imply the
     *               row can be edited.
     *
     * Note that membership here is asserted in both directions: an excluded
     * table must *not* carry the column, so this set cannot be used to excuse
     * a table that simply forgot it.
     */
    const NO_UPDATED_AT = new Set([
      // Phase 4A. The agency transaction's own trail, for the reason every
      // append-only table here carries: UPDATE, DELETE and TRUNCATE are all
      // refused by statement-level trigger and the privilege is not granted,
      // so an `updated_at` would be a timestamp that can never advance —
      // worse than absent, because it would imply the row can be edited.
      'agency_transaction_audit_log',
      // Polytos policy update. Three more append-only tables, for the reason
      // every one above is: UPDATE is refused by trigger and the privilege is
      // not granted, so an `updated_at` would be a timestamp that can never
      // advance.
      //
      //   - a governing-policy assignment is the record that terms changed on
      //     a date. If it could be edited, "what governed this member in
      //     November" would be answerable differently in December, which is
      //     the one thing the whole transition design exists to prevent;
      //   - a carry-forward says an unpaid instalment moved onto a later
      //     month's list. Editing one would rewrite a collection history;
      //   - a death confirmation is another member's statement. It is closed
      //     entirely once the claim is approved.
      'membership_policy_assignments',
      'loan_installment_carry_forwards',
      'benefit_death_confirmations',
      'audit_log',
      'user_roles',
      'role_permissions',
      'client_remarks',
      // Phase 10. A journal line is never edited: UPDATE and DELETE are both
      // refused by trigger and the privilege is not granted. A posting is
      // corrected by a contra entry, so an `updated_at` here would be a
      // timestamp that can never advance. Its parent `journal_entries` does
      // carry one, because being reversed stamps a column on it.
      'journal_lines',
      // Phase 4. All four are append-only in the same way audit_log is:
      // UPDATE is refused by a statement-level trigger and the privilege is
      // not granted. A snapshot that could be edited would not be a snapshot,
      // and a contractual breakdown that could be edited would not be a
      // contract — so an `updated_at` on any of them would be a timestamp
      // that can never advance.
      'loan_periods',
      'loan_client_snapshots',
      'loan_guarantor_snapshots',
      'loan_identity_snapshots',
      // Phase 5, for the same reason. A collection plan that could be edited
      // in place would not be a plan the borrower agreed to, and arrears must
      // never rewrite it — Phase 7 records arrears separately.
      'loan_schedules',
      'loan_installments',
      // Phase 6. The payment ledger. `loan_payments` does take one permitted
      // UPDATE — the reversal stamp — but it is not an *edit*: nothing already
      // recorded changes, and the reversal carries its own
      // `reversed_at`, which is a more precise timestamp than a generic
      // `updated_at` would be. Allocations take no UPDATE at all.
      'loan_payments',
      'payment_allocations',
      // Phase 7. A penalty is append-only with no permitted UPDATE at all:
      // the charge, its basis, its rate and its dates are fixed when it is
      // created, and `applied_at` records when. An `updated_at` would be a
      // column that can never advance.
      'loan_penalties',
      // Phase 12. The terms a loan was approved under, append-only in
      // exactly the way the Phase 4 snapshots are: UPDATE and DELETE are
      // both refused by trigger. A product repriced next month must not be
      // able to rewrite an agreement, so a column implying the row can be
      // edited would be a lie.
      'loan_product_snapshots',
      // Phase 12. A membership row, like `user_roles`: the primary key is
      // (product_id, branch_id), so there is no non-key column to amend. A
      // product is offered at a branch or it is not.
      'loan_product_branches',
      // Phase 14. Append-only in exactly the way `client_remarks` is: UPDATE
      // and DELETE are refused outright by statement-level trigger, and a
      // mistake is corrected by appending a correction that points at the
      // entry it supersedes. An `updated_at` would be a column that can never
      // advance, and worse, one that implies the note can be reworded after
      // the loan goes bad — which is precisely what the table exists to
      // prevent.
      'loan_recovery_actions',
      // Phase 15. Both append-only, and neither has anything an update could
      // change: a notification records what happened and a receipt records
      // that it was read. Nothing un-happens and nobody un-reads.
      'notifications',
      'notification_reads',
      // Polytos Phase 1. Append-only in exactly the way `audit_log` is:
      // UPDATE and DELETE are refused by statement-level trigger and the
      // privilege is never granted. The lifecycle is what happened; nothing
      // un-happens, so an `updated_at` here would be a column that can never
      // advance.
      'membership_status_history',
      // Polytos Phase 2. The savings subledger, append-only for the same
      // reason and more strictly: UPDATE is refused by statement-level
      // trigger *and* no privilege is granted for it to anybody. A deposit
      // happened for an amount on a date; a correction is a contra row with
      // its own contra journal, not an edit. An `updated_at` here would
      // imply a movement can be amended, which is the one thing the table
      // exists to make impossible.
      'savings_transactions',
      // Polytos Phase 3. The evidence a member loan was approved on,
      // append-only in exactly the way the Phase 4 and Phase 12 snapshots
      // are: UPDATE and DELETE are both refused by trigger. A later deposit,
      // withdrawal or policy change must not be able to rewrite what the
      // business relied on, so a column implying the row can be edited would
      // be a lie.
      'member_loan_eligibility_snapshots',
      // Polytos Phase 3. Every figure on a pledge is immutable by trigger and
      // the release is write-once, with its own `released_at` — a more precise
      // timestamp than a generic `updated_at`, which would imply the pledged
      // amount itself can be amended.
      'member_loan_savings_pledges',
      // Polytos Phase 4. The beneficiary's own identity: UPDATE and DELETE
      // are both refused by trigger, and no privilege is granted for either.
      // A beneficiary's name or telephone number is not corrected in place —
      // a change is a *new* record that supersedes this one, which is what
      // keeps a payment made on the old details explicable. An `updated_at`
      // here would be a column that can never advance, and worse, one that
      // implied the payment instruction could be edited.
      'member_beneficiary_identities',
      // Polytos Phase 4. The assessment a claim was decided on, append-only
      // in exactly the way the Phase 3 and Phase 4 snapshots are, and the
      // correction history beside the attendance register, append-only in
      // exactly the way `client_remarks` is. A snapshot that could be edited
      // would not be a snapshot, and a correction history that could be
      // edited would make every corrected entry unexplainable.
      'benefit_assessment_snapshots',
      'meeting_attendance_corrections',
      // Polytos Phase 7, F16. A provider category's revision history is the
      // evidence of what the accounting configuration was when a transaction
      // posted against it, so UPDATE and DELETE are both refused by trigger
      // and neither privilege is granted. An `updated_at` would be a column
      // that can never advance — and worse, one implying the history itself
      // could be corrected.
      'agency_provider_category_revisions',
      // Polytos Phase 7, F17, for the same reason. The one revision table
      // behind all three payment registers: it is the evidence of which
      // channel a stored `payment_method` named, and of what a cash kind's
      // floor was, when a payment posted. UPDATE and DELETE are refused by
      // trigger and neither privilege is granted.
      'payment_registry_revisions',
      // The legacy cutover, for the same reason. This row is the provenance of
      // one imported loan and the fingerprint a repeat import is checked
      // against. A re-import with the same figures is a no-op and one with
      // different figures is refused, so the row is never rewritten: UPDATE and
      // DELETE are refused by trigger and neither privilege is granted.
      'legacy_loan_imports',
      // F3, for the same reason. The row is the evidence of which figures the
      // business agreed, what the calculation said, which tolerance applied
      // and who authorised a difference beyond it, at the moment the loan was
      // approved. UPDATE and DELETE are refused by trigger and neither
      // privilege is granted, so an `updated_at` would be a column that can
      // never advance — and one implying the agreement could be restated
      // here rather than through a restatement of its own.
      'loan_agreed_total_variances',
      // F1 and F2. Append-only correction registers, for the same reason: a
      // register of what was corrected is history. UPDATE and DELETE are
      // refused by trigger and neither privilege is granted, so an
      // `updated_at` would be a column that can never advance.
      'loan_restatements',
      'loan_take_ons',
      // F6. The client merge register, for the same reason.
      'client_merges',
      // Direct membership registration. The row is the evidence that a member
      // paid their registration fee before this system existed: an amount, a
      // date, and where in the previous register it was read from. UPDATE and
      // DELETE are refused by trigger and neither privilege is granted, so an
      // `updated_at` would be a column that can never advance — and one
      // implying the evidence could be edited rather than the membership
      // withdrawn and recorded again.
      'membership_fee_carryovers',
    ]);

    for (const table of createdTables) {
      const definition = new RegExp(
        `create\\s+table\\s+public\\.${table}\\s*\\(([\\s\\S]*?)\\n\\);`,
        'i',
      ).exec(executableSql)?.[1];

      expect(definition, `could not parse public.${table}`).toBeDefined();

      const creationColumn = CREATION_COLUMN[table] ?? 'created_at';

      expect(definition, `public.${table} is missing ${creationColumn}`).toMatch(
        new RegExp(`${creationColumn}\\s+timestamptz\\s+not\\s+null`, 'i'),
      );

      if (NO_UPDATED_AT.has(table)) {
        expect(definition, `public.${table} should not carry updated_at`).not.toMatch(
          /updated_at\s+timestamptz/i,
        );
        continue;
      }

      expect(definition, `public.${table} is missing updated_at`).toMatch(
        /updated_at\s+timestamptz\s+not\s+null/i,
      );
    }
  });

  it('attaches the updated_at trigger to every table that has the column', () => {
    for (const table of createdTables) {
      const definition = new RegExp(
        `create\\s+table\\s+public\\.${table}\\s*\\(([\\s\\S]*?)\\n\\);`,
        'i',
      ).exec(executableSql)?.[1];

      if (definition === undefined || !/updated_at\s+timestamptz/i.test(definition)) {
        continue;
      }

      // reference_sequences is maintained solely by next_reference(), which
      // sets updated_at itself; no other writer exists.
      if (table === 'reference_sequences') continue;

      expect(
        executableSql,
        `public.${table} has updated_at but no trigger to maintain it`,
      ).toMatch(
        new RegExp(
          `create\\s+trigger\\s+\\w+\\s+before\\s+update\\s+on\\s+public\\.${table}[\\s\\S]{0,160}?set_updated_at`,
          'i',
        ),
      );
    }
  });
});

describe('function discipline', () => {
  it('locks search_path on every function', () => {
    // Without this, a caller can prepend their own schema and make the
    // function resolve `profiles` to a table they control — a privilege
    // escalation route in any SECURITY DEFINER function.
    const functions = [
      ...executableSql.matchAll(
        /create\s+or\s+replace\s+function\s+(public\.\w+)\(([^)]*)\)\s*returns([^$]*?)\sas\s+\$\$/gi,
      ),
    ];

    expect(functions.length).toBeGreaterThan(0);

    for (const [, functionName, , preamble] of functions) {
      expect(preamble ?? '', `${String(functionName)} does not set search_path`).toMatch(
        /set\s+search_path\s*=\s*''/i,
      );
    }
  });

  it('revokes EXECUTE from PUBLIC on every SECURITY DEFINER function', () => {
    // PostgreSQL grants EXECUTE to PUBLIC by default, so a privileged function
    // is callable by `anon` unless that grant is explicitly removed.
    const definerFunctions = [
      ...executableSql.matchAll(
        /create\s+or\s+replace\s+function\s+public\.(\w+)\(([^)]*)\)\s*returns[^$]*?security\s+definer/gi,
      ),
    ].map((match) => match[1]!);

    expect(definerFunctions.length).toBeGreaterThan(0);

    for (const functionName of new Set(definerFunctions)) {
      expect(
        executableSql,
        `public.${functionName} is SECURITY DEFINER but does not revoke EXECUTE from public`,
      ).toMatch(
        new RegExp(
          `revoke\\s+(all|execute)[\\s\\S]{0,40}?on\\s+function\\s+public\\.${functionName}\\s*\\([\\s\\S]{0,200}?\\)\\s+from\\s+public`,
          'i',
        ),
      );
    }
  });
});

describe('audit log immutability', () => {
  it('blocks UPDATE, DELETE and TRUNCATE by trigger', () => {
    for (const operation of ['update', 'delete', 'truncate']) {
      expect(
        executableSql,
        `audit_log does not reject ${operation.toUpperCase()}`,
      ).toMatch(
        new RegExp(
          `create\\s+trigger\\s+\\w+\\s+before\\s+${operation}\\s+on\\s+public\\.audit_log[\\s\\S]{0,160}?reject_mutation`,
          'i',
        ),
      );
    }
  });

  it('also revokes those privileges, including from service_role', () => {
    // The privileged key exists for legitimate administration; rewriting the
    // audit trail is not that.
    expect(executableSql).toMatch(
      /revoke\s+update,\s*delete,\s*truncate\s+on\s+table\s+public\.audit_log\s+from[\s\S]{0,80}?service_role/i,
    );
  });
});

describe('seed data', () => {
  it('seeds required baseline data idempotently', () => {
    const seed = migrations.find((migration) => migration.name.includes('seed'));
    expect(seed).toBeDefined();

    const inserts = [
      ...withoutComments(seed!.sql).matchAll(/insert\s+into\s+public\.(\w+)/gi),
    ];
    expect(inserts.length).toBeGreaterThan(0);

    // Re-running against a database that already holds the rows must be a
    // no-op, not an error.
    const onConflictCount = [...withoutComments(seed!.sql).matchAll(/on\s+conflict/gi)]
      .length;
    expect(onConflictCount).toBe(inserts.length);
  });

  it('seeds no personal data and no financial history', () => {
    // Nothing that could be mistaken for production data.
    const seed = migrations.find((migration) => migration.name.includes('seed'))!;
    const seeded = [
      ...withoutComments(seed.sql).matchAll(/insert\s+into\s+public\.(\w+)/gi),
    ].map((match) => match[1]);

    for (const table of seeded) {
      expect([
        'roles',
        'repayment_frequencies',
        'reference_formats',
        'company_settings',
        'business_settings',
        // Phase 2: the capability vocabulary and the role-to-capability map.
        'permissions',
        'role_permissions',
      ]).toContain(table);
    }
  });
});

describe('types stay in step with the schema', () => {
  it('declares every created table in types/database.types.ts', () => {
    // Generated types are regenerated after each migration; this catches the
    // case where that was forgotten.
    const types = readFileSync(join(process.cwd(), 'types', 'database.types.ts'), 'utf8');

    for (const table of createdTables) {
      expect(types, `types/database.types.ts is missing ${table}`).toMatch(
        new RegExp(`^\\s{6}${table}:\\s*\\{`, 'm'),
      );
    }
  });

  it('declares every created view in types/database.types.ts', () => {
    // Phase 6 introduced the first views. They carry money, so the generated
    // types matter as much as a table's: a view the types do not know about is
    // one the data layer reaches with `any`-shaped rows.
    const types = readFileSync(join(process.cwd(), 'types', 'database.types.ts'), 'utf8');

    const createdViews = [
      ...executableSql.matchAll(/create\s+view\s+public\.(\w+)/gi),
    ].map((match) => match[1]!);

    expect(createdViews.length).toBeGreaterThan(0);

    for (const view of createdViews) {
      expect(types, `types/database.types.ts is missing the view ${view}`).toMatch(
        new RegExp(`^\\s{6}${view}:\\s*\\{`, 'm'),
      );
    }
  });

  it('sets security_invoker on every view it creates', () => {
    // The migration-level half of the database assertion in
    // `tests/db/security.test.ts`. A view without it runs as its owner and
    // bypasses every policy on the tables beneath it, so the words have to be
    // in the migration as well as the catalogue.
    const statements = [
      ...executableSql.matchAll(/create\s+view\s+public\.(\w+)([\s\S]*?)\sas\s/gi),
    ];

    expect(statements.length).toBeGreaterThan(0);

    for (const [, name, preamble] of statements) {
      expect(preamble ?? '', `view ${String(name)} must set security_invoker`).toMatch(
        /security_invoker\s*=\s*true/i,
      );
    }
  });

  it('states security_invoker on every view it replaces', () => {
    // `create or replace view` does NOT carry the old view's reloptions
    // forward: replace a caller-scoped reporting view without repeating the
    // clause and it comes back as a definer view, readable past the reader's
    // own row-level policies. The test above reads only `create view`, so a
    // migration that rewrites an existing view went unread — which is how
    // nine reporting views were silently turned into definer views and had to
    // be caught by `scripts/check-database-security.mjs` instead.
    //
    // A replacement must therefore say what it is. `= off` is allowed,
    // because `company_identity` is deliberately a definer view; silence is
    // not, because silence is indistinguishable from forgetting.
    const statements = [
      ...executableSql.matchAll(
        /create\s+or\s+replace\s+view\s+public\.(\w+)([\s\S]*?)\sas\s/gi,
      ),
    ];

    expect(statements.length).toBeGreaterThan(0);

    for (const [, name, preamble] of statements) {
      expect(
        preamble ?? '',
        `replacing view ${String(name)} must state security_invoker explicitly`,
      ).toMatch(/security_invoker\s*=\s*(?:true|off)/i);
    }
  });

  it('declares every function in types/database.types.ts', () => {
    const types = readFileSync(join(process.cwd(), 'types', 'database.types.ts'), 'utf8');

    const functionNames = new Set(
      [
        ...executableSql.matchAll(/create\s+or\s+replace\s+function\s+public\.(\w+)\(/gi),
      ].map((match) => match[1]!),
    );

    // A function a later migration drops is no longer in the schema, so the
    // generated types correctly omit it — and the migration that created it
    // stays as it was, because an applied migration is history.
    //
    // `executableSql` is the migrations concatenated in order, so a drop is
    // always seen after the create it removes. Were the order reversed, the
    // re-create would be the current state and excluding it here would hide a
    // genuine omission; nothing in the project does that, and an out-of-order
    // pair would fail against the live database long before this test.
    for (const match of executableSql.matchAll(
      /drop\s+function\s+(?:if\s+exists\s+)?public\.(\w+)\s*\(/gi,
    )) {
      functionNames.delete(match[1]!);
    }

    // Trigger functions are not callable over the API and are not generated.
    const TRIGGER_FUNCTIONS = new Set([
      // The legacy cutover. Five guards, each enforcing an invariant that spans
      // two tables or two statements and so cannot be a CHECK: only the import
      // may mark a client as carried over, and the mark is immutable after; an
      // incomplete profile takes no new loan while repayment and closure stay
      // open; only the import may write an opening paid-to-date; a carried-over
      // loan's disbursement stamps are frozen; and a loan cannot carry both a
      // disbursement entry and a carried-over opening entry. None is reachable
      // by a signed-in user — a trigger fires as the table owner, so the
      // default EXECUTE grant is revoked.
      'clients_guard_legacy_provenance',
      'loans_require_complete_client_profile',
      'loan_payments_guard_legacy_opening',
      // F2. The invariant the one-opening-per-loan unique index used to
      // approximate, now that an opening position can carry a loan's dated
      // historical collections rather than one aggregate: a loan's
      // carried-over records cannot total more than the loan ever owed. It
      // spans two tables, so it cannot be a CHECK.
      'loan_payments_assert_carried_over_total',
      'disburse_loan_legacy_guard',
      'journal_entries_assert_one_opening',
      // Direct membership registration. Three guards of the same kind, each
      // enforcing an invariant that spans two tables and so cannot be a
      // CHECK: a carried-over fee is derived from its membership and refused
      // where one was already taken at the counter; a counter receipt is
      // refused where one was carried over; and an opening savings balance is
      // refused to any writer but `open_member_savings_balance()`. Each fires
      // as the table owner and is revoked from every exposed role.
      'membership_fee_carryovers_stamp',
      'membership_fee_carryovers_append_only',
      'audit_membership_fee_carryover',
      'membership_fee_receipts_refuse_after_carryover',
      'savings_transactions_guard_opening',
      // Phase 4A. Three agency guards, each enforcing an invariant that spans
      // two tables and so cannot be a CHECK: a float till's ledger account
      // really is agency float and really belongs to the branch claiming it; a
      // provider's income account really is a postable 4500-series account;
      // and a transaction's type, till and payable really are the ones its
      // provider registered. None is reachable by a signed-in user — a trigger
      // fires as the table owner, so the default EXECUTE grant is revoked.
      'agency_float_account_guard',
      'agency_provider_accounts_guard',
      'agency_transaction_guard',
      'agency_transaction_live_readiness_guard',
      // Phase 4C. Two more of the same kind: each asserts that a
      // denormalised provider and branch agree with the till's own
      // registration, which spans two tables and so cannot be a CHECK.
      // Neither is reachable by a signed-in user — a trigger fires as the
      // table owner and needs no EXECUTE grant.
      'agency_float_replenishment_guard',
      'agency_float_reconciliation_guard',
      'notify_low_float',
      // Phase 4D. Two triggers that keep the verification revision: one
      // counts changes to the figures, the other records the version the
      // second officer was handed. Both fire as the table owner and are
      // revoked from every exposed role, so neither is callable over the API.
      // Phase 7, F16. Four guards on the provider-category registry: the two
      // accounting accounts really are an active, postable 4500-series income
      // account and 2200-series liability (which spans two tables and so
      // cannot be a CHECK); a category's code never changes; a category is
      // never deleted; and its revision history never changes. All four fire
      // as the table owner and are revoked from every exposed role.
      // 20261209000200. Two guards that refuse a sole-officer marker the
      // staffing does not support, one per table, so the flag that permits a
      // separation-of-duties constraint re-proves itself at the data layer.
      // Both fire as the table owner and are revoked from every exposed role.
      'sole_officer_flags_guard',
      'agency_sole_officer_flags_guard',
      'agency_provider_category_accounts_guard',
      'agency_provider_category_code_is_stable',
      'agency_provider_category_is_never_deleted',
      'agency_provider_category_revisions_append_only',
      // Phase 7, F17. Five guards on the payment registers: a code and the
      // account-opening rules of a cash kind never change; neither a kind nor
      // a channel is ever deleted; a channel's cash kind really is a
      // registered, live kind; a floor really belongs to an account of its
      // own kind; and the revision history never changes. All five fire as
      // the table owner and are revoked from every exposed role.
      'payment_registry_code_is_stable',
      'payment_registry_is_never_deleted',
      'payment_registry_revisions_append_only',
      'payment_channel_cash_kind_guard',
      'low_balance_threshold_guard',
      // Phase 7, §11.21. Two more, found by browser acceptance rather than by
      // any test of this schema: a retired payment method and a retired agency
      // service each still took new money, because "registered" and "offered"
      // were the same thing to every constraint the phase had. Both fire
      // AFTER INSERT only, so a row already recorded is never revalidated and
      // a reversal of one is let through. Both fire as the table owner and are
      // revoked from every exposed role.
      'assert_payment_channel_offered',
      'assert_agency_service_offered',
      // Phase 7, F17. Three more of the same kind. One mirrors each
      // low-balance column of `finance_settings` into the floors table, so
      // Phase 8's settings screen stays the write path while the register
      // becomes the single read path. One enforces one cash account per
      // branch per kind, which a partial index cannot do because its
      // predicate would have to read another table. One checks that a
      // payment's external reference matches what its channel's own row
      // says, which the seven dropped CHECK constraints could not, because a
      // CHECK cannot read a register. All three fire as the table owner and
      // are revoked from every exposed role.
      'mirror_low_balance_settings',
      'ledger_account_one_per_kind',
      'payment_reference_matches_channel',
      'agency_transaction_revision_guard',
      'agency_transaction_submitted_revision',
      // Phase 4E. Four more of the same kind. Two guard what cannot be a
      // CHECK because it spans two tables — an agent line's till name and
      // ledger account are immutable because the account code encodes them,
      // and a commission payout's destination really is the line's own float
      // account. One keeps the float-trade verification revision. One writes
      // every agency configuration change to the general audit log. All four
      // fire as the table owner and are revoked from every exposed role.
      'agency_float_account_immutable_identity',
      'agency_commission_settlement_destination_guard',
      'agency_float_trade_revision_guard',
      'audit_agency_configuration_change',
      // The Agency redesign. Two guards on `agency_cash_bankings`, both of
      // the same kind as the four above. One asserts what a CHECK cannot,
      // because it spans `ledger_accounts`: that a cash banking moves
      // cash_at_hand to bank, both postable, both active and both at the
      // recording branch. The other keeps the verification revision and
      // refuses an edit to a banking that is no longer pending. Both fire as
      // the table owner and are revoked from every exposed role, so neither
      // is callable over the API.
      'agency_cash_banking_guard',
      'agency_cash_banking_revision_guard',
      // The Agency redesign, client Rule 6. Two guards enforcing the roster —
      // one on the transaction engine, one on float trades — and the helper
      // that resolves who is staffing an account. All three fire or resolve as
      // the table owner and are revoked from every exposed role, so none is
      // reachable over the API.
      'agency_transaction_operator_guard',
      'agency_float_trade_operator_guard',
      'agency_staffing_actor',
      // And the two the guards read. Both were granted to `authenticated` in
      // the first draft and are now revoked from every exposed role: the
      // predicate answers "is this profile on that account's roster" for any
      // pair, and the assertion's message names the account, so between them
      // they would hand out the roster. The behavioural probe is what made
      // that visible — as a borrower they returned rather than refused.
      'agency_may_operate_account',
      'assert_agency_account_operator',
      // Polytos business-policy update. Four guards, three numbering helpers
      // and two notification hooks, all called by the database.
      'membership_policy_terms_guard',
      'membership_policy_transitions_assign_number',
      'benefit_death_confirmations_guard',
      'meeting_absence_notices_guard',
      'meeting_fines_guard',
      'meeting_fines_assign_number',
      'meeting_fine_payments_guard',
      'meeting_fine_payments_assign_number',
      'notify_absence_notice_pending',
      'notify_meeting_fine_assessed',
      'set_updated_at',
      'reject_mutation',
      'profiles_guard_privileged_columns',
      'profiles_stamp_password_set_at',
      'profiles_assert_owner_remains',
      'user_roles_guard_assignment',
      'user_roles_set_granted_by',
      'user_roles_assert_owner_remains',
      'audit_profile_change',
      'audit_user_role_change',
      'audit_settings_change',
      // Operational tasks 1, 2 and 5. Six guards and one helper, all called by
      // the database. Three of them are the reason ADR-072 exists: the
      // authority to approve a provider's terms, to make it live, and to post
      // above a service's approval threshold is enforced on the *transition*,
      // by a trigger, rather than on the state by a CHECK. `profile_has_permission`
      // answers whether a named profile holds a capability — as opposed to the
      // current session — which the high-value guard needs because the
      // authority that counts is the one recorded on the transaction. All
      // seven fire or resolve as the table owner and are revoked from every
      // exposed role.
      'agency_provider_terms_approval_guard',
      'agency_provider_activation_guard',
      'agency_high_value_authority_guard',
      'agency_float_facility_guard',
      'agency_requires_float_account',
      'profile_has_permission',
      // Operational task 3. Four of the same kind on `capital_fundings`: the
      // write-once guard, the document numberer, the accounts guard that holds
      // a funding to its own half of the balance sheet, and the shared
      // capability preamble the four capital RPCs call.
      'capital_fundings_guard',
      'capital_fundings_assign_number',
      'capital_funding_accounts_guard',
      'capital_funding_actor',
      // Called only by other SECURITY DEFINER functions, never over the API.
      'assert_owner_admin_remains',
      // Phase 10. Trigger functions on the journal tables.
      'journal_lines_assert_balanced',
      'journal_entries_assert_balanced',
      'journal_entries_guard_update',
      // Phase 10. The two branch-stamping triggers, which fill a column
      // nothing that creates a client or a loan supplies yet.
      'clients_stamp_branch',
      'loans_stamp_branch',

      // --- Phase 3 ----------------------------------------------------------
      'clients_assign_client_number',
      'clients_guard_privileged_columns',
      'clients_stamp_provenance',
      'guarantors_stamp_provenance',
      'guarantors_guard_privileged_columns',
      'client_guarantors_guard_detach',
      'client_remarks_stamp_author',
      'audit_client_change',
      'audit_client_identity_change',
      'audit_guarantor_change',
      'audit_guarantor_identity_change',
      'audit_client_guarantor_change',
      'audit_client_remark_added',
      // Called only from the audit triggers above.
      'audit_actor_label',

      // --- Phase 4 ----------------------------------------------------------
      'loans_assign_loan_number',
      'loans_guard_transition',
      'loans_enforce_active_limit',
      // 20261119000100. The same kind of rule as the one above it, and a
      // trigger for the same reason: the guarantor concentration ceiling
      // spans `loan_guarantors`, `loans` and `business_settings`, so it
      // cannot be a CHECK, and it needs an advisory lock per guarantor to be
      // true under concurrent disbursements. Not reachable by a signed-in
      // user — a trigger fires as the table owner and needs no EXECUTE grant.
      'loans_enforce_guarantor_concentration',

      // --- Decision A -------------------------------------------------------
      // Four guards, none callable over the API. The first two are append-only
      // guards on the two new registers; the third numbers a bank deposit; the
      // fourth is the DEFERRED constraint trigger that refuses, at COMMIT, any
      // cash line that would leave an account overdrawn — the storage-level
      // backstop behind `assert_cash_funds_available`, so that a payout path
      // added later cannot forget to ask.
      'cash_receipt_confirmations_guard',
      'bank_deposits_guard',
      'bank_deposits_assign_number',
      'journal_lines_assert_funded',
      'audit_loan_change',
      'audit_loan_snapshot_created',
      'audit_loan_terms_locked',

      // --- Phase 5 ----------------------------------------------------------
      'repayment_frequencies_guard_identity',
      'audit_loan_schedule_generated',
      // --- Phase 6 ----------------------------------------------------------
      'loan_payments_assign_number',
      'loan_payments_guard_mutation',
      'audit_payment_change',
      'audit_payment_allocated',

      // --- Phase 7 ----------------------------------------------------------
      'audit_penalty_applied',

      // --- Polytos Phase 1 --------------------------------------------------
      // Every one of these is a trigger on a membership table: none is
      // callable over the API, and EXECUTE is revoked from `anon` and
      // `authenticated` on all of them.
      'membership_policy_versions_guard',
      // Polytos Phase 4. Freezes the tenth undecided rule once anybody is
      // held to the version, as the other nine are.
      'membership_policy_year_basis_guard',
      'memberships_assign_number',
      'memberships_stamp_provenance',
      'memberships_guard_transition',
      'memberships_record_status',
      'membership_terms_acceptances_guard',
      'audit_membership_change',
      'audit_membership_policy_change',
      'audit_membership_terms_accepted',

      // --- Phase 13 ---------------------------------------------------------
      // The application's guards: what a draft may change, who may act as a
      // guarantor, what becomes evidence, and the audit record of the
      // freeze. None is callable over the API.
      'loan_application_details_guard',
      'loan_application_details_stamp_actor',
      'loan_guarantors_check_eligibility',
      'loan_guarantors_guard_removal',
      'loan_guarantors_guard_snapshot',
      'loan_guarantors_stamp_actor',
      'guarantor_consent_terms_guard',
      'audit_loan_guarantors_frozen',
      'loan_documents_guard',

      // --- Phase 12 ---------------------------------------------------------
      // Three triggers on `loan_products`: the guard rail that keeps a
      // product inside what `business_settings` permits, the actor stamp
      // that also refuses a renamed product_code, and the audit record.
      // Plus the trigger that supplies a loan's product when the caller
      // names none.
      'loan_products_within_business_rules',
      'loan_products_stamp_actor',
      'business_settings_keep_products_valid',
      'audit_loan_product_change',
      'loans_stamp_product',
      // Not a trigger function, and exempt for the same reason
      // `generate_loan_schedule` is: `capture_loan_product_snapshot` writes
      // an append-only table, is revoked from `authenticated`, and its only
      // caller is `approve_loan`, which runs as the table owner. A client
      // type for it would advertise a call that is always refused. The
      // revocation is asserted in `tests/db/security.test.ts`.
      'capture_loan_product_snapshot',

      // Not a trigger function, and the one deliberate entry here that is not.
      // `generate_loan_schedule` is revoked from `authenticated` entirely: the
      // only legitimate caller is `disburse_loan`, which runs as the table
      // owner. So it is genuinely not reachable over the API and must not
      // appear in the generated types — a client type for it would advertise
      // a call that is always refused. The grant is asserted in
      // `tests/db/security.test.ts`, so this exemption cannot hide a function
      // that later becomes callable.
      'generate_loan_schedule',

      // Phase 7, exempt for exactly the same reason. All three are revoked
      // from `authenticated`:
      //
      //   * `ensure_penalty_applied` and `apply_eligible_penalties` create a
      //     charge against a borrower. Their only callers are the payment
      //     functions, which run as the table owner, and a privileged server
      //     path. A client type for either would advertise a call that is
      //     always refused — and worse, would suggest the application may
      //     decide when a penalty applies.
      //   * `is_table_owner_session` answers a question about the connection
      //     rather than about the data, and exists only to gate the test
      //     clock.
      //
      // Each grant is asserted in `tests/db/security.test.ts`, so these
      // exemptions cannot hide a function that later becomes callable.
      'ensure_penalty_applied',
      'apply_eligible_penalties',
      'is_table_owner_session',

      // --- Polytos Phase 4 ---------------------------------------------------
      //
      // The guards, the number minters, the audit writers and the
      // notification raisers. Nothing calls any of them but PostgreSQL, and
      // each is revoked from every application role — a client type for one
      // would advertise a call that is always refused. The revocations are
      // asserted exhaustively in `tests/db/security.test.ts`.
      'member_beneficiaries_assign_number',
      'member_beneficiaries_guard',
      'benefit_claims_assign_number',
      'benefit_claims_guard',
      'benefit_claim_documents_guard',
      'benefit_claim_documents_delete_guard',
      'benefit_payments_assign_number',
      'benefit_payments_guard',
      'membership_meetings_assign_number',
      'membership_meetings_guard',
      'audit_beneficiary_registered',
      'audit_beneficiary_decided',
      'audit_benefit_claim_opened',
      'audit_benefit_claim_decided',
      'audit_benefit_document_checked',
      'audit_benefit_payment',
      'audit_meeting_event',
      'audit_attendance_corrected',
      'notify_benefit_claim_transition',
      'notify_beneficiary_awaiting_verification',
      'notify_meeting_scheduled',
      'notify_meeting_moved',
      'notify_meeting_action_assigned',
      // Phase 14. Trigger functions on the security and recovery tables.
      'loan_collateral_guard',
      'loan_recovery_actions_stamp_author',
      // Phase 15. The ten generation triggers, and the one writer they all
      // call. `raise_notification` is definer-only and granted to nobody —
      // a session that could raise a notification could address one to any
      // capability it liked — so none of these is reachable over the API and
      // none is generated. `mark_notifications_read` *is* callable and *is*
      // in the types; it is the only one.
      'raise_notification',
      'notify_loan_transition',
      'notify_payment_reversed',
      'notify_penalty_applied',
      'notify_promise_recorded',
      'notify_collateral_realised',
      'notify_transfer_pending',
      'notify_expense_pending',
      'notify_reconciliation_variance',
      'notify_low_float',
      'notify_client_blacklisted',

      // --- Polytos Phase 2 ----------------------------------------------------
      // The reference stampers, the column guards and the audit triggers for
      // enrolment and savings. None is callable over the API, and each is
      // revoked from `anon` and `authenticated` — asserted in
      // `tests/db/security.test.ts`, so these entries cannot hide a function
      // that later becomes reachable.
      'membership_fee_receipts_assign_number',
      'membership_fee_receipts_guard',
      'savings_accounts_assign_number',
      'savings_accounts_guard',
      'savings_accounts_stamp_provenance',
      'savings_transactions_assign_number',
      'savings_withdrawal_requests_assign_number',
      'savings_withdrawal_requests_guard',
      'membership_cards_assign_number',
      'membership_cards_guard',
      'audit_membership_fee_change',
      'audit_savings_account_change',
      'audit_savings_transaction',
      'audit_savings_withdrawal_change',
      'audit_membership_card_change',
      // Not triggers, and exempt for the stronger reason: both are revoked
      // from `authenticated` as well.
      //
      //   * `consent_evidence_digest` computes the digest stamped on a
      //     consent record and on a one-time code. A caller who could
      //     compute digests at will could search for the code that matches a
      //     stored one, which is the whole thing storing a digest prevents.
      //   * `savings_reversal_key` derives a reversal's idempotency key from
      //     the transaction it reverses, so a retried reversal replays rather
      //     than posting twice. Deriving it rather than taking it as a
      //     parameter is what stops a caller making two; a client type for it
      //     would advertise exactly the call that must not be available.
      'consent_evidence_digest',
      'savings_reversal_key',

      // --- Polytos Phase 3 ---------------------------------------------------
      'audit_member_loan_assessed',
      'audit_member_loan_pledge',
      'loans_guard_member_terms',
      'member_loan_pledges_guard',
      'member_loan_release_pledge',
      // Not a trigger, and exempt for the stronger reason: revoked from
      // `authenticated` as well.
      //
      //   * `member_loan_eligibility_of` is the authoritative member-loan
      //     assessment, reachable only from another privileged function. A
      //     client type for it would advertise exactly the call that must not
      //     be available — `assess_member_loan_eligibility` is the one a
      //     screen may reach, and it is declared.
      //   * `lock_savings_capacity` takes the advisory lock that serialises a
      //     member loan approval against a savings withdrawal. A caller able
      //     to take it at will could hold a member's savings capacity shut.
      'member_loan_eligibility_of',
      'lock_savings_capacity',

      // --- Polytos Phase 3, customer online accounts -------------------------
      // Not a trigger, and exempt for the stronger reason: revoked from
      // `authenticated` as well.
      //
      //   * `is_customer_login_profile` is the predicate that narrows
      //     `clients:create_login` and `clients:manage_login` to customer
      //     logins. Every caller is a SECURITY DEFINER function or trigger
      //     running as the owner, so none needs a session grant — and a
      //     session grant would be a small disclosure oracle for nothing: a
      //     caller could ask whether an arbitrary profile id is a customer
      //     login. A client type for it would advertise a call that is not
      //     available.
      'is_customer_login_profile',

      // --- Polytos Phase 8, Membership Settings -------------------------------
      // Trigger functions. The chain guard makes `supersedes_id`,
      // `in_force_from` and `in_force_until` write-once; the five availability
      // guards refuse the five acts of intake — a new membership, a new
      // savings account, a deposit, a member loan entering the approval queue,
      // a new benefit claim — when the business has switched the activity off.
      // Each is revoked from `anon` and `authenticated`.
      'membership_policy_chain_guard',
      'memberships_guard_availability',
      'savings_accounts_guard_availability',
      'savings_transactions_guard_availability',
      'loans_guard_member_lending_availability',
      'benefit_claims_guard_availability',

      // Not triggers, and exempt for the stronger reason: revoked from
      // `authenticated` as well.
      //
      //   * `publish_membership_terms` is the transaction behind every Save on
      //     the settings screen — it mints the version, approves it,
      //     supersedes the outgoing one and writes the audit row. Reachable
      //     only from the five `save_*_settings` functions, which check the
      //     capability. A client type for it would advertise a way to publish
      //     terms without going through a section's coherence checks.
      //   * `assert_membership_terms_coherent` raises the business-language
      //     refusals. It is a predicate on a candidate row, useful to nobody
      //     on its own.
      //   * `next_membership_policy_version` allocates the next version
      //     number. A caller able to ask at will could enumerate the
      //     numbering.
      //   * `membership_activity_offered` and `membership_withheld_reason` are
      //     the two halves of the availability answer that
      //     `membership_activity_readiness()` already returns for every
      //     activity in one call. `membership_intake_open` *is* granted and
      //     *is* in the types: it is the authoritative per-version answer the
      //     savings and lending screens are held to.
      'publish_membership_terms',
      'assert_membership_terms_coherent',
      'next_membership_policy_version',
      'membership_activity_offered',
      'membership_withheld_reason',
    ]);

    for (const functionName of functionNames) {
      if (TRIGGER_FUNCTIONS.has(functionName)) continue;
      expect(types, `types/database.types.ts is missing ${functionName}`).toContain(
        `${functionName}: {`,
      );
    }
  });
});

describe('no secrets or environment-specific values in migrations', () => {
  it('contains no credentials or hosted project URLs', () => {
    for (const { name, sql } of migrations) {
      expect(sql, `${name} contains a Supabase key`).not.toMatch(
        /sb_(secret|publishable)_[A-Za-z0-9]/,
      );
      expect(sql, `${name} contains a JWT`).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}\./);
      expect(sql, `${name} contains a connection string`).not.toMatch(
        /postgres(ql)?:\/\/[^\s]*:[^\s]*@/,
      );
      expect(sql, `${name} references a hosted project URL`).not.toMatch(
        /https:\/\/[a-z0-9]{20}\.supabase\.co/,
      );
    }
  });
});
