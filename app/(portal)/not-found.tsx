import { NotFoundCard } from '@/components/layout/not-found-card';

/*
 * No `metadata` export here on purpose. A page inside the group is only ever
 * reached by `notFound()` from a route segment that has already produced its
 * own metadata — there is no catch-all inside the group, so an unmatched URL
 * falls through to `app/not-found.tsx` instead — and that segment's title is
 * the one the browser keeps. An export here would read as if it set the tab
 * title and would never do it. The tab therefore still says what the person
 * was trying to open ("Client"), which Phase 9 recorded rather than corrected:
 * see PHASE-9-AUDIT.md, F9-01.
 */
/**
 * The same, inside the customer and member portal, which has a `<main>` of
 * its own in `components/layout/portal-shell.tsx`.
 */
export default function PortalNotFound() {
  return (
    <div className="mx-auto flex max-w-md items-center justify-center py-10">
      <NotFoundCard />
    </div>
  );
}
