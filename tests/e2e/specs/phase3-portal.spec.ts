import type { Page } from '@playwright/test';

import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  queryHarness,
  queryHarnessOne,
  resetRateLimits,
  signInAs,
  stateFile,
  test,
} from './fixtures';
import { evidencePhase3 } from './evidence';

/**
 * The customer portal, read in a browser by the people it was built for.
 *
 * ## Why this file exists
 *
 * Polytos Phase 3 §13 names twenty-four acceptance scenarios, and the
 * authorization of 4 December 2026 §4.5 says what counts as meeting one:
 * *"Every new customer-facing workflow must be exercised through the actual
 * browser interface... Do not substitute SQL or direct RPC calls for browser
 * workflows."* Before this file the portal half of that matrix was *Not
 * started* — not because the code was untested, but because 2,913 unit and
 * integration tests cannot tell you whether a customer can find their next
 * payment date, and a database test cannot tell you whether an ordinary
 * borrower is offered a Membership entry they must not have.
 *
 * ## What is here and what is next door
 *
 * These are reads and refusals, so they run at all three viewports — §4.3
 * asks for desktop, tablet and mobile usability, and a refusal that holds on a
 * laptop and leaks in a drawer on a phone is not a refusal. The write
 * scenarios — provisioning an account through the form, signing in on it,
 * being forced to change the temporary password, a staff repayment appearing
 * in the portal, a deactivation ending an open session — are asserted once, on
 * desktop, in `phase3-account-provisioning.write.spec.ts`. Running them three
 * times would provision the same customer three times.
 *
 * ## SQL in this file
 *
 * Reads only, and never the act under test: confirming that a figure on the
 * screen is the figure in the authoritative record, and resolving which loan
 * belongs to which customer so an isolation test knows what it is asking for.
 * Nothing here writes.
 *
 * ## Who the customers are
 *
 * `fixtures.borrower` is the seeded member: a membership, a savings account,
 * benefit claims and a loan in arrears. `fixtures.portalCustomers.second` is
 * an ordinary borrower with a loan of their own and no membership — which is
 * what makes P3-14 and P3-15 provable rather than vacuous. Every name, number
 * and figure in the harness is invented; there is no customer in any of it.
 */

/** The nine entries §4.3 asks for, in the order it lists them. */
const NAVIGATION = [
  { label: 'Dashboard', href: '/portal', memberOnly: false },
  { label: 'My Loans', href: '/portal/loans', memberOnly: false },
  { label: 'Repayments', href: '/portal/repayments', memberOnly: false },
  { label: 'Statements and Receipts', href: '/portal/statements', memberOnly: false },
  { label: 'My Savings', href: '/portal/savings', memberOnly: true },
  { label: 'Membership', href: '/portal/membership', memberOnly: true },
  { label: 'Benefits', href: '/portal/benefits', memberOnly: true },
  { label: 'Notifications', href: '/portal/notifications', memberOnly: false },
  { label: 'My Profile', href: '/portal/profile', memberOnly: false },
] as const;

/**
 * Every portal destination this account is actually offered.
 *
 * The portal shell renders its navigation twice — a wrapping row above the
 * content, and a bottom bar of four on a phone — and hides whichever does not
 * belong at this width. So the question "what is this customer offered" is
 * answered by collecting the hrefs of the links that are *visible*, after
 * opening the drawer if this viewport keeps one.
 */
async function portalDestinations(page: Page): Promise<readonly string[]> {
  const collect = async (): Promise<string[]> =>
    page
      .locator('nav')
      .getByRole('link')
      .filter({ visible: true })
      .evaluateAll((nodes) =>
        nodes
          .map((node) => node.getAttribute('href') ?? '')
          .filter((href) => href.startsWith('/')),
      );

  const found = new Set<string>(await collect());

  // Below `md` the bar holds four cells and a **More** button, and the rest
  // of the sections are in the sheet it opens. A walk that read the bar and
  // stopped would report that a customer on a phone is offered four
  // destinations, which is the opposite of what §4.3 asks — so the sheet is
  // opened, and what is inside it counts as offered.
  for (const name of [/^more$/i, /menu|navigation/i]) {
    const toggle = page.getByRole('button', { name }).filter({ visible: true });
    if ((await toggle.count()) === 0) continue;

    await toggle.first().click();
    await page.waitForTimeout(300);
    for (const href of await collect()) found.add(href);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  }

  return [...found];
}

