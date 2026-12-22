import { test as base, expect, type Page } from '@playwright/test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { assertTestDatabaseUrl } from '../../helpers/test-targets';

/**
 * What every spec shares: the seeded accounts, the seeded loans, and a way to
 * sign in as one of four people.
 *
 * The manifest is written by `tests/e2e/harness/seed.mjs`, so a spec names a
 * loan by what it *is* — "the loan in arrears" — rather than by a uuid pasted
 * into a test that stops meaning anything the next time the seed runs.
 */

export interface Fixtures {
  readonly staff: {
    readonly owner: string;
    /** The second Owner/Administrator every two-officer control needs. */
    readonly secondOwner: string;
    readonly manager: string;
    readonly secretary: string;
    readonly temporaryPassword: string;
  };
  readonly borrower: string;
  readonly clients: { readonly arrears: string; readonly current: string };
  readonly loans: {
    readonly current: string;
    readonly arrears: string;
    readonly charged: string;
    readonly grace: string;
    readonly pending: string;
    readonly draft: string;
    readonly approvedNotDisbursed: string;
  };
  /**
   * Polytos Phase 2. Each member is named by what they *are*, so a savings
   * spec says "the member who has served the qualifying period" rather than
   * pasting a uuid that stops meaning anything the next time the seed runs.
   *
   *   qualified      six unbroken qualifying months. Also the portal
   *                  borrower, and also holds a loan in arrears — so this is
   *                  the member who exercises the live-loan rule.
   *   gapped         six qualifying months with a gap; longest run of three.
   *   saving         on track, with a month met by two deposits, and a
   *                  withdrawal waiting for a decision.
   *   withdrawn      saved, withdrew, and had a duplicate deposit reversed.
   *   pendingConsent fee paid, consent not verified, so still `pending`.
   */
  readonly memberships: {
    readonly qualified: string;
    readonly gapped: string;
    readonly saving: string;
    readonly withdrawn: string;
    readonly pendingConsent: string;
    /**
     * Polytos Phase 3. Two members whose only loan is a member loan.
     *
     *   borrowing  six unbroken months, and a running member loan with two of
     *              its eight weekly collections made.
     *   applying   six unbroken months, and an application awaiting approval.
     *
     * Separate people from the five above, and that is not tidiness: every one
     * of those five already holds a live loan, and `active_loan_exists` refuses
     * a second live loan to anybody. A member loan could not be written against
     * any of them.
     */
    readonly borrowing: string;
    readonly applying: string;
    /**
     * Six unbroken months, and a draft the browser suite submits and
     * approves. Separate from `applying` because approving takes a pledge and
     * makes them hold a live loan, which would change what `applying`'s
     * eligibility panel says — and the read-only spec asserts that it says
     * "may borrow".
     */
    readonly approving: string;
    /**
     * Polytos Phase 4. A fourth, for the same reason and one step further on:
     * the Phase 4 suite takes a member loan through its whole life, and a
     * member who ends the run holding a cleared loan cannot also be the one
     * whose eligibility panel another spec asserts about.
     */
    readonly preparing: string;
  };
  readonly membershipNumbers: {
    readonly qualified: string;
    readonly pendingConsent: string;
    readonly borrowing: string;
  };
  readonly savings: {
    readonly qualified: string;
    readonly gapped: string;
    readonly saving: string;
    readonly withdrawn: string;
    readonly borrowing: string;
  };
  readonly savingsAccountNumbers: {
    readonly qualified: string;
    readonly withdrawn: string;
  };
  readonly withdrawals: {
    readonly paid: string;
    readonly pending: string;
  };
  /**
   * What the policy in force decides, read back from the database by the
   * seeder.
   *
   * The policy screen's two counts — how many of the nine open questions are
   * still open, and how many of the five activities are open — come from
   * generated columns. Asserting them from here means a spec checks that the
   * *screen* agrees with the database, rather than against a number somebody
   * typed into a test and then had to remember to change.
   */
  readonly policy: {
    readonly version: string;
    readonly undecidedRules: number;
    readonly activitiesOpen: number;
    readonly activitiesClosed: number;
  };
  /** Polytos Phase 3. The two clients the member loans belong to. */
  readonly memberClients: {
    readonly borrowing: string;
    readonly applying: string;
    readonly approving: string;
    /** Polytos Phase 4. See `memberships.preparing`. */
    readonly preparing: string;
  };
  readonly memberLoans: {
    readonly active: string;
    readonly activeNumber: string;
    readonly draft: string;
    readonly draftNumber: string;
    readonly toApprove: string;
    readonly toApproveNumber: string;
    readonly toApprovePrincipal: number;
    readonly principal: number;
    readonly pledged: number;
    readonly installments: number;
  };
  /**
   * What the harness decided about member lending, and what it left open.
   *
   * `monthAnchor` is null on purpose: the harness answers the three policy
   * questions so the member loan screens have data, and leaves the fourth —
   * what a monthly collection does in a month that has no such day — open, so
   * the screen that names outstanding decisions still has one to name and the
   * refusal of a three-month loan can be seen. See the long note above the
   * policy INSERT in `tests/e2e/harness/seed.mjs`.
   */
  /**
   * Polytos Phase 4. Named by what each record *is*, like everything else in
   * this manifest.
   *
   *   beneficiaries.verified  checked against a document by somebody other
   *                           than the person who recorded it
   *   beneficiaries.pending   recorded and unchecked — the state the register
   *                           exists to find, because it is a bereavement
   *                           benefit that cannot be paid
   *   benefitClaims.paid      a medical claim taken the whole way: evidence
   *                           checked, assessed, approved by a second person,
   *                           paid, with a journal entry behind it
   *   benefitClaims.toApprove assessed and waiting for an approver, so the
   *                           queue is not empty and the browser suite has a
   *                           claim to approve without first building one
   *   benefitClaims.held      complete, checked, in good standing — and held,
   *                           because nobody has defined which relatives a
   *                           condolence benefit covers
   *   meetings.held           last month's, with a register, a correction,
   *                           finalised minutes and two action items
   *   meetings.upcoming       next month's, so "when is the next one" has an
   *                           answer
   */
  readonly fines: { readonly unpaid: string };
  readonly beneficiaries: {
    readonly verified: string;
    readonly pending: string;
  };
  readonly benefitClaims: {
    readonly paid: string;
    readonly paidNumber: string;
    readonly paidAmount: number;
    readonly toApprove: string;
    readonly toApproveNumber: string;
    readonly toApproveAmount: number;
    /**
     * A second assessed claim, never written to. The browser suite approves
     * and pays `toApprove`, and Playwright runs files in parallel — so an
     * assertion that the approval queue is not empty needs a claim no spec
     * consumes.
     */
    readonly awaiting: string;
    readonly awaitingNumber: string;
    readonly held: string;
    readonly heldNumber: string;
  };
  readonly meetings: {
    readonly held: string;
    readonly heldNumber: string;
    readonly upcoming: string;
    readonly upcomingNumber: string;
    /**
     * A special meeting for the write spec to mark, write up and add an item
     * to — separate for the same reason `awaiting` is: marking the upcoming
     * monthly meeting would move it to `held` and the read spec asserting
     * "when is the next one" would depend on worker order.
     */
    readonly toWorkOn: string;
    readonly toWorkOnNumber: string;
  };
  /**
   * What the harness decided about benefits, and what it left open.
   *
   * Four illustrative answers, because `is_benefits_enabled` waits on three of
   * them and nothing could be assessed without them. They are the harness's
   * own and **not** decisions of the business — the same status the member
   * lending figures above have.
   */
  readonly benefitPolicy: {
    readonly annualCap: number;
    readonly claimsPerYear: number;
    readonly waitingDays: number;
    readonly yearBasis: string;
  };
  /**
   * Polytos Phase 4D. The agency counter the harness has been trading at.
   *
   * Three obviously synthetic providers, prefixed `DEMO_`, created only in
   * this throwaway database. The nine providers Phase 4A registered are left
   * exactly as the migration made them - provisional and inactive, because
   * nobody has approved their commercial terms - so the fourteen agency
   * screens have real postings to show without any registered provider being
   * activated anywhere.
   *
   *   transactions.awaitingVerification  recorded and submitted, so the
   *                                      pending queue is not empty
   *   transactions.draft                 still being typed at the counter
   *   transactions.reversed              posted and then reversed, so the
   *                                      history has a contra entry
   *   transactions.commissionException   a promotional rate the Owner
   *                                      authorised and a manager then
   *                                      verified at the new revision
   *   reconciliations.openFloatStatement a provider statement 4,000 short of
   *                                      our books, awaiting a second officer
   *   reconciliations.certifiedCashCount a drawer 2,000 short, certified with
   *                                      the difference left outstanding
   */
  readonly agency: {
    readonly providers: {
      readonly mtn: string;
      readonly airtel: string;
      readonly nwsc: string;
    };
    readonly types: {
      readonly mtnDeposit: string;
      readonly mtnWithdrawal: string;
      readonly waterBill: string;
    };
    readonly tills: { readonly mtn: string; readonly airtel: string };
    readonly transactions: {
      readonly awaitingVerification: string;
      readonly draft: string;
      readonly reversed: string;
      readonly commissionException: string;
    };
    readonly settlements: { readonly commission: string; readonly payable: string };
    readonly reconciliations: {
      readonly certifiedCashCount: string;
      readonly openFloatStatement: string;
    };
  };
  /**
   * Polytos Phase 3, Track A. The three customers the Phase 3 acceptance
   * suite needs, named by what each one *is*.
   *
   *   noLogin      a registered client with no online account, so the
   *                provisioning scenarios have somebody to provision through
   *                the Online Account section on an existing record
   *   second       a second linked borrower, with a loan, a schedule, posted
   *                payments and a balance — the B in "Customer A cannot read
   *                Customer B". Deliberately **not** a member, which is what
   *                makes the membership-only refusal provable
   *   deactivated  a customer whose profile was turned off after the account
   *                was provisioned, so the refusal can be shown without the
   *                suite first having to deactivate somebody
   */
  readonly portalCustomers: {
    readonly noLoginClientId: string;
    readonly noLoginClientNumber: string;
    readonly noLoginName: string;
    readonly noLoginPhone: string;
    readonly secondClientId: string;
    readonly secondClientNumber: string;
    readonly secondPhone: string;
    readonly secondLoanId: string;
    readonly secondLoanNumber: string;
    readonly deactivatedClientId: string;
    readonly deactivatedClientNumber: string;
    readonly deactivatedPhone: string;
    readonly deactivatedProfileId: string;
  };
  /**
   * Polytos Phase 11. The five customers the redesigned portal dashboard is
   * checked against, each named by the state it exercises rather than by a
   * uuid.
   *
   *   noLoans           linked, with nothing borrowed yet.
   *   partPaid          one daily loan whose collection today is half met.
   *                     That state is only reachable as the spill of an
   *                     overpayment, because `post_payment` refuses anything
   *                     below the remainder of the earliest unpaid
   *                     obligation — see the seed for the working.
   *   twoLoans          two running loans, the second carrying arrears.
   *   settled           a loan paid off in full.
   *   temporaryPassword a customer holding an administrator-issued password,
   *                     so `must_change_password` is raised.
   */
  readonly dashboard: {
    readonly noLoansPhone: string;
    readonly noLoansClientNumber: string;
    readonly partPaidPhone: string;
    readonly partPaidClientId: string;
    readonly partPaidClientNumber: string;
    readonly partPaidLoanId: string;
    readonly partPaidLoanNumber: string;
    readonly twoLoansPhone: string;
    readonly twoLoansClientId: string;
    readonly twoLoansClientNumber: string;
    readonly twoLoansFirstNumber: string;
    readonly twoLoansSecondNumber: string;
    readonly settledPhone: string;
    readonly settledClientNumber: string;
    readonly settledLoanNumber: string;
    readonly temporaryPasswordPhone: string;
    readonly temporaryPasswordClientNumber: string;
  };
  readonly memberLending: {
    readonly multiplierBps: number;
    readonly interestBasis: string;
    readonly interestMethod: string;
    readonly monthAnchor: string | null;
    readonly weeklyCadenceMaxMonths: number;
    readonly maxTermMonths: number;
  };
}

