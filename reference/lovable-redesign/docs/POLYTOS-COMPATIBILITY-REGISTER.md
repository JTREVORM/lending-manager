# Polytos — compatibility register

Every place where the Lovable (TanStack Start) staging app differs from the
original Next.js system. Original files under `src/app`, `src/components`,
`src/lib`, `src/config` and `src/types` remain unchanged. Adaptation lives in
build aliases, shims, generated routes, and `src/cloud/`.

| # | Original | Replacement | Why | Integration implication |
| --- | --- | --- | --- | --- |
| 1 | `app/**/page.tsx` routing | Generated `src/routes/*.tsx`, each importing the original page | Lovable runs TanStack Start | Route files are staging-only; page files remain portable |
| 2 | React Server Components | `src/rsc/resolve.ts` + `src/rsc/server-page.tsx`; marker plugin in `vite.config.ts` | No RSC runtime here; components resolve in the browser | Original components stay free of TanStack imports |
| 3 | Layout nesting | Layout chain composed per route inside `ServerPage` | Same framework difference | Layouts re-run on navigation |
| 4 | Root `app/layout.tsx` | `src/routes/__root.tsx` reproduces metadata, icons, theme colour and body; font loaded in CSS | One root shell | Service worker is not registered |
| 5 | `app/globals.css` | `src/styles.css` adds Tailwind scanning directives and Inter `@font-face` | Tailwind Vite integration | Original stylesheet remains the master |
| 6 | `next/link` | `src/shims/next/link.tsx` | Next is not installed | `useLinkStatus` always reports not pending |
| 7 | `next/navigation` | `src/shims/next/navigation.ts`; browser redirects navigate directly, while server signals/not-found remain handled by `ServerPage` and the root boundary | React otherwise logs Next-style Server Action redirects as action failures | Original actions and guards stay unchanged; `router.prefetch` is a no-op |
| 8 | `next/headers` | `src/shims/next/headers.ts`; route and browser headers | Original server actions resolve in the browser | Pre-sign-in IP limiting is completed server-side from the real request address |
| 9 | `next/cache` | `src/shims/next/cache.ts` re-resolves the page | Same | Equivalent visible refresh behaviour |
| 10 | `next/server`, `next/image`, `next` types | Shims under `src/shims/next/` | Same | None |
| 11 | `server-only` imports | Empty shim for original modules; actual privileged work moved to TanStack server functions | Original server components resolve in the browser | Privileged secrets and admin clients remain server-only in `src/cloud` |
| 12 | `lib/supabase/server.ts`, `lib/supabase/admin.ts`, `@supabase/ssr` | `src/cloud/supabase/server.ts`, `admin.ts`, and `src/shims/supabase-ssr.ts` | Connect original signatures to isolated Cloud | Reads/writes use the user session and RLS; admin adapter calls authorised server functions only |
| 13 | `node:crypto`, `node:fs/promises`, `node:path` | `src/shims/node-*.ts` | Browser compatibility | Public-file reads fetch the same URL; rate-limit hashing is reproduced exactly |
| 14 | 12 CSV export route handlers | `src/rsc/export-handler.tsx` runs the original handler and downloads the file | Original handlers are not server routes here | Exports use Cloud data; downloads need fresh verification |
| 15 | Health route, app manifest, `public/sw.js` | Not served | Production infrastructure and stale-preview risk | Unsupported in staging by design |
| 16 | `proxy.ts` | Not used; original `guardPage` still redirects anonymous users | No Next middleware in the browser resolver | Server functions independently authenticate every privileged call |
| 17 | Database and RLS | All 260 original migrations applied to isolated Cloud in filename order | User authorised Cloud activation | 105 tables, 81 views, 505 functions, 151 public policies and 15 storage policies; no production connection. Fresh rebuilds use `reference/supabase/migrations/`; Drizzle transfer batches are applied history, not standalone rebuild sources |
| 18 | Supabase Auth | Cloud Auth with the original phone-derived email and password flow; email/password provider enabled, public sign-up and anonymous users disabled | Demo sign-in removed; phone sign-in uses an internal derived email | Forced password change and administrative account actions use the protected server boundary |
| 19 | Supabase Storage | Six original private buckets plus original storage policies | Demo refusals removed | Upload/download is available subject to RLS; not yet exercised end-to-end |
| 20 | `process.env.NEXT_PUBLIC_*` | Exact public keys map to generated `VITE_SUPABASE_*` values in `vite.config.ts` | Preserve original public env validation | The whole `process.env` is not replaced, so private server runtime variables stay server-only |
| 21 | Phase 0 demo notice and mock services | Removed, including `src/mock/` and its seed generator | User discarded demo mode | No demo credentials or synthetic records remain |
| 22 | TypeScript options | `tsconfig.json` matches original compiler settings and aliases Cloud adapters/shims | Compile original code unchanged | None |
| 23 | Pre-sign-in privileged rate limiting | `consumeSignInRateLimit` server function; only `auth.sign-in`, 8 attempts per 300 seconds | `consume_rate_limit` is not granted to anonymous browsers | Returns no business data; real request IP is hashed server-side |

