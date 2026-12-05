import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  stateFile,
  test,
  watchForBrowserErrors,
} from './fixtures';
import { evidencePhase8 } from './evidence';

test.describe('operational certification responsive routes', () => {
  test.use({ storageState: stateFile('owner') });

  const routes = [
    '/membership/enrol',
    '/membership/' + fixtures.memberships.borrowing,
    // Polytos Phase 8. Policy transition management is retired and this
    // route now redirects, so the certification sweep reads the screen that
    // replaced it: the largest form in the application, and the one whose
    // layout at 390px is worth certifying.
    '/membership/settings',
    '/savings/' + fixtures.savings.qualified,
    '/member-loans',
    '/loans/' + fixtures.memberLoans.active,
    '/benefits/claims/new',
    '/benefits/claims/' + fixtures.benefitClaims.paid,
    '/meetings/' + fixtures.meetings.upcoming,
    '/meetings/fines/' + fixtures.fines.unpaid,
    '/finance/ledger',
    '/finance/trial-balance',
    '/finance/reconciliation',
  ];

  for (const path of routes) {
    test('renders without page overflow or runtime errors: ' + path, async ({ page }) => {
      const browser = watchForBrowserErrors(page);
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page).toHaveURL(path);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await expectNoErrorBoundary(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
      expect(browser.errors).toEqual([]);

      // Polytos Phase 8 §12 asks that the settings interface be usable on
      // desktop, tablet and mobile. This sweep is the only place that opens
      // one screen at all three widths, so the evidence for that claim is
      // taken here, named for the viewport it was taken at.
      if (path === '/membership/settings') {
        await evidencePhase8(page, 'p8-s1-membership-settings');
      }
    });
  }
});
