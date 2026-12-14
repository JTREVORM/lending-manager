# POLYTOS production certification — F1–F7 release

Released 14 December 2026, under the owner's written one-time exception to the
stored-backup requirement. This document certifies what was applied, what was
verified afterwards, and the one defect that stands between a healthy database
and a working production website.

| | |
| --- | --- |
| Release commit | `4ac70999a1bb1f639244897063e8be0dd18bdbdd` on `main` |
| Source branch | `claude/cool-newton-iehrad`, head `313b665` |
| Migrations | 267 → 273, apply run `49215194351` |
| Mandatory CI | run `49189065942`, four jobs green on `313b665` |
| Database | `lbmgfummtfqivjrjdcbx` (`polytos-management-system`), ACTIVE_HEALTHY |
| Verdict | **Database and application code certified. The public site cannot reach its data API — see section 6.** |

## 1. Mandatory checks

Run `49189065942` on `313b665` finished green on all four jobs, with every step
of the checks job run: typecheck, lint, format, 3,338 unit and integration
tests, the money-arithmetic audit, the privileged-exposure gate, `npm audit`
(0 vulnerabilities), the production build, the bundle assertions, the secret
scan over full history and the client-bundle secret scan. The five steps that
an earlier run skipped behind the failing money audit were all reached and all
passed.

The merge commit itself was not re-run through CI: it is a `--no-ff` merge of
the tested tree into a `main` whose own head was already green, and `git diff`
between the two parents and the merge result is empty on the tested side.

## 2. Production preflight

Run `49214676206` on `313b665`: success, "No stopping condition found".
267 migrations applied, 6 pending, 0 active queries, 0 open transactions,
the book balanced, and P8 zero on all four constraint classes.

Three of the preflight's checks had never actually run before this release.
They read `capital_contributions`, `agency_providers` and
`unbalanced_entries`, none of which exist; the double-entry check in
particular had never once been performed, and the stop conditions could not
fail the job because they were only printed as annotations. All four defects
are fixed in this release: the checks now read `capital_fundings`,
`agency_service_providers` and `journal_lines`, and a verdict step exits
non-zero when a stop condition is found.

## 3. Migrations

A dry run (`49214986953`) listed exactly the six intended files. The apply run
(`49215194351`) reported `Remote migrations already applied: 267`, applied
`20261213000100` through `20261213000600`, reported 273 afterwards, and its
closing dry run found nothing pending.

Before the apply, the six were rehearsed on a throwaway cluster built from
empty: all 267 prior migrations reproduced production's schema fingerprint
exactly, then the six applied in 38, 19, 46, 51, 38 and 66 ms. After the
production apply, all seven schema fingerprints — columns, constraints,
functions, indexes, policies, tables, triggers — match the rehearsal's
post-state to the digit.

## 4. Financial integrity

Measured against the pre-release baseline, after both the apply and the merge:

| | Baseline | Now |
| --- | --- | --- |
| Clients / loans / payments | 48 / 48 / 97 | 48 / 48 / 97 |
| Posted payments | 6,174,500 | 6,174,500 |
| Principal | 12,891,913 | 12,891,913 |
| Interest | 3,173,500 | 3,173,500 |
| Expected repayment | 15,691,500 | 15,691,500 |
| Journal entries / lines | 98 / 338 | 98 / 338 |
| Debits = credits | 17,725,323 | 17,725,323 |
| Unbalanced entries | 0 | 0 |
| Audit rows | 701 | 701 |

Nothing moved. The agreed-total tolerance is **0**. No loan has been restated,
no agreed-total variance approved, no take-on recorded, no client merged: the
new workflows exist and none has been used. The four customer loans and the
duplicate identities are untouched.

### The UGX 373,913 difference

Principal plus interest is 16,065,413; expected repayment is 15,691,500. The
difference of 373,913 is entirely explained by loan status, and is not a
discrepancy:

| Status | Loans | Difference |
| --- | --- | --- |
| active | 42 | 0 |
| cleared | 4 | 0 |
| cancelled | 1 (`LN260048`, principal 273,913) | 273,913 |
| pending_approval | 1 (`LN260001`, principal 100,000) | 100,000 |

273,913 + 100,000 = 373,913. Both outliers are undisbursed, with no payments,
no installments and no journal entries, so neither carries interest or an
expected repayment. **For all 46 approved loans, expected repayment equals
principal plus interest to the shilling.**