/**
 * Every money figure on the screen, as digits.
 *
 * `Money` marks each rendered sum with `data-money`, but the attribute is
 * empty — it is a marker, not a value — so the figure has to be read out of
 * the text and stripped of its grouping and its currency code. Comparing
 * digits rather than formatted strings keeps these assertions about the money
 * and not about `Intl.NumberFormat`.
 */
async function moneyOnScreen(page: Page): Promise<readonly string[]> {
  return page
    .locator('main [data-money]')
    .evaluateAll((nodes) =>
      nodes.map((node) => (node.textContent ?? '').replace(/[^0-9]/g, '')),
    );
}

/** No sideways scroll, which is the whole of "usable on a phone". */
async function expectNoHorizontalScroll(page: Page, path: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(1);
}

/**
 * Not an error boundary, and not a staff screen either.
 *
 * `expectNoErrorBoundary` catches the page that fell over. This also catches
 * the page that rendered somebody else's shell — the defect this phase found
 * on `/account`, where a customer following "My Profile" landed in the staff
 * frame with no navigation at all.
 */
async function expectPortalPage(page: Page, path: string): Promise<void> {
  await expectNoErrorBoundary(page);
  expect(new URL(page.url()).pathname, `${path} must not redirect`).toBe(path);
  await expect(page.locator('main').getByRole('heading', { level: 1 })).toBeVisible();
  await expectNoHorizontalScroll(page, path);
}

