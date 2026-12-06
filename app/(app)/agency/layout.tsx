import { headers } from 'next/headers';
import type { ReactNode } from 'react';

import { AgencyModuleNav } from '@/components/agency/module-nav';
import { ROUTES } from '@/config/app';
import { requireAuth } from '@/lib/auth/context';
import { PATHNAME_HEADER, SEARCH_HEADER } from '@/lib/supabase/proxy';

/**
 * Agency Services: the module's section list, above every screen in it.
 *
 * ## Why a layout and not a line on each page
 *
 * Phase 6 §6.1 gives the rail six entries — Record Transaction, Register and
 * Reports, under Agent Banking and under Mobile Money — and forbids reaching
 * that number by deletion: "Float, commission, settlement and reconciliation
 * screens must be preserved as tabs or sections, not deleted." Twenty-one
 * destinations therefore moved out of the rail and into the section list that
 * `AgencyModuleNav` renders, and that list has to be present on every screen
 * inside the module, not only on the three the rail links to. Otherwise the
 * first click into float or settlement would be the last: the sections would
 * be gone and the only way back would be the rail, which no longer carries
 * them.
 *
 * Rendering it here is what makes that true by construction. The alternative
 * was the same eight lines in each of fifteen page components, and the
 * sixteenth screen — the next one somebody adds — would be the one that forgot
 * them. That omission is exactly defect F12: `/agency/record` existed, worked,
 * and was reachable only by typing its URL, because the screen was built and
 * the navigation was not.
 *
 * ## Why the path and the query arrive as headers
 *
 * A layout receives neither, and both are needed: the query carries the module
 * whose sections these are, and the path and query together say which chip is
 * the screen being read. The proxy forwards them — see `SEARCH_HEADER` — so
 * this stays a Server Component and the twenty-four links cost no JavaScript
 * on a counter phone. Reading the query here is for display only; each page
 * still reads its own `searchParams` for anything it filters by.
 *
 * ## Why the authorization is not repeated here
 *
 * `app/(app)/layout.tsx` has already run `guardPage` for this request and
 * refused anyone who may not be here; `getAuthContext` is request-cached, so
 * `requireAuth` reads that same resolved session rather than a second one. Each
 * page under this layout still guards its own capability, and Row Level
 * Security still refuses the rows — a navigation layout is not a boundary and
 * is not treated as one.
 *
 * What the reader's roles are *for* here is hiding chips that would refuse on
 * arrival: a Secretary/Treasurer holds no `agency:reconcile`, so the two
 * reconciliation sections are not offered to them.
 *
 * ## Why it renders nothing outside a module
 *
 * `AgencyModuleNav` returns `null` when the query carries no module, so
 * `/agency` itself and a direct visit to an unscoped screen look exactly as
 * they did before Phase 6. A list of Agent Banking sections above a screen
 * nobody opened from Agent Banking would be a claim about where the reader is
 * that is simply untrue.
 */
export default async function AgencyLayout({
  children,
}: {
  readonly children: ReactNode;
}) {
  const [context, requestHeaders] = await Promise.all([requireAuth(), headers()]);

  return (
    <div className="min-w-0 space-y-4">
      <AgencyModuleNav
        roles={context.roles}
        pathname={requestHeaders.get(PATHNAME_HEADER) ?? ROUTES.agency}
        search={requestHeaders.get(SEARCH_HEADER) ?? ''}
      />
      {children}
    </div>
  );
}
