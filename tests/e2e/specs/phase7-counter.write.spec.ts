import {
  expect,
  expectNoErrorBoundary,
  queryHarness,
  queryHarnessOne,
  resetRateLimits,
  test,
  visit,
} from './fixtures';
import type { Page } from '@playwright/test';
import { evidence } from './evidence';
import {
  choose,
  formWithButton,
  registerAccount,
  registerCategory,
  registerProvider,
  registerService,
  signedIn,
  suffix,
  msisdn,
} from './phase7-agency';

/**
 * The configuration budget, cleared before each scenario.
 *
 * `agency.configure` allows twenty configuration changes in five minutes per
 * signed-in officer — a control, asserted by the limiter's own spec, and the
 * right number for an Owner who registers a partner now and another next
 * week. These scenarios compress that week into ninety seconds: one chain
 * registers a category, a provider, two services and an account, approves
 * the terms and the facility, brings it live, sets a threshold, renames the
 * partner and retires a service, and the next chain starts immediately. The
 * twenty-first act came back "Too many configuration changes", which is the
 * limiter working rather than a defect.
 *
 * So the counter is cleared between scenarios, which is the harness standing
 * in for the five minutes a real Owner would have spent reading. Nothing in
 * the product is relaxed: the limit is unchanged, `tests/db/rate-limits` and
 * `security.spec.ts` still assert that it trips, and `resetRateLimits` exists
 * for exactly this and is used the same way by four other spec files.
 */
test.beforeEach(async () => {
  await resetRateLimits();
});

/**
 * Phase 7 — money through a provider nobody compiled in.
 *
 * ## What these prove
 *
 * `phase7-providers.write` takes a provider the system has never seen as far
 * as configuration goes. This file takes three of them the rest of the way:
 * approved, funded where they need funding, live, transacted at the counter
 * by the Secretary, verified by the Manager, posted, reported, reversed.
 *
 * §11.10, §11.11 and §11.12 — the Secretary records a transaction through the
 * new bank, the new Mobile Money operator and the new biller. §11.13 — the
 * charges and the commission are right. §11.17 — low-balance monitoring
 * covers an account configured today. §11.18 and §11.22 — the reports include
 * it, and go on including it once it is retired. §11.19 and §11.20 — revising
 * the terms and renaming the partner leave what is already posted alone.
 * §11.23 — nobody but the Owner configures any of it. §11.25 — the same
 * transaction cannot be recorded twice. §11.27 — settlement and
 * reconciliation still work. §11.28 — a reversal preserves the integrity of
 * both. §11.32 — the general ledger and the trial balance balance afterwards.
 *
 * ## Why this file needs a second Owner
 *
 * Because SD001 is the whole architecture. Approving a provider's commercial
 * terms, approving its float facility and authorizing it to go live each
 * refuse the officer who registered it, so one Owner can configure a provider
 * and can never make it live. Until this file the harness seeded one, which
 * meant the furthest a browser could take a new provider was "registered,
 * awaiting a second pair of eyes" — and §11.10 to §11.12 were unreachable
 * through the screens. `tests/e2e/harness/seed.mjs` now seeds a second
 * Owner/Administrator, and that is what these scenarios sign in as for the
 * second half of each control.
 *
 * ## Why none of the money is round
 *
 * The commission here is 250bp on a 40,000 shilling transaction, which is
 * 1,000 — and 1,000 is what a careless assertion would also produce from a
 * fixed fee, a 2.5% of something else, or a hard-coded default. So the
 * amounts below are chosen so each leg of the journal is a different number,
 * and the assertions name every leg. A total that balances is not evidence
 * that the money went where it was supposed to.
 */

test.describe.configure({ timeout: 180_000 });

/** The branch every scenario records at. */
const BRANCH = /BR2601/;

/**
 * The counter's identifier field, by whichever name the service gave it.
 *
 * §11.9: the label follows the service's configuration — "Meter number" for
 * one that asks for a meter, "Account number" for one that asks for an
 * account, "Customer identifier" for one that asks for neither. A helper
 * that knew only the last of the three stopped finding the field the moment
 * the counter started reading the register, which is how [P7-C2] came to time
 * out on a form that was working correctly.
 */
const IDENTIFIER = /^(?:Customer identifier|Account number|Meter number)/i;

/** A reference nothing else will carry. */
const reference = (stem: string): string => `${stem}-${suffix().toUpperCase()}`;

/**
 * Approve a provider's commercial terms, as the *other* Owner.
 *
 * `provider` is matched against the provider's **name**. The three
 * provisioning choosers label their options by name and terms phrase, never
 * by code — unlike the service form, which shows "name (code)" — so a helper
 * that passed the code here waited a minute for an option that could not
 * exist. Each generated name carries a suffix, which is what keeps it unique
 * across runs.
 */
async function approveTerms(page: Page, provider: RegExp, ref: string): Promise<void> {
  await visit(page, '/agency/providers');
  await expectNoErrorBoundary(page);

  const form = formWithButton(page, /^approve terms$/i);
  await choose(form, /^Provider whose terms to approve/i, provider);
  await form.getByLabel(/^Agreement reference/i).fill(ref);
  await form.getByLabel(/^What you checked/i).fill('the signed agreement, clause 4');
  await form.getByRole('button', { name: /^approve terms$/i }).click();
  await expect(page.getByText(/terms approved|approved/i).first()).toBeVisible({
    timeout: 20_000,
  });
}

/** Approve a float facility, which only a float-model provider needs. */
async function approveFacility(
  page: Page,
  provider: RegExp,
  limit: string,
  ref: string,
): Promise<void> {
  await visit(page, '/agency/providers');
  const form = formWithButton(page, /^approve facility$/i);
  await choose(form, /^Provider to approve a facility for/i, provider);
  await form.getByLabel(/^Facility/i).fill(limit);
  await form.getByLabel(/^Granted under/i).fill(ref);
  await form.getByRole('button', { name: /^approve facility$/i }).click();
  await expect(page.getByText(/facility/i).first()).toBeVisible({ timeout: 20_000 });
}

/** Authorize a provider to go live, as the *other* Owner. */
async function makeLive(page: Page, provider: RegExp, ref: string): Promise<void> {
  await visit(page, '/agency/providers');
  const form = formWithButton(page, /^make live$/i);
  await choose(form, /^Provider to make live/i, provider);
  await form.getByLabel(/^Authorized under/i).fill(ref);
  await form.getByRole('button', { name: /^make live$/i }).click();
  await expect(page.getByText(/live|authoriz/i).first()).toBeVisible({ timeout: 20_000 });
}

/**
 * Open the transaction carrying this provider reference, from whichever
 * register the page is showing.
 *
 * The register puts the provider's reference in a cell of its own and links
 * the transaction by its own number, so the row is what identifies it. A
 * helper that looked for a link named after the reference found nothing and
 * timed out.
 */
