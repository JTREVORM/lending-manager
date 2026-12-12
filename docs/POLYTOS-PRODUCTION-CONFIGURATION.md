# Polytos production configuration

The database is migrated and certified. This is what remains, and it is all
configuration rather than code: environment variables in Vercel, two Auth
settings in Supabase, and the custom domain.

Nothing here can be done from this repository, because none of it lives in the
repository — the application reads its target entirely from environment
variables, which is why no migration or code change switches it over.

**Target project:** `lbmgfummtfqivjrjdcbx` ("polytos-management-system",
POLYTOS MANAGEMENT SYSTEM, `eu-central-1`).
**Superseded project:** `fszgwemtgyrbhngajpzm`. Nothing in production may point
at it.

---

## 1. Environment variables

Set these in Vercel under **Project → Settings → Environment Variables**, scoped
to **Production**. The names are the ones `lib/env.public.ts` and
`lib/env.server.ts` validate at boot; a missing required one fails the build
rather than starting a half-configured app.

### Public — compiled into the browser bundle

Anything prefixed `NEXT_PUBLIC_` is readable by anyone who loads the site. That
is by design for these four, and it is also why the secret key must never be
given a `NEXT_PUBLIC_` name.

| Variable | Value | Required |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://lbmgfummtfqivjrjdcbx.supabase.co` | yes |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the project's publishable key (`sb_publishable_…`) | yes |
| `NEXT_PUBLIC_APP_ENV` | `production` | yes — anything else drops HSTS and `upgrade-insecure-requests`, and writes the session cookie without `Secure` |
| `NEXT_PUBLIC_SITE_URL` | `https://polytos-system.com` | optional, but set it |

The publishable key is safe in the browser: it carries no privileges of its own,
and every row it can reach is decided by RLS and by the capability checks inside
the RPCs.

**`NEXT_PUBLIC_APP_ENV` is a *build-time* value, and it must be set in the scope
the deployment is actually built in.** Measured against a real `next build`:
when the variable is present at build time its value is inlined into the server
bundle as a literal, so changing it in Vercel afterwards does nothing to a
deployment that already exists; when it is absent at build time the application
falls back to `development`, silently, because that is the schema default.
Setting it therefore always requires a redeploy — and a Preview build does not
receive a variable scoped to Production only.

It does **not** control `'unsafe-eval'`. That is gated on `NODE_ENV` in
`lib/security/headers.ts`, so no built artefact carries it whatever it is
labelled. The earlier wording here said otherwise and was wrong.

### Server-only — never prefixed `NEXT_PUBLIC_`

| Variable | Value | Required |
| --- | --- | --- |
| `SUPABASE_SECRET_KEY` | the project's secret key (`sb_secret_…`) | yes |
| `DATABASE_URL` | session pooler URI, port 5432 (see below) | yes |
| `LOG_LEVEL` | `warn` or `error` | optional |

`SUPABASE_SECRET_KEY` bypasses RLS completely. It is the one value in this
document that would hand over every member record in the system if it leaked.
CI already fails the build if a secret pattern reaches `.next/static`.

**`DATABASE_URL` must use the pooler, not the direct host.** This project's
`db.lbmgfummtfqivjrjdcbx.supabase.co` has an AAAA record and no A record, and
dedicated IPv4 is a paid add-on, so a serverless function cannot reach it:

```
postgresql://postgres.lbmgfummtfqivjrjdcbx:<password>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres
```

Copy it from **Supabase → Project Settings → Database → Connection string →
Session pooler** rather than typing it, and if the password contains any of
`@ : / ? # [ ] %`, use the dashboard's URL-encoded form.

### Where to copy the keys from

**Supabase → Project Settings → API keys.** Both keys are there; the secret one
is revealed on click. Copy them straight into Vercel. Neither key appears in
this document or anywhere in this repository, and neither should ever be pasted
into a chat, an issue or a commit.

---

## 2. Supabase Auth settings

This application uses **no email-based authentication**. There is no sign-up, no
magic link, no email confirmation and no password-reset email anywhere in the
code: staff accounts are created by an administrator through
`auth.admin.createUser`, users sign in with `signInWithPassword`, and passwords
are changed through `auth.updateUser`.

So the usual redirect-URL checklist does not apply. **No Auth redirect URLs or
Site URL are on the critical path**, and no email provider needs configuring.
Set the Site URL to `https://polytos-system.com` anyway, so that anything added
later starts from the right default.

What is worth setting, under **Authentication → Providers → Email**:

