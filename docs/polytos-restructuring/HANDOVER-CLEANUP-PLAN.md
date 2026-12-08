# POLYTOS - client handover cleanup and migration plan

**Status: PREPARED, NOT EXECUTED. Production has been read, never written.**
Written 8 December 2026 after direct read-only MCP access to
`lbmgfummtfqivjrjdcbx` was granted.

---

## 1. MCP connectivity

| | |
| --- | --- |
| Project | `lbmgfummtfqivjrjdcbx` - "polytos-management-system" |
| Organization | `ntinuoeczphuvdetmbtd` |
| Region / engine | `eu-central-1` · PostgreSQL **17.12** (`17.12.0.002`, ga) |
| Status | `ACTIVE_HEALTHY` |
| Connected as | `postgres` on database `postgres` |

**The superseded testing project `fszgwemtgyrbhngajpzm` is not reachable through
this connector at all.** `list_projects` returns exactly one project. It cannot be
touched by accident, which is a stronger guarantee than remembering not to.

## 2. Production state, verified independently of the manual blocks

Every figure below was read through MCP in this session.

### 2.1 Migrations - exactly the expected baseline

| Check | Production | Expected | |
| --- | --- | --- | --- |
| Applied | **236** | 236 | match |
| Earliest | `20261001000100` | same | match |
| Latest | `20261129000100` | same | match |
| **Ledger fingerprint** | **`a724e36fd224072ed4e918556c80d77b`** | same | **match** |
| Applied from the release | **0** | 0 | match |

The fingerprint is an md5 over every applied version in order. Matching it proves
the applied set is *exactly* those 236 - no gap, no extra, no hand-applied SQL.

### 2.2 Schema shape - the same question answered a second way

| | Production | Expected at 236 |
| --- | --- | --- |
| Base tables | **98** | 98 |
| Views | **73** | 73 |
| Functions | **442** | 442 |
| RLS policies | **144** | 144 |
| Tables with RLS enabled | **98 of 98** | all |

### 2.3 Staff - three accounts, all valid

| Role | Profile | Status | Login | Audit rows |
| --- | --- | --- | --- | --- |
| `owner_admin` | `96e5812f-df40-4fd3-a403-3b7f25349fa9` | active | yes | 48 |
| `manager` | `b1aff2fd-a9a7-4270-83fc-b4bad22b96a7` | active | yes | 22 |
| `secretary_treasurer` | `30d1cd39-f587-429d-a627-d5777bf00137` | active | yes | 3 |

3 `auth.users`, 3 with passwords, 3 `auth.identities`, **2 active sessions**.

Baselines recorded now, to be re-read unchanged after the cleanup:

| Fingerprint | Value |
| --- | --- |
| Staff (id, name, status) | `c3b5ecb418b73dcbc5d6829024abfead` |
| Credentials (id, password hash, email, confirmed_at) | `58962d9ce15919df55167c9b920cdbf3` |
| Identities (id, user_id, provider) | `1f7bf291c602fdd16ccd249c3d248dba` |

### 2.4 Operational records - the invalid book

| Table | Rows | Note |
| --- | --- | --- |
| `clients` | **1** | active |
| `memberships` | **1** | active |
| `loans` | **2** | both `pending_approval`; **none disbursed** |
| `guarantors` | **1** | |
| `savings_accounts` | **1** | |
| `loan_payments` / `payment_allocations` | **0 / 0** | nothing was ever repaid |
| `savings_transactions` | **0** | net savings 0 |
| `capital_fundings` | **0** | |
| `agency_transactions` | **0** | |
| `journal_entries` / `journal_lines` | **1 / 2** | the single `membership_fee` posting |
| `audit_log` | **82** | preserved |
| `agency_transaction_audit_log` | **0** | preserved; see §5 |

Ledger: debit **5,000** = credit **5,000**, balanced, 0 unbalanced entries, 0
entries without lines. Trial balance foots at the same 5,000.

This is a small, shallow book: no disbursement, no repayment, no savings movement,
no capital, no agency activity. The whole of it is one membership and its 5,000
registration fee.

### 2.5 Storage - three files, all invalid

| Bucket | Objects | |
| --- | --- | --- |
| `client-documents` | 2 | ID scan + photo of the invalid client |
| `loan-documents` | 1 | supporting document of an invalid loan |
| `company-assets` | **0** | nothing to preserve |
| `benefit-documents`, `guarantor-documents`, `membership-consent` | 0 | |

