/**
 * The first-Owner bootstrap's duplication safeguard.
 *
 * ## Why this suite exists
 *
 * On 2026-11-30 the `Polytos bootstrap first Owner` workflow failed on its
 * first step, before any account existed:
 *
 *     Could not check for an existing Owner: Could not embed because more
 *     than one relationship was found for 'user_roles' and 'profiles'
 *
 * The safeguard read `profiles!inner(status)` from `user_roles`, and
 * `user_roles` reaches `profiles` twice — by `profile_id`, the holder, and by
 * `granted_by`, the grantor. PostgREST refuses an ambiguous embed (PGRST201)
 * rather than guessing, so the only check standing between a re-run and a
 * second Owner could not run at all.
 *
 * Nothing about that is visible to PostgreSQL: the schema is correct, both
 * foreign keys are meant to be there, and the database suite would pass. The
 * defect lives in the join PostgREST is asked to resolve. So these tests
 * resolve the embed the way PostgREST does, against the *real* foreign keys
 * as `types/database.types.ts` records them, and then drive the safeguard
 * against a PostgREST that refuses ambiguity the way the real one did.
 *
 * Two properties are being held, not one:
 *
 *   1. the embed names a single relationship, and it is the holder's;
 *   2. the safeguard still refuses to run twice, and still treats "could not
 *      tell" as a refusal rather than as "there is no Owner".
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import {
  ACTIVE_OWNER_COLUMNS,
  ACTIVE_OWNER_STATUS,
  ACTIVE_OWNER_STATUS_COLUMN,
  countActiveOwners,
  OWNER_ROLE_KEY,
} from '@/scripts/bootstrap-owner';
import type { Database } from '@/types/database.types';

// ---------------------------------------------------------------------------
// The real foreign keys, read from the generated types
//
// Not a hand-written list: a hand-written list would agree with itself after
// a migration renamed a constraint, and the hint in the script would be the
// only thing left broken. `types/database.types.ts` is generated from the
// database by `npm run db:types`, so it is the schema's own account of which
// relationships exist and what they are called.
// ---------------------------------------------------------------------------

/** An index into something that must be there, or a clear failure. */
function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`Expected ${what}.`);
  return value;
}

interface Relationship {
  readonly foreignKeyName: string;
  readonly columns: readonly string[];
  readonly referencedRelation: string;
}

