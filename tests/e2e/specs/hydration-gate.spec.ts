import { expect, stateFile, test, visit } from './fixtures';

/**
 * The regression guard for the navigation race that broke two tests in the
 * full local regression of 5 December 2026.
 *
 * ## What is being guarded
 *
 * `awaitHydration` in `fixtures.ts` carries the full account; in short, every
 * form here is a controlled React form, so an interaction dispatched before
 * React has hydrated reaches no handler, moves no state, and is then undone by
 * React's first render. The test that did it carries on and fails somewhere
 * else entirely — `phase5-capital.write.spec.ts:336` failed on an
 * interest-rate hint ten lines after losing `fundingKind`, and
 * `cash-sufficiency.write.spec.ts:622` timed out waiting for a deposit the
 * server had rightly refused to write because its source account never
 * arrived.
 *
 * Neither failure could be reproduced by running the test, because on an
 * unloaded machine hydration wins the race. So this test does not wait for a
 * loaded machine: it throttles the renderer's CPU through the DevTools
 * protocol, which loses the race on purpose, and then asserts that `visit`
 * wins it anyway.
 *
 * ## Why it asserts the fix and not the defect
 *
 * The obvious shape — navigate without the gate and assert the selection is
 * lost — would be a test that fails the day the race stops existing, which is
 * the day to celebrate rather than the day to be paged. So the control is kept
 * as a measurement and reported, not asserted: `hydratedOnArrival` is logged
 * into the test's output so that a reader can see the race was still live when
 * the run happened. What is *asserted* is only that the first interaction after
 * `visit` survives. Delete the gate and this goes red; make the gate
 * unnecessary and it stays green and says so in its annotation.
 *
 * It writes nothing. Nothing is submitted, so the ledger this suite shares is
 * untouched and the test may run in any order.
 */
test.describe('the navigation gate React hydration needs', () => {
  test.use({ storageState: stateFile('manager') });

  // One viewport is enough: the race is in the JavaScript, not the layout, and
  // the phone project would only pay for it twice.
  test.skip(({ isMobile }) => !!isMobile, 'asserted once, on the counter laptop');

  test('the first interaction after a navigation is not thrown away', async ({
    page,
  }, testInfo) => {
    // Eight times slower than this machine. Enough to lose the race in three
    // runs out of three while it was being diagnosed, and it costs about two
    // seconds: the page is being slowed down, not the suite.
    const devtools = await page.context().newCDPSession(page);
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: 8 });

    try {
      await visit(page, '/finance/capital');

      // The control, recorded rather than asserted. `visit` has already
      // waited, so this reads whether the wait was needed — and if a future
      // React or Next build hydrates before `goto` resolves, this is where a
      // reader finds out that the gate has become a formality.
      const hydratedOnArrival = await page.evaluate(() =>
        Object.keys(document.body).some((key) => key.startsWith('__reactFiber$')),
      );
      testInfo.annotations.push({
        type: 'hydratedOnArrival',
        description: String(hydratedOnArrival),
      });

      const kind = page.locator('select[name="fundingKind"]');
      await kind.selectOption('borrowing');

      // A controlled select that lost its event looks exactly like one that
      // kept it until React renders again. So the next act is a second,
      // unrelated edit, which is what forces that render — and it is also
      // precisely what the Phase 5 test did before failing.
      await page.fill('input[name="amount"]', '8000000');

      // The interest rate and its hint are rendered for a borrowing and for
      // nothing else, so their presence is the state's verdict rather than the
      // DOM's.
      await expect(
        page.getByText(/For example 12, or 12\.5/i).first(),
        'the kind was selected before React was listening, and React undid it',
      ).toBeVisible();
      await expect(page.locator('input[name="interestRateBps"]')).toBeVisible();
      await expect(kind).toHaveValue('borrowing');
    } finally {
      await devtools.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      // Detaching is tidiness, not correctness: Playwright closes the page
      // either way, and a session that has already gone rejects.
      await devtools.detach().catch(() => undefined);
    }
  });

  test('a plain page.goto is gated too, because the fixture gates it', async ({
    page,
  }) => {
    // The same proof for the other half of the fix. `visit` only reaches pages
    // the spec navigates deliberately; the `page` fixture in `fixtures.ts`
    // wraps `goto` so that every spec in the suite is covered without one
    // line of change — which is what `capital.write.spec.ts:188` needed, and
    // did not have when it timed out after sixty seconds on a field React had
    // never been told to render.
    const devtools = await page.context().newCDPSession(page);
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: 8 });

    try {
      await page.goto('/finance/capital');

      await page.selectOption('select[name="fundingKind"]', 'borrowing');
      await page.fill('input[name="amount"]', '8000000');

      await expect(
        page.locator('input[name="interestRateBps"]'),
        'the fixture no longer waits for hydration before the test may type',
      ).toBeVisible();
      await expect(page.locator('select[name="fundingKind"]')).toHaveValue('borrowing');
    } finally {
      await devtools.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      await devtools.detach().catch(() => undefined);
    }
  });
});