## 5. Security

110 public tables, **all 110 with row level security enabled**, none missing.
Policies went 152 → 156, exactly the four the rehearsal predicted. The staff
roster is unchanged: 6 profiles, 6 role grants, 303 role permissions, 138
permissions, and the staff digest is byte-identical to the pre-release value.
`public.polytos_readiness()` survived intact — STABLE, SECURITY INVOKER, empty
search path, with execute granted to `anon` and `authenticated` only.

No borrower identity, document or credential is in the repository. The secret
scan over full history reports none.

## 6. Deployment — the one open defect

Both Vercel projects built the merge commit successfully (`Vercel – polytos`
and `Vercel – lending-manager`, both reporting success on `4ac7099`). The
application serves: `https://polytos.vercel.app/` returns 307 to `/login` and
`/login` returns 200.

But `https://polytos.vercel.app/api/health` returns **HTTP 503,
`{"status":"degraded","dataApi":"unreachable"}`**, and the cause is in the
deployment's own response headers. Its content-security-policy names

```
connect-src 'self' https://qxcwsvmakdilsshvcjuv.supabase.co
```

That CSP is generated from `NEXT_PUBLIC_SUPABASE_URL`. So the production build
is pointed at project `qxcwsvmakdilsshvcjuv`, which is not the live project.
The live project is `lbmgfummtfqivjrjdcbx`, the only project in the owner's
Supabase organisation, and the one this release migrated and verified. The
deployment cannot reach the project it was given, so its readiness probe fails
and the site has no data.

**This is not a consequence of the release.** `NEXT_PUBLIC_*` values are Vercel
project settings baked in at build time; they appear nowhere in the
repository, and the merge touched no `vercel.json`, no `.env`, no
`next.config.ts` and no middleware — 105 files, none of them deployment
configuration. The same two Vercel projects built the previous `main` commits
with the same settings. It is the long-standing configuration finding recorded
in `docs/POLYTOS-CONNECTIVITY-REMEDIATION.md`, still unresolved, and the ref it
names there (`fszgwemtgyrbhngajpzm`) has since been superseded twice.

`docs/POLYTOS-PRODUCTION-CONFIGURATION.md` and
`docs/POLYTOS-GO-LIVE-MOBILE-STEPS.md` already record the correct value.

### What the owner must do

In the Vercel project that serves `polytos.vercel.app`, under Settings →
Environment Variables, Production scope:

1. Set `NEXT_PUBLIC_SUPABASE_URL` to `https://lbmgfummtfqivjrjdcbx.supabase.co`.
2. Set `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to an enabled publishable key
   from **that** project's API Keys page. Never a secret or service-role key.
   Do not paste either value into chat or into a report.
3. Redeploy the production deployment of `4ac7099` with build cache reuse
   turned off. Promoting the existing artifact will not help: the old URL is
   already compiled into it.
4. Confirm `https://polytos.vercel.app/api/health` returns HTTP 200 and
   `{"status":"ok","dataApi":"ok"}`.

`lending-manager-ten.vercel.app`, the production alias named in the October
remediation document, now returns HTTP 404 `DEPLOYMENT_NOT_FOUND`. Whether
that alias is still wanted is a decision for the owner.

## 7. Backup

The backup pipeline is proved but nothing is stored. Run `49167410345`
restored the production database from the encrypted backup alone and verified
it: 267/267 migrations, 106/106 public tables, 152/152 RLS policies, 27 auth
tables, 514 functions. Two real defects were found and fixed getting there —
a manifest checksum recorded under a path the verifier could not read, and a
restore that silently ignored 246 errors because the platform roles did not
exist, taking 171 RLS policies with it.

The three storage secrets remain unset; they can only be set by the owner, and
this session cannot read or write repository secrets. The workflow is intact
and has not been weakened or disabled. This release proceeded under the
owner's explicit one-time exception, with the recovery risk accepted in
writing.

## 8. Open items

| | |
| --- | --- |
| Production site has no data API | Owner-only Vercel correction, section 6 |
| No stored backup | Owner-only secrets, section 7 |
| PRs #47 and #48 collide on version `20261122000100` | Untouched, as instructed; analysis in `docs/POLYTOS-PR47-PR48-MIGRATION-COMPATIBILITY.md` |
| Four customer loans, duplicate identities, historical transactions | Deliberately not corrected |
