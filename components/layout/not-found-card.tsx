import { ActionLink } from '@/components/ui/page-header';
import { Card } from '@/components/ui/card';
import { ROUTES } from '@/config/app';

/**
 * What a person is shown when a page does not exist — the card alone, with no
 * landmark around it.
 *
 * ## Why the landmark is the caller's business
 *
 * Next renders `not-found.tsx` inside whichever layout is active for the
 * segment that called `notFound()`. Both of this application's shells already
 * provide `<main id="main-content">` — the staff rail in
 * `components/layout/sidebar-toggle.tsx` and the customer portal in
 * `components/layout/portal-shell.tsx` — so a not-found page that supplies its
 * own `<main>` nests one inside the other wherever it is reached from inside
 * the application. That is two main landmarks on one page: "skip to main
 * content" becomes ambiguous, and the one it lands on is the wrong one.
 *
 * Phase 9 found exactly that, at all three viewports, on any route inside
 * `(app)` that calls `notFound()` — a staff member following a stale link to a
 * client who no longer exists, which is the commonest way to meet this page at
 * all.
 *
 * A URL that matches no route in the tree still renders the root
 * `app/not-found.tsx`, where there is no shell and therefore no landmark
 * either, so that one keeps its `<main>`. Hence this split: the card is shared,
 * and each caller supplies the element that is right where it sits.
 */
export function NotFoundCard() {
  return (
    <Card className="w-full text-center">
      <p className="text-text-muted text-sm font-semibold">404</p>
      <h1 className="mt-1">Page not found</h1>
      <p className="text-text-muted mt-2 text-sm">
        That page does not exist, or it has moved. If you followed a link from inside the
        system, please let your administrator know.
      </p>
      {/* A navigation control is a link, not a button. */}
      <ActionLink href={ROUTES.dashboard} className="mt-5">
        Return to the dashboard
      </ActionLink>
    </Card>
  );
}