All three sit under the invalid client's and the invalid loan's folders, ~187 KB
total. No company asset exists, so nothing in storage is worth keeping.

### 2.6 Constraint validation (P8) and the clock

All four re-added CHECK constraints would validate: **0, 0, 0, 0** rows in the
business future, and all four exist under the exact names the migration drops.
`business_date()` = `2026-12-08` = the UTC date, so the release is **outside** the
21:00-24:00 window.

## 3. Cleanup scope

**76 tables emptied, 27 preserved whole, 1 partially, `profiles` left alone.**
On production only 9 of the 76 hold any row:

| Table | Rows removed |
| --- | --- |
| `clients` | 1 |
| `client_identities`, `client_guarantors` | per the client |
| `memberships` + status/terms/consent/fee-receipt/card/assignment children | 1 each where present |
| `loans` (2) + their details, snapshots and documents | 2 |
| `guarantors` (1), `guarantor_identities` | 1 |
| `savings_accounts` | 1 |
| `journal_entries` / `journal_lines` | 1 / 2 |
| `notifications`, `rate_limit_counters` | whatever is present |
| `storage.objects` | 3, via the Storage API first |

Everything else in the 76 is already empty and stays empty.

## 4. Preservation plan

`PRESERVE_WHOLE` (27 tables) already covers the whole of the Preserve list:

- **Security**: `roles`, `permissions`, `role_permissions`
- **Chart of accounts**: `ledger_accounts` (60)
- **Company identity and configuration**: `company_settings`, `business_settings`,
  `finance_settings`, `membership_settings`
- **Reference data**: `repayment_frequencies`, `reference_formats`, `loan_products`,
  `loan_product_branches`, `guarantor_consent_terms`, `benefit_document_kinds`
- **Registries**: `agency_service_providers`, `agency_transaction_types`,
  `agency_provider_float_accounts`, `agency_provider_categories`,
  `agency_provider_category_revisions`, `cash_account_kinds`, `payment_channels`,
  `finance_low_balance_thresholds`, `payment_registry_revisions`
- **Branches**, **`membership_policy_versions`**, **`reference_sequences`**
- **`audit_log`** - never emptied, and carries its own TRUNCATE guard

Staff: all three profiles, all three `auth.users` rows with their password hashes,
all three `auth.identities`, and all three `user_roles` grants are kept untouched.
The procedure issues no `UPDATE` against `auth.users` and no statement that can
reach a kept row.

Reference counters reset to 0 so the client's first real record is numbered 1;
`branch` is deliberately preserved because the branch itself survives.

## 5. Immutability - what is and is not touched

Production carries **~75 `*_no_delete` row guards** and only **two TRUNCATE
guards** (`audit_log`, `agency_transaction_audit_log`).

The business tables are emptied with `TRUNCATE`, which is a table-level operation
and does not fire row `DELETE` triggers. **So every one of those 75 guards stays
enabled throughout, and no financial integrity control is disabled to make
deletion possible.** RLS is not weakened and no policy is dropped.

The single exception is `agency_transaction_audit_log_reject_truncate`. The
procedure locks that table `ACCESS EXCLUSIVE`, proves it holds **zero** rows,
disables only that one guard, truncates an already-empty table, and re-enables it
before commit - all inside the transaction, so a failure anywhere rolls the guard
back with everything else. If the table holds even one row the procedure refuses
and changes nothing. Production holds 0.

Verified after the rehearsal: **0 triggers left disabled** of 373, both TRUNCATE
guards enabled, 151 policies, RLS on 105 of 105 tables.

## 6. Order - forced, not chosen

**The migrations must be applied before the cleanup.** This is not a preference.

`classify()` in `scripts/lib/clean-slate.mjs` refuses in both directions: a table
in the database and in no bucket, *and* a table in a bucket but not in the
database - "because the bucket lists are the specification". Fed production's real
98 tables it returns:

```
unclassified: (none)
missing: agency_provider_categories, agency_provider_category_revisions,
         cash_account_kinds, finance_low_balance_thresholds,
         membership_settings, payment_channels, payment_registry_revisions
=> clean-slate WOULD REFUSE on the 236 schema
```

Those are exactly the 7 tables the 22 pending migrations create. Fed the 258
schema it returns no unclassified and no missing. No pending migration writes a
business row that cleanup would not then remove, so nothing is lost by migrating
over the invalid data.

### The sequence

1. **Recovery point** - still outstanding. See §9.
2. **Dry-run** the migration workflow from `polytos-integration`. Expect
   "already applied 236", "would apply 22".
