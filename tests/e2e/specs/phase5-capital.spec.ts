import {
  expect,
  expectNoErrorBoundary,
  stateFile,
  test,
  watchForBrowserErrors,
} from './fixtures';
import { evidence } from './evidence';

/**
 * Phase 5 — the capital screen at every width, without writing anything.
 *
 * ## Why this is a separate file from `phase5-capital.write.spec.ts`
 *
 * The write spec records real money. The Playwright `mobile` project
 * deliberately ignores `*.write.spec.ts` — running every write twice would
 * double the money in the seeded database and make every balance assertion
 * ambiguous — and the `tablet` project runs a named handful of specs rather
 * than the whole suite a third time.
 *
 * So the client's requirement that the capital workflow be tested on
 * desktop, tablet and mobile is met by two files: the twenty numbered
 * acceptance scenarios run on desktop, where they can own the ledger, and
 * this file runs on all three, asserting that the same screen and the same
 * form are actually usable at 390px and 768px.
 *
 * ## What "usable" is asserted to mean
 *
 * Not that it rendered. A page that renders an error boundary still has a
 * heading, and a form that overflows the viewport by 200px still has every
 * input in the DOM. So each check is one a person would notice: nothing
 * spills sideways, the console is silent, every control a Manager must reach
 * is on screen and hit-testable, the tap targets are large enough to hit
 * with a thumb, and the labels say what the field wants in words a
 * nontechnical member of staff reads.
 */

/**
 * The tap-target floor, as this application actually sets it.
 *
 * `components/ui/button.tsx` carries `min-h-touch md:min-h-9`, and
 * `globals.css` defines `--spacing-touch: 2.75rem`. So below the `md`
 * breakpoint every button is a 44px thumb target, and at `md` and above it
 * relaxes to 36px, because a mouse does not need 44px and a counter laptop
 * should not look like a phone.
 *
 * The first version of this test asserted 44px at every width and failed on
 * desktop at 36px. The application was right and the test was wrong — which
 * is worth recording, because the fix a failing assertion invites here is to
 * restyle every button in the product, and that is not Phase 5's to do.
 */
const MD_BREAKPOINT = 768;
const TOUCH_FLOOR = 44;
const POINTER_FLOOR = 32;