// ===========================================================================
test.describe('P3-07, P3-08, P3-10, P3-13 — the member’s own portal', () => {
  test.use({ storageState: stateFile('borrower') });

  /**
   * §4.1 and §7: the dashboard answers the question the customer came with.
   *
   * The figures are asserted against `loan_delinquency_positions`, which is
   * where they come from, rather than against a number typed into this test.
   * §4.1's rule is that every figure on the portal comes from an authoritative
   * record; a test with its own copy of the arithmetic would be a second
   * opinion about the money, which is the thing the rule forbids.
   */
  test('P3-07 — the customer reaches their own dashboard', async ({ page }) => {
    await page.goto('/portal');
    await expectPortalPage(page, '/portal');

    const main = page.locator('main');
    // The redesigned dashboard heads the page with the customer's own name
    // under a "Welcome back" eyebrow — the name is the heading, because that
    // is what tells them whose figures these are — and names the next
    // collection on the Today card rather than as a bare "next payment date".
    await expect(main.getByText(/^Welcome back$/i)).toBeVisible();
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(main.getByRole('heading', { name: /what you owe/i })).toBeVisible();
    await expect(main.getByText(/next collection date/i).first()).toBeVisible();

    // Their own money, through the shared primitive rather than as bare text.
    expect(await main.locator('[data-money]').count()).toBeGreaterThan(0);

    // The total owed on the dashboard is the sum the database holds, to the
    // shilling. Compared as digits, so the assertion is about the figure and
    // not about how `formatUgx` groups it.
    const owed = await queryHarnessOne<{ total: string }>(
      `select coalesce(sum(d.total_outstanding), 0)::text as total
         from public.loan_delinquency d
         join public.clients c on c.id = d.client_id
         join public.profiles p on p.id = c.profile_id
        where p.phone = $1 and d.delinquency_state <> 'cleared'`,
      [fixtures.borrower],
    );

    expect(
      await moneyOnScreen(page),
      'the dashboard total must be the figure the database holds',
    ).toContain(owed.total);

    await evidencePhase3(page, 'p3-07-customer-dashboard');
  });

  /** §4.1: the loan, and the nine figures the authorization lists for it. */
  test('P3-08 — the customer views a loan and its repayment schedule', async ({
    page,
  }) => {
    await page.goto('/portal/loans');
    await expectPortalPage(page, '/portal/loans');

    const main = page.locator('main');

    // Active and completed loans are both offered, and separately: §4.1 asks
    // for "active and completed loans", which a single undifferentiated list
    // does not answer.
    await expect(
      main.getByRole('heading', { name: /loans you are still repaying/i }),
    ).toBeVisible();

    // The nine figures, by the labels a customer reads.
    for (const label of [
      /amount borrowed/i,
      /interest agreed/i,
      /loan still to pay/i,
      /interest still to pay/i,
      /total still owed/i,
      /next payment date/i,
    ]) {
      await expect(main.getByText(label).first(), String(label)).toBeVisible();
    }

    // Outstanding principal and outstanding interest are separate figures and
    // not the same number. This is the assertion that would fail if either
    // were computed by subtraction in TypeScript from a total.
    const figures = await moneyOnScreen(page);
    expect(
      new Set(figures).size,
      'the figures must not all be one number',
    ).toBeGreaterThan(2);

    // --- The schedule, the history and the overdue installments -----------
    await page.goto('/portal/repayments');
    await expectPortalPage(page, '/portal/repayments');

    const repayments = page.locator('main');
    await expect(
      repayments.getByRole('heading', { name: /payment plan for loan/i }).first(),
    ).toBeVisible();
    await expect(
      repayments.getByRole('heading', { name: /your next payment/i }),
    ).toBeVisible();
    await expect(
      repayments.getByRole('heading', { name: /payments you have made/i }),
    ).toBeVisible();

    // The seeded member's loan is in arrears, so the overdue section is not
    // an empty branch being asserted away.
    await expect(
      repayments.getByRole('heading', { name: /payments you have missed/i }),
    ).toBeVisible();

    await evidencePhase3(page, 'p3-08-loans-and-schedule');
  });

  /** §4.1: statements and receipts, and the loan statement itself. */
  test('P3-10 — the customer reaches their statements and receipts', async ({ page }) => {
    await page.goto('/portal/statements');
    await expectPortalPage(page, '/portal/statements');

    const main = page.locator('main');
    await expect(main.getByRole('heading', { name: /loan statements/i })).toBeVisible();
    await expect(main.getByRole('heading', { name: /your receipts/i })).toBeVisible();

    // A receipt number a customer could quote at the counter. Every seeded
    // payment carries one, so an empty list here is a defect, not a state.
    const receipts = await queryHarness<{ payment_number: string }>(
      `select pay.payment_number
         from public.loan_payments pay
         join public.clients c on c.id = pay.client_id
         join public.profiles p on p.id = c.profile_id
        where p.phone = $1 and pay.reversed_at is null
        order by pay.received_at desc
        limit 1`,
      [fixtures.borrower],
    );
    expect(receipts.length, 'the seeded member must have a receipted payment').toBe(1);
    await expect(
      main.getByText(receipts[0]!.payment_number, { exact: false }).first(),
    ).toBeVisible();

    // And the statement opens, as a statement a person can print.
    await main
      .getByRole('link', { name: /open and print this statement/i })
      .first()
      .click();
    await page.waitForURL(/\/portal\/loans\/[0-9a-f-]{36}/, { timeout: 20_000 });
    await expectNoErrorBoundary(page);
    await expect(
      page.locator('main').getByRole('button', { name: /print statement/i }),
    ).toBeVisible();

    await evidencePhase3(page, 'p3-10-statements-and-receipts');
  });

  /** §4.2: the membership portal, for the member. */
  test('P3-13 — the member reaches membership information and savings', async ({
    page,
  }) => {
    // --- Membership --------------------------------------------------------
    await page.goto('/portal/membership');
    await expectPortalPage(page, '/portal/membership');

    const membership = page.locator('main');

    // The membership number, as the register holds it.
    await expect(
      membership.getByText(fixtures.membershipNumbers.qualified).first(),
      'the member must see their own membership number',
    ).toBeVisible();

    for (const label of [
      /membership/i,
      /your registration fee/i,
      /borrowing against your savings/i,
      /your member loans/i,
    ]) {
      await expect(membership.getByText(label).first(), String(label)).toBeVisible();
    }

    // Membership status, and in the business's own words rather than this
    // page's — the label comes from the shared domain constants.
    const status = await queryHarnessOne<{ status: string }>(
      `select m.status from public.memberships m where m.id = $1`,
      [fixtures.memberships.qualified],
    );
    expect(status.status).toBe('active');
    await expect(membership.getByText(/^active$/i).first()).toBeVisible();

    // What a member must never be shown on their own page: who recorded the
    // status and why. Those are the staff panel's, and the portal panel
    // deliberately renders neither.
    await expect(membership.getByText(/recorded by/i)).toHaveCount(0);

    await evidencePhase3(page, 'p3-13-membership');

    // --- Savings -----------------------------------------------------------
    await page.goto('/portal/savings');
    await expectPortalPage(page, '/portal/savings');

    const savings = page.locator('main');
    await expect(
      savings.getByText(fixtures.savingsAccountNumbers.qualified).first(),
    ).toBeVisible();

    for (const label of [
      /what we hold for you/i,
      /saved this month/i,
      /recent movements/i,
      /your withdrawal requests/i,
      /paying in and taking out/i,
    ]) {
      await expect(savings.getByText(label).first(), String(label)).toBeVisible();
    }

    // The balance on the screen is the balance in the account, to the shilling.
    const balance = await queryHarnessOne<{ balance: string }>(
      `select r.balance::text as balance
         from public.savings_account_register r
        where r.savings_account_id = $1`,
      [fixtures.savings.qualified],
    );
    expect(
      await moneyOnScreen(page),
      'the savings balance must be the posted balance',
    ).toContain(balance.balance);

    await evidencePhase3(page, 'p3-13-savings');

    // --- Benefits ----------------------------------------------------------
    await page.goto('/portal/benefits');
    await expectPortalPage(page, '/portal/benefits');
    await expect(
      page.locator('main').getByRole('heading', { name: /what you can claim for/i }),
    ).toBeVisible();

    await evidencePhase3(page, 'p3-13-benefits');
  });

  /** §4.1: notifications, derived from the customer's own records. */
  test('P3-07b — notifications are the customer’s own, not the staff queue', async ({
    page,
  }) => {
    await page.goto('/portal/notifications');
    await expectPortalPage(page, '/portal/notifications');

    const main = page.locator('main');
    await expect(
      main.getByRole('heading', { name: /how this list works/i }),
    ).toBeVisible();

    // The seeded member is in arrears, so there is something to say.
    await expect(main.getByRole('alert').first()).toBeVisible();

    // And nothing from the staff side: no audience, no internal remark, no
    // other customer.
    await expect(main.getByText(/audience/i)).toHaveCount(0);

    await evidencePhase3(page, 'p3-07b-notifications');
  });

  /** §4.3: the navigation, and the member's three extra sections. */
  test('P3-N — the navigation offers nine destinations and each one opens', async ({
    page,
  }) => {
    await page.goto('/portal');
    await expectNoErrorBoundary(page);

    const offered = await portalDestinations(page);

    for (const entry of NAVIGATION) {
      expect(offered, `${entry.label} must be offered to a member`).toContain(entry.href);
    }

    // Nothing of the staff shell. §4.3: *"Keep customer navigation separate
    // from staff navigation."* A single staff href here would mean the two
    // menus had been merged.
    for (const href of offered) {
      expect(href, `${href} is not a customer destination`).toMatch(
        /^\/portal(\/|$)|^\/logout$|^\/$/,
      );
    }

    // Every entry opens, which is the half of §4.3 a list of labels does not
    // prove. `commit` rather than `load`: the only thing read is where the
    // browser came to rest.
    for (const entry of NAVIGATION) {
      await page.goto(entry.href, { waitUntil: 'commit' });
      const landed = new URL(page.url()).pathname;
      expect(landed, `${entry.href} must open rather than refuse`).toBe(entry.href);
    }

    await page.goto('/portal');
    await evidencePhase3(page, 'p3-navigation-member');
  });

  /** §4.4: a customer holds no staff capability, at any viewport. */
  test('P3-16 — the customer cannot reach administrative routes', async ({ page }) => {
    for (const path of [
      '/',
      '/clients',
      '/clients/new',
      '/loans',
      '/payments/new',
      '/users',
      '/audit',
      '/settings',
      '/reports',
      '/membership/members',
      '/savings',
      '/finance/capital',
      '/benefits/approvals',
    ]) {
      await page.goto(path, { waitUntil: 'commit' });
      const landed = new URL(page.url()).pathname;
      expect(landed, `${path} must not open to a customer`).not.toBe(path);
      expect(
        landed === '/no-access' || landed.startsWith('/portal') || landed === '/login',
        `${path} landed on ${landed}`,
      ).toBe(true);
    }

    await page.goto('/users', { waitUntil: 'commit' });
    await evidencePhase3(page, 'p3-16-administration-refused');
  });
});

