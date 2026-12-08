/**
 * Client handover cleanup: discard the demonstration book, keep the three staff.
 *
 *   node scripts/handover-cleanup.mjs --keep <id>,<id>,<id>
 *     Dry run. Reports what it would remove and what it would keep.
 *
 *   POLYTOS_HANDOVER_CLEANUP=yes-discard-the-demonstration-book \
 *     node scripts/handover-cleanup.mjs --keep <id>,<id>,<id> --execute
 *     Does it, in one transaction, then verifies the result.
 *
 * ## Why this exists beside scripts/clean-slate.mjs
 *
 * `clean-slate.mjs` keeps exactly ONE profile. It deactivates every other
 * profile, unlinks it from Auth, and then deletes the Auth users those
 * profiles pointed at. Run against this project it would destroy two of the
 * three staff accounts and their passwords. That is correct for its own
 * purpose - emptying a demonstration database back to a single Owner - and
 * wrong for a handover where Owner, Manager and Secretary/Treasurer are all
 * real accounts the client will sign in with tomorrow.
 *
 * Everything else is reused rather than restated: the table classification,
 * the append-only refusal and the counter resets are imported from
 * scripts/lib/clean-slate.mjs, which is certified and tested. This file
 * changes who is kept, and nothing else.
 *
 * ## What it does not do
 *
 * It does not weaken RLS, drop a policy, or disable a financial immutability
 * control in order to delete. The ~75 `*_no_delete` row guards stay enabled
 * throughout: the business tables are emptied with TRUNCATE, which is a
 * table-level operation that does not fire row DELETE triggers. The only
 * guard it touches is `agency_transaction_audit_log_reject_truncate`, and only
 * after locking that table ACCESS EXCLUSIVE and proving it holds zero rows -
 * so the guard is set aside to truncate an empty table, inside a transaction,
 * and restored before commit. If that table holds even one row the procedure
 * refuses and changes nothing.
 *
 * `audit_log` is never emptied. It is in PRESERVE_WHOLE and carries a
 * TRUNCATE guard of its own, which this procedure does not touch.
 *
 * It does not delete storage objects. Deleting `storage.objects` rows in SQL
 * removes the metadata and leaves the file in the storage backend, which is
 * then unreachable and still billed. The files must be removed through the
 * Storage API first; this procedure REFUSES while any row remains, so the
 * order cannot be got wrong by accident.
 */
import { createRequire } from 'node:module';

import {
  classify,
  EMPTY_APPEND_ONLY,
  PRESERVE_WHOLE,
  RESET_SEQUENCES,
  TRUNCATE_TABLES,
} from './lib/clean-slate.mjs';

const require = createRequire(import.meta.url);
const pg = require('pg');

const ENABLE_PHRASE = 'yes-discard-the-demonstration-book';

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

const execute = process.argv.includes('--execute');
const keepRaw = arg('keep') ?? '';
const keepIds = keepRaw
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const connectionString = process.env.DATABASE_URL;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

if (!connectionString) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}
if (keepIds.length === 0 || !keepIds.every((id) => UUID.test(id))) {
  console.error('--keep needs a comma-separated list of profile UUIDs to preserve.');
  process.exit(1);
}
if (execute && process.env.POLYTOS_HANDOVER_CLEANUP !== ENABLE_PHRASE) {
  console.error(
    `--execute needs POLYTOS_HANDOVER_CLEANUP=${ENABLE_PHRASE}. Nothing was changed.`,
  );
  process.exit(1);
}

const db = new pg.Client({ connectionString });
await db.connect();

function list(ids) {
  return ids.map((id) => `'${id}'::uuid`).join(', ');
}

async function one(sql, params) {
  const { rows } = await db.query(sql, params);
  return rows[0];
}

async function staffState() {
  return await one(
    `select count(*)::int                       as profiles,
            count(auth_user_id)::int            as with_login,
            (select count(*)::int from auth.users) as auth_users,
            (select count(*)::int from public.user_roles) as role_grants,
            md5(string_agg(id::text || '|' || coalesce(full_name,'') || '|' || status,
                           ',' order by id))    as fingerprint
       from public.profiles`,
  );
}