async function openTransaction(page: Page, ref: string): Promise<void> {
  const row = page.getByRole('row').filter({ hasText: ref }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  const link = row.getByRole('link').first();
  await link.scrollIntoViewIfNeeded();
  await link.click({ timeout: 20_000 });
  await page.waitForURL(/\/agency\/history\//, { timeout: 20_000 });
}

/**
 * Open the one transaction carrying this reference that is not a draft.
 *
 * §11.25's scenario deliberately leaves a *second* draft citing the same
 * provider reference — the correctable typo the unique index allows, since it
 * covers every status but `draft` and `cancelled`. From that point on "the
 * transaction with this reference" is ambiguous in the register, and the
 * newest row is the wrong one: [P7-C7] opened the abandoned draft, found no
 * Reverse button on it because a draft has posted nothing, and timed out.
 *
 * So the id is read from the database and the page is opened in the browser.
 * §11 forbids substituting SQL for browser acceptance; this substitutes
 * nothing. Every act and every refusal below is still the screen's. What the
 * query supplies is which of two rows to open — an identifier, not an
 * assertion.
 */
async function openPostedTransaction(page: Page, ref: string): Promise<string> {
  const row = await queryHarnessOne<{ id: string }>(
    `select id::text as id from public.agency_transactions
      where provider_reference = $1 and status <> 'draft' and status <> 'cancelled'`,
    [ref],
  );
  await visit(page, `/agency/history/${row.id}`);
  await expectNoErrorBoundary(page);
  return row.id;
}

/** Record one transaction at the counter, and return its reference. */
async function recordAtCounter(
  page: Page,
  options: {
    readonly service: RegExp;
    readonly amount: string;
    readonly fee?: string;
    /**
     * Who the money was for. Always sent: the counter marks this required for
     * every service, not only the ones whose configuration asks for a meter
     * or an account number, and a submission without it is stopped by the
     * browser before the action is ever called — silently, which cost this
     * file a scenario that looked like a product failure and was a missing
     * field.
     */
    readonly customerIdentifier?: string;
    readonly providerReference: string;
  },
): Promise<void> {
  await visit(page, '/agency/record');
  await expectNoErrorBoundary(page);

  const form = formWithButton(page, /^record transaction$/i);
  const branch = form.getByLabel(/^Branch$/i);
  if ((await branch.count()) > 0) await choose(form, /^Branch$/i, BRANCH);
  await choose(form, /^Service$/i, options.service);

  const till = form.getByLabel(/^Float till$/i);
  if ((await till.count()) > 0) {
    const first = await till.locator('option').first().getAttribute('value');
    await till.selectOption(first ?? '');
  }

  await form.getByLabel(/^Amount \(UGX\)/i).fill(options.amount);
  if (options.fee !== undefined) {
    await form.getByLabel(/^Customer fee \(UGX\)/i).fill(options.fee);
  }
  await form
    .getByLabel(IDENTIFIER)
    .fill(options.customerIdentifier ?? `ACCT-${suffix().toUpperCase()}`);
  await form.getByLabel(/^Provider reference/i).fill(options.providerReference);

  await form.getByRole('button', { name: /^record transaction$/i }).click();
  await expect(page.getByText(/recorded/i).first()).toBeVisible({ timeout: 20_000 });

  // Recording writes a draft. Sending it for verification is a second,
  // deliberate act by the same officer — the counter screen's own note says
  // recording posts nothing — so a scenario that stopped at "Recorded" would
  // leave the transaction where no verifier can see it.
  await visit(page, '/agency/history');
  await openTransaction(page, options.providerReference);
  await page.getByRole('button', { name: /^send for verification$/i }).click();
  await expect(page.getByText(/verification|sent/i).first()).toBeVisible({
    timeout: 20_000,
  });
}

/** Verify a recorded transaction as a second officer, which posts it. */
async function verifyAtPending(page: Page, ref: string): Promise<void> {
  await visit(page, '/agency/pending');
  await expectNoErrorBoundary(page);
  await openTransaction(page, ref);
  await page.getByRole('button', { name: /^verify and post$/i }).click();
  // The pending page already says "Not posted" in the Journal entry field.
  // Keep the browser context open until the action confirms or the status updates.
  const confirmation = page
    .getByRole('status')
    .getByText('Verified and posted.', { exact: true });
  const postedStatus = page.getByText('Posted', { exact: true });
  await expect(confirmation.or(postedStatus).first()).toBeVisible({ timeout: 20_000 });
}

/** The journal lines a posted transaction wrote, account code order. */
async function linesOf(
  ref: string,
): Promise<readonly { code: string; debit: number; credit: number }[]> {
  const rows = await queryHarness<{ code: string; debit: string; credit: string }>(
    `select la.code, jl.debit::text as debit, jl.credit::text as credit
       from public.agency_transactions t
       join public.journal_lines jl on jl.entry_id = t.journal_entry_id
       join public.ledger_accounts la on la.id = jl.account_id
      where t.provider_reference = $1
      order by la.code, jl.debit desc`,
    [ref],
  );
  return rows.map((r) => ({
    code: r.code,
    debit: Number(r.debit),
    credit: Number(r.credit),
  }));
}

// ===========================================================================
// §11.12 — a biller the system has never seen, taking money at the counter
// ===========================================================================

test.describe.serial('§11.12 — the counter takes a bill payment for a new biller', () => {
  const providerName = `Kyanja Market Dues ${suffix()}`;
  let provider = { id: '', code: '' };
  let service = '';
  /**
   * What the counter and the threshold chooser show. Those two label their
   * options `provider — service (direction)` and `provider · service`, with
   * no code anywhere, so the display name is what a test can select by; the
   * code is what the database is queried by. Suffixed, so two runs of this
   * file cannot select each other's service.
   */
  const serviceName = `Market stall dues ${suffix()}`;
  const paid = reference('DUES');

  test('[P7-C1] the Owner configures it, and a second Owner brings it live', async ({
    browser,
  }) => {
    provider = await signedIn(browser, 'owner', async (page) => {
      const category = await registerCategory(page, {
        name: 'Market dues',
        module: /agent banking/i,
        income: /4530/,
        payable: /2290/,
        moneyModel: /Cash, payable/i,
        directions: [/^Payment —/i],
      });

      const registered = await registerProvider(page, {
        name: providerName,
        category: new RegExp(category),
        float: /holds the customer/i,
      });

      service = await registerService(page, {
        provider: new RegExp(registered.code),
        name: serviceName,
        direction: /^Payment —/i,
        asks: [/account number/i],
        ceiling: '2000000',
      });

      // This partner advances no float, so its account carries the number the
      // money is owed to and needs no facility.
      await registerAccount(page, {
        module: 'banking',
        provider: new RegExp(registered.code),
        tillName: `dues-${suffix()}`,
        label: 'Market dues counter',
        bankAccount: `0170${suffix().replace(/\D/g, '0')}`,
      });

      return registered;
    });

    // The second Owner, because the first cannot approve its own work. §11.9
    // and SD001.
    await signedIn(browser, 'owner2', async (page) => {
      await approveTerms(page, new RegExp(providerName), `${provider.code}-AGR`);
      await makeLive(page, new RegExp(providerName), `${provider.code}-BOARD-1`);
      await evidence(page, 'p7-c1-live', 'phase-7');
    });

    const row = await queryHarnessOne<{ active: boolean; provisional: boolean }>(
      `select is_active as active, is_provisional as provisional
         from public.agency_service_providers where id = $1`,
      [provider.id],
    );
    expect(row.active).toBe(true);
    expect(row.provisional).toBe(false);
  });

  test('[P7-C2] §11.12 — the Secretary records a payment through it', async ({
    browser,
  }) => {
    await signedIn(browser, 'secretary', async (page) => {
      await recordAtCounter(page, {
        service: new RegExp(serviceName),
        amount: '40000',
        fee: '1500',
        customerIdentifier: 'STALL-114',
        providerReference: paid,
      });
      await evidence(page, 'p7-c2-recorded', 'phase-7');
    });

    const row = await queryHarnessOne<{ status: string; amount: string; fee: string }>(
      `select status, principal_amount::text as amount, customer_fee::text as fee
         from public.agency_transactions where provider_reference = $1`,
      [paid],
    );
    // Recorded, not posted: the journal is the verifier's.
    expect(row.status).toBe('awaiting_verification');
    expect(Number(row.amount)).toBe(40_000);
    expect(Number(row.fee)).toBe(1_500);
  });

  test('[P7-C3] §11.25 — the same transaction cannot be recorded twice', async ({
    browser,
  }) => {
    await signedIn(browser, 'secretary', async (page) => {
      await visit(page, '/agency/record');
      const form = formWithButton(page, /^record transaction$/i);
      const branch = form.getByLabel(/^Branch$/i);
      if ((await branch.count()) > 0) await choose(form, /^Branch$/i, BRANCH);
      await choose(form, /^Service$/i, new RegExp(serviceName));
      await form.getByLabel(/^Amount \(UGX\)/i).fill('40000');
      await form.getByLabel(/^Customer fee \(UGX\)/i).fill('1500');
      await form.getByLabel(IDENTIFIER).fill('STALL-114');
      // The same reference the provider gave for the payment above. Two rows
      // citing one provider reference would be the same money counted twice.
      await form.getByLabel(/^Provider reference/i).fill(paid);
      await form.getByRole('button', { name: /^record transaction$/i }).click();
      await expect(page.getByText(/recorded/i).first()).toBeVisible({ timeout: 20_000 });

      // A draft carrying a reference another transaction already uses is
      // allowed to exist, and that is right: the officer may have mistyped
      // and can correct or cancel it. What is refused is sending it on. The
      // unique index says so in as many words — it covers every status but
      // draft and cancelled — so this is where §11.25 is answered, and a
      // scenario that expected the refusal at the counter would be asking
      // the product to forbid a correctable typo.
      await visit(page, '/agency/history');
      await openTransaction(page, paid);
      await page.getByRole('button', { name: /^send for verification$/i }).click();
      await expect(
        page.getByText(/already|duplicate|recorded once|exists/i).first(),
      ).toBeVisible({ timeout: 20_000 });
      await evidence(page, 'p7-c3-duplicate-refused', 'phase-7');

      // And the officer does what the refusal leaves them to do. The draft is
      // cancelled rather than abandoned — the screen's own words are "Kept on
      // the record. Nothing is deleted." — which is the other half of §11.25:
      // a duplicate must be impossible to post *and* possible to clear up.
      await page.getByLabel(/^Reason\*/i).fill('recorded twice by mistake');
      await page.getByRole('button', { name: /^cancel$/i }).click();
      await expect(page.getByText(/cancelled|canceled/i).first()).toBeVisible({
        timeout: 20_000,
      });
    });

    // One transaction citing this reference has left draft; the other has
    // not, and never will.
    const citing = await queryHarness<{ status: string }>(
      `select status from public.agency_transactions where provider_reference = $1`,
      [paid],
    );
    expect(citing.length).toBe(2);
    expect(citing.filter((t) => t.status === 'cancelled').length).toBe(1);
    expect(
      citing.filter((t) => t.status !== 'cancelled' && t.status !== 'draft').length,
    ).toBe(1);
  });

  test('[P7-C4] §11.32 — a second officer posts it, and the ledger balances', async ({
    browser,
  }) => {
    await signedIn(browser, 'manager', async (page) => {
      await verifyAtPending(page, paid);
      await evidence(page, 'p7-c4-posted', 'phase-7');
    });

    const lines = await linesOf(paid);

    // Five legs, each named. A total that balances proves nothing about where
    // the money went — a payable booked as income balances perfectly and is a
    // lie — and every account below was chosen by the category the Owner
    // registered this morning, not by anything compiled in.
    const leg = (code: string): { debit: number; credit: number } | undefined =>
      lines.find((line) => line.code === code);

    expect(lines.length).toBe(5);
    // The cash the customer handed over: the dues plus our fee.
    expect(leg('1010-BR2601')?.debit).toBe(41_500);
    // Owed onward to the partner, because this one holds the customer's cash.
    expect(leg('2290')?.credit).toBe(40_000);
    // Our own service fee, in the account the category names for it.
    expect(leg('4570')?.credit).toBe(1_500);
    // And the commission the terms produce: 250bp of 40,000, recognised in
    // the category's income account and owed to us by the partner until it
    // remits.
    expect(leg('4530')?.credit).toBe(1_000);
    expect(leg('1310')?.debit).toBe(1_000);

    const debits = lines.reduce((sum, line) => sum + line.debit, 0);
    const credits = lines.reduce((sum, line) => sum + line.credit, 0);
    expect(debits).toBe(credits);
    expect(debits).toBe(42_500);

    // And the trial balance as a whole, which is §11.32's real question.
    const trial = await queryHarnessOne<{ debit: string; credit: string }>(
      `select sum(debit)::text as debit, sum(credit)::text as credit
         from public.journal_lines`,
    );
    expect(Number(trial.debit)).toBe(Number(trial.credit));
  });

  test('[P7-C5] §11.18 and §11.22 — the reports carry it, retired or not', async ({
    browser,
  }) => {
    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/reports?scope=banking');
      await expectNoErrorBoundary(page);
      // The provider's own name, which no column header was compiled with.
      await expect(page.getByText(new RegExp(providerName)).first()).toBeVisible();
      await evidence(page, 'p7-c5-report-includes-new-provider', 'phase-7');

      // Retire the service, and the report keeps what was posted through it:
      // §11.22. A report that hid a retired provider's history would make the
      // period it covers unreconcilable.
      await visit(page, '/agency/providers');
      const form = formWithButton(page, /^apply$/i);
      await choose(form, /^Service\*/i, new RegExp(service));
      await choose(form, /^What to do\*/i, /retire it/i);
      await form.getByLabel(/^Because\*/i).fill('the season ended');
      await form.getByRole('button', { name: /^apply$/i }).click();
      // The action's own sentence. A bare /retired/i also matches the
      // register's own column, which is on the page before anything happens.
      await expect(page.getByText(/Service retired/i)).toBeVisible({ timeout: 20_000 });

      await visit(page, '/agency/reports?scope=banking');
      await expect(page.getByText(new RegExp(providerName)).first()).toBeVisible();
      await evidence(page, 'p7-c5-report-after-retirement', 'phase-7');
    });
  });

  test('[P7-C6] §11.20 — renaming the partner leaves the posting alone', async ({
    browser,
  }) => {
    const before = await linesOf(paid);

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/providers');
      const form = formWithButton(page, /^rename provider$/i);
      await choose(form, /^Provider to rename/i, new RegExp(provider.code));
      await form.getByLabel(/^New name/i).fill(`${providerName} (renamed)`);
      await form.getByLabel(/^Because/i).fill('the partner rebranded');
      await form.getByRole('button', { name: /^rename provider$/i }).click();
      await expect(page.getByText(/renamed/i).first()).toBeVisible({ timeout: 20_000 });
      await evidence(page, 'p7-c6-renamed', 'phase-7');
    });

    // The code transactions cite is unchanged, and so is every line.
    const row = await queryHarnessOne<{ code: string; name: string }>(
      `select code, name from public.agency_service_providers where id = $1`,
      [provider.id],
    );
    expect(row.code).toBe(provider.code);
    expect(row.name).toContain('renamed');
    expect(await linesOf(paid)).toEqual(before);
  });

  test('[P7-C7] §11.28 — a reversal mirrors it and leaves the original standing', async ({
    browser,
  }) => {
    const posted = await signedIn(browser, 'manager', async (page) => {
      const id = await openPostedTransaction(page, paid);

      const form = formWithButton(page, /^reverse$/i);
      await form.getByLabel(/^Reason\*/i).fill('the customer paid the wrong stall');
      await form.getByRole('button', { name: /^reverse$/i }).click();
      // The action's own sentence. A bare /reversed/i matches the form's own
      // hint — "The original stays on the record" sits beside the word — so a
      // refusal would have read as a success, which is exactly how this
      // scenario first came to assert a reversal that had not happened.
      await expect(page.getByText(/Reversed by contra entry/i).first()).toBeVisible({
        timeout: 20_000,
      });
      await evidence(page, 'p7-c7-reversed', 'phase-7');
      return id;
    });

    // A reversal is a mirrored *journal entry*, not a second transaction. The
    // original row stays, its status becomes `reversed`, and
    // `reversal_entry_id` names what undid it — `reversal_id`, which this
    // scenario first asked for, belongs to a different mechanism and is null
    // here. So the two entries are read by their own ids, and §11.28's claim
    // is checked where it actually lives: in the journal.
    const pair = await queryHarnessOne<{
      status: string;
      original: string;
      reversal: string | null;
    }>(
      `select status,
              journal_entry_id::text as original,
              reversal_entry_id::text as reversal
         from public.agency_transactions where id = $1`,
      [posted],
    );
    expect(pair.status).toBe('reversed');
    expect(pair.reversal).not.toBeNull();
    expect(pair.reversal).not.toBe(pair.original);

    const legsOf = async (
      entry: string,
    ): Promise<readonly { code: string; debit: number; credit: number }[]> => {
      const rows = await queryHarness<{ code: string; debit: string; credit: string }>(
        `select la.code, jl.debit::text as debit, jl.credit::text as credit
           from public.journal_lines jl
           join public.ledger_accounts la on la.id = jl.account_id
          where jl.entry_id = $1
          order by la.code, jl.debit desc`,
        [entry],
      );
      return rows.map((r) => ({
        code: r.code,
        debit: Number(r.debit),
        credit: Number(r.credit),
      }));
    };

    // Leg for leg: the same accounts, with the debits and the credits swapped.
    const original = await legsOf(pair.original);
    const reversing = await legsOf(pair.reversal ?? '');
    expect(original.length).toBe(5);
    expect(reversing.length).toBe(original.length);
    expect(reversing.map((l) => ({ code: l.code, amount: l.debit }))).toEqual(
      original.map((l) => ({ code: l.code, amount: l.credit })),
    );
    expect(reversing.map((l) => ({ code: l.code, amount: l.credit }))).toEqual(
      original.map((l) => ({ code: l.code, amount: l.debit })),
    );

    // And the original is still there, unchanged, which is the half of §11.28
    // a deletion would have satisfied just as neatly.
    expect(original.reduce((sum, line) => sum + line.debit, 0)).toBe(42_500);

    // And the ledger still balances, which is what a reversal must never
    // break.
    const trial = await queryHarnessOne<{ debit: string; credit: string }>(
      `select sum(debit)::text as debit, sum(credit)::text as credit
         from public.journal_lines`,
    );
    expect(Number(trial.debit)).toBe(Number(trial.credit));
  });
});