export const fixtures: Fixtures = JSON.parse(
  readFileSync(join(process.cwd(), 'tests/e2e/harness/fixtures.json'), 'utf8'),
) as Fixtures;

/** The one password every seeded account holds. Synthetic; local only. */
export const PASSWORD = process.env.HARNESS_PASSWORD ?? 'Screenshot#Demo2026';

export type Who = 'owner' | 'owner2' | 'manager' | 'secretary' | 'borrower';

/** Where `auth.setup.ts` leaves each role's signed-in browser storage. */
export function stateFile(who: Who): string {
  return join(process.cwd(), '.e2e/state', `${who}.json`);
}

/**
 * Empty the rate-limit counters.
 *
 * Used by the setup project, and by the spec that deliberately exhausts the
 * sign-in budget. This is not a test weakening anything: the limiter's own
 * spec asserts that the limit trips, and clearing a counter between spec
 * files only stops one file's spending from throttling the next. It talks to
 * PostgreSQL directly because the table is correctly unreachable through the
 * API — RLS is on with no policies and every grant is revoked.
 */
export async function resetRateLimits(): Promise<void> {
  const url = process.env.E2E_DATABASE_URL;
  if (url === undefined || url === '') {
    throw new Error(
      'E2E_DATABASE_URL is not set; source tests/e2e/harness/stack.sh env.',
    );
  }

  assertTestDatabaseUrl(url, 'browser');

  const require = createRequire(join(process.cwd(), 'package.json'));
  const { Client } = require('pg') as {
    Client: new (c: { connectionString: string }) => {
      connect(): Promise<void>;
      query(sql: string): Promise<unknown>;
      end(): Promise<void>;
    };
  };

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('truncate table public.rate_limit_counters');
  } finally {
    await client.end();
  }
}

