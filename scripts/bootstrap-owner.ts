/**
 * Create the first Owner/Administrator.
 *
 * ## The chicken-and-egg problem
 *
 * Creating a staff account requires `users:create`, which comes from a role,
 * which must be granted by somebody who already holds `users:assign_role`. On
 * an empty database nobody holds anything, so the first Owner cannot be made
 * through the application. Something outside the permission system has to do
 * it once.
 *
 * This is that thing. It runs on a developer's or operator's machine, uses the
 * secret key, and is the only path in the system that creates authority from
 * nothing.
 *
 * ## Safety
 *
 *   - **It refuses to run twice.** If any active `owner_admin` already exists
 *     it stops without changing anything. Re-running it after a deploy is a
 *     no-op, not a second Owner nobody expected.
 *   - **No password is hard-coded.** It is read from `BOOTSTRAP_OWNER_PASSWORD`
 *     or generated. Either way it is printed once, to the operator's terminal,
 *     and never written to a file, a log or the database.
 *   - **The account must change it immediately.** `must_change_password` is
 *     set, so the first thing the new Owner can do is choose their own.
 *   - **It needs the secret key**, which only exists on a trusted machine. It
 *     cannot be triggered from a browser.
 *
 * ## Usage
 *
 *     export NEXT_PUBLIC_SUPABASE_URL=...
 *     export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...
 *     export SUPABASE_SECRET_KEY=...            # never commit this
 *     npm run bootstrap:owner -- --name "Jane Doe" --phone 0772123456
 *
 * Give the printed password to the person face to face, then have them sign in
 * and change it.
 */

import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

import { config as loadDotenv } from 'dotenv';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { authEmailForPhone } from '../lib/auth/identity';
import { normalizeUgandanPhone } from '../lib/domain/phone';
import { passwordSchema } from '../lib/validation/auth';
import type { Database } from '../types/database.types';

/**
 * Called from `main`, not at import. Importing this module — which the
 * regression tests do — must read nothing and change nothing.
 */
function loadEnvironment(): void {
  for (const file of ['.env.local', '.env']) {
    const path = join(process.cwd(), file);
    if (existsSync(path)) loadDotenv({ path, quiet: true });
  }
}

interface Options {
  readonly name: string;
  readonly phone: string;
  readonly email: string | null;
  readonly password: string;
}

function fail(message: string): never {
  console.error(`\n  ${message}\n`);
  process.exit(1);
}

function parseArgs(): Options {
  const argv = process.argv.slice(2);
  const read = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index === -1 ? undefined : argv[index + 1];
  };

  const name = read('--name');
  const phone = read('--phone');
  const email = read('--email') ?? null;

  if (name === undefined || name.trim() === '') {
    fail(
      'Missing --name. Usage: npm run bootstrap:owner -- --name "Jane Doe" --phone 0772123456',
    );
  }
  if (phone === undefined || phone.trim() === '') {
    fail(
      'Missing --phone. Usage: npm run bootstrap:owner -- --name "Jane Doe" --phone 0772123456',
    );
  }

  let canonicalPhone: string;
  try {
    canonicalPhone = normalizeUgandanPhone(phone);
  } catch (error) {
    fail(error instanceof Error ? error.message : 'Invalid phone number.');
  }

  // Supplied by the operator, or generated. A generated one is 32 hex
  // characters from a cryptographic source — long enough that it does not
  // matter if it is briefly on a terminal — with a `!` appended, because the
  // policy requires a special character and hex has none. Hex already
  // guarantees the digit with overwhelming probability, but the appended
  // `-1!` makes both certain rather than likely.
  const supplied = process.env.BOOTSTRAP_OWNER_PASSWORD?.trim();

  if (supplied !== undefined) {
    // The same schema the forms and the Server Actions use, so this entry
    // point cannot create an account with a password the application itself
    // would refuse — or that Supabase Auth would.
    const checked = passwordSchema.safeParse(supplied);

    if (!checked.success) {
      fail(
        `BOOTSTRAP_OWNER_PASSWORD is not acceptable: ${checked.error.issues
          .map((issue) => issue.message)
          .join(' ')}`,
      );
    }
  }

  return {
    name: name.trim(),
    phone: canonicalPhone,
    email: email === null || email.trim() === '' ? null : email.trim().toLowerCase(),
    password: supplied ?? `${randomBytes(16).toString('hex')}-1!`,
  };
}

// ---------------------------------------------------------------------------
// The duplication safeguard
//
// Exported, and the only place the query lives, so the regression tests can
// hold it to exactly what it must be: see tests/unit/bootstrap-owner.test.ts.
// ---------------------------------------------------------------------------

/** The role that makes somebody an Owner/Administrator. */
export const OWNER_ROLE_KEY = 'owner_admin';

/**
 * The columns the safeguard reads, with the holder's profile embedded.
 *
 * `profiles!user_roles_profile_id_fkey` names the foreign key explicitly
 * because `user_roles` reaches `profiles` twice: once by `profile_id`, the
 * profile the role belongs to, and once by `granted_by`, the profile that
 * granted it. Left unqualified, PostgREST cannot tell which relationship is
 * meant and refuses the request (PGRST201, "Could not embed because more than
 * one relationship was found") rather than guessing. The safeguard then could
 * not run at all — which is how this script failed on 2026-11-30, before any
 * account had been created. The hint says: the holder, not the grantor.
 *
 * `lib/data/users.ts` and `lib/data/agency.ts` carry the same hint for the
 * same reason, in the other direction.
 *
 * `!inner` as well as the hint: a role row whose profile does not match the
 * status filter is not an existing Owner, and an outer join would return it
 * with a null profile and defeat the count.
 */
