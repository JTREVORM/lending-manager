# Polytos go-live: the steps only you can do

Everything in this file needs a login I do not have. Each one is a mobile
browser task. The order matters and is explained at the end.

Production project: **`lbmgfummtfqivjrjdcbx`** · domain: **polytos-system.com**

---

## 1. Vercel environment variables

**Vercel → your project → Settings → Environment Variables.** For each row:
paste the name, paste the value, tick **Production** only, then **Save**.

### Where the two keys come from

Open **Supabase → Project Settings → API keys** in another tab
([direct link](https://supabase.com/dashboard/project/lbmgfummtfqivjrjdcbx/settings/api-keys)).
Both keys are on that page; the secret one is revealed on tap. Copy each
straight into Vercel. Neither key is in this repository, in this document, or
anywhere in our conversation, and neither should ever be pasted into a chat,
an issue or a commit.

### Public — these are compiled into the browser bundle

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://lbmgfummtfqivjrjdcbx.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the publishable key, starts `sb_publishable_` |
| `NEXT_PUBLIC_APP_ENV` | `production` |
| `NEXT_PUBLIC_SITE_URL` | `https://polytos-system.com` |

`NEXT_PUBLIC_APP_ENV` must be exactly `production`. Any other value leaves
`unsafe-eval` in the Content-Security-Policy and stops HSTS being sent.

The publishable key is *meant* to be public. It carries no privileges: every
row it can reach is decided by RLS and by the capability checks inside the
RPCs.

### Server-only — never give these a `NEXT_PUBLIC_` name

| Name | Value |
| --- | --- |
| `SUPABASE_SECRET_KEY` | the secret key, starts `sb_secret_` |
| `DATABASE_URL` | the session pooler URI — see below |
| `LOG_LEVEL` | `warn` |

`SUPABASE_SECRET_KEY` bypasses RLS entirely. It is the one value here that
would expose every member record if it leaked. CI already fails the build if a
secret pattern reaches the client bundle, but that only catches accidents in
code, not a variable given the wrong name.

**`DATABASE_URL` must be the session pooler, not the direct host.** Copy it
from **Supabase → Project Settings → Database → Connection string → Session
pooler** and substitute the database password. It looks like:

```
postgresql://postgres.lbmgfummtfqivjrjdcbx:<password>@aws-0-eu-central-1.pooler.supabase.com:5432/postgres
```

The direct host `db.lbmgfummtfqivjrjdcbx.supabase.co` has an AAAA record and
no A record, and dedicated IPv4 is a paid add-on, so a serverless function
cannot reach it at all. If the password contains any of `@ : / ? # [ ] %`, use
the URL-encoded form the dashboard shows.

### Before you move on

In Vercel, search the variable values for `fszgwemtgyrbhngajpzm`. Nothing in
Production may contain it — that is the superseded testing project.

---

## 2. The domain, polytos-system.com

1. **Vercel → your project → Settings → Domains → Add.** Enter
   `polytos-system.com`. Add `www.polytos-system.com` too if you want it to
   work.
2. Vercel then **shows you the exact DNS records to create** — an `A` record
   for the apex and a `CNAME` for `www`.
3. **Use the values Vercel shows you, not values from anywhere else**,
   including any value I might quote. Vercel has changed its apex IP address
   and now issues per-project CNAME targets in some cases, so a figure copied
   from an older guide points at the wrong place and the domain silently fails
   to verify. I could not reach Vercel's documentation from this environment
   to confirm today's values, so I am not going to guess at them.
4. Create those records at whoever hosts DNS for `polytos-system.com`, then
   return to Vercel and wait for **Valid Configuration**. Propagation is
   usually minutes.
5. Leave HTTPS alone; Vercel issues the certificate once the records resolve.

A Supabase *custom domain* is a separate, paid, per-project add-on and is
**not needed**. The project URL appearing in the browser's network tab is
normal and discloses nothing.

---

## 3. Protect the main branch

Branch protection **is available on your plan** — this repository is public,
and protected branches are free for public repositories. I cannot apply it
myself: the API path is blocked from my environment and the token I have lacks
the Administration permission.

**Settings → Branches → Add branch protection rule** (or *Add classic branch
protection rule*):

- Branch name pattern: `main`
- Tick **Require status checks to pass before merging**, then **Require
  branches to be up to date before merging**, and search for and select these
  four:
  - `checks, unit/integration, build`
  - `database (real PostgreSQL)`
  - `security release rehearsal (PostgreSQL 17, real Auth)`
  - `browser E2E (production build, fresh seed)`
- Tick **Do not allow bypassing the above settings** (this is `enforce_admins`)
- Leave **Require approvals** at **0**

That last point is not laziness. You are the only collaborator, and GitHub
does not let an author approve their own pull request, so at 1 approval no
pull request on this repository could ever be merged. Raise it to 1 the day a
second maintainer exists; nothing else needs changing.

Only those four checks are listed because only those four run on every pull
request. A required check that sometimes skips leaves a pull request
permanently pending — `config/branch-protection.json` records the same
reasoning.

The database security gate is deliberately not a separate entry: it runs as a
step inside `database (real PostgreSQL)`, so requiring that job enforces it.

---

## 4. Backups

See `docs/POLYTOS-DISASTER-RECOVERY.md` section "Setting it up". Three
secrets and one new private repository. Until they exist the daily backup
fails on purpose rather than pretending.

---

## 5. Order, and the one irreversible step

1. Set the environment variables (section 1).
2. Configure the domain (section 2).
3. Set up backups (section 4) — **before** real data exists, not after.
4. Protect `main` (section 3).
5. Create the first Owner: Actions → *Polytos bootstrap first Owner*. Set
   `BOOTSTRAP_OWNER_PASSWORD` first; the workflow refuses without it, because
   otherwise it would print a generated password into a public log.
6. **Last: lift the deployment hold.** `vercel.json` currently sets
   `git.deploymentEnabled.main` to `false`. Changing it to `true` is the single
   edit that re-enables production deployment. Make it its own commit.

Step 6 is last because lifting the hold deploys whatever the variables
currently say. Done first, it deploys production against nothing, or against
the old testing database.