/**
 * Read a row or two straight from the harness database.
 *
 * A browser can show that a screen said "Recorded". Only the database can
 * show that one journal was written, that its lines balance, and that the
 * audit log names who did it - which is the difference between testing an
 * interface and testing a financial system through one.
 *
 * Guarded by the same check the destructive helpers use, so it can never be
 * pointed at anything but the throwaway stack. Callers read; nothing here
 * writes, because a test that set up its own data behind the interface would
 * stop proving the interface can.
 */
export async function queryHarness<Row extends Record<string, unknown>>(
  sql: string,
  params: readonly unknown[] = [],
): Promise<Row[]> {
  const url = process.env.E2E_DATABASE_URL;
  if (url === undefined || url === '') {
    throw new Error(
      'E2E_DATABASE_URL is not set; source tests/e2e/harness/stack.sh env.',
    );
  }

  assertTestDatabaseUrl(url, 'browser');

  const require = createRequire(join(process.cwd(), 'package.json'));
  const { Client } = require('pg') as {
    Client: new (c: { connectionString: string }) => {
      connect(): Promise<void>;
      query(sql: string, params?: readonly unknown[]): Promise<{ rows: Row[] }>;
      end(): Promise<void>;
    };
  };

  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(sql, params);
    return rows;
  } finally {
    await client.end();
  }
}