3. **Apply** the 22 migrations with the same workflow. Verify: 258 applied,
   fingerprint `a6bf50cac7ab755a25e068a9e39316f9`, 105 tables, 151 policies.
4. **Remove the 3 storage files through the Storage API** - not in SQL. See §7.
5. **Dry-run** `scripts/handover-cleanup.mjs --keep <the three ids>`.
6. **Execute** it with `POLYTOS_HANDOVER_CLEANUP=yes-discard-the-demonstration-book`.
7. **Verify** against §8.

## 7. Storage - why the API and not SQL

The shipped clean slate ends with `delete from storage.objects`. That deletes the
metadata row and **leaves the file in the storage backend**: unreachable through
the API, still occupying the bucket, and removable afterwards only by recreating
the row. That is an orphan by construction.

The supported removal is `storage.from(bucket).remove([path])` - which the
application itself already uses in `lib/storage/loan-documents.ts` and
`lib/storage/benefit-documents.ts` - or the Dashboard's Storage browser, or
`DELETE /storage/v1/object/{bucket}` with the service key. Each deletes the object
*and* its file.

`scripts/handover-cleanup.mjs` therefore **refuses while `storage.objects` holds a
single row**, so the order cannot be got wrong by accident. The three paths are
known and listed in §2.5.

## 8. Post-cleanup and post-migration verification

Run `PRODUCTION-PREFLIGHT-SQL.md` Block 1 and Block 2 again, and expect:

| Check | Expected after |
| --- | --- |
| Applied migrations | **258**, latest `20261208060000` |
| Ledger fingerprint | **`a6bf50cac7ab755a25e068a9e39316f9`** |
| Base tables / views / policies | **105 / 81 / 151** |
| RLS-enabled tables | **105 of 105** |
| Triggers disabled | **0** |
| `auth.users` | **3**, credential fingerprint `58962d9ce15919df55167c9b920cdbf3` |
| `auth.identities` | **3**, fingerprint `1f7bf291c602fdd16ccd249c3d248dba` |
| Staff fingerprint | `c3b5ecb418b73dcbc5d6829024abfead` |
| Profiles / role grants | **3 / 3**, all `active` |
| clients, memberships, loans, guarantors, savings, capital, agency | **0** |
| journal entries / lines, debit / credit | **0 / 0**, **0 / 0** |
| `storage.objects` | **0** |
| `audit_log` | **>= 82** (preserved, and the cleanup itself may add rows) |
| `ledger_accounts` / `permissions` / `company_settings` | **60 / 130+ / 1** |
| Reference counters | all 0 except `branch` |

The staff and credential fingerprints are the sharp instruments: if any of the
three changes, a login was altered, and that must be investigated before handover.

## 9. Risks and required approvals

### Unresolved: there is no recovery point

Backups are deferred at the client's request and automated backups stay disabled.
**This cleanup is irreversible by design** - it TRUNCATEs the book inside one
transaction, and once committed there is no undo. The migrations are likewise not
reversed by an application rollback: the pending set overwrites 90 function bodies
(30 of them live) and replaces 13 views, and `create or replace` discards the old
body.

The shipped `scripts/clean-slate.mjs` refuses a hosted database outright unless
`--i-have-a-dump <path>` names a file that exists. That refusal exists for exactly
this situation. `scripts/handover-cleanup.mjs` does not reimplement it, because
whether to proceed without a dump is the client's decision and not a default to be
encoded - but the risk is identical and is recorded here, unsatisfied.

What makes it *less* severe than it sounds: the data to be destroyed is the data
the client has declared invalid, and it is one membership, two undisbursed loan
applications and a 5,000 fee. The irreversible loss, if the procedure were wrong,
would be the **staff accounts and the configuration** - and those are what the
rehearsal and the fingerprints in §8 are there to protect.

### Approvals still required, each separately

1. Apply the 22 migrations.
2. Remove the 3 storage files.
3. Execute the cleanup.
4. Deploy the application / merge to `main`.

None has been given, and nothing in this plan has been run against production.

### Other risks

- **2 active sessions** exist. Prefer a window with nobody signed in; a staff
  member working through the migration could see errors mid-request.
- The migration workflow must be dispatched with **`polytos-integration`** selected
  as the ref. Dispatching from `main` would run its 236 files and apply nothing.
- `scripts/clean-slate.mjs` must **not** be used here. It keeps one profile and
  deletes the other two Auth users.