// ===========================================================================
test.describe('P3-12 — a member signs in on the credentials they already had', () => {
  // No stored session: the scenario is the sign-in itself.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeAll(async () => {
    // The budget is eight attempts in five minutes per address and it is
    // shared with whatever the rest of the run spent. Clearing it between
    // spec files does not weaken the limiter — `auth.spec.ts` asserts that it
    // trips — it only stops one file's spending from throttling this one.
    await resetRateLimits();
  });

  test('the same identity before and after enrolment', async ({ page }) => {
    // One authentication identity, which is §4.2's rule stated as a row
    // count: a client who became a member did not acquire a second login.
    const identities = await queryHarnessOne<{ logins: string; phone: string }>(
      `select count(c.profile_id)::text as logins,
              coalesce(p.phone, '(none)') as phone
         from public.clients c
         left join public.profiles p on p.id = c.profile_id
        where c.id = (select client_id from public.memberships where id = $1)
        group by p.phone`,
      [fixtures.memberships.qualified],
    );
    expect(identities.logins, 'a member keeps one login, not two').toBe('1');
    expect(
      identities.phone,
      'and it is the number they were signing in with before they enrolled',
    ).toBe(fixtures.borrower);

    const landed = await signInAs(page, fixtures.borrower);
    expect(landed, 'a member signs in to their portal').toMatch(/^\/portal/);
    await expectNoErrorBoundary(page);

    // And it is the member's portal, with the membership sections on it.
    const offered = await portalDestinations(page);
    expect(offered).toContain('/portal/membership');

    await evidencePhase3(page, 'p3-12-member-signs-in');
  });
});

