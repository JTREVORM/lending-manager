import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  signIn,
  stateFile,
  test,
  submitExternalGuarantorCapture,
} from './fixtures';

/**
 * The undertaking, taken on a session that has ended.
 *
 * ## The failure this file exists for
 *
 * Production, 10 December 2026, 11:26 EAT. A guarantor read the undertaking —
 * several minutes, which is the point of showing a guarantor the words — and
 * by the time the officer pressed "Record the undertaking" the access token
 * had expired and the refresh was refused. The proxy answered the action's
 * POST with a redirect to the sign-in page; React's client was waiting for an
 * action's reply on that request, could not read an HTML document, and threw.
 * The root error boundary took the whole screen, the five answers on the form
 * went with it, and nothing was written.
 *
 * So this spec fills the form in, takes the session away, and presses the
 * button. What it asserts is what the officer needed that morning: a sentence
 * instead of a crash, every answer still on the screen, and — once signed in
 * again in another tab — the same button finishing the job without a word
 * being retyped.
 */

test.use({ storageState: stateFile('owner') });

const stamp = String(Date.now()).slice(-6);

// A name may only carry letters, so the stamp that keeps this run's guarantor
// distinct from the last one's is spelled rather than printed.
const DIGITS_AS_LETTERS = ['zo', 'ka', 'bi', 'sa', 'nu', 'ta', 'mi', 'wo', 'ne', 'ra'];
const spelled = stamp
  .split('')
  .map((digit) => DIGITS_AS_LETTERS[Number(digit)] ?? 'x')
  .join('');

const GUARANTOR = `Nakabugo Witness ${spelled}`;
const WITNESS = 'Nabirye Sarah';
const WITNESS_PHONE = '+256772109911';
const PLACE = 'Nsumbi Kazinga';

test.describe('an undertaking submitted on a session that has ended', () => {
  test('is answered on the form, and finishes after signing in again', async ({
    page,
  }) => {
    // --- a guarantor on the seeded draft --------------------------------
    await page.goto(`/loans/${fixtures.loans.draft}/application`);
    await expectNoErrorBoundary(page);

    await page.getByRole('button', { name: /capture a new guarantor/i }).click();

    await page.getByLabel('Full name').fill(GUARANTOR);
    await page.getByLabel('Sex').selectOption('female');
    await page.getByLabel('Date of birth').fill('1979-03-04');
    await page.getByLabel(/^Phone/).fill(`+25677211${stamp.slice(-4)}`);
    await page.getByLabel('Location').fill('Nsumbi');
    await page.getByLabel('District').fill('Wakiso');
    await page.getByLabel('Occupation').fill('Trader');
    await page.getByLabel('Employer or business').fill('Trade');
    await page
      .getByLabel('National Identification Number')
      .fill(`CF${stamp}00WXYZ`.slice(0, 14));
    await page.getByLabel(/Relationship to the borrower/).fill('Business associate');

    await submitExternalGuarantorCapture(page);
    await expect(page.getByText(/added to this application/i).first()).toBeVisible({
      timeout: 20_000,
    });

    // --- the undertaking, filled in -------------------------------------
    await page.getByRole('button', { name: /take the undertaking/i }).click();
    await expect(page.getByText(/I agree to act as guarantor/i)).toBeVisible();

    await page.getByRole('checkbox').first().check();
    await page.getByLabel('Signed as').fill(GUARANTOR);
    await page.getByLabel('Witness name').fill(WITNESS);
    await page.getByLabel('Witness phone').fill(WITNESS_PHONE);
    await page.getByLabel('Place').fill(PLACE);

    // --- the session goes ------------------------------------------------
    // Clearing the cookies is what the browser was left holding that morning:
    // the refresh was refused, so the next request carried no usable session.
    // The page itself is untouched, exactly as it was for the officer — the
    // form is still on screen with every answer in it.
    await page.context().clearCookies();

    await page.getByRole('button', { name: /record the undertaking/i }).click();

    // 1. Not a crash.
    await expect(page.getByText(/your session has ended/i)).toBeVisible({
      timeout: 20_000,
    });
    await expectNoErrorBoundary(page);

    // 2. Nothing retyped. All five answers are where the officer left them.
    await expect(page.getByLabel('Signed as')).toHaveValue(GUARANTOR);
    await expect(page.getByLabel('Witness name')).toHaveValue(WITNESS);
    await expect(page.getByLabel('Witness phone')).toHaveValue(WITNESS_PHONE);
    await expect(page.getByLabel('Place')).toHaveValue(PLACE);
    await expect(page.getByRole('checkbox').first()).toBeChecked();

    // 3. Signing in again, in another tab, as the message says to.
    const other = await page.context().newPage();
    await signIn(other, 'owner');
    await other.close();

    // --- the same button, the same answers -------------------------------
    await page.getByRole('button', { name: /record the undertaking/i }).click();

    await expect(page.getByText('Undertaking signed').first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText('Undertaking version 1.0').first()).toBeVisible();
    await expectNoErrorBoundary(page);
  });
});