export const ACTIVE_OWNER_COLUMNS =
  'profile_id, profiles!user_roles_profile_id_fkey!inner(status)';

/**
 * The filter on the embedded profile. The hint does not rename the embedded
 * resource, so it is still addressed as `profiles`.
 */
export const ACTIVE_OWNER_STATUS_COLUMN = 'profiles.status';

/** Only an active Owner counts: a suspended or archived one holds no authority. */
export const ACTIVE_OWNER_STATUS = 'active';

export interface ActiveOwnerCount {
  /** How many active Owners exist, or `null` when the query failed. */
  readonly count: number | null;
  /** The failure, or `null` when the query succeeded. */
  readonly error: string | null;
}

/**
 * How many active Owner/Administrators already exist.
 *
 * A failure is reported as a failure, never as zero: "we could not tell"
 * must not be read as "there is none", or the safeguard would be bypassed by
 * the first transient error.
 */
export async function countActiveOwners(
  admin: SupabaseClient<Database>,
): Promise<ActiveOwnerCount> {
  const { data, error } = await admin
    .from('user_roles')
    .select(ACTIVE_OWNER_COLUMNS)
    .eq('role_key', OWNER_ROLE_KEY)
    .eq(ACTIVE_OWNER_STATUS_COLUMN, ACTIVE_OWNER_STATUS);

  if (error !== null) return { count: null, error: error.message };
  return { count: (data ?? []).length, error: null };
}

async function main(): Promise<void> {
  loadEnvironment();

  const options = parseArgs();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();

  if (url === undefined || url === '') {
    fail('NEXT_PUBLIC_SUPABASE_URL is not set.');
  }
  if (secretKey === undefined || secretKey === '') {
    fail(
      'SUPABASE_SECRET_KEY is not set. The first Owner can only be created with the secret key, from a trusted machine.',
    );
  }
  if (secretKey.startsWith('sb_publishable_')) {
    fail('SUPABASE_SECRET_KEY holds a publishable key. The secret key is required.');
  }

  const admin = createClient<Database>(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  console.log('\nBootstrapping the first Owner/Administrator\n');

  // --- Refuse to run twice -------------------------------------------------
  const existing = await countActiveOwners(admin);

  if (existing.error !== null || existing.count === null) {
    fail(`Could not check for an existing Owner: ${existing.error ?? 'unknown error'}`);
  }

  if (existing.count > 0) {
    console.log(
      `  An active Owner/Administrator already exists (${String(existing.count)}).`,
    );
    console.log('  Nothing has been changed.\n');
    console.log(
      '  To add another Owner, sign in as the existing one and use the Users screen.\n',
    );
    process.exit(0);
  }

  // --- The profile ---------------------------------------------------------
  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .insert({
      full_name: options.name,
      phone: options.phone,
      email: options.email,
      status: 'active',
      // `password_set_at` is stamped by the database on insert.
      must_change_password: true,
    })
    .select('id')
    .single();

  if (profileError !== null) {
    fail(`Could not create the profile: ${profileError.message}`);
  }

  // --- The login -----------------------------------------------------------
  const authEmail = authEmailForPhone(options.phone);

  const { data: created, error: authError } = await admin.auth.admin.createUser({
    email: authEmail,
    password: options.password,
    email_confirm: true,
  });

  if (authError !== null || created.user === null) {
    await admin.from('profiles').delete().eq('id', profile.id);
    fail(`Could not create the login: ${authError?.message ?? 'unknown error'}`);
  }

  const { error: linkError } = await admin
    .from('profiles')
    .update({ auth_user_id: created.user.id })
    .eq('id', profile.id);

  if (linkError !== null) {
    await admin.auth.admin.deleteUser(created.user.id);
    await admin.from('profiles').delete().eq('id', profile.id);
    fail(`Could not link the login to the profile: ${linkError.message}`);
  }

  // --- The role ------------------------------------------------------------
  const { error: roleError } = await admin
    .from('user_roles')
    .insert({ profile_id: profile.id, role_key: 'owner_admin' });

  if (roleError !== null) {
    await admin.auth.admin.deleteUser(created.user.id);
    await admin.from('profiles').delete().eq('id', profile.id);
    fail(`Could not grant the owner_admin role: ${roleError.message}`);
  }

  console.log('  Owner/Administrator created.\n');
  console.log(`    Name           ${options.name}`);
  console.log(`    Signs in with  ${options.phone}`);
  console.log(`    Temporary password\n`);
  console.log(`        ${options.password}\n`);
  console.log('  This password is shown once and is not stored anywhere in plain text.');
  console.log('  Give it to them in person. They must change it at first sign-in.\n');
}

// Run only when invoked as a script. Importing this module — which the
// regression tests do, to hold the safeguard's query to what it must be —
// must never create an Owner.
if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error: unknown) => {
    console.error('\n  Bootstrap failed.');
    console.error(`  ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
