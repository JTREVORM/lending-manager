import { afterAll, describe, expect, it } from 'vitest';

import {
  ACTIVE_OWNER_COLUMNS,
  ACTIVE_OWNER_STATUS,
  OWNER_ROLE_KEY,
} from '@/scripts/bootstrap-owner';
import { closePool, hasDatabase, query, skipReason } from '../helpers/db';

/**
 * The schema fact the first-Owner safeguard is pinned to.
 *
 * `scripts/bootstrap-owner.ts` refuses to run twice by counting active
 * Owners, and it reads the holder's profile through a named foreign key:
 *
 *     profiles!user_roles_profile_id_fkey!inner(status)
 *
 * The name is there because `user_roles` reaches `profiles` twice — by
 * `profile_id` and by `granted_by` — and PostgREST refuses an ambiguous embed
 * (PGRST201) rather than guessing. Workflow run 46408658959 is what that
 * looks like in practice: the safeguard failed before any account existed.
 *
 * `tests/unit/bootstrap-owner.test.ts` holds the query to naming one
 * relationship, and the right one. This suite holds the other half of the
 * coupling: that the constraint it names is really there, on the column it is
 * meant to be on, in a database built from the migrations. A migration that
 * renamed or re-created that foreign key would silently invalidate the hint —
 * and the next sign of it would be a failed bootstrap on a live project.
 *
 * It asserts the schema. It creates nothing.
 */
const describeDb = hasDatabase ? describe : describe.skip;

if (!hasDatabase) {
  describe('owner bootstrap embedding suite', () => {
    it.skip(`skipped — ${skipReason}`, () => undefined);
  });
}

interface ForeignKey {
  readonly constraint_name: string;
  readonly column_name: string;
  readonly referenced_table: string;
  readonly referenced_column: string;
}

async function foreignKeysToProfiles(): Promise<readonly ForeignKey[]> {
  return await query<ForeignKey>(
    `select c.conname          as constraint_name,
            a.attname         as column_name,
            tr.relname        as referenced_table,
            ar.attname        as referenced_column
       from pg_catalog.pg_constraint c
       join pg_catalog.pg_class t  on t.oid = c.conrelid
       join pg_catalog.pg_class tr on tr.oid = c.confrelid
       join pg_catalog.pg_attribute a
              on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
       join pg_catalog.pg_attribute ar
              on ar.attrelid = c.confrelid and ar.attnum = c.confkey[1]
      where c.contype = 'f'
        and t.relnamespace = 'public'::regnamespace
        and t.relname = 'user_roles'
        and tr.relname = 'profiles'
        and pg_catalog.array_length(c.conkey, 1) = 1
      order by c.conname`,
  );
}

/** The foreign key the safeguard's embed names, parsed out of the query. */
function hintedConstraint(): string {
  const match = /profiles!(\w+)!inner\(/.exec(ACTIVE_OWNER_COLUMNS);
  if (match?.[1] === undefined) {
    throw new Error(
      `The safeguard's embed names no foreign key: ${ACTIVE_OWNER_COLUMNS}. ` +
        'Without one PostgREST cannot resolve it — see this file’s header.',
    );
  }
  return match[1];
}

/**
 * The statuses a profile may hold, read from whichever check constraint
 * governs the column rather than from a list copied into this file.
 */
async function allowedProfileStatuses(): Promise<readonly string[]> {
  const checks = await query<{ definition: string }>(
    `select pg_catalog.pg_get_constraintdef(c.oid) as definition
       from pg_catalog.pg_constraint c
      where c.conrelid = 'public.profiles'::regclass
        and c.contype = 'c'
        and pg_catalog.pg_get_constraintdef(c.oid) like '%status = ANY%'`,
  );

  const statuses = new Set<string>();
  for (const { definition } of checks) {
    for (const match of definition.matchAll(/'([a-z_]+)'::text/g)) {
      const value = match[1];
      if (value !== undefined) statuses.add(value);
    }
  }

  if (statuses.size === 0) {
    throw new Error('Found no check constraint listing the profile statuses.');
  }
  return [...statuses].sort();
}

describeDb('user_roles → profiles, as the bootstrap safeguard needs it', () => {
  afterAll(async () => {
    await closePool();
  });

  it('has exactly two single-column foreign keys to profiles', async () => {
    const keys = await foreignKeysToProfiles();

    expect(keys.map((k) => `${k.constraint_name}(${k.column_name})`)).toStrictEqual([
      'user_roles_granted_by_fkey(granted_by)',
      'user_roles_profile_id_fkey(profile_id)',
    ]);
  });

  it('is therefore ambiguous to PostgREST unless the embed names one', async () => {
    const keys = await foreignKeysToProfiles();

    // The premise of the hint. If this ever drops to one, the hint becomes
    // unnecessary rather than wrong — but it is two, and it is meant to be.
    expect(keys.length).toBeGreaterThan(1);
  });

  it('carries the foreign key the safeguard names, on profile_id', async () => {
    const keys = await foreignKeysToProfiles();
    const named = keys.find((k) => k.constraint_name === hintedConstraint());

    expect(named).toBeDefined();
    expect(named?.column_name).toBe('profile_id');
    expect(named?.referenced_column).toBe('id');
  });

  it('is a role the roles table actually defines, with the status it filters', async () => {
    const roles = await query<{ key: string }>(
      'select key from public.roles where key = $1',
      [OWNER_ROLE_KEY],
    );
    expect(roles.map((r) => r.key)).toStrictEqual([OWNER_ROLE_KEY]);

    // `active` must be a status `profiles.status` can hold, or the filter
    // would discard every row and the safeguard would count no Owner at all.
    // And some other status must be possible too, or filtering on it would be
    // decoration. Both come from the check constraint rather than from a list
    // repeated here.
    const allowed = await allowedProfileStatuses();

    expect(allowed).toContain(ACTIVE_OWNER_STATUS);
    expect(allowed.filter((s) => s !== ACTIVE_OWNER_STATUS)).not.toStrictEqual([]);
  });
});
