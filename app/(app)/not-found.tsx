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
 * A record that does not exist, reached from inside the staff application —
 * a stale link to a client, a loan or a claim that has gone.
 *
 * No `<main>`: the staff shell already renders `<main id="main-content">`
 * around this, and a second landmark inside it is the defect Phase 9 found.
 */
export default function AppNotFound() {
  return (
    <div className="mx-auto flex max-w-md items-center justify-center py-10">
      <NotFoundCard />
    </div>
  );
}
