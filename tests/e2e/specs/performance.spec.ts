import { expect, stateFile, test } from './fixtures';

/**
 * What a page actually costs, measured in a browser.
 *
 * ## Why in a browser, and why gzipped
 *
 * The people using this system are on phones, on mobile data, in Uganda.
 * Every kilobyte is somebody's airtime. Only a browser knows which chunks a
 * route pulls, and `transferSize` is the figure that crossed the network —
 * compressed, including headers — rather than the size on disk, which is
 * roughly three times larger and means nothing to a bill.
 *
 * `tests/integration/bundle.test.ts` guards the chunks themselves; this
 * guards the thing a person pays for.
 *
 * ## The budgets
 *
 * Measured on this build: 167-197 KB total per page, of which 153-164 KB is
 * JavaScript and 9 KB is CSS, over 14-32 requests. The ceilings are those
 * figures with working room, not round numbers.
 *
 * A budget that fails is not automatically a reason to raise the budget.
 */

/** Pages a member of staff opens in an ordinary morning. */
const PAGES = [
  '/',
  '/clients',
  // Membership Settings joins the budgeted pages for the reason the benefits
  // and agency sections did: the change that added it raised the bundle-total
  // ceiling, and a total raised without the new route under a per-page budget
  // would be a total raised on trust.
  //
  // Polytos Phase 8 moved this budget from `/membership/policies/new`, which
  // is now a redirect, to the screen that replaced it. The two are comparable
  // in weight and this one is heavier: five client forms rather than one, and
  // it is the screen an Owner sits in while deciding the programme's terms. A
  // redirect has no bundle to budget, so leaving the old path here would have
  // measured nothing while appearing to measure the biggest form in the
  // application.
  '/membership/settings',
  // Polytos Phase 1. The membership register joins the budgeted pages, not
  // because it is heavy today — it reads one paged view — but because it is a
  // register a Secretary/Treasurer will open every morning from Phase 2, and
  // a page that gets its budget only once it is slow gets it too late.
  '/membership',
  '/loans',
  '/payments',
  '/payments/new',
  '/overdue',
  // Phase 14. The supervising screen, which reads a grouping-sets aggregate
  // over the whole active book — so it is the one most likely to drift, and
  // the one worth a budget.
  '/recovery',
  '/reports',
  // Polytos Phase 4. The benefits section joins the budgeted pages because
  // the phase that added it raised the bundle-total ceiling by 84 KB, and a
  // total raised without the new routes under a per-page budget would be a
  // total raised on trust. These three are the section's registers — the
  // screens a Secretary/Treasurer and a Manager open repeatedly — so they are
  // where a regression would be felt.
  '/benefits',
  '/benefits/claims',
  '/meetings',
  // Polytos Phase 4D. The agency section joins the budgeted pages for the
  // same reason the benefits section did: the phase that added it raised the
  // bundle-total ceiling, and a total raised without the new routes under a
  // per-page budget would be a total raised on trust.
  //
  // These five are where a regression would be felt. `/agency` and
  // `/agency/pending` are opened every few minutes by a counter officer and
  // a manager; `/agency/record` is the form the counter lives in;
  // `/agency/reports` reads four stacked views at once and is the heaviest
  // read in the section; `/agency/reconciliation/cash` carries a form inside
  // a table cell, which is the most JavaScript any agency screen ships.
  '/agency',
  '/agency/record',
  '/agency/pending',
  '/agency/reconciliation/cash',
  '/agency/reports',
  // Polytos Phase 4E. Two more, for the same reason again: this phase raised
  // the bundle-total ceiling from 670 to 676, so its routes go under the
  // per-page budget rather than being taken on trust.
  //
  // `/agency/money/DEMO_AIRTEL` is the heaviest of the five Mobile Money
  // screens — the float trade form, and a register with a verify, a refuse
  // and a reverse form inside its cells. `/agency/lines` renders a card per
  // agent line, each carrying three forms, so it is the one that grows with
  // the data rather than with the code.
  '/agency/money/DEMO_AIRTEL',
  '/agency/lines',
  // The Agency redesign. Three of its five new routes, chosen the same way
  // the five above were: where a regression would actually be felt.
  //
  // `/agency/cash-banking` carries the only new client component in the
  // redesign — a form with a consequence panel, plus the checker's decision
  // controls inside a table cell — so it is the heaviest new screen and the
  // one the total-bundle raise was argued on. `/agency/banking` is the
  // module's landing screen and reads three sources at once.
  // `/agency/transfers` reuses the Phase 4E float trade form and renders a
  // register with post, reject and reverse controls in its cells, which is
  // the most JavaScript any agency screen ships.
  //
  // The other two new routes — `/agency/banking/accounts` and
  // `/agency/accounts/[accountId]` — are Server Components rendering tables
  // and ship no JavaScript of their own, so they would be measuring the
  // shell.
  '/agency/cash-banking',
  '/agency/banking',
  '/agency/transfers',
  // The Owner's decisions. Both routes that gained a client component, for
  // the same reason as every entry above: this round raised the bundle-total
  // ceiling from 687 to 693, and a total raised without the new routes under
  // a per-page budget would be a total raised on trust.
  //
  // `/agency/staffing` renders a card per agent account, each carrying an
  // authorise form and a withdraw form per authorised person — so like
  // `/agency/lines` it grows with the data rather than with the code, which
  // is what makes it worth a budget.
  //
  // `/agency/providers` was a Server Component shipping nothing and now
  // carries the float-model correction form, which is the one writer either
  // provider table has. The route is otherwise unchanged, so this budget is
  // measuring exactly that form.
  '/agency/staffing',
  '/agency/providers',
  // Phase 7, F16. The provider category register, for the same reason as
  // every entry above: this round raised the bundle-total ceiling from 736 to
  // 742, and a total raised without the new route under a per-page budget
  // would be a total raised on trust.
  //
  // The screen is three forms over one table, and they are one client
  // component taking its field list as data — so this budget measures that
  // component once rather than three copies of it. Everything else on the
  // route is a Server Component: the register's table, the audit history and
  // every sentence the forms show.
  '/agency/categories',
  // The Lovable redesign. Three routes, for the same reason as every entry
  // above: this round raised the bundle-total ceiling from 750 to 800, and a
  // total raised without the new work under a per-page budget would be a
  // total raised on trust.
  //
  // `/loans/new` is the one-page application — the heaviest client component
  // in the system now, and the screen that replaced five. `/clients` and
  // `/loans` were already here and now carry the shared register toolkit, so
  // their existing budgets measure it.
  '/loans/new',
  // POLYTOS loan correction, F6. The registration form, for the same reason
  // as every entry above: this round raised the bundle-total ceiling from 840
  // to 850, and the duplicate warning this phase added is the only thing the
  // browser gained, so the screen carrying it is where that raise has to be
  // measured rather than taken on trust.
  //
  // The merged-file banner the same phase added is a Server Component on an
  // existing route and ships no JavaScript, so budgeting that route would be
  // measuring the shell.
  '/clients/new',
  // The December 2026 correction workflows, for the same reason as every
  // entry above: this round raised the bundle-total ceiling from 850 to 880,
  // and a total raised without the screen that grew measured under a
  // per-page budget would be a total raised on trust.
  //
  // `/loans/existing` carries `AgreementForm`, which is the whole of that
  // raise: a controlled money form, a repeating collections editor and a
  // live schedule preview. `/loans/{id}/correct` renders the same component
  // with a predecessor attached, so budgeting it as well would weigh the
  // same bytes twice; `/clients/duplicates` is a Server Component register
  // with one small client worklist on top.
  '/loans/existing',
  // Direct membership registration, for the same reason as every entry above:
  // this round raised the bundle-total ceiling from 880 to 895, and the
  // registration form is the whole of that raise — a person, an acceptance, a
  // fee that may have been paid years ago and two different savings figures.
  // This entry is also the one that caught it: the screen first measured
  // 223KB of JavaScript here, over the ceiling, which is what moved the
  // validation and the channel register to the server. The carry-over panel
  // on the membership record is the only other client component the round
  // added, and it is two collapsed forms of four fields each.
  '/membership/register',
] as const;