| 24 | `lib/validation/common.ts` password primitive and credential form hints | `src/cloud/password-policy.ts`, `password-transform.ts` in Vite and verification tests | User approved six-character minimum plus number/symbol | Original ZIP stays unchanged; port the approved policy explicitly to Next.js |
| 25 | `components/auth/change-password-form.tsx`, original browser-resolved change action | Alias to `src/cloud/change-password-form.tsx`, authenticated `src/cloud/password.functions.ts` | Temporary changes omit current password; update and unlock happen server-side before automatic destination navigation | Independent legacy confirmation endpoint is refused; voluntary changes still pass current password to Auth; staff `/`, clients `/portal` |
| 26 | Static password hint and submit-only confirmation errors | Live requirement check marks and confirmation status in the Cloud change-password form, using shared `passwordFeedback` rules | User requested green checks for length/digit/symbol and live mismatch/matching feedback | No authentication or password-update flow change; original ZIP untouched; confirmation rechecks on either field changing |

## Phase 0 page-separation additions

| # | Original | Replacement | Why | Integration implication |
| --- | --- | --- | --- | --- |
| 27 | Query-only/anchor operational destinations | 101 dedicated generated routes with fixed original selectors | Every submodule has its own page identity | Old links canonicalise; all original paths retained |
| 28 | Combined settings, finance, collections and recovery display | Existing operational sections extracted before rendering | Show only current submodule controls | Next.js adoption should extract these into reusable page components |
| 29 | Agency operations hidden in a second in-page list | Original 25-operation registry per branch in expandable sidebar | Make all existing operations discoverable | No invented operations or providers; shared original actions remain |
| 30 | Source permission prefix would not recognise scoped Agency paths | Canonical base path at original permission lookup | Preserve exact existing capability | Original page-specific checks and RLS unchanged |
| 31 | Missing consistent breadcrumb; generic/static titles | Shared breadcrumb and source-derived page definition | Match title and current module to dedicated destination | Dynamic profile/detail titles remain original |
| 32 | React list/form warnings and guard redirect fallthrough | Resolver keys, React-managed form encoding and guard redirect signal | Remove compatibility noise and terminate refusal rendering | No business validation or authentication policy changes |
| 33 | Interactive filter directive could be displaced by adapter imports | Keep the original use-client directive first | Report and audit filters must be rendered by React, not the compatibility resolver | Both shared filter transforms have regression tests; all affected pages rechecked |
| 34 | Direct Agency record URL lacked a matching scoped sidebar child | Expand the existing Agency parent without guessing banking/mobile-money branch | Keep original record URLs directly accessible | No fabricated active operation or permission change |
| 35 | Provider overview rejected missing/wrong-module codes but related commission/statements did not | Reuse the exact original provider existence/module test after the original guard | Direct related detail links must identify a real provider in that module | Failed reads are not 404s; original actions and calculations unchanged; 12 browser checks pass |

## One-page new-loan application
| Original | Scoped replacement | Preservation / limitation |
| --- | --- | --- |
| Start application, then a separate working screen | One new-loan form with live figures, guarantors, collateral and Submit application | Original source untouched; existing edit form remains |
| Preview below the long form | Live summary beside principal and optional monthly breakdown | Original calculation and calendar schedule engines; estimates only |
| Create only a draft | Compose original create/detail/submit/approve actions | Verified Owner/Admin and Manager auto-invoke original approval; Secretary stays pending; no automatic release of money |
| Independent detail saves | One submission sequence with explicit partial-save recovery | Not an atomic transaction; saved ID is retained and repeated creation disabled on failure |

## Approved register layout adapter — 10 December 2026
| Boundary | Adaptation | Preservation |
| --- | --- | --- |
| 44 original register hosts / 108 destinations | Annotate original return wrappers and compose a shared banner/summary/records panel | Original source untouched; dedicated submodules and guards retained |
| Header actions | Same action nodes inside the records panel above filters | No new capabilities, fake controls or altered handlers |
| Filters / record count / pagination | Shared scoped layout, count below records | Existing URL filtering, queries, limits and paging retained |
| Summary cards | Reuse existing summary or label current authorised page rows | No invented portfolio totals or extra reads |
| Mobile registers | Two-column summaries and existing record cards | Touch-sized controls; no hidden required record information |