async function bookState() {
  return await one(`
    select (select count(*)::int from public.clients)              as clients,
           (select count(*)::int from public.memberships)          as memberships,
           (select count(*)::int from public.loans)                as loans,
           (select count(*)::int from public.guarantors)            as guarantors,
           (select count(*)::int from public.loan_payments)         as payments,
           (select count(*)::int from public.savings_accounts)      as savings_accounts,
           (select count(*)::int from public.savings_transactions)  as savings_tx,
           (select count(*)::int from public.capital_fundings)      as capital,
           (select count(*)::int from public.agency_transactions)   as agency,
           (select count(*)::int from public.journal_entries)       as journal_entries,
           (select count(*)::int from public.journal_lines)         as journal_lines,
           (select coalesce(sum(debit),0)::bigint  from public.journal_lines) as debit,
           (select coalesce(sum(credit),0)::bigint from public.journal_lines) as credit,
           (select count(*)::int from storage.objects)              as storage_objects,
           (select count(*)::int from public.audit_log)             as audit_log,
           (select count(*)::int from public.ledger_accounts)       as ledger_accounts,
           (select count(*)::int from public.permissions)           as permissions,
           (select count(*)::int from public.company_settings)      as company_settings`);
}

try {
  // ---- Pre-flight refusals -------------------------------------------------
  const { rows: tableRows } = await db.query(
    `select tablename from pg_tables where schemaname='public' order by tablename`,
  );
  const { unclassified, missing } = classify(tableRows.map((r) => String(r.tablename)));
  if (unclassified.length || missing.length) {
    throw new Error(
      'Table lists do not match this database, so the scope is not known.\n' +
        (unclassified.length
          ? `  classified nowhere: ${unclassified.join(', ')}\n`
          : '') +
        (missing.length ? `  classified but absent: ${missing.join(', ')}\n` : '') +
        '  On this project that means the 22 pending migrations have not been\n' +
        '  applied yet. Migrate first, then run this.',
    );
  }

  for (const { table } of EMPTY_APPEND_ONLY) {
    const row = await one(`select count(*)::int as n from public.${table}`);
    if (row.n > 0) {
      throw new Error(
        `public.${table} holds ${row.n} row(s). It is an append-only audit trail ` +
          'and this procedure never erases one. Nothing was changed.',
      );
    }
  }

  const keepers = (
    await db.query(
      `select p.id, p.status, (p.auth_user_id is not null) as has_login,
              (select string_agg(ur.role_key, ',' order by ur.role_key)
                 from public.user_roles ur where ur.profile_id = p.id) as roles
         from public.profiles p where p.id in (${list(keepIds)}) order by p.id`,
    )
  ).rows;
  if (keepers.length !== keepIds.length) {
    throw new Error(
      `--keep names ${keepIds.length} profiles but ${keepers.length} exist. Nothing was changed.`,
    );
  }
  for (const k of keepers) {
    if (k.status !== 'active')
      throw new Error(`profile ${k.id} is ${k.status}, not active.`);
    if (!k.has_login) throw new Error(`profile ${k.id} has no Auth user.`);
    if (!k.roles) throw new Error(`profile ${k.id} holds no role.`);
  }
  if (!keepers.some((k) => String(k.roles).split(',').includes('owner_admin'))) {
    throw new Error('None of the kept profiles holds owner_admin. Nothing was changed.');
  }

  const storage = await one('select count(*)::int as n from storage.objects');
  if (storage.n > 0) {
    throw new Error(
      `storage.objects holds ${storage.n} row(s). Remove the files through the Storage ` +
        'API first (that deletes the row AND the stored file); deleting the rows here ' +
        'would leave the files orphaned in the bucket. Nothing was changed.',
    );
  }

  const before = await bookState();
  const staffBefore = await staffState();
  const truncateTables = [...TRUNCATE_TABLES, ...EMPTY_APPEND_ONLY.map((e) => e.table)];

  console.log('Keeping profiles:');
  for (const k of keepers) console.log(`  ${k.id}  ${k.roles}`);
  console.log(`\nPreserved whole: ${PRESERVE_WHOLE.length} tables`);
  console.log(`Emptied:         ${truncateTables.length} tables`);
  console.log('\nBefore:', JSON.stringify(before, null, 2));

  if (!execute) {
    console.log('\nDRY RUN. Nothing was changed. Re-run with --execute and the phrase.');
    process.exit(0);
  }

  await db.query('begin');
  try {
    for (const { table } of EMPTY_APPEND_ONLY) {
      await db.query(`lock table public.${table} in access exclusive mode`);
      const row = await one(`select count(*)::int as n from public.${table}`);
      if (row.n > 0)
        throw new Error(`public.${table} filled during the run. Rolled back.`);
    }
    for (const { table, trigger } of EMPTY_APPEND_ONLY) {
      await db.query(`alter table public.${table} disable trigger ${trigger}`);
    }
    await db.query(
      `truncate table ${truncateTables.map((t) => `public.${t}`).join(', ')}`,
    );
    for (const { table, trigger } of EMPTY_APPEND_ONLY) {
      await db.query(`alter table public.${table} enable trigger ${trigger}`);
    }

    // Role grants of anyone not kept. On this project that is zero rows; the
    // statement is here so the procedure is correct on a database with more.
    await db.query(
      `delete from public.user_roles where profile_id not in (${list(keepIds)})`,
    );
    // Profiles not kept are deactivated and unlinked, never deleted: audit_log
    // references them ON DELETE RESTRICT and audit_log is preserved.
    await db.query(
      `update public.profiles set status='inactive', auth_user_id=null
        where id not in (${list(keepIds)})`,
    );
    // Auth users belonging to nobody kept. Credentials of the kept staff are
    // untouched: this never updates a password, an identity or a session.
    await db.query(
      `delete from auth.users u
        where u.id not in (select p.auth_user_id from public.profiles p
                            where p.id in (${list(keepIds)})
                              and p.auth_user_id is not null)`,
    );
    for (const scope of RESET_SEQUENCES) {
      await db.query(
        `update public.reference_sequences set last_value = 0 where scope = $1`,
        [scope],
      );
    }
    await db.query('commit');
  } catch (error) {
    await db.query('rollback');
    throw error;
  }

  // ---- Verify the end state rather than trusting the statements -----------
  const after = await bookState();
  const staffAfter = await staffState();
  const problems = [];
  for (const k of [
    'clients',
    'memberships',
    'loans',
    'guarantors',
    'payments',
    'savings_accounts',
    'savings_tx',
    'capital',
    'agency',
    'journal_entries',
    'journal_lines',
    'storage_objects',
  ]) {
    if (after[k] !== 0) problems.push(`${k} is ${after[k]}, expected 0`);
  }
  if (String(after.debit) !== '0' || String(after.credit) !== '0') {
    problems.push(`ledger is ${after.debit}/${after.credit}, expected 0/0`);
  }
  if (staffAfter.fingerprint !== staffBefore.fingerprint) {
    problems.push('staff fingerprint changed: a kept profile was altered');
  }
  for (const k of ['profiles', 'with_login', 'auth_users', 'role_grants']) {
    if (staffAfter[k] !== staffBefore[k]) {
      problems.push(`${k} changed ${staffBefore[k]} -> ${staffAfter[k]}`);
    }
  }
  for (const k of ['ledger_accounts', 'permissions', 'company_settings', 'audit_log']) {
    if (after[k] !== before[k]) problems.push(`${k} changed ${before[k]} -> ${after[k]}`);
  }

  console.log('\nAfter:', JSON.stringify(after, null, 2));
  console.log('Staff:', JSON.stringify(staffAfter, null, 2));
  if (problems.length) {
    console.error('\nVERIFICATION FAILED:');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(
    '\nVerified: book empty, ledger zero, three staff and their logins unchanged.',
  );
} finally {
  await db.end();
}
