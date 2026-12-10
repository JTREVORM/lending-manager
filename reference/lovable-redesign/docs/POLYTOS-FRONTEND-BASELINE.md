# Polytos — frontend baseline

The visual baseline the Phase 0 import reproduces. The original stylesheet is `src/app/globals.css` (1,831 lines, untouched) and is loaded through `src/styles.css`. Brand: `public/brand/polytos-logo.{jpg,webp}`, `public/favicon.png`, `public/icons/*`. Typeface: Inter variable (300–900) from `src/app/fonts/InterVariable.woff2`. Theme colour `#0B4394`, light scheme only.


## Tailwind v4, CSS-first

There is **no `tailwind.config.js`**. The whole design system is
`app/globals.css` — 1,831 lines — declared in Tailwind v4's `@theme` block:

```css
@import 'tailwindcss';

@theme {
  --color-brand-50: #f8fafc;
  ...
}
```

`postcss.config.mjs` loads `@tailwindcss/postcss` and nothing else.
`prettier-plugin-tailwindcss` sorts utility classes on format.

**133 design tokens** are declared. They were ported by *value* from a
reference microfinance system rather than approximated, which is why the file
documents provenance for each group:

| Group | What it holds |
| --- | --- |
| `--color-brand-*` | The brand ramp, 50–900, plus `brand-blue`, `brand-darkblue`, `brand-navy`, `brand-lightblue` |
| The working navy | `#0B4394`, `#093672`, `#083475`, `#06295E` — what the screens actually paint with |
| Accents | The amber `#F5A623` / `#fbbf24` actives, the `#eaf1f8` mobile record panel |
| Semantic set | The shadcn "new-york" slate set, in `oklch`, light and dark |
| Application names | `--color-accent`, `--color-surface`, `--color-page`, `--color-text`, `--color-sidebar`, and four status pairs |
| Radius | `--radius: 0.625rem` and its seven-step derived scale |
| Shadows | `--shadow-card`, `--shadow-card-hover`, `--shadow-modal` |

Both vocabularies resolve to the same colours: the application's own token
names are primary, and the reference's shadcn names are added as **aliases**,
because around 117 class references depend on the application's spellings and
renaming them would blank out every utility built on them.

**Dark mode is opt-in and currently unreachable.** The palette holds the full
`.dark` slate set, keyed to `data-theme="dark"` on the root element, and
nothing sets that attribute — so the staff interface is light everywhere. It
used to be wired to `prefers-color-scheme: dark`, which handed a dark workspace
to anyone whose device was set to dark mode; the file explains at length why
that is the wrong default for a ledger.

## The global class layer

A deliberate set of semantic classes sits beside the utilities, because a
ledger screen repeats the same structures on 147 routes:

- **Shell:** `.app-shell`, `.sidebar-gradient`, `.page-banner`,
  `.brand-gradient`, `.page-header-actions`, `.skip-link`
- **Forms:** `.form-field`, `.form-label`, `.form-section-title`, `.btn-save`
- **Type scale:** `.t-page-title`, `.t-section-title`, `.t-card-title`,
  `.t-body`, `.t-label`, `.t-caption`, `.t-helper`, `.t-metric`,
  `.t-metric-sm`, `.t-th`, `.tabular`
- **Surfaces and depth:** `.surface-raised-soft`, `.surface-inset`,
  `.surface-pressed`, `.elevation-1`–`.elevation-5`, `.glass`, `.lift`,
  `.pressable`, `.record-panel`, `.record-surface`
- **Tables:** `.table-responsive`, `.table-sticky-head`, `.table-cell-limit`,
  `.scroll-area`, `.scroll-x`, `.scroll-y`, `.no-scrollbar`
- **Mobile and print:** `.mobile-stack`, `.modal-mobile`,
  `.modal-body-scroll`, `.px-responsive`, `.w-screen-safe`, `.no-print`
- **Feedback:** `.chip`, `.chip-row`, `.feedback-pill`, `.loader`,
  `.loader-sm`, `.loader-on-dark`, `.loader-overlay`, `.animate-fade-in`,
  `.sw-update-notice`

`.tabular` matters more than it looks: money columns use tabular figures so
digits line up down a column.

## Typography

Inter, self-hosted as a variable font at `app/fonts/InterVariable.woff2`
(weights 300–900, SIL Open Font License in `OFL.txt`), loaded through
`next/font/local`. No Google Fonts request at runtime.

## The shared primitives — `components/ui` (22 files)

| File | What it is |
| --- | --- |
| `button.tsx`, `input.tsx`, `label.tsx`, `field.tsx` | Form primitives, with the field wrapper that renders validation errors |
| `password-input.tsx` | Password entry with reveal |
| `card.tsx`, `badge.tsx`, `alert.tsx` | Containers and status |
| `data-table.tsx` | **The table.** Every register in the system renders through it. See `docs/TABLE-DESIGN-SYSTEM.md` and `docs/TABLE-INVENTORY.md` |
| `data-value.tsx`, `money.tsx` | Labelled value display; `money.tsx` is the only correct way to render an amount |
| `page-header.tsx` | `PageHeader` and `ActionLink` — the heading block on every route |
| `section-tabs.tsx` | In-page tab navigation |
| `states.tsx` | Empty, loading and error states |
| `spinner.tsx`, `link-pending.tsx`, `retry-button.tsx` | Pending and retry affordances |
| `row-link.tsx` | Making a whole table row navigable without nesting anchors |
| `focus-on-appear.tsx` | Focus management for revealed content |
| `info-hint.tsx` | Inline explanation |
| `register.tsx`, `form-values.ts` | The register (list + filter) shell and form-value helpers |

Three conventions to keep:

1. **Render money through `money.tsx`.** Never with `toLocaleString()` at the
   call site. Amounts are integers in shillings and the component owns the
   formatting.
2. **Build a list through `register.tsx` / `data-table.tsx`.** The filter,
   pagination, empty state and sticky-head behaviour are already decided and
   documented.
3. **A client component owns input state and nothing else.** No data fetching,
   no business rules.

## The 26 feature folders

226 component files; 112 carry `'use client'` and the remaining 114 render on
the server. Per-folder counts are in
[`generated/05-module-inventory.md`](generated/05-module-inventory.md).

```
agency        audit        auth         benefits     brand        charts
clients       dashboard    delinquency  finance      guarantors   layout
loans         meetings     member-loans membership   notifications
payments      policy-update portal      pwa          reports      savings
settings      ui           users
```

`layout/` holds the shell, sidebar and navigation (driven by `config/app.ts`,
so a menu entry and its route guard come from the same place). `charts/` holds
the dashboard visualisations. `brand/` holds the logo lockup — the brand assets
are in `public/brand/`.

## Accessibility

`docs/UI-ACCEPTANCE-CHECKLIST.md` is the standard the screens were held to.
The excluded test tree ran `@axe-core/playwright` against the routes; the
checklist survives in this package, the automated check does not.
