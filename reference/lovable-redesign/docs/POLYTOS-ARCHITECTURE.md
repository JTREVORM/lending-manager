# Polytos — architecture

## Original (authoritative, production)
- Next.js 16 App Router, React 19.3, TypeScript 6, Tailwind CSS 4.3, Zod 4,
  lucide-react, `@supabase/ssr` + `@supabase/supabase-js`. Deployed on Vercel
  (`reference/vercel.json`), CI in `reference/github-workflows/`.
- `app/`: 133 pages, 14 route handlers (12 CSV exports, `api/health`,
  `manifest.webmanifest`), layouts for root, `(app)`, `(app)/agency`, `(auth)`,
  `(portal)`, plus `error`, `global-error`, `not-found`, `offline`.
- `components/`: 233 files in the ZIP (the package manifest says 226).
- `lib/`: 21 Server Action modules (196 actions), 28 read modules (229
  queries) in `lib/data`, pure domain rules in `lib/domain`, Zod schemas in
  `lib/validation`, permissions in `lib/permissions`, auth in `lib/auth`, and
  Supabase clients in `lib/supabase`.
- `proxy.ts`: refreshes the session, redirects anonymous visitors, and sets
  pathname/search headers.
- Database: 260 migrations. Applying the complete series produces 105 tables,
  81 views, 505 functions, 151 public policies and 15 storage policies in
  Cloud. The older static type inventory lists 102 tables and 80 views; the
  final migration series is authoritative for the resulting schema.
- `reference/supabase/migrations/` remains the authoritative source for a fresh
  database rebuild. The generated Drizzle files are Cloud's applied import
  history; their numbered transfer batches are not standalone rebuild sources.
- Authorisation layers: proxy → `guardPage` and per-path capability → RLS and
  permission-checking financial functions. Money and approval rules were not
  changed during Cloud activation.

## This Lovable project (staging with isolated Cloud backend)
- TanStack Start v1 (React 19, Vite), which Lovable requires. Next.js cannot
  run here directly.
- The original `app/`, `components/`, `lib/`, `config/`, `types/` remain
  unchanged in `src/`; compatibility is provided by aliases and shims.
- `tools/generate-routes.py` creates one TanStack route per original page and
  CSV export. `src/rsc/server-page.tsx` hosts the original page and layout
  chain, and `src/rsc/resolve.ts` resolves server components in the browser.
- All routes use `ssr: false`. Browser queries carry the signed-in user's
  Cloud session, so the imported RLS policies are the data-access boundary.
- `@/lib/supabase/server` resolves to `src/cloud/supabase/server.ts`, which
  returns the generated Cloud browser client. No secret key is present.
- `@/lib/supabase/admin` resolves to `src/cloud/supabase/admin.ts`, a narrow
  adapter over TanStack server functions. `src/cloud/privileged.functions.ts`
  authenticates the caller and rechecks the original capability before loading
  the generated server-only administrative client.
- Privileged operations are allow-listed: staff/customer login creation and
  reset, rollback of incomplete logins, customer account linking, self-service
  password-change confirmation, and pre-sign-in rate limiting. Arbitrary RPC,
  table, column, and Auth operations are rejected.
- Cloud Auth uses the original phone-to-derived-email sign-in implementation.
  Its email/password provider is enabled because phone sign-in depends on it;
  public sign-up and anonymous users are disabled. Accounts are provisioned
  only by the original trusted bootstrap or authorised administration flow.
  There are no demo accounts or default passwords.
- All six original document buckets are private with their original size and
  media-type limits; storage RLS comes from the original migrations.
- The separate production database remains disconnected and no production
  credentials are stored.

```text
Original page (unchanged) ──► TanStack route ──► ServerPage
   │
   ├─ Reads/writes ─► src/cloud/supabase/server ─► user session + Cloud RLS
   ├─ Privileged account action ─► src/cloud/supabase/admin
   │      ─► authorised TanStack server function ─► server-only admin client
   └─ next/* ─► src/shims/next/*
```

## Porting designs back
Designs change only files under `src/components` and `src/app` (and the
stylesheet). Those files keep Next.js imports, so they can be copied back into
the Next.js repository as-is. Never add TanStack imports to them.