interface PageCost {
  readonly wireKb: number;
  readonly jsKb: number;
  readonly cssKb: number;
  readonly requests: number;
  readonly ttfbMs: number;
  readonly fcpMs: number;
}

async function measure(page: import('@playwright/test').Page, path: string) {
  await page.goto(path, { waitUntil: 'networkidle' });

  return page.evaluate((): PageCost => {
    const resources = performance.getEntriesByType(
      'resource',
    ) as PerformanceResourceTiming[];
    const navigation = performance.getEntriesByType('navigation')[0] as
      PerformanceNavigationTiming | undefined;
    const paint = performance.getEntriesByName('first-contentful-paint')[0];

    const sum = (predicate: (r: PerformanceResourceTiming) => boolean): number =>
      resources.filter(predicate).reduce((total, r) => total + (r.transferSize || 0), 0);

    const resourceBytes = resources.reduce(
      (total, r) => total + (r.transferSize || 0),
      0,
    );

    return {
      wireKb: Math.round((resourceBytes + (navigation?.transferSize ?? 0)) / 1024),
      jsKb: Math.round(sum((r) => r.name.endsWith('.js')) / 1024),
      cssKb: Math.round(sum((r) => r.name.endsWith('.css')) / 1024),
      requests: resources.length + 1,
      ttfbMs: Math.round(navigation?.responseStart ?? 0),
      fcpMs: Math.round(paint?.startTime ?? 0),
    };
  });
}

