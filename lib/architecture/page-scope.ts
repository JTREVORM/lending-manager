/**
 * Which dedicated page is being rendered, for the rest of this request.
 *
 * A dedicated page is the original screen at its own address with one filter
 * fixed: `/clients/active` is `/clients?status=active`. The screen's own
 * component is unchanged and knows nothing about that, so three shared pieces
 * need to be told — the banner, which should say "Active Clients" rather than
 * "Clients"; the jump-nav, which would offer the other views of a page that
 * now shows one; and the section filter, which would offer a choice the URL
 * has already made.
 *
 * The store is per-request: `cache()` gives each request its own object, and
 * the wrapper in `dedicated-page.tsx` fills it in before the page it wraps
 * renders, so every server component below reads the same answer. Client
 * components do not read it — they have `usePathname()` and the same table —
 * which is why nothing here is imported across a `'use client'` boundary at
 * render time.
 */
import { cache } from 'react';

import type { SubmoduleDefinition } from './navigation';

interface Scope {
  current: SubmoduleDefinition | null;
}

/**
 * Created on first use rather than at import.
 *
 * `components/ui/page-header.tsx` is pulled into a client bundle by
 * `ActionButton`, so this module is bundled with it. `cache()` at module scope
 * would run there; called only from a server render, it does not.
 */
let store: (() => Scope) | null = null;

function scopeStore(): Scope {
  store ??= cache((): Scope => ({ current: null }));
  return store();
}

export function setPageScope(definition: SubmoduleDefinition | undefined): void {
  scopeStore().current = definition ?? null;
}

export function pageScope(): SubmoduleDefinition | null {
  return scopeStore().current;
}

/**
 * Whether a section of a multi-section screen should render.
 *
 * `/settings/lending` is the lending section of the settings screen, so the
 * other six do not belong on it. On the screen's own address every section
 * renders, as it always has.
 */
export function scopeShowsSection(headingId: string): boolean {
  const scope = pageScope();
  if (scope === null) return true;

  const section = scope.fixed.section;
  if (section === undefined) return true;

  return SECTION_HEADINGS[section] === headingId;
}

/**
 * The heading each `?section=` names, for the screens that have sections.
 *
 * Settings names six of its seven; Finance's `?section=cash` names the cash
 * position. Kept here rather than in the pages so that adding a dedicated page
 * and forgetting the mapping is a visible omission in one file.
 */
const SECTION_HEADINGS: Readonly<Record<string, string>> = {
  company: 'company-heading',
  branches: 'branches-heading',
  lending: 'rules-heading',
  guarantors: 'guarantors-heading',
  finance: 'finance-heading',
  references: 'references-heading',
  cash: 'cash-position-heading',
};

/**
 * Whether one slice of the collection summary should render.
 *
 * The rail's "Collections by method / staff / branch / product" entries are
 * `?section=` views of one screen, and each now has an address. The slice ids
 * are `by-method`, `by-staff` and so on, which is also the fragment those
 * links carried.
 */
export function scopeShowsSlice(sliceId: string): boolean {
  const scope = pageScope();
  if (scope === null) return true;

  const section = scope.fixed.section;
  if (section === undefined) return true;

  return `by-${section}` === sliceId;
}

/**
 * Whether the jump-nav belongs on this page.
 *
 * It does not on a dedicated page: it lists the views of a screen, and the
 * reader has arrived at one of them by name.
 */
export function scopeShowsTabs(): boolean {
  return pageScope() === null;
}