## Approved password-change boundary
`src/cloud/password.functions.ts` validates the six-character number/symbol policy and checks `current_session_context` against the authenticated caller. Only a verified `must_change_password` account uses the privileged self-only credential update; ordinary changes use user Auth with `current_password`. The same server operation clears `confirm_password_change` only after Auth succeeds and records the audit event best-effort. A separate caller-requested confirmation is refused. `src/cloud/change-password-form.tsx` replaces the original form via alias and performs a full destination navigation after successful update/unlock, avoiding stale resolved guard state. The shared transform leaves original ZIP files byte-for-byte intact.

## Independent operational-page architecture

```text
Original sidebar + Agency section registry (unchanged ZIP)
    -> tools/export-navigation.ts
    -> tools/build-submodule-map.py
    -> tools/submodule-map.json + original-navigation.json
    -> tools/generate-routes.py
    -> 133 original + 101 dedicated route components + 12 export handlers
    -> ServerPage -> original guards/layouts/pages -> original shared controls
```

`src/architecture/navigation.ts` canonicalises legacy destinations and supplies immutable page selectors. `page-definition.ts` derives static titles from original navigation. `breadcrumb.tsx` identifies the current module/page. `page-projection.ts` extracts the original settings/finance/collection sections and removes cross-submodule selectors before display; it does not recalculate or mutate financial data. Every independent URL has its own generated component, not a wildcard page switcher.

`source-transform.ts` adapts the unchanged sidebar, scope controls, permission lookup and compatibility rendering. A capability is looked up using the original source route; the original page guard and RLS remain in force. Additional navigation capabilities are copied, not replaced. Names used for extraction are marked for stable minified compilation. Original detail-page tabs are not removed. Guard redirects throw the compatibility signal so an authentication refusal cannot continue rendering; action redirects retain their previous behavior. React-managed forms omit redundant multipart attributes, and resolved child arrays retain keys.

**Portability:** the authoritative Next.js files remain byte-for-byte unchanged. The navigation JSON contains the original-to-dedicated mapping needed when adopting the correction in Next.js. TanStack route wrappers are staging-specific; the projection adapter currently depends on the compatibility resolver, so production adoption must turn these existing original UI sections into shared Next.js page components. This turn does not modify the separate production repository.

**Caution:** settings and some Agency report pages still perform their original shared data reads before section extraction. Portfolio aggregates can be slow even with no client/loan records. Optimising those queries, changing schemas or adding operational workflows is outside this architecture-only approval.

Client directives must remain the first statement when transforms inject imports. Shared report/register filters are interactive client components and must never be invoked by the server-component resolver. Direct Agency record paths expand Agency without guessing a scoped branch when the URL provides none.

Related provider commission/statements detail pages apply the same existence/module rule as the original provider overview, after its original permission guard. The pure provider-route adapter preserves failed reads rather than treating them as missing records.

## One-page loan origination boundary
`src/cloud/loan-application-form.tsx` is a scoped replacement for the original LoanForm import; an existing loan delegates to the original form, keeping draft editing unchanged. The new-page source transform adds verified actor roles and current consent terms without modifying the original page. `loan-submission.ts` validates inline entries before creation and composes existing RLS-protected actions. `loan-submission-policy.ts` uses the original arithmetic/schedule engines and the verified role matrix to sequence submission and conditional approval. It never supplies a target approved status or invokes disbursement. Each write retains its original checks; this is not an atomic multi-table transaction. Failures retain a draft/pending ID for safe continuation instead of pretending the whole operation succeeded.

## Approved register composition boundary
`isRegisterPageSource` identifies original static register hosts, including audit/recovery and agency account lists, but excludes original forms, dynamic details and genuine settings/Agency overview hosts. The source transform annotates returned wrappers without modifying ZIP files. `ServerPage` composes the existing fixed-page projection with `registerLayoutProjection`; the latter relocates the same header actions into the records panel, reuses existing summaries and preserves children/props. Scoped CSS flattens the original filter card visually, puts result counts after records, and retains mobile record cards. Page-row counts are explicit; no new database reads or writes are introduced.