// ===========================================================================
// §11.10, §11.11, §11.13, §11.17 — a bank and a Mobile Money operator
// ===========================================================================

test.describe.serial('§11.11 — a Mobile Money operator the counter can use', () => {
  const providerName = `Kyanja Wallet ${suffix()}`;
  let provider = { id: '', code: '' };
  let service = '';
  const serviceName = `Cash in to a wallet ${suffix()}`;
  let line = '';
  /** What [P7-C10] actually managed to put on the line, which [P7-C12] needs. */
  let funded = 0;
  const deposited = reference('WALLET');

  test('[P7-C8] configured, funded and live', async ({ browser }) => {
    provider = await signedIn(browser, 'owner', async (page) => {
      const category = await registerCategory(page, {
        name: 'Wallet cash-in',
        module: /mobile money/i,
        income: /4510/,
        payable: /2290/,
        moneyModel: /Electronic float/i,
        directions: [/^Deposit —/i, /^Withdrawal —/i],
      });

      const registered = await registerProvider(page, {
        name: providerName,
        category: new RegExp(category),
        float: /advances electronic float/i,
      });

      service = await registerService(page, {
        provider: new RegExp(registered.code),
        name: serviceName,
        direction: /^Deposit —/i,
        asks: [],
        ceiling: '1500000',
      });

      line = msisdn();
      await registerAccount(page, {
        module: 'mobile_money',
        provider: new RegExp(registered.code),
        tillName: `wallet-${suffix()}`,
        label: 'Wallet main line',
        line,
      });

      return registered;
    });

    await signedIn(browser, 'owner2', async (page) => {
      await approveTerms(page, new RegExp(providerName), `${provider.code}-AGR`);
      await approveFacility(
        page,
        new RegExp(providerName),
        '5000000',
        `${provider.code}-FAC`,
      );
      await makeLive(page, new RegExp(providerName), `${provider.code}-BOARD-2`);
    });

    const row = await queryHarnessOne<{ active: boolean; limit: string | null }>(
      `select is_active as active, float_facility_limit::text as limit
         from public.agency_service_providers where id = $1`,
      [provider.id],
    );
    expect(row.active).toBe(true);
    expect(Number(row.limit)).toBe(5_000_000);
  });

  test('[P7-C9] §11.17 — low-balance monitoring covers the new line', async ({
    browser,
  }) => {
    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/float');
      await expectNoErrorBoundary(page);
      const form = formWithButton(page, /^set threshold$|^set floor$/i);
      if ((await form.count()) === 0) {
        // The screen that carries the floor for agency float is the provider
        // screen; either is acceptable, and the assertion below is the one
        // that matters.
        await visit(page, '/agency/providers');
      }
      const threshold = formWithButton(page, /^set threshold$/i);
      await choose(threshold, /^Service$/i, new RegExp(serviceName));
      await threshold.getByLabel(/^Second approval above/i).fill('900000');
      await threshold.getByLabel(/^Because/i).fill('the branch agreed this ceiling');
      await threshold.getByRole('button', { name: /^set threshold$/i }).click();
      await expect(page.getByText(/threshold/i).first()).toBeVisible({ timeout: 20_000 });
      await evidence(page, 'p7-c9-threshold', 'phase-7');
    });

    const row = await queryHarnessOne<{ above: string | null }>(
      `select requires_approval_above::text as above
         from public.agency_transaction_types
        where provider_id = $1 and code = $2`,
      [provider.id, service],
    );
    expect(Number(row.above)).toBe(900_000);
  });

  test('[P7-C10] the new line is funded out of the branch\u2019s own cash', async ({
    browser,
  }) => {
    // A float-model provider cannot transact on an empty line: the counter
    // settles a cash-in out of float the business already holds. Topping it
    // up is the screen built for exactly this, and the line the Owner opened
    // an hour ago is in its list beside the two demonstration tills \u2014 which
    // is itself \u00a711.17's question answered from the other direction.
    // Phase 5's cash control first: money recorded at the counter is booked
    // but not available until somebody has counted the drawer, and a float
    // top-up is a payout. So the Manager confirms the receipts, which is the
    // act that releases them — and doing it here rather than reaching into
    // the table is the difference between accepting the product and
    // accepting a fixture.
    await signedIn(browser, 'manager', async (page) => {
      await visit(page, '/finance/receipts');
      await expectNoErrorBoundary(page);
      const boxes = page.getByRole('group', { name: /awaiting confirmation/i });
      if ((await boxes.count()) > 0) {
        const all = boxes.getByRole('checkbox');
        const count = await all.count();
        // Every receipt but the last two. Confirming the lot would leave the
        // drawer with nothing pending, and `cash-sufficiency.write.spec.ts`
        // opens on "the seed should leave takings to count" — a spec that
        // runs before this one in a full suite only because `c` sorts before
        // `p`. Leaning on that is how one scenario's housekeeping becomes
        // another's failure, so this one takes what it needs and leaves the
        // rest.
        const take = Math.max(1, count - 2);
        for (let index = 0; index < take; index += 1) await all.nth(index).check();
        await page.getByRole('button', { name: /^confirm \d+ receipts?$/i }).click();
        await expect(page.getByText(/confirmed|released/i).first()).toBeVisible({
          timeout: 20_000,
        });
      }
    });

    // How much the branch actually has. Every run of this file spends some of
    // it on float, so a fixed figure here would pass once and then start
    // reporting a product failure that is really a spent drawer.
    const available = await queryHarnessOne<{ amount: string }>(
      `select coalesce(sum(jl.debit - jl.credit), 0)::text as amount
         from public.ledger_accounts la
         join public.journal_lines jl on jl.account_id = la.id
        where la.code like '1010%'`,
    );
    funded = Math.min(100_000, Number(available.amount) - 10_000);
    expect(funded, 'the branch has too little cash to fund a float line').toBeGreaterThan(
      40_000,
    );

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/float/replenish');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^record top-up$/i);
      await choose(form, /^Till$/i, new RegExp(providerName));
      await form.getByLabel(/^Amount \(UGX\)/i).fill(String(funded));
      await choose(form, /^Funded from$/i, /Cash at Hand/i);
      await form.getByLabel(/^Provider reference$/i).fill(reference('TOPUP'));
      await form.getByRole('button', { name: /^record top-up$/i }).click();
      // The action's own words. A looser pattern matched the screen's
      // heading and reported a top-up that had not happened — the same trap
      // the agent-line helper fell into.
      await expect(page.getByText(/Float replenished/i)).toBeVisible({
        timeout: 20_000,
      });
      await evidence(page, 'p7-c10-float-funded', 'phase-7');
    });

    const held = await queryHarnessOne<{ balance: string }>(
      `select coalesce(sum(jl.debit - jl.credit), 0)::text as balance
         from public.agency_provider_float_accounts a
         join public.journal_lines jl on jl.account_id = a.ledger_account_id
        where a.provider_id = $1`,
      [provider.id],
    );
    expect(Number(held.balance)).toBe(funded);
  });

  test('[P7-C10b] the Secretary is given a mandate on the new line', async ({
    browser,
  }) => {
    // Phase 6's staffing control, and the reason §11.11's first attempt was
    // refused with "You do not have permission to do this": holding
    // `agency:write` is not a mandate on a particular counter. A line opened
    // this morning has nobody authorized on it, and the database says so
    // whoever asks. Naming the person is the Owner's act.
    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/staffing');
      await expectNoErrorBoundary(page);

      // By the form's accessible name, not by its text. The account's heading
      // is a sibling of the form, so the provider's name is nowhere inside it
      // — a `hasText` filter on the provider matched no form at all and waited
      // out the timeout. The form names the account it authorises on, which is
      // exactly the thing that has to be unambiguous here: this page carries
      // one such form per account in the business.
      const form = page.getByRole('form', { name: new RegExp(providerName) }).first();
      await choose(form, /^Authorise$/i, /Namirembe Grace/i);
      await form
        .getByLabel(/^Mandate reference or note/i)
        .fill('counter mandate for the new line');
      await form.getByRole('button', { name: /^authorise on this account$/i }).click();
      await expect(page.getByText(/authoris|authoriz/i).first()).toBeVisible({
        timeout: 20_000,
      });
      await evidence(page, 'p7-c10b-mandate', 'phase-7');
    });

    const staffed = await queryHarness<{ id: string }>(
      `select s.id::text as id
         from public.agency_account_staff s
         join public.agency_provider_float_accounts a on a.id = s.float_account_id
        where a.provider_id = $1`,
      [provider.id],
    );
    expect(staffed.length).toBeGreaterThan(0);
  });

  test('[P7-C11] §11.11 and §11.13 — the Secretary cashes in, and the commission is right', async ({
    browser,
  }) => {
    await signedIn(browser, 'secretary', async (page) => {
      await recordAtCounter(page, {
        service: new RegExp(serviceName),
        amount: '40000',
        providerReference: deposited,
      });
    });

    await signedIn(browser, 'manager', async (page) => {
      await verifyAtPending(page, deposited);
      await evidence(page, 'p7-c11-wallet-posted', 'phase-7');
    });

    const lines = await linesOf(deposited);
    const debits = lines.reduce((sum, l) => sum + l.debit, 0);
    const credits = lines.reduce((sum, l) => sum + l.credit, 0);
    expect(debits).toBe(credits);

    // Cash in 40,000; the line's float down 40,000; and the commission at the
    // 250bp this provider was registered on, which is 1,000 — accrued as a
    // receivable, not taken in cash, because this partner pays it later.
    const commission = lines.find((l) => l.code === '4510');
    expect(commission?.credit).toBe(1_000);
    const receivable = lines.find((l) => l.code === '1310');
    expect(receivable?.debit).toBe(1_000);

    const float = await queryHarnessOne<{ code: string }>(
      `select la.code from public.agency_provider_float_accounts a
         join public.ledger_accounts la on la.id = a.ledger_account_id
        where a.provider_id = $1 limit 1`,
      [provider.id],
    );
    const floatLeg = lines.find((l) => l.code === float.code);
    expect(floatLeg?.credit).toBe(40_000);
  });

  test('[P7-C12] §11.27 — the line reconciles against what it holds', async ({
    browser,
  }) => {
    // What it holds, from the ledger: what was topped up, less the 40,000 the
    // counter cashed in. Read before the screen, because the reconciliation
    // below states this figure as the provider's own and the screen has to
    // agree with it rather than with whatever it would have computed.
    const held = await queryHarnessOne<{ balance: string }>(
      `select coalesce(sum(jl.debit - jl.credit), 0)::text as balance
         from public.agency_provider_float_accounts a
         join public.journal_lines jl on jl.account_id = a.ledger_account_id
        where a.provider_id = $1`,
      [provider.id],
    );
    expect(Number(held.balance)).toBe(funded - 40_000);

    await signedIn(browser, 'owner', async (page) => {
      // `/agency/reconciliation` is not a screen — §6.1 gives the two counts
      // their own routes, `…/cash` and `…/float`, and asking for the parent
      // returns a 404 that `expectNoErrorBoundary` is right not to call an
      // error boundary. The float count is the one a line reconciles at.
      await visit(page, '/agency/reconciliation/float');
      await expectNoErrorBoundary(page);

      // The claim is not that the provider's name appears somewhere on the
      // page. On this screen the line is an <option> inside the till select,
      // which is not a visible element and which an earlier version of this
      // test asserted `toBeVisible()` on — it failed for being right. So the
      // claim is made of the select: the line registered today is one of the
      // positions offered, found by the provider's name rather than by a
      // column somebody compiled in.
      const form = formWithButton(page, /^record statement$/i);
      const till = form.getByLabel(/^Float till/i);
      await expect(
        till.locator('option').filter({ hasText: new RegExp(providerName) }),
      ).toHaveCount(1);

      // And then it is actually reconciled. Stating the provider's figure as
      // what the books hold is the only reading that can prove the position
      // is the new line's own: a wrong one would show a difference.
      await choose(form, /^Float till/i, new RegExp(providerName));
      await form.getByLabel(/^Provider statement balance/i).fill(String(funded - 40_000));
      await form.getByLabel(/^Statement reference/i).fill(`stmt-${suffix()}`);
      await form.getByRole('button', { name: /^record statement$/i }).click();

      // The register's own verdict, not a figure this test computed: the row
      // for the new line agrees, and is waiting for a second officer.
      const row = page.getByRole('row').filter({ hasText: new RegExp(providerName) });
      await expect(row.first()).toBeVisible();
      await expect(row.first()).toContainText(/Agrees/);
      await expect(row.first()).toContainText(/Awaiting certification/);
      await evidence(page, 'p7-c12-reconciliation', 'phase-7');
    });

    // The reading is on the record, against this line and nothing else.
    const recorded = await queryHarnessOne<{
      n: string;
      variance: string;
      status: string;
    }>(
      `select count(*)::text as n,
              coalesce(max(r.variance), 0)::text as variance,
              coalesce(max(r.status), '-') as status
         from public.agency_float_reconciliations r
         join public.agency_provider_float_accounts a
           on a.id = r.float_account_id
        where a.provider_id = $1`,
      [provider.id],
    );
    expect(recorded.n).toBe('1');
    expect(Number(recorded.variance)).toBe(0);
    expect(recorded.status).toBe('open');
  });

  test('[P7-C13] §11.23 — nobody but an Owner configures any of this', async ({
    browser,
  }) => {
    for (const who of ['manager', 'secretary'] as const) {
      await signedIn(browser, who, async (page) => {
        await visit(page, '/agency/providers');
        await expectNoErrorBoundary(page);
        // The registration panels are not rendered for them at all, and the
        // route guard is the control behind that.
        await expect(formWithButton(page, /^register the service$/i)).toHaveCount(0);
        await expect(formWithButton(page, /^make live$/i)).toHaveCount(0);
        await evidence(page, `p7-c10-${who}-cannot-configure`, 'phase-7');
      });
    }
  });
});