test.describe('Phase 5 — the capital screen at every width', () => {
  test.describe('what a Manager sees', () => {
    test.use({ storageState: stateFile('manager') });

    test('the register and the recording form fit the viewport and work', async ({
      page,
    }, testInfo) => {
      const browser = watchForBrowserErrors(page);

      const response = await page.goto('/finance/capital');
      expect(response?.status()).toBe(200);
      await expectNoErrorBoundary(page);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(/Capital/i);

      // Nothing spills sideways. This is the check that catches a table or a
      // long reference pushing the document wider than the phone.
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);

      // The position panel is readable, and says plainly that a pending entry
      // has moved nothing — which is the one sentence that stops an Owner
      // reconciling against a figure that is not in the books.
      await expect(page.getByText(/What the business is funded with/i)).toBeVisible();
      await expect(
        page.getByText(/A funding awaiting verification has moved nothing/i),
      ).toBeVisible();

      // Every control the Manager must reach to record capital.
      for (const name of [
        'fundingKind',
        'amount',
        'funderName',
        'evidenceKind',
        'destinationAccountId',
        'capitalAccountId',
        'fundedOn',
      ]) {
        const control = page.locator(`[name="${name}"]`);
        await expect(control, `${name} must be on screen at this width`).toBeVisible();
        const box = await control.boundingBox();
        expect(box, `${name} must have a box`).not.toBeNull();
        // Inside the viewport horizontally: a control half off the right edge
        // is present, visible to Playwright, and unusable to a person.
        const viewport = page.viewportSize();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
      }

      // The submit control is a thumb target on a phone, and at least a
      // comfortable mouse target on the counter laptop.
      const submit = page.getByRole('button', { name: /^Record capital$/ });
      await expect(submit).toBeVisible();
      const submitBox = await submit.boundingBox();
      const width = page.viewportSize()?.width ?? 0;
      const floor = width < MD_BREAKPOINT ? TOUCH_FLOOR : POINTER_FLOOR;
      expect(
        submitBox?.height ?? 0,
        `at ${String(width)}px the submit control must be at least ${String(floor)}px tall`,
      ).toBeGreaterThanOrEqual(floor);

      // Plain language, not developer terminology. The client's §5 asks for
      // this explicitly, and basis points were the defect it was asking about.
      const body = (await page.locator('main').innerText()).toLowerCase();
      for (const jargon of [
        'basis point',
        'bps',
        'uuid',
        'null',
        'constraint',
        'rpc',
        'enum',
        'sqlstate',
      ]) {
        expect(
          body,
          `the screen must not say "${jargon}" to ordinary staff`,
        ).not.toContain(jargon);
      }

      // The evidence picker offers the voucher route in words, so cash
      // received in person has somewhere to go without inventing a bank
      // reference. Decision A.
      const evidenceOptions = await page
        .locator('select[name="evidenceKind"] option')
        .allInnerTexts();
      expect(evidenceOptions.join(' | ')).toMatch(/Cash received in person/i);

      expect(browser.errors).toEqual([]);
      await evidence(page, `capital-manager-${testInfo.project.name}`, 'phase-5');
    });

    test('choosing the voucher route changes what the form asks for', async ({
      page,
    }) => {
      // A read-only assertion about a dependent field: selecting the voucher
      // narrows the destination picker to cash and makes the reference
      // optional. Nothing is submitted, so this is safe on every project.
      await page.goto('/finance/capital');
      await expectNoErrorBoundary(page);

      await page.selectOption('select[name="evidenceKind"]', 'internal_voucher');

      // The reference stops being demanded and says what happens if it is
      // left blank.
      await expect(page.getByText(/POLYTOS will issue one/i)).toBeVisible();
      // And the description becomes the record, so it is now required.
      await expect(page.getByText(/How the cash was received/i)).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    });
  });

  test.describe('what the Owner sees', () => {
    test.use({ storageState: stateFile('owner') });

    test('the register is readable and the next officer is named', async ({
      page,
    }, testInfo) => {
      const browser = watchForBrowserErrors(page);

      await page.goto('/finance/capital');
      await expectNoErrorBoundary(page);

      // The screen says who does what next, rather than leaving an Owner to
      // guess why a figure has not appeared. §5 of the brief. Since the
      // sole-officer rule it also says what happens when there is nobody else
      // to confirm an entry, which is the case this business is in.
      await expect(
        page.getByText(
          /An entry recorded by a Manager is confirmed by an Owner or Administrator/i,
        ),
      ).toBeVisible();
      await expect(
        page.getByText(
          /where you are the only officer who can confirm, you confirm your own/i,
        ),
      ).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);

      expect(browser.errors).toEqual([]);
      await evidence(page, `capital-owner-${testInfo.project.name}`, 'phase-5');
    });
  });

  test.describe('what the Secretary sees', () => {
    test.use({ storageState: stateFile('secretary') });

    test('the capital screen is out of reach, and says so rather than breaking', async ({
      page,
    }) => {
      // §8 forbids granting the Secretary capital approval. This asserts the
      // refusal is a refusal and not a crash, at whatever width.
      const response = await page.goto('/finance/capital');
      expect(response?.status()).toBeLessThan(500);

      // Either a refusal page or a redirect away from the screen. Both are
      // correct; a 500 and an error boundary are not.
      await expectNoErrorBoundary(page);
      const url = new URL(page.url());
      const refused =
        url.pathname !== '/finance/capital' ||
        (await page
          .getByText(/not allowed|no permission|cannot access|forbidden/i)
          .count()) > 0;
      expect(refused, 'the Secretary must not reach the capital screen').toBe(true);

      // And no recording control is anywhere on the page.
      await expect(page.locator('[name="fundingKind"]')).toHaveCount(0);
    });
  });
});
