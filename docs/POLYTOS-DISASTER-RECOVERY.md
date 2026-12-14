# Polytos backup and disaster recovery

The Supabase free plan provides no automated backup and no point-in-time
recovery. This is what replaces it.

## What runs, and when

`.github/workflows/polytos-production-backup.yml`

| | |
| --- | --- |
| Schedule | daily at 01:14 UTC (04:14 Kampala) |
| Manual | Actions → *Polytos production backup* → **Run workflow** |
| Recovery point (RPO) | **under 24 hours** |
| Recovery time (RTO) | ~20 minutes to a restored database, plus the time to decide |
| Retention | 7 daily, 5 weekly (Sundays), 12 monthly (1st) |
| Encryption | gpg symmetric AES-256, on the runner, before anything leaves it |
| Store | a **separate private GitHub repository** you own, as release assets |

The scheduled run picks its own retention class: the 1st of the month is the
monthly copy, Sunday the weekly one, otherwise daily. Each class is pruned
independently, so a run of dailies can never push out the monthlies.

## What is in a backup

| File | Covers |
| --- | --- |
| `database.dump` | `public` (financial records, audit trail), `auth` (accounts), `storage` (object metadata), `supabase_migrations` (history) — custom format, compressed |
| `schema-with-grants.sql` | the same schemas with privileges, readable; grants are half this system's security model and the custom dump above omits them |
| `roles.sql` | cluster roles, so a restore does not depend on the platform recreating them |
| `storage/` | the **actual bytes** of every file in every bucket. A dump of `storage.objects` alone is a catalogue of documents nobody has |
| `row-counts.txt` | counts at dump time, so a restore is checked against what was dumped rather than an assumption |
| `MANIFEST.json` | when, which class, which project, which workflow run, which commit |
| `SHA256SUMS` | a checksum for every file above |

The ciphertext's own sha256 is recorded in the release notes and the run
summary, so a downloaded file can be checked before anyone trusts it.

## Every run proves the backup restores

The restore is not a quarterly exercise. Each run decrypts its own output,
verifies every checksum, restores into a throwaway PostgreSQL 17 container,
and asserts the result: migration count and table count equal to what was
dumped, `auth` tables present, more than 300 public functions. If any of that
fails the run fails. **A backup nobody has restored is a belief, not a backup.**

## Restoring

### You need

- the `POLYTOS_BACKUP_PASSPHRASE` value (your password manager)
- read access to the private backup repository
- `gpg`, which exists on every desktop OS and in phone apps such as OpenKeychain

### Scenario A — something corrupted the data, the project is intact

1. **Stop writes first.** In Vercel, set `git.deploymentEnabled.main` to
   `false` and, if the app is live, pause the project or revoke the keys. A
   restore while the application is still writing produces a third version of
   the data that matches neither.
2. Decide the recovery point. Backup releases are named
   `backup-<class>-<timestamp>`, timestamped UTC.
3. Download that release asset and verify its sha256 against the release notes.
4. Decrypt: `gpg --decrypt --output backup.tar.gz polytos-....tar.gz.gpg`,
   then unpack. Check `SHA256SUMS`.
5. Restore. This is destructive and deliberate, so it is not wired to a
   button: ask for the guarded restore workflow to be built, or restore from a
   machine with `pg_restore` against the session pooler URL. Restoring
   `public` alone is usually right — `auth` holds the accounts people are
   currently signed in with.
6. Verify before reopening: migration count is 236, `public` holds 98 tables,
   RLS is on for all of them, and the financial identities reconcile.
7. Re-enable deployment only once step 6 passes.

### Scenario B — the Supabase project is gone

1. Create a new project in the POLYTOS MANAGEMENT SYSTEM organization. Note
   its new ref.
2. Update `POLYTOS_PROJECT_REF` in the migration and backup workflows, and the
   hardcoded guard in each, then apply all migrations with *Polytos production
   migrations* in `apply` mode. This rebuilds the structure from the
   repository, which is the source of truth.