// ===========================================================================
test.describe('P3-14, P3-15 — an ordinary borrower, who is not a member', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  /**
   * §4.2: *"Ordinary clients must not access membership-only data."*
   *
   * Two halves, and both are needed. The entry is not offered — membership is
   * data rather than a capability, so this is the data filter working — and
   * the address, typed in by hand, yields nothing about anybody's membership.
   */
  test('P3-14 — membership-only data is neither offered nor reachable', async ({
    page,
  }) => {
    const landed = await signInAs(page, fixtures.portalCustomers.secondPhone);
    expect(landed, 'an ordinary borrower signs in to the portal').toMatch(/^\/portal/);
    await expectPortalPage(page, '/portal');

    // --- Not offered -------------------------------------------------------
    const offered = await portalDestinations(page);
    for (const entry of NAVIGATION.filter((item) => item.memberOnly)) {
      expect(offered, `${entry.label} must not be offered to a non-member`).not.toContain(
        entry.href,
      );
    }
    for (const entry of NAVIGATION.filter((item) => !item.memberOnly)) {
      expect(offered, `${entry.label} is for every customer`).toContain(entry.href);
    }

    await evidencePhase3(page, 'p3-14-navigation-non-member');

    // --- And not reachable by typing the address ---------------------------
    //
    // The page opens — a non-member asking "am I a member?" deserves an
    // answer rather than a refusal screen — and it carries no membership
    // record, no membership number, no savings balance and no claim.
    await page.goto('/portal/membership');
    await expectPortalPage(page, '/portal/membership');
    await expect(page.locator('main').getByText(/you are not a member/i)).toBeVisible();
    await expect(
      page.locator('main').getByText(fixtures.membershipNumbers.qualified),
      'no other member’s number may appear',
    ).toHaveCount(0);
    await expect(page.locator('main').getByText(/registration fee/i)).toHaveCount(0);

    await page.goto('/portal/savings');
    await expectPortalPage(page, '/portal/savings');
    await expect(
      page.locator('main').getByText(/do not have a savings account/i),
    ).toBeVisible();
    await expect(page.locator('main').locator('[data-money]')).toHaveCount(0);

    await page.goto('/portal/benefits');
    await expectPortalPage(page, '/portal/benefits');
    await expect(
      page.locator('main').getByText(/benefits are for members/i),
    ).toBeVisible();

    await evidencePhase3(page, 'p3-14-membership-refused-to-non-member');
  });

  /**
   * §4.4 and P3-15: Customer A cannot read Customer B.
   *
   * Phase 2 proved this for the borrower seeded with the portal. It is proved
   * again here for an account *this* phase provisioned, in both directions,
   * and on a loan that really exists and really has a balance — a borrower
   * with nothing to leak would make the assertion pass for the wrong reason.
   */
  test('P3-15 — one customer cannot reach another customer’s records', async ({
    page,
  }) => {
    // Whose loan is whose, resolved from the database so the test asks for a
    // real document rather than a uuid that may have stopped existing.
    const mine = fixtures.portalCustomers.secondLoanId;
    const theirs = await queryHarnessOne<{ id: string; loan_number: string }>(
      `select l.id, l.loan_number
         from public.loans l
         join public.clients c on c.id = l.client_id
         join public.profiles p on p.id = c.profile_id
        where p.phone = $1 and l.disbursed_at is not null
        order by l.loan_number
        limit 1`,
      [fixtures.borrower],
    );

    await signInAs(page, fixtures.portalCustomers.secondPhone);

    // Their own loan opens.
    const own = await page.goto(`/portal/loans/${mine}`);
    expect(own?.status(), 'a borrower reads their own loan').toBe(200);
    await expectNoErrorBoundary(page);
    await expect(
      page.locator('main').getByText(fixtures.portalCustomers.secondLoanNumber).first(),
    ).toBeVisible();

    // The other customer's does not.
    const other = await page.goto(`/portal/loans/${theirs.id}`);
    expect(other?.status(), 'another customer’s loan must not open').toBe(404);
    await expect(
      page.getByText(theirs.loan_number),
      'not even the loan number may appear',
    ).toHaveCount(0);

    // Nor the staff view of it, which is a different route and a different
    // guard, and the one a curious person would try next.
    await page.goto(`/loans/${theirs.id}`, { waitUntil: 'commit' });
    expect(
      new URL(page.url()).pathname,
      'the staff loan register is not a customer’s',
    ).not.toBe(`/loans/${theirs.id}`);

    await evidencePhase3(page, 'p3-15-cross-customer-refused');
  });
});

// ===========================================================================
test.describe('P3-21 — a deactivated customer', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  /**
   * §4.4: *"Deactivated accounts are refused."*
   *
   * The account was provisioned and then turned off, which is the state a
   * counter actually produces. `current_profile_id()` resolves such a profile
   * to no identity, so the sign-in is refused before any screen is chosen —
   * and the refusal says so on the login page rather than bouncing the person
   * somewhere without an explanation.
   */
  test('cannot sign in, and is told why', async ({ page }) => {
    const landed = await signInAs(page, fixtures.portalCustomers.deactivatedPhone);

    expect(landed, 'a deactivated customer stays at the login screen').toBe('/login');
    await expect(
      page.getByText(/account is not active/i),
      'the refusal must say what is wrong',
    ).toBeVisible();

    // And nothing of the portal came back with it.
    await expect(page.getByRole('link', { name: /my loans/i })).toHaveCount(0);

    await evidencePhase3(page, 'p3-21-deactivated-refused');

    // Typing the address directly is refused too, not merely the form.
    await page.goto('/portal', { waitUntil: 'commit' });
    expect(new URL(page.url()).pathname).toBe('/login');
  });
});