test.describe('what a page costs a phone', () => {
  test.use({ storageState: stateFile('owner') });

  for (const path of PAGES) {
    test(path, async ({ page }) => {
      const cost = await measure(page, path);

      // Reported in the failure message, so a regression says by how much.
      const summary =
        `${path}: ${String(cost.wireKb)}KB wire, ${String(cost.jsKb)}KB js, ` +
        `${String(cost.cssKb)}KB css, ${String(cost.requests)} requests, ` +
        `ttfb ${String(cost.ttfbMs)}ms, fcp ${String(cost.fcpMs)}ms`;

      /*
        The two ceilings that measure the code this project writes are
        unchanged: 220KB of JavaScript and 24KB of CSS. They are the numbers a
        careless import moves, and they are no longer slack: `/clients/new`
        measures 220KB of JavaScript, exactly on the ceiling, and
        `/membership/register` — the other registration-shaped screen, added
        after it — measures 219KB. One kilobyte, and none at all. **A screen
        of this shape can no longer be added without taking weight out of the
        shared chunks first**, and that is the finding, not a number to raise.

        `/membership/register` first measured 223KB, over the ceiling, because
        it validated with the Zod schema in the browser and resolved the
        payment-channel register there. Both moved to the server, which took
        it to 208KB; rendering its one standalone figure through `Money`, as
        `tests/integration/display-primitives.test.tsx` requires, brought
        `lib/domain/money` back and cost the 11KB between 208 and 219. Both of
        those are the budget doing its job.

        A raise here would be the wrong answer twice over: these ceilings are
        what keeps the bundle total in `tests/integration/bundle.test.ts`
        honest, and raising both in one round is how a total comes to be
        raised on trust.

        The wire total is raised from 320 to 336. The Lovable redesign gave
        every rail entry its own address: a hundred and one routes where there
        were a dozen screens narrowed by query strings. The rail opens the
        module holding the page being viewed, and Next.js prefetches the
        entries it renders — so the register pages now pull a route manifest
        and a few more prefetched payloads than they did, and `/clients`
        measures 328KB where the ceiling was 320. Those bytes are the
        navigation the client approved, not a page that got heavier: the HTML,
        the JavaScript and the CSS of the register itself are all unmoved.

        Raised, not removed. 336 is 8KB of headroom over what the heaviest
        page measures, so the next regression still fails here.
      */
      expect(cost.jsKb, summary).toBeLessThanOrEqual(220);
      expect(cost.cssKb, summary).toBeLessThanOrEqual(24);
      expect(cost.wireKb, summary).toBeLessThanOrEqual(336);

      // A request is a round trip, and a round trip on a slow connection
      // costs more than the bytes in it.
      //
      // 55 at this width, which is the counter laptop on the office line.
      // Most of it is Next.js prefetching the sidebar's eleven fixed
      // destinations plus whatever cards the page offers — a trade that is
      // worth it there, because those destinations do get used and the page
      // then opens instantly.
      //
      // The phone is the metered connection, and it is cheaper by
      // construction rather than by luck: the bottom bar holds four links and
      // the other seven sit inside a closed `<dialog>`, which is
      // `display: none` and so never enters the viewport that triggers a
      // prefetch. The same pages measure 25-32 requests there, and the mobile
      // project asserts this same ceiling.
      //
      // What was *not* a worthwhile trade was prefetching a link per row:
      // `/clients` was fetching twenty client pages nobody had asked for. See
      // `RowLink`.
      //
      // 68 since the redesign, measured at 64 on `/clients`. The same cause
      // as the wire total above: an open module now renders its own
      // destinations as separate addresses rather than one screen with a
      // query string, and each is prefetched. The per-row prefetch the note
      // above describes is still off, which is the part that scaled with the
      // data.
      expect(cost.requests, summary).toBeLessThanOrEqual(68);
    });
  }
});

test.describe('the sign-in page, which is the first thing anybody downloads', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('is the smallest page in the application', async ({ page }) => {
    // Nobody has a cache yet, and somebody signing in on a borrowed phone
    // is paying for all of it. It carries no application data at all, so it
    // should cost less than any signed-in screen.
    const cost = await measure(page, '/login');

    const summary = `${String(cost.wireKb)}KB wire, ${String(cost.jsKb)}KB js, fcp ${String(cost.fcpMs)}ms`;

    expect(cost.jsKb, summary).toBeLessThanOrEqual(200);
    expect(cost.wireKb, summary).toBeLessThanOrEqual(260);
    expect(cost.requests, summary).toBeLessThanOrEqual(20);
  });

  test('paints quickly, because the alternative is a blank screen', async ({ page }) => {
    const cost = await measure(page, '/login');

    // Measured at 124ms on a local stack. The ceiling is generous because
    // this runs on whatever machine CI gives it; a regression into
    // seconds is what it is there to catch.
    expect(cost.fcpMs, `fcp ${String(cost.fcpMs)}ms`).toBeLessThanOrEqual(3_000);
  });
});