3. Restore **data only** from the latest backup on top of that structure.
4. Re-point Vercel's environment variables at the new ref.
5. Re-run the certification checks before taking any member's money.

### Scenario C — you have lost the passphrase

There is no recovery. gpg symmetric encryption has no backdoor and no escrow,
which is the property that makes it safe to keep backups outside the platform.
Keep the passphrase in a password manager with its own backup, and treat
losing it as equivalent to losing every backup.

## Where this stands, 14 December 2026

Checked while preparing the F1–F7 release, by dispatching the workflow three
times against live production.

**The pipeline is now verified end to end. Nothing is stored.**

Two defects were found and fixed in the course of proving it, which is why the
restore test had never passed before:

1. The member checksums are written from inside `backup/payload`, so each
   records `./database.dump` and the like — but the manifest's own checksum was
   appended afterwards from one directory up, as `payload/MANIFEST.json`. That
   path cannot resolve where the restore test verifies, so `sha256sum -c` failed
   on the manifest every time. Five of six members had always verified clean;
   the dump was never the problem.
2. With that fixed the test passed while `pg_restore` logged
   `errors ignored on restore: 246` — **171 of them RLS policies** — because
   `supabase db dump --role-only` emits `ALTER` and `GRANT` for the platform's
   roles but never `CREATE`, and the restore target is bare PostgreSQL. The
   restored database held every figure and almost none of the rules about who
   may read them, and the assertions could not tell, because they counted
   migrations, tables, auth tables and functions and never counted policies —
   though `rls_policies=` has been in every backup's `row-counts.txt` all along.

The restore target now creates the four platform roles before replaying
`roles.sql`, and the gate asserts the restored policy count against the dumped
one. The clean run:

```
migrations:    restored=267  dumped=267
public tables: restored=106  dumped=106
RLS policies:  restored=152  dumped=152
auth tables restored: 27
public functions restored: 514
RESTORE VERIFIED from the encrypted backup alone.
```

No errors ignored. Dump, Storage files, manifest, checksums, gpg on the runner,
decrypt, verify and restore all work against real production data.

**What is still missing is only the three secrets below.** Until they exist, a
stored run refuses in seconds, and 48 clients, 48 loans, 97 payments and 701
audit rows have no copy anywhere. The daily schedule also remains commented out
in the workflow — re-enable it once the first stored run has succeeded.

## Setting it up — one time, from a phone

Until these three exist, the scheduled run **fails on purpose** rather than
pretending to protect anything.

1. **Create a private repository** for the backups: github.com → **+** → *New
   repository* → name it e.g. `polytos-backups` → **Private** → *Create*. It
   must be private; the application repository is public, which is why backups
   cannot live there.
2. **Create a token** that can write to it: github.com → *Settings* →
   *Developer settings* → *Personal access tokens* → *Fine-grained tokens* →
   *Generate new token*. Repository access: only `polytos-backups`.
   Permissions: **Contents → Read and write**. Copy it.
3. **Add three secrets** to the application repository
   (*Settings* → *Secrets and variables* → *Actions* → *New repository secret*):

   | Name | Value |
   | --- | --- |
   | `POLYTOS_BACKUP_PASSPHRASE` | a long random passphrase from your password manager — **store it before you paste it** |
   | `POLYTOS_BACKUP_REPO` | `JTREVORM/polytos-backups` |
   | `POLYTOS_BACKUP_REPO_TOKEN` | the token from step 2 |

4. Run *Polytos production backup* manually once, leaving
   `allow_unstored_test` **off**. The summary should say the backup was stored.
   Check the release appeared in `polytos-backups`.

## Failure notification

GitHub emails the workflow's owner when a scheduled run fails. For a push
notification, install the **GitHub mobile app**, sign in, and enable
notifications for Actions (*Settings* → *Notifications*). A failed backup
means the recovery point is older than 24 hours, and the run log says so
explicitly.

Check once a month that the most recent release in the backup repository is
from the last day or two. A backup system nobody looks at is a backup system
that has already failed silently.
