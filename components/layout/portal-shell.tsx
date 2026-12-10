import type { ReactNode } from 'react';

import { PageBreadcrumb } from '@/components/layout/breadcrumb';

import { CompanyLogo } from '@/components/brand/company-logo';
import type { AuthContext } from '@/lib/auth/context';
import { getPortalBranding } from '@/lib/data/company';
import { getPortalFeatures } from '@/lib/data/portal';
import { SignOutButton } from './sign-out-button';
import { PortalTopNav } from './portal-top-nav';
import { PrimaryNav } from './primary-nav';

/**
 * The client portal shell.
 *
 * Structurally separate from the staff shell rather than a variant of it. A
 * borrower and a cashier see different systems, and keeping the two shells
 * apart means a staff-only menu entry cannot leak into a borrower's view
 * through a shared component gaining a new item.
 *
 * ## Two layouts, not one layout stretched
 *
 * Before Phase 9 this was the phone layout at every width: a 48rem column
 * centred in a 1440px window, with the fixed bottom tab bar floating over the
 * middle of the content. A borrower checking a balance from an office desktop
 * saw a page that looked unfinished, and the bar covered whatever was behind
 * it.
 *
 *   - **< 768px** — the compact layout it always had: a sticky header and a
 *     bottom bar in thumb reach. Polytos Phase 3's nine sections do not need
 *     new bar mechanics: four sit in the bar and the rest behind *More*,
 *     which `splitForBottomBar` already handled.
 *   - **≥ 768px** — a horizontal navigation on its own row beneath the brand,
 *     a wider content column, and no bottom bar at all. The page is laid out
 *     for the screen it is on.
 */
export async function PortalShell({
  context,
  children,
}: {
  readonly context: AuthContext;
  readonly children: ReactNode;
}) {
  // Polytos Phase 3. Two reads, in parallel, both request-scoped through
  // `cache()` — so the pages inside `children` resolve the same two values
  // without issuing the queries a second time. Which is the point: every
  // section below needs to know whether this customer is a member, and
  // without the memoisation the shell and the page would each ask.
  const [branding, features] = await Promise.all([
    getPortalBranding(),
    getPortalFeatures(),
  ]);

  // The three membership entries, as plain booleans for the client
  // components. `PortalFeatures` carries two more facts the menu does not
  // need — whether a client record is linked at all, and whether the
  // membership is live — and passing the whole object would send a shape
  // across the boundary that the navigation has no business reading.
  const navFeatures = {
    membership: features.membership,
    savings: features.savings,
    benefits: features.benefits,
  };

  return (
    // The same `.app-shell` tint the staff side stands on, so a borrower and
    // a cashier are plainly looking at one product.
    <div className="app-shell min-h-dvh">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* The staff header's geometry: solid white, a 64px row, a slate bottom
          border and `shadow-xs`. Sticky rather than fixed, because the portal
          is one short column and a fixed header would need a matching offset
          on a page that does not otherwise need one. */}
      <header className="border-border bg-surface sticky top-0 z-20 border-b shadow-xs print:hidden">
        <div className="mx-auto flex w-full max-w-5xl items-center gap-2.5 px-4 py-3 sm:px-6">
          {/* The reference's brand mark: the logo on a white tile. Phase 12
              puts the company's own mark in it — a borrower's shell is the
              one that most needs to say whose system this is. The tile keeps
              a hairline border, because the portal header is already white
              and a white tile on white would disappear. */}
          <CompanyLogo
            companyName={branding.companyName}
            logoPath={branding.logoPath}
            size="nav"
            className="border-border border"
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-black tracking-wider uppercase">
              {branding.companyName}
            </span>
            <span className="text-text-muted block truncate text-[11px]">
              {context.fullName}
            </span>
          </span>

          <div className="shrink-0">
            <SignOutButton className="w-auto px-2" />
          </div>
        </div>

        {/* Desktop and tablet: the destinations get a row of their own beneath
            the brand, so the bottom bar can be dropped entirely rather than
            floated over content.

            They used to sit in the brand row itself, and with nine of them that
            row no longer worked: the navigation's natural width consumed the
            whole 64rem column, the company name beside it is the flexible cell,
            and a flexible cell with nothing left to give collapses to zero.
            The lender's name disappeared at every width from 768px up — caught
            by `portal.spec.ts`, *'carries the lender's identity, not a generic
            shell'*, which is exactly the failure that test exists to notice.
            Giving the navigation its own full-width row fixes the cause rather
            than the symptom: nothing competes with the brand for space, and
            nine entries have the column to themselves. */}
        <div className="border-border/60 hidden border-t md:block">
          <div className="mx-auto w-full max-w-5xl px-4 py-1.5 sm:px-6">
            <PortalTopNav permissions={context.permissions} features={navFeatures} />
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-5xl px-4 py-5 pb-24 sm:px-6 md:pb-10"
      >
        <PageBreadcrumb />
        {children}
      </main>

      <nav
        aria-label="Main navigation"
        // Named so a test can ask about the bar itself rather than about
        // "whichever nav contains the More button" — the More sheet holds the
        // overflow destinations and lives inside this element, so matching on
        // its contents finds every link, not the four in the bar.
        data-nav="bottom-bar"
        className="border-border bg-surface fixed inset-x-0 bottom-0 z-20 flex gap-0.5 border-t px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] shadow-[0_-1px_3px_rgba(0,0,0,0.06)] md:hidden print:hidden"
      >
        <PrimaryNav
          variant="bottom-bar"
          menu="portal"
          permissions={context.permissions}
          portalFeatures={navFeatures}
          sheetFooter={<SignOutButton />}
        />
      </nav>
    </div>
  );
}