function relationshipsOf(table: string): readonly Relationship[] {
  const source = readFileSync(join(process.cwd(), 'types', 'database.types.ts'), 'utf8');

  const tableAt = source.indexOf(`\n      ${table}: {`);
  if (tableAt === -1) throw new Error(`No generated type for '${table}'.`);

  const listAt = source.indexOf('Relationships: [', tableAt);
  if (listAt === -1) throw new Error(`No Relationships block for '${table}'.`);

  const end = source.indexOf('\n        ];', listAt);
  if (end === -1) throw new Error(`Unterminated Relationships block for '${table}'.`);

  const block = source.slice(listAt, end);
  const entry =
    /foreignKeyName:\s*'([^']+)';\s*columns:\s*\[([^\]]*)\];[\s\S]*?referencedRelation:\s*'([^']+)';/g;

  const found: Relationship[] = [];
  for (const match of block.matchAll(entry)) {
    found.push({
      foreignKeyName: must(match[1], 'a foreignKeyName'),
      columns: must(match[2], 'a columns list')
        .split(',')
        .map((c) => c.trim().replace(/^'|'$/g, ''))
        .filter((c) => c !== ''),
      referencedRelation: must(match[3], 'a referencedRelation'),
    });
  }

  if (found.length === 0) throw new Error(`Parsed no relationships for '${table}'.`);
  return found;
}

const USER_ROLES = relationshipsOf('user_roles');

// ---------------------------------------------------------------------------
// PostgREST's embedding rules, as far as this safeguard exercises them
// ---------------------------------------------------------------------------

interface Embed {
  readonly relation: string;
  readonly hint: string | null;
  readonly inner: boolean;
}

/** The embedded resources in a `select`, with their join hints. */
function parseEmbeds(columns: string): readonly Embed[] {
  const embeds: Embed[] = [];
  for (const match of columns.matchAll(/([A-Za-z_]\w*)((?:!\w+)*)\s*\(/g)) {
    const modifiers = must(match[2], 'the join modifiers')
      .split('!')
      .filter((m) => m !== '');
    const hints = modifiers.filter((m) => m !== 'inner' && m !== 'left');
    embeds.push({
      relation: must(match[1], 'an embedded relation'),
      hint: hints[0] ?? null,
      inner: modifiers.includes('inner'),
    });
  }
  return embeds;
}

type Resolution =
  | { readonly kind: 'one'; readonly relationship: Relationship }
  | { readonly kind: 'none' }
  | { readonly kind: 'ambiguous'; readonly candidates: readonly Relationship[] };

/**
 * Which foreign key an embed selects — one, none, or more than one, which is
 * the PGRST201 the workflow hit. A hint may name either the constraint or the
 * column, as PostgREST allows.
 */
function resolveEmbed(embed: Embed, from: readonly Relationship[]): Resolution {
  const candidates = from
    .filter((r) => r.referencedRelation === embed.relation)
    .filter(
      (r) =>
        embed.hint === null ||
        r.foreignKeyName === embed.hint ||
        r.columns.includes(embed.hint),
    );

  if (candidates.length === 1)
    return { kind: 'one', relationship: must(candidates[0], 'the one candidate') };
  if (candidates.length === 0) return { kind: 'none' };
  return { kind: 'ambiguous', candidates };
}

const PGRST201 = (relation: string): string =>
  `Could not embed because more than one relationship was found for 'user_roles' and '${relation}'`;

// ---------------------------------------------------------------------------
// A PostgREST that refuses an ambiguous embed, as the real one does
// ---------------------------------------------------------------------------

interface RoleRow {
  readonly profile_id: string;
  readonly role_key: string;
  /** The holder's status, reached by `profile_id`. */
  readonly holder_status: string;
  /** The grantor's status, reached by `granted_by`. Deliberately different. */
  readonly grantor_status: string;
}

interface Response {
  readonly data: readonly { readonly profile_id: string }[] | null;
  readonly error: { readonly message: string; readonly code: string } | null;
}

interface Recorded {
  table: string;
  columns: string;
  readonly filters: [string, string][];
}

function fakeSupabase(
  rows: readonly RoleRow[],
  /**
   * Rewrites the `select` the caller asks for, so the safeguard can be driven
   * against this same PostgREST with the pre-fix query and the refusal
   * observed rather than asserted.
   */
  rewriteColumns: (columns: string) => string = (columns) => columns,
): {
  readonly client: SupabaseClient<Database>;
  readonly recorded: Recorded;
} {
  const recorded: Recorded = { table: '', columns: '', filters: [] };

  const run = (): Response => {
    const embeds = parseEmbeds(recorded.columns);

    // The embed is resolved before any row is read — which is why the real
    // failure happened on an empty database.
    const joined = new Map<string, Relationship>();
    for (const embed of embeds) {
      const resolution = resolveEmbed(embed, USER_ROLES);
      if (resolution.kind === 'ambiguous') {
        return {
          data: null,
          error: { message: PGRST201(embed.relation), code: 'PGRST201' },
        };
      }
      if (resolution.kind === 'none') {
        return {
          data: null,
          error: {
            message: `Could not find a relationship between 'user_roles' and '${embed.relation}'`,
            code: 'PGRST200',
          },
        };
      }
      joined.set(embed.relation, resolution.relationship);
    }

    const matches = rows.filter((row) =>
      recorded.filters.every(([column, value]) => {
        const [relation, field] = column.includes('.')
          ? column.split('.')
          : [null, column];

        if (relation === null) return row[field as 'role_key'] === value;

        const relationship = joined.get(relation);
        if (relationship === undefined) return false;
        if (field !== 'status') throw new Error(`Unsupported filter: ${column}`);

        // The status that comes back depends entirely on which foreign key
        // the embed resolved to. That is the distinction the hint makes.
        return relationship.columns.includes('profile_id')
          ? row.holder_status === value
          : row.grantor_status === value;
      }),
    );

    return { data: matches.map((row) => ({ profile_id: row.profile_id })), error: null };
  };

  const chain = {
    eq(column: string, value: string) {
      recorded.filters.push([column, value]);
      return chain;
    },
    then<TFulfilled = Response, TRejected = never>(
      onfulfilled?: ((value: Response) => TFulfilled | PromiseLike<TFulfilled>) | null,
      onrejected?: ((reason: unknown) => TRejected | PromiseLike<TRejected>) | null,
    ): PromiseLike<TFulfilled | TRejected> {
      // Lazily: the filters are recorded before the response is built, just
      // as PostgREST only sees the request once it is sent.
      return Promise.resolve(run()).then(onfulfilled, onrejected);
    },
  };

  const client = {
    from(table: string) {
      recorded.table = table;
      return {
        select(columns: string) {
          recorded.columns = rewriteColumns(columns);
          return chain;
        },
      };
    },
  };

  // The fake answers the three calls the safeguard makes and nothing else, so
  // it cannot structurally satisfy the whole client.
  return { client: client as unknown as SupabaseClient<Database>, recorded };
}

const ownerRow = (profile_id: string, holder_status = 'active'): RoleRow => ({
  profile_id,
  role_key: 'owner_admin',
  holder_status,
  // An archived grantor, so a safeguard that read `granted_by` instead of
  // `profile_id` would count nobody and happily mint a second Owner.
  grantor_status: 'archived',
});

// ---------------------------------------------------------------------------

describe("the schema's two paths from user_roles to profiles", () => {
  it('reaches profiles twice, by the holder and by the grantor', () => {
    const toProfiles = USER_ROLES.filter((r) => r.referencedRelation === 'profiles');

    expect(toProfiles.map((r) => r.columns.join(','))).toStrictEqual(
      expect.arrayContaining(['profile_id', 'granted_by']),
    );
    expect(toProfiles).toHaveLength(2);
  });

  it('is why an unqualified embed is refused, on an empty database', () => {
    const embed = must(
      parseEmbeds('profile_id, profiles!inner(status)')[0],
      'the embedded profiles',
    );

    expect(embed.hint).toBeNull();
    expect(resolveEmbed(embed, USER_ROLES).kind).toBe('ambiguous');
  });
});

describe("the safeguard's query", () => {
  it('names one relationship, and it is the holder of the role', () => {
    const embeds = parseEmbeds(ACTIVE_OWNER_COLUMNS);
    expect(embeds).toHaveLength(1);

    const resolution = resolveEmbed(must(embeds[0], 'the embedded profiles'), USER_ROLES);
    expect(resolution.kind).toBe('one');
    if (resolution.kind !== 'one') return;

    expect(resolution.relationship.columns).toStrictEqual(['profile_id']);
    expect(resolution.relationship.foreignKeyName).toBe('user_roles_profile_id_fkey');
  });

  it('names a foreign key the database actually has', () => {
    const embed = must(parseEmbeds(ACTIVE_OWNER_COLUMNS)[0], 'the embedded profiles');
    expect(embed.hint).not.toBeNull();
    expect(USER_ROLES.map((r) => r.foreignKeyName)).toContain(embed.hint);
  });

  it('keeps the join inner, so a role row cannot be counted without its profile', () => {
    const embed = must(parseEmbeds(ACTIVE_OWNER_COLUMNS)[0], 'the embedded profiles');
    expect(embed.inner).toBe(true);
  });

  it('filters the status on the embedded profile, not on user_roles', () => {
    const embed = must(parseEmbeds(ACTIVE_OWNER_COLUMNS)[0], 'the embedded profiles');
    expect(ACTIVE_OWNER_STATUS_COLUMN).toBe(`${embed.relation}.status`);
  });
});

describe('countActiveOwners', () => {
  it('asks for the owner_admin role and the active status', async () => {
    const { client, recorded } = fakeSupabase([]);
    await countActiveOwners(client);

    expect(recorded.table).toBe('user_roles');
    expect(recorded.columns).toBe(ACTIVE_OWNER_COLUMNS);
    expect(recorded.filters).toStrictEqual([
      ['role_key', OWNER_ROLE_KEY],
      [ACTIVE_OWNER_STATUS_COLUMN, ACTIVE_OWNER_STATUS],
    ]);
  });

  it('runs against a PostgREST that refuses ambiguity — the regression', async () => {
    const { client } = fakeSupabase([ownerRow('p1')]);

    // The exact failure from workflow run 46408658959 must not come back.
    await expect(countActiveOwners(client)).resolves.toStrictEqual({
      count: 1,
      error: null,
    });
  });

  it('counts nobody on an empty database, so the first Owner can be created', async () => {
    const { client } = fakeSupabase([]);

    await expect(countActiveOwners(client)).resolves.toStrictEqual({
      count: 0,
      error: null,
    });
  });

  it('counts an existing Owner, so a second one is refused', async () => {
    const { client } = fakeSupabase([ownerRow('p1'), ownerRow('p2')]);

    await expect(countActiveOwners(client)).resolves.toStrictEqual({
      count: 2,
      error: null,
    });
  });

  it('ignores a suspended or archived Owner, who holds no authority', async () => {
    const { client } = fakeSupabase([
      ownerRow('p1', 'suspended'),
      ownerRow('p2', 'archived'),
    ]);

    await expect(countActiveOwners(client)).resolves.toStrictEqual({
      count: 0,
      error: null,
    });
  });

  it('ignores a role that is not owner_admin', async () => {
    const { client } = fakeSupabase([{ ...ownerRow('p1'), role_key: 'manager' }]);

    await expect(countActiveOwners(client)).resolves.toStrictEqual({
      count: 0,
      error: null,
    });
  });

  it('reports a failure as a failure, never as "no Owner"', async () => {
    // The pre-fix query, against the same PostgREST. An Owner exists, so a
    // safeguard that read the refusal as a count of zero would go on to
    // create a second one.
    const { client, recorded } = fakeSupabase(
      [ownerRow('p1')],
      () => 'profile_id, profiles!inner(status)',
    );

    const result = await countActiveOwners(client);

    expect(recorded.columns).toBe('profile_id, profiles!inner(status)');
    expect(result.count).toBeNull();
    expect(result.error).toContain('more than one relationship was found');
  });
});