- **Minimum password length**: **6**.
- **Required characters**: **none** — left at null, deliberately. This is a
  platform limit, not a preference. The setting is a closed enum of four
  values: letters-and-digits; lower, upper and digits; lower, upper, digits
  and symbols; or none. There is no "digits and symbols" option, and the only
  value that requires a symbol also makes a lowercase **and** an uppercase
  letter mandatory — which the approved policy rules out, and which would have
  Auth refuse `abcd1!` after the form had ticked all three of its
  requirements. It would also make every existing password without a symbol
  report a `WeakPasswordError` on sign-in.

  So the number and special-character rules are enforced by the application
  instead, on the one path every password-setting surface goes through
  (`passwordSchema`). Auth holds the length floor. Sending a hand-built
  `0123456789:<symbols>` string is not a workaround: the API answers 400 and
  applies nothing, the length included.
- **Leaked password protection**: **not available on the Free plan.** Supabase
  documents it as Pro and above. See the plan note below. It is the control
  that would add most to a six-character minimum.

The minimum is not typed into the dashboard by hand: run the **Polytos
production auth policy** workflow
(`.github/workflows/polytos-auth-policy.yml`, manual dispatch). It applies it
through the Management API, reads it back, fails if it did not take, asserts
that no letter-case requirement has appeared, and writes what it found into
the run summary.

The minimum mirrors `MIN_PASSWORD_LENGTH` in `lib/validation/common.ts`, which
is where the whole policy lives — six characters, one number, one special
character, no mandated letter case — and which the forms and the Server
Actions enforce. The two must agree, because Auth is the final authority on a
password: a form that accepted one Auth then refused would teach users that
the error messages are unreliable.
`tests/unit/password-feedback.test.ts` asserts the workflow's minimum against
the application's own and asserts that the workflow sends no character
requirement, so neither can drift.

**Existing passwords are untouched.** Auth applies the policy when a password
is *set*; it never re-checks a stored hash, and no account is flagged to
change one.

---

## 3. Custom domain — `polytos-system.com`

Set this up **in Vercel only**: Project → Settings → Domains → add
`polytos-system.com`, then point the DNS records Vercel shows at it. That is
free and it is all the application needs.

A Supabase *custom domain* (serving the API from `api.polytos-system.com`
instead of `lbmgfummtfqivjrjdcbx.supabase.co`) is a paid per-project add-on and
is **not required**. The project URL appearing in the browser's network tab is
normal and discloses nothing: the publishable key is public by design.

---

## 4. Scheduled jobs and webhooks

There are none to configure. `pg_cron` and `pg_net` are **not installed** in
this project, no Edge Functions are deployed, and the repository defines no
webhook endpoint and no webhook secret. Business dates advance through
`business_date()` / `business_now()` on read, not through a scheduled job.

The one scheduled thing that exists is the GitHub Actions migration workflow,
which is manual-dispatch only and already holds its two secrets.

---

## 5. Free-plan limits worth a decision before go-live

Reported, not acted on, because acting on any of them costs money.

| Limit | Effect on a production lending system |
| --- | --- |
| **No automated backups / no PITR** | Pro and above only. A free project has no scheduled backup to restore from. For a system of record holding members' loans and repayments this is the most consequential gap on this list. |
| **Projects pause after inactivity** | A paused project stops serving requests. Live use prevents it, but a quiet first week could pause the database. |
| **Leaked password protection unavailable** | Staff can choose a password that appears in a known breach corpus — `Pass@123` satisfies the policy and is in every leak list. Length and character requirements are still enforceable for free, and are set; this is the one that is not. |
| **Two free projects per owner** | The superseded testing project occupies one of the two slots. |
| **No IPv4 on the direct database host** | Already worked around: everything uses the session pooler. No cost. |

The database is certified for production on its own terms. Whether to run a
financial system of record without automated backups is a business decision,
and it is the one item on this page that is not a configuration step.

---

## 6. Order of operations

1. Set every variable in section 1, scoped to Production.
2. Set the Auth password policy in section 2.
3. Add the domain in section 3 and point DNS at it.
4. Confirm with `grep -r fszgwemtgyrbhngajpzm` over the Vercel variable values
   that nothing points at the old project.
5. **Only then** lift the deployment hold: `vercel.json` currently sets
   `git.deploymentEnabled.main = false`. Setting it back to `true` is the single
   change that re-enables production deployment, and it should be its own
   commit, made deliberately.
6. After the first deployment, check `/api/health` returns HTTP 200 with
   `status=ok` and `dataApi=ok`.

Step 5 is deliberately last. If the hold is lifted before step 1, production
deploys against whatever the variables currently say — which today is either
nothing or the superseded testing project.