/**
 * Decision A: put capital in the till a loan is about to be paid out of.
 *
 * `disburse_loan` refuses a payout the funding account cannot cover, which is
 * the rule working. A browser spec that registers a borrower at a branch
 * opened by another spec is paying out of a drawer nobody has put money in,
 * so the refusal it meets says nothing about the buttons under test. This does
 * what the business does first: posts opening capital, Dr the branch till / Cr
 * `3000 Owner Capital`, for the shortfall only.
 *
 * Through the harness connection rather than a screen, deliberately: there is
 * no capital-injection page, and inventing one for a test would be inventing
 * a product.
 */
export async function fundTillForLoan(loanId: string): Promise<void> {
  await queryHarness(
    `select public.post_journal(
              l.branch_id, public.business_date(), 'Opening capital for the branch',
              'opening_balance', null, null, null,
              jsonb_build_array(
                jsonb_build_object('account_id',
                                   public.branch_cash_account(l.branch_id, 'cash_at_hand'),
                                   'debit', g.shortfall, 'credit', 0),
                jsonb_build_object('account_id', public.ledger_account_by_code('3000'),
                                   'debit', 0, 'credit', g.shortfall)
              ))
       from public.loans l
       cross join lateral (
         select greatest(
                  l.principal_amount
                    - public.cash_account_available_balance(
                        public.branch_cash_account(l.branch_id, 'cash_at_hand')),
                  0)::bigint as shortfall
       ) g
      where l.id = $1 and g.shortfall > 0`,
    [loanId],
  );
}

/**
 * File the supporting document the product asks for.
 *
 * 20261221000100 made `loan_products.requires_supporting_documents` a rule
 * rather than a notice it was printed on a screen: `loans_guard_transition`
 * refuses a submission without one and `validate_loan_for_approval` refuses
 * the approval. Four of the six products set it, the default among them, so an
 * application a spec intends to submit needs one — not because the spec is
 * working around a rule, but because an application with nothing attached was
 * never going to be approved.
 *
 * Through the harness connection rather than the screen, which is the harness
 * limitation P4-05 already records: filing a document goes through an object
 * store this harness does not run, so P4-05 proves the form is on the screen
 * and the upload path itself is covered by the unit and integration suites.
 * Idempotent, so a spec may call it without first asking whether it has.
 */
export async function fileSupportingDocument(loanId: string): Promise<void> {
  await queryHarness(
    `insert into public.loan_documents
       (loan_id, kind, storage_path, label, content_type, byte_size)
     select $1::uuid, 'supporting',
            'loans/' || $1::text || '/supporting/' ||
              md5(gen_random_uuid()::text) || '.pdf',
            'National ID', 'application/pdf', 48000
      where not exists (
        select 1 from public.loan_documents d
         where d.loan_id = $1::uuid and d.loan_guarantor_id is null
      )`,
    [loanId],
  );
}