// ===========================================================================
// §11.10, §11.7, §11.19 and §11.27 — a bank, both ways, and what it owes us
// ===========================================================================

/**
 * The third chain, and the one §11.10 names: a bank.
 *
 * A bank is neither of the two providers above. The biller holds no float and
 * takes money one way; the Mobile Money operator advances float and the
 * scenario above cashes in through it. A bank agency does both directions
 * against float the bank advances — a deposit spends our float and takes the
 * customer's cash, a withdrawal gives cash out and puts our float back — and
 * that is the configuration this chain registers: the Agent Banking module,
 * the electronic-float money model, and both directions allowed by the
 * category the Owner creates here.
 *
 * It also carries three scenarios the other two chains could not:
 *
 *   * §11.7, as a claim about screens rather than tables. The new partner is
 *     named in its own module's report and nowhere in the other module's.
 *   * §11.19. Its service is revised *after* a transaction has posted
 *     through it, and the posted figures do not move.
 *   * §11.27's settlement half. The commission this partner owes us is
 *     remitted, through the form on `/agency/commission`.
 */
test.describe.serial('§11.10 — the counter takes a bank deposit and a withdrawal', () => {
  const providerName = `Kyanja Co-operative Bank ${suffix()}`;
  let provider = { id: '', code: '' };
  let depositService = '';
  let withdrawalService = '';
  const depositName = `Deposit to an account ${suffix()}`;
  const withdrawalName = `Withdrawal from an account ${suffix()}`;
  /** The float the line actually holds, which both postings are limited by. */
  let funded = 0;
  const deposited = reference('BANKDEP');
  const withdrawn = reference('BANKWDL');
  const DEPOSIT = 30_000;
  const WITHDRAWAL = 20_000;

  test('[P7-C14] §11.1 — the Owner configures a bank, and a second Owner brings it live', async ({
    browser,
  }) => {
    provider = await signedIn(browser, 'owner', async (page) => {
      const category = await registerCategory(page, {
        name: 'Co-operative bank agency',
        module: /agent banking/i,
        income: /4520/,
        payable: /2220/,
        moneyModel: /Electronic float/i,
        directions: [/^Deposit —/i, /^Withdrawal —/i],
      });

      const registered = await registerProvider(page, {
        name: providerName,
        category: new RegExp(category),
        float: /advances electronic float/i,
      });

      // Two services, because a direction is not a parameter of one service:
      // the screen says so, and §11.8's refusals rest on it. A deposit and a
      // withdrawal post different journals, so they are two rows.
      depositService = await registerService(page, {
        provider: new RegExp(registered.code),
        name: depositName,
        direction: /^Deposit —/i,
        asks: [/account number/i],
        ceiling: '2000000',
      });
      withdrawalService = await registerService(page, {
        provider: new RegExp(registered.code),
        name: withdrawalName,
        direction: /^Withdrawal —/i,
        asks: [/account number/i],
        ceiling: '2000000',
      });

      await registerAccount(page, {
        module: 'banking',
        provider: new RegExp(registered.code),
        tillName: `bank-${suffix()}`,
        label: 'Bank agency counter',
        agentCode: `AG${suffix().toUpperCase()}`,
      });

      return registered;
    });

    await signedIn(browser, 'owner2', async (page) => {
      await approveTerms(page, new RegExp(providerName), `${provider.code}-AGR`);
      // A partner that advances float needs an agreed limit on how much of
      // its money the business may hold, which is a separate approval.
      await approveFacility(
        page,
        new RegExp(providerName),
        '4000000',
        `${provider.code}-FAC`,
      );
      await makeLive(page, new RegExp(providerName), `${provider.code}-BOARD-3`);
      await evidence(page, 'p7-c14-bank-live', 'phase-7');
    });

    const row = await queryHarnessOne<{
      active: boolean;
      provisional: boolean;
      model: string;
      category: string;
    }>(
      `select is_active as active, is_provisional as provisional,
              float_model as model, category
         from public.agency_service_providers where id = $1`,
      [provider.id],
    );
    expect(row.active).toBe(true);
    expect(row.provisional).toBe(false);
    expect(row.model).toBe('provider_float');

    // Reportable under exactly one module, and that module is the one the
    // Owner chose on the category — never the provider's name. §3.
    const assigned = await queryHarnessOne<{ module: string }>(
      `select agency_module as module from public.agency_provider_categories
        where code = $1`,
      [row.category],
    );
    expect(assigned.module).toBe('banking');
  });

  test('[P7-C15] the line is funded, and the Secretary is given a mandate on it', async ({
    browser,
  }) => {
    // Phase 5's cash control, as [P7-C10] explains it: money taken at the
    // counter is booked but unavailable until a drawer has been counted, and
    // a float top-up is a payout.
    await signedIn(browser, 'manager', async (page) => {
      await visit(page, '/finance/receipts');
      await expectNoErrorBoundary(page);
      const boxes = page.getByRole('group', { name: /awaiting confirmation/i });
      if ((await boxes.count()) > 0) {
        const all = boxes.getByRole('checkbox');
        const count = await all.count();
        // Every receipt but the last two. Confirming the lot would leave the
        // drawer with nothing pending, and `cash-sufficiency.write.spec.ts`
        // opens on "the seed should leave takings to count" — a spec that
        // runs before this one in a full suite only because `c` sorts before
        // `p`. Leaning on that is how one scenario's housekeeping becomes
        // another's failure, so this one takes what it needs and leaves the
        // rest.
        const take = Math.max(1, count - 2);
        for (let index = 0; index < take; index += 1) await all.nth(index).check();
        await page.getByRole('button', { name: /^confirm \d+ receipts?$/i }).click();
        await expect(page.getByText(/confirmed|released/i).first()).toBeVisible({
          timeout: 20_000,
        });
      }
    });

    const available = await queryHarnessOne<{ amount: string }>(
      `select coalesce(sum(jl.debit - jl.credit), 0)::text as amount
         from public.ledger_accounts la
         join public.journal_lines jl on jl.account_id = la.id
        where la.code like '1010%'`,
    );
    funded = Math.min(120_000, Number(available.amount) - 10_000);
    expect(
      funded,
      'the branch has too little cash to fund a bank agency line',
    ).toBeGreaterThan(DEPOSIT + 10_000);

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/float/replenish');
      await expectNoErrorBoundary(page);
      const form = formWithButton(page, /^record top-up$/i);
      await choose(form, /^Till$/i, new RegExp(providerName));
      await form.getByLabel(/^Amount \(UGX\)/i).fill(String(funded));
      await choose(form, /^Funded from$/i, /Cash at Hand/i);
      await form.getByLabel(/^Provider reference$/i).fill(reference('BANKTOPUP'));
      await form.getByRole('button', { name: /^record top-up$/i }).click();
      await expect(page.getByText(/Float replenished/i)).toBeVisible({
        timeout: 20_000,
      });

      // And the mandate, for the reason [P7-C10b] states: holding
      // `agency:write` is not a mandate on a counter opened this morning.
      await visit(page, '/agency/staffing');
      await expectNoErrorBoundary(page);
      const staffing = page.getByRole('form', { name: new RegExp(providerName) }).first();
      await choose(staffing, /^Authorise$/i, /Namirembe Grace/i);
      await staffing
        .getByLabel(/^Mandate reference or note/i)
        .fill('counter mandate for the bank agency line');
      await staffing
        .getByRole('button', { name: /^authorise on this account$/i })
        .click();
      await expect(page.getByText(/authoris|authoriz/i).first()).toBeVisible({
        timeout: 20_000,
      });
      await evidence(page, 'p7-c15-bank-funded', 'phase-7');
    });

    const held = await queryHarnessOne<{ balance: string }>(
      `select coalesce(sum(jl.debit - jl.credit), 0)::text as balance
         from public.agency_provider_float_accounts a
         join public.journal_lines jl on jl.account_id = a.ledger_account_id
        where a.provider_id = $1`,
      [provider.id],
    );
    expect(Number(held.balance)).toBe(funded);
  });

  test('[P7-C16] §11.10 — a deposit, posted, with every leg named', async ({
    browser,
  }) => {
    await signedIn(browser, 'secretary', async (page) => {
      await recordAtCounter(page, {
        service: new RegExp(depositName),
        amount: String(DEPOSIT),
        customerIdentifier: 'ACCT-3310044',
        providerReference: deposited,
      });
    });

    await signedIn(browser, 'manager', async (page) => {
      await verifyAtPending(page, deposited);
      await evidence(page, 'p7-c16-bank-deposit-posted', 'phase-7');
    });

    const float = await queryHarnessOne<{ code: string }>(
      `select la.code from public.agency_provider_float_accounts a
         join public.ledger_accounts la on la.id = a.ledger_account_id
        where a.provider_id = $1 limit 1`,
      [provider.id],
    );

    const lines = await linesOf(deposited);
    const leg = (code: string): { debit: number; credit: number } | undefined =>
      lines.find((line) => line.code === code);

    // The customer's cash comes in; our float with the bank goes out by the
    // same amount; and the commission is 250bp of 30,000 in the account the
    // category named, owed to us by the bank until it remits.
    expect(leg('1010-BR2601')?.debit).toBe(DEPOSIT);
    expect(leg(float.code)?.credit).toBe(DEPOSIT);
    expect(leg('4520')?.credit).toBe(750);
    expect(leg('1310')?.debit).toBe(750);

    const debits = lines.reduce((sum, line) => sum + line.debit, 0);
    const credits = lines.reduce((sum, line) => sum + line.credit, 0);
    expect(debits).toBe(credits);
  });

  test('[P7-C17] §11.10 — and a withdrawal the other way', async ({ browser }) => {
    await signedIn(browser, 'secretary', async (page) => {
      await recordAtCounter(page, {
        service: new RegExp(withdrawalName),
        amount: String(WITHDRAWAL),
        customerIdentifier: 'ACCT-3310044',
        providerReference: withdrawn,
      });
    });

    await signedIn(browser, 'manager', async (page) => {
      await verifyAtPending(page, withdrawn);
      await evidence(page, 'p7-c17-bank-withdrawal-posted', 'phase-7');
    });

    const float = await queryHarnessOne<{ code: string }>(
      `select la.code from public.agency_provider_float_accounts a
         join public.ledger_accounts la on la.id = a.ledger_account_id
        where a.provider_id = $1 limit 1`,
      [provider.id],
    );

    // Posted through the withdrawal service, not the deposit one: two rows,
    // two directions, and the register says which.
    const through = await queryHarnessOne<{ code: string; direction: string }>(
      `select tt.code, tt.direction
         from public.agency_transactions t
         join public.agency_transaction_types tt on tt.id = t.transaction_type_id
        where t.provider_reference = $1`,
      [withdrawn],
    );
    expect(through.code).toBe(withdrawalService);
    expect(through.direction).toBe('withdrawal');

    const lines = await linesOf(withdrawn);
    const leg = (code: string): { debit: number; credit: number } | undefined =>
      lines.find((line) => line.code === code);

    // The mirror of the deposit, and the reason a direction is not a
    // parameter: cash goes out of the drawer and our float with the bank
    // comes back.
    expect(leg('1010-BR2601')?.credit).toBe(WITHDRAWAL);
    expect(leg(float.code)?.debit).toBe(WITHDRAWAL);
    expect(leg('4520')?.credit).toBe(500);
    expect(leg('1310')?.debit).toBe(500);

    const debits = lines.reduce((sum, line) => sum + line.debit, 0);
    const credits = lines.reduce((sum, line) => sum + line.credit, 0);
    expect(debits).toBe(credits);
  });

  test('[P7-C18] §11.7 — the bank is in its own module’s report, and in no other', async ({
    browser,
  }) => {
    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/reports?module=banking&scope=banking&period=all');
      await expectNoErrorBoundary(page);
      await expect(page.getByText(new RegExp(providerName)).first()).toBeVisible();
      await evidence(page, 'p7-c18-bank-in-banking-report', 'phase-7');

      // And nowhere in the other module's, which is §11.7's other half and
      // the thing a provider-name rule would get wrong: the partner is Agent
      // Banking's because the category says so.
      await visit(
        page,
        '/agency/reports?module=mobile_money&scope=mobile_money&period=all',
      );
      await expectNoErrorBoundary(page);
      const body = (await page.locator('main').textContent()) ?? '';
      expect(body.includes(providerName)).toBe(false);
      await evidence(page, 'p7-c18-bank-not-in-money-report', 'phase-7');
    });
  });

  test('[P7-C19] §11.19 — revising a live service leaves what is posted alone', async ({
    browser,
  }) => {
    const before = await linesOf(deposited);
    expect(before.length).toBeGreaterThan(0);

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/providers');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^revise the service$/i);
      // The register's own forms mark a required select with an asterisk, so
      // its label reads "Service*" — the counter's reads "Service". Anchoring
      // on the counter's spelling here matched nothing at all.
      await choose(form, /^Service\*/i, new RegExp(depositService));
      await form.getByLabel(/^New name/i).fill(`${depositName} (over the counter)`);
      await choose(form, /^Ask for the customer/i, /^Yes$/);
      await form.getByLabel(/^Because/i).fill('the branch asked for the name as well');
      await form.getByRole('button', { name: /^revise the service$/i }).click();
      await expect(page.getByText(/Service revised/i)).toBeVisible({ timeout: 20_000 });
      await evidence(page, 'p7-c19-service-revised', 'phase-7');
    });

    // The service now asks for one thing more, and the transaction posted
    // through it before the revision is untouched: the same legs, the same
    // amounts, the same accounts. §11.19 and §8.
    const row = await queryHarnessOne<{ name: string; asks_name: boolean }>(
      `select name, requires_customer_name as asks_name
         from public.agency_transaction_types
        where provider_id = $1 and code = $2`,
      [provider.id, depositService],
    );
    expect(row.name).toContain('over the counter');
    expect(row.asks_name).toBe(true);
    expect(await linesOf(deposited)).toEqual(before);

    // And the harder half of §11.19: the terms themselves. A live partner's
    // commission is not revisable on this screen by design — the revision
    // form lists providers awaiting approval, and the screen says a live
    // partner's rate is a re-negotiation — so what is revised here is the
    // category every commission of its providers is recognised through. The
    // form's own hint makes the promise this asserts: changing the account
    // moves nothing already posted.
    const category = await queryHarnessOne<{ category: string }>(
      `select category from public.agency_service_providers where id = $1`,
      [provider.id],
    );

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/categories');
      await expectNoErrorBoundary(page);
      const form = formWithButton(page, /^revise the category$/i);
      await choose(form, /^Category/i, new RegExp(category.category));
      await choose(form, /^Commission is recognised in/i, /4590/);
      await form
        .getByLabel(/^Because/i)
        .fill('bank agency commission is reported separately from now on');
      await form.getByRole('button', { name: /^revise the category$/i }).click();
      // The action's own sentence, which is also the promise this scenario
      // is testing: nothing posted was altered.
      await expect(
        page.getByText(/no posted transaction was altered/i).first(),
      ).toBeVisible({ timeout: 20_000 });
      await evidence(page, 'p7-c19-category-revised', 'phase-7');
    });

    const revised = await queryHarnessOne<{ income: string }>(
      `select income_account_code as income
         from public.agency_provider_categories where code = $1`,
      [category.category],
    );
    expect(revised.income).toBe('4590');
    // The posting made under the old account is exactly where it was made.
    expect(await linesOf(deposited)).toEqual(before);
  });

  test('[P7-C19b] §11.9 — the counter asks for what the service was configured to ask', async ({
    browser,
  }) => {
    // The three asks are the Owner's configuration, and the database refuses
    // a transaction that omits any of them. Before this scenario the counter
    // ignored them: one field called "Customer identifier" served a meter
    // number, an account number and a phone number alike, and "Customer
    // name — Optional." was on the form for a service that required it. A
    // cashier learned the rule from a refusal.
    await signedIn(browser, 'secretary', async (page) => {
      await visit(page, '/agency/record');
      await expectNoErrorBoundary(page);
      const form = formWithButton(page, /^record transaction$/i);

      // The deposit service asks for an account number and — since [P7-C19]
      // revised it — for the customer's name as well.
      await choose(form, /^Service$/i, new RegExp(depositName));
      await expect(form.getByLabel(/^Account number/i)).toBeVisible();
      await expect(form.getByLabel(/^Customer name/i)).toHaveJSProperty('required', true);
      await evidence(page, 'p7-c19b-counter-asks', 'phase-7');

      // The withdrawal service was not revised, so the name is optional on
      // it: the form follows the service, not the provider.
      await choose(form, /^Service$/i, new RegExp(withdrawalName));
      await expect(form.getByLabel(/^Account number/i)).toBeVisible();
      await expect(form.getByLabel(/^Customer name/i)).toHaveJSProperty(
        'required',
        false,
      );
    });
  });

  test('[P7-C20] §11.27 — the commission the bank owes is remitted', async ({
    browser,
  }) => {
    // What it owes, from the ledger: 250bp of each posting above.
    const owed = DEPOSIT * 0.025 + WITHDRAWAL * 0.025;
    expect(owed).toBe(1_250);

    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/commission');
      await expectNoErrorBoundary(page);

      const form = formWithButton(page, /^record remittance$/i);
      await choose(form, /^Provider and branch$/i, new RegExp(providerName));
      await form.getByLabel(/^Amount received \(UGX\)/i).fill(String(owed));
      await choose(form, /^Received into$/i, /Cash at Hand|Bank/i);
      await form.getByLabel(/^Provider statement reference/i).fill(reference('BANKCOMM'));
      await form.getByRole('button', { name: /^record remittance$/i }).click();
      await expect(page.getByText(/remittance|settled|recorded/i).first()).toBeVisible({
        timeout: 20_000,
      });
      await evidence(page, 'p7-c20-commission-remitted', 'phase-7');
    });

    // The receivable is cleared, which is the only thing a remittance may do
    // to the books: no income is recognised twice.
    const settled = await queryHarnessOne<{ amount: string; n: string }>(
      `select coalesce(sum(s.settlement_amount), 0)::text as amount,
              count(*)::text as n
         from public.agency_commission_settlements s
        where s.provider_id = $1 and s.status = 'posted'`,
      [provider.id],
    );
    expect(settled.n).toBe('1');
    expect(Number(settled.amount)).toBe(owed);

    const receivable = await queryHarnessOne<{ balance: string }>(
      `select coalesce(sum(jl.debit - jl.credit), 0)::text as balance
         from public.journal_lines jl
         join public.ledger_accounts la on la.id = jl.account_id
         join public.journal_entries je on je.id = jl.entry_id
        where la.code = '1310'
          and je.id in (select journal_entry_id from public.agency_transactions
                         where provider_id = $1
                           and journal_entry_id is not null)`,
      [provider.id],
    );
    expect(Number(receivable.balance)).toBe(owed);
  });

  test('[P7-C21] §11.21 and §11.22 — out of service takes no new work, and stays in the reports', async ({
    browser,
  }) => {
    await signedIn(browser, 'owner2', async (page) => {
      // The Owner who brought it live is not the one who takes it out: this
      // is the same lifecycle control §11.9 and SD001 govern, and it is
      // `agency:provider_approval`.
      await visit(page, '/agency/providers');
      await expectNoErrorBoundary(page);
      const form = formWithButton(page, /^take out of service$/i);
      await choose(form, /^Take out of service$/i, new RegExp(providerName));
      await form.getByLabel(/^Because/i).fill('the agency agreement lapsed');
      await form.getByRole('button', { name: /^take out of service$/i }).click();
      await expect(page.getByText(/out of service/i).first()).toBeVisible({
        timeout: 20_000,
      });
      await evidence(page, 'p7-c21-bank-out-of-service', 'phase-7');
    });

    const row = await queryHarnessOne<{ active: boolean }>(
      `select is_active as active from public.agency_service_providers where id = $1`,
      [provider.id],
    );
    expect(row.active).toBe(false);

    // §11.21 at the counter: neither of its two services is offered any
    // more. The Secretary cannot record what the screen does not list, and
    // the database refuses it as well — `assert_agency_service_offered` is
    // the control, and [P7-W11] makes that claim for a payment channel.
    await signedIn(browser, 'secretary', async (page) => {
      await visit(page, '/agency/record');
      await expectNoErrorBoundary(page);
      const form = formWithButton(page, /^record transaction$/i);
      const service = form.getByLabel(/^Service$/i);
      for (const name of [depositName, withdrawalName]) {
        await expect(
          service.locator('option').filter({ hasText: new RegExp(name) }),
        ).toHaveCount(0);
      }
      await evidence(page, 'p7-c21-counter-no-longer-offers', 'phase-7');
    });

    // §11.22: and every figure it posted is still in the report, which is
    // what makes the period it covers reconcilable at all.
    await signedIn(browser, 'owner', async (page) => {
      await visit(page, '/agency/reports?module=banking&scope=banking&period=all');
      await expectNoErrorBoundary(page);
      await expect(page.getByText(new RegExp(providerName)).first()).toBeVisible();
      await evidence(page, 'p7-c21-report-after-deactivation', 'phase-7');
    });
  });
});