/** The one row a query returned, or a failure that says which query. */
export async function queryHarnessOne<Row extends Record<string, unknown>>(
  sql: string,
  params: readonly unknown[] = [],
): Promise<Row> {
  const rows = await queryHarness<Row>(sql, params);
  if (rows.length !== 1) {
    throw new Error(
      `Expected exactly one row, got ${String(rows.length)}: ${sql.slice(0, 120)}`,
    );
  }
  return rows[0]!;
}

/**
 * A business day, as a `<input type="date">` wants it: `YYYY-MM-DD`.
 *
 * `offsetDays` moves it: `-1` for yesterday, `1` for tomorrow.
 *
 * Asked of the database rather than computed in Node, because the two do not
 * agree. `new Date().toISOString().slice(0, 10)` is the UTC day, and between
 * 21:00 and 24:00 UTC the business is already on the next one — so a spec
 * that typed its own "tomorrow" into a form was typing the business's today
 * for the last three hours of every UTC day, and the screens, which work in
 * `public.business_date()`, judged it accordingly.
 */
export async function businessDay(offsetDays = 0): Promise<string> {
  const row = await queryHarnessOne<{ day: string }>(
    `select (public.business_date() + $1::int)::text as day`,
    [offsetDays],
  );
  return row.day;
}

export async function signIn(page: Page, who: Who): Promise<void> {
  const phone =
    who === 'borrower'
      ? fixtures.borrower
      : who === 'owner2'
        ? fixtures.staff.secondOwner
        : fixtures.staff[who];

  await page.goto('/login');
  await page.getByLabel('Phone number').fill(phone);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: /sign in/i }).click();

  // The sign-in redirect is the staff shell for staff and the portal for a
  // borrower. Waiting on the URL rather than on a heading keeps this honest:
  // a page that renders an error boundary still has a heading.
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), {
    timeout: 20_000,
  });
}

/**
 * Sign in as somebody the four storage states do not cover.
 *
 * Polytos Phase 3, Track A. `signIn` covers the four accounts `auth.setup.ts`
 * saves a session for; the Phase 3 acceptance scenarios also need a second
 * borrower, a deactivated customer and accounts the suite has only just
 * provisioned, none of which exist when the setup project runs.
 *
 * Returns where the browser came to rest rather than asserting it, because
 * several of the scenarios are about exactly that: a deactivated account is
 * refused, and an account still owing a password change lands on the change
 * screen rather than on the portal.
 */
export async function signInAs(
  page: Page,
  phone: string,
  password: string = PASSWORD,
): Promise<string> {
  await page.goto('/login');
  await page.getByLabel('Phone number').fill(phone);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();

  // Either the sign-in succeeded and the browser moved, or it was refused and
  // the page says so. Waiting for one specific outcome would turn the other
  // into a timeout, and a timeout says nothing about which happened.
  await page
    .waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20_000 })
    .catch(() => undefined);

  return new URL(page.url()).pathname;
}

export async function signOut(page: Page): Promise<void> {
  // There is more than one sign-out control in the document at once — the
  // staff rail carries one under the signed-in person and the phone header
  // carries its own, because below `md` the rail is a closed drawer. Only one
  // of them is ever on screen, so this picks the visible one rather than
  // asserting which shell is rendered.
  const visible = page.getByRole('button', { name: /sign out/i }).filter({
    visible: true,
  });

  if ((await visible.count()) === 0) {
    // Nothing on screen: the control is inside the drawer. Open it.
    await page.getByRole('button', { name: /main menu/i }).click();
  }

  await visible.first().click();
  await page.waitForURL(/\/login/, { timeout: 20_000 });
}

/**
 * Asserts the page rendered rather than fell over.
 *
 * This is the assertion that would have caught the Phase 8 defect where every
 * authenticated page rendered an error boundary: each page still returned 200,
 * still had a `<title>`, and still had a heading — the heading just said
 * "Something went wrong".
 */
export async function expectNoErrorBoundary(page: Page): Promise<void> {
  await expect(page.getByText(/something went wrong/i)).toHaveCount(0);
  await expect(page.getByText(/application error/i)).toHaveCount(0);
  await expect(page.getByText(/unhandled runtime error/i)).toHaveCount(0);
}

/**
 * Wait until React has taken over the control you are about to click.
 *
 * ## The failure this exists for
 *
 * Polytos Phase 8 added the first *controlled* checkbox in a settings form:
 * the availability switch, whose `checked` comes from React state so that
 * turning it off can reveal the explanation textarea and the confirmation
 * box. Playwright waits for an element to be visible, enabled and stable
 * before clicking it — all three of which are true of server-rendered HTML
 * that no event handler is attached to yet.
 *
 * Click it in that window and the box unticks in the DOM, React never hears
 * about it, and the component keeps rendering from the state it was hydrated
 * with. The conditional fields never appear, and the test fails on the
 * consequence rather than on the click — intermittently, because it is a
 * race with the hydration of a 300 KB bundle on a loaded CI runner. It
 * failed one run in two here.
 *
 * ## Why the marker is what it is
 *
 * React attaches `__reactFiber$…`, `__reactProps$…` and `__reactEvents$…` to
 * a host DOM node when it hydrates it, and the suffix is per-render-root and
 * not knowable in advance. So the probe is "does this node carry any key
 * starting with `__react`", which is the narrowest honest question: not
 * "has the page finished loading", which `networkidle` answers and which is
 * neither sufficient nor necessary here.
 *
 * It is a wait and not an assertion: a timeout fails the test with
 * Playwright's own message, and nothing is reported as hydrated that is not.
 */
export async function waitForHydration(page: Page, selector: string): Promise<void> {
  await page.waitForFunction(
    (target) => {
      const element = document.querySelector(target);
      if (element === null) return false;

      return Object.keys(element).some((key) => key.startsWith('__react'));
    },
    selector,
    { timeout: 15_000 },
  );
}

/**
 * Waits until React has hydrated what the browser just loaded, so the next
 * interaction is not thrown away.
 *
 * ## Integration note
 *
 * Both tracks wrote a hydration gate, and both are kept. `waitForHydration`
 * above is Track A's: it asks about one named control and fails the test if
 * that control never hydrates, which is what a spec wants when it is about to
 * click a particular switch. This one is Track B's: it asks about the document
 * and gives up quietly, which is what a navigation helper wants. Neither is a
 * substitute for the other, and dropping either would silently reintroduce the
 * race it was written for.
 *
 * ## The defect this exists to prevent
 *
 * Every form in this product is a *controlled* React form: what a `<select>`
 * or an `<input>` shows is a value held in component state, and its
 * `onChange` handler is the only thing that moves it. Before React hydrates,
 * that handler is not attached — the markup on screen is the server's HTML and
 * nothing is listening. A `selectOption` or a `fill` dispatched in that window
 * changes the DOM node and nothing else: no handler runs, state never moves,
 * and React's first render puts the state's value back. The test carries on
 * and fails much later, somewhere that looks unrelated, because the field it
 * set in its first line is still sitting at the default.
 *
 * Both failures in the full local regression of 5 December 2026 were this, and
 * nothing else:
 *
 *   - `phase5-capital.write.spec.ts:336` chose `fundingKind=borrowing` as its
 *     first act after navigating, lost it, and failed ten lines later on the
 *     interest-rate hint — a field that only a borrowing renders.
 *   - `cash-sufficiency.write.spec.ts:622` lost `fromAccountId` the same way,
 *     submitted a deposit with no source account, and then timed out waiting
 *     for a row the server had rightly refused to write.
 *
 * Both passed on GitHub Actions and both passed when run on their own, which
 * is the signature of a race rather than of a defect in the product: on an
 * unloaded machine hydration wins, and on a loaded one it does not. It was
 * reproduced deliberately with `Emulation.setCPUThrottlingRate` at 8× — three
 * runs out of three kept the default and never rendered the hint — and this
 * gate fixes it under the same throttling. `hydration-gate.spec.ts` keeps that
 * proof in the suite.
 *
 * ## Why it asks React rather than waiting a fixed time
 *
 * `waitForLoadState('networkidle')` does not mean hydrated, and a fixed
 * `waitForTimeout` is either too short to be safe or too long to be paid in
 * every one of twelve hundred tests. React attaches a `__reactFiber$…`
 * property to every host node it owns as it hydrates it, so that key on
 * `<body>` *is* hydration rather than a proxy for it; it costs between 46 and
 * 114 ms on an unthrottled page.
 *
 * It is an implementation detail of React, so failing to find it is not
 * treated as a test failure. The gate gives up quietly after fifteen seconds
 * and the test proceeds exactly as it did before this helper existed: a React
 * upgrade that renames the key leaves these tests racy, which is where they
 * started, rather than turning the suite red for a reason no assertion names.
 */
export async function awaitHydration(page: Page): Promise<void> {
  try {
    await page.waitForFunction(
      () => Object.keys(document.body).some((key) => key.startsWith('__reactFiber$')),
      undefined,
      { timeout: 15_000, polling: 50 },
    );
  } catch {
    // Deliberately quiet — see above.
  }
}

/**
 * Navigates, and waits for React to hydrate what arrived.
 *
 * Use this in place of `page.goto` wherever the test's next act is to touch a
 * form. It returns nothing: no caller needs the `Response`, and a helper that
 * returned one would invite a null check that means nothing here.
 */
export async function visit(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await awaitHydration(page);
}

/** Collects console errors and failed requests for a whole spec file. */
export function watchForBrowserErrors(page: Page): { readonly errors: string[] } {
  const errors: string[] = [];

  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') {
      const text = message.text();
      // A 401 on the auth endpoint is the deliberate subject of the
      // wrong-password test, and the browser logs it whatever we do.
      if (!/Failed to load resource.*40[13]/.test(text)) {
        errors.push(`console: ${text}`);
      }
    }
  });

  return { errors };
}

/**
 * The suite's `test`, with one thing added to Playwright's own: every
 * `page.goto` on the fixture page waits for React to hydrate before the test
 * is allowed to touch what arrived.
 *
 * `awaitHydration` above explains the fault and how it was reproduced. This is
 * where it is fixed for the suite as a whole, rather than one spec at a time.
 * The case for doing it here is the evidence: the race was diagnosed from two
 * failures, fixed at those two call sites with `visit`, and the very next full
 * run surfaced a third in a third spec — `capital.write.spec.ts:188`, the same
 * borrowing-with-interest shape, timing out after sixty seconds on an
 * `interestRateBps` field that React had never been told to render. Fixing
 * reported call sites one at a time is not a fix; it is a queue.
 *
 * It wraps `goto` rather than replacing the `page` fixture wholesale so that
 * every other fixture option a spec sets — `storageState`, the viewport, the
 * device — keeps working untouched.
 *
 * What it does **not** reach is a page a spec makes itself with
 * `browser.newContext()`, because that page never passes through this fixture.
 * Those specs call `visit` explicitly; `cash-sufficiency.write.spec.ts` and
 * `phase5-capital.write.spec.ts` both do. Where both apply the second wait
 * costs one evaluation against an already-hydrated page.
 *
 * The cost of the gate is the hydration it waits for and nothing else: on a
 * page React has already hydrated it answers on its first evaluation.
 */
export const test = base.extend({
  // `runTest` is Playwright's `use`, renamed: the React hooks lint rule reads
  // a call to `use` inside a function whose name is not a component's as a
  // misplaced React hook. It is passed positionally, so the name is ours.
  page: async ({ page }, runTest) => {
    const navigate = page.goto.bind(page);

    page.goto = async (url, options) => {
      const response = await navigate(url, options);
      await awaitHydration(page);
      return response;
    };

    await runTest(page);
  },
});

export { expect };

/**
 * Press "Register client", and answer the duplicate question if it is asked.
 *
 * F6 (`20261213000600`). Registration now looks for a record that may already
 * be the same person — the same identification number, the same telephone, or
 * a name close enough to be worth a second look — and refuses *once*, naming
 * what it found. The officer ticks to say these are different people and
 * submits again.
 *
 * Which is a problem for a test that registers several borrowers in a row,
 * because a fixture name is a fixed word and a random stamp: `Wamala
 * Guarantee QX` and `Wamala Guarantee TB` are similar enough to each other to
 * be questioned, so the second registration in a file would sit on the form
 * waiting for an answer nobody gave. Two specs failed exactly that way.
 *
 * So the specs answer it, the way the counter does. They are different
 * people, and the fixtures know they are: the stamp is what makes them
 * different and the test chose it. What this helper must not do is hide the
 * question — `clients.write.spec.ts` asserts on it directly, with the record
 * it named and the reason it gave, and does not use this.
 */
export async function submitClientRegistration(page: Page): Promise<void> {
  await page.getByRole('button', { name: /register client/i }).click();

  const confirm = page.getByLabel(/different person/i);

  // `waitFor`, not `isVisible`. `isVisible()` answers about the page as it
  // stands and does not wait, whatever timeout it is given — so immediately
  // after the click it said "no checkbox" every time, the question went
  // unanswered, and the test sat on the form until it timed out. Which is how
  // this helper failed the first time it was written.
  //
  // Short, because the ordinary registration shows no question and this wait
  // is spent on every one of them.
  const asked = await confirm
    .waitFor({ state: 'visible', timeout: 5_000 })
    .then(() => true)
    .catch(() => false);

  if (asked) {
    await confirm.check();
    await page.getByRole('button', { name: /register client/i }).click();
  }
}

/**
 * Press "Register guarantor", and answer the duplicate question if it is asked.
 *
 * ADR-076 (`20261218000100`). The guarantor register now asks the same
 * question as the client register, for the same reason: two "Mugabi Topher"
 * rows reached production on 17 December, captured fifty-one minutes apart by
 * the same counter, and nothing had asked.
 *
 * Fixture guarantor names share a long fixed prefix (`Tendo Register AB`),
 * so from the second registration onwards the trigram match is well past the
 * 0.45 threshold and every spec that registers one would sit on the form
 * waiting for an answer nobody gave. The e2e database is not torn down
 * between runs, so that includes the second *run* of a spec that registers
 * only one.
 *
 * The specs answer it the way the counter does. What this helper must not do
 * is hide the question: `phase2-secretary-registration.write.spec.ts` and
 * `document-storage.write.spec.ts` assert on it directly, with the record it
 * named and the reason it gave, and do not use this.
 */
export async function submitGuarantorRegistration(page: Page): Promise<void> {
  await page.getByRole('button', { name: /register guarantor/i }).click();

  const confirm = page.getByLabel(/different person/i);

  // `waitFor`, not `isVisible`: see `submitClientRegistration` above, where
  // the same shortcut made the same helper do nothing at all.
  const asked = await confirm
    .waitFor({ state: 'visible', timeout: 5_000 })
    .then(() => true)
    .catch(() => false);

  if (asked) {
    await confirm.check();
    await page.getByRole('button', { name: /register guarantor/i }).click();
  }
}

/**
 * Press "Add this guarantor" on a loan application's capture form, and answer
 * the duplicate question if it is asked.
 *
 * ADR-076. The capture form is the second route into `public.guarantors`, so
 * it asks the same question as the registration screen — and the fixtures hit
 * it for the same reason as `submitGuarantorRegistration`: several specs
 * capture `Ssentongo Backer <stamp>` and `Ssentongo Counter <stamp>` against
 * one database, and two stamps of one fixed prefix are far past the 0.45
 * threshold. On a fresh seed as much as on a kept one, because it is the
 * specs in a single run that collide, not the runs.
 *
 * The specs answer it the way the officer does. A spec that is *about* the
 * question asserts on it directly and does not use this.
 */
export async function submitExternalGuarantorCapture(page: Page): Promise<void> {
  await page.getByRole('button', { name: /add this guarantor/i }).click();

  const confirm = page.getByLabel(/different person/i);

  // `waitFor`, not `isVisible`: see `submitClientRegistration` above.
  const asked = await confirm
    .waitFor({ state: 'visible', timeout: 5_000 })
    .then(() => true)
    .catch(() => false);

  if (asked) {
    await confirm.check();
    await page.getByRole('button', { name: /add this guarantor/i }).click();
  }
}

/**
 * Put the borrower's registered guarantors on a draft loan.
 *
 * F5 (`20261213000200`). A submission is refused unless the application
 * already carries the guarantors the product asks for — because an
 * application submitted without them could never be approved and could never
 * be corrected, which is the defect that rule closes.
 *
 * A spec that makes its own draft therefore has to do what the counter does
 * before pressing submit. The consent fields are the same ones the harness
 * seed writes, for the same reason: `loan_guarantors` will not take a row
 * without them, and the screens that collect them are tested elsewhere.
 *
 * Returns how many were attached, so a caller can assert it got one rather
 * than discover later that the borrower had none registered.
 */
export async function attachClientGuarantors(
  loanId: string,
  clientId: string,
): Promise<number> {
  const rows = await queryHarness<{ loan_id: string }>(
    `insert into public.loan_guarantors
       (loan_id, guarantor_id, relationship_to_client,
        consent_terms_id, consent_version, consented_at,
        signature_name, witness_name, witness_phone, consent_place)
     select
       $1, cg.guarantor_id, cg.relationship_to_client,
       t.id, t.version, pg_catalog.now(),
       g.full_name, 'Nabirye Sarah', '+256700000900', 'Nsumbi, Kyebando'
     from public.client_guarantors cg
     join public.guarantors g on g.id = cg.guarantor_id
     left join public.guarantor_consent_terms t on t.is_current
     where cg.client_id = $2 and cg.active
     on conflict do nothing
     returning loan_id`,
    [loanId, clientId],
  );

  return rows.length;
}
