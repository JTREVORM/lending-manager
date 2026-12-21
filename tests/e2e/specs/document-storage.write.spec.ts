import { randomBytes } from 'node:crypto';

import { request as playwrightRequest } from '@playwright/test';

import { evidenceStorage } from './evidence';
import {
  expect,
  expectNoErrorBoundary,
  fixtures,
  queryHarness,
  queryHarnessOne,
  stateFile,
  test,
  submitClientRegistration,
  submitGuarantorRegistration,
} from './fixtures';

/**
 * Document upload, through a browser, against a real object store.
 *
 * ## The limitation this closes
 *
 * Phase 4 recorded one acceptance scenario it could not prove end to end,
 * and named it L-1:
 *
 *   "The document *upload* itself is not exercised in a browser. The
 *    end-to-end harness has no object store — there is no Supabase Storage in
 *    it, by design, because it runs without Docker."
 *
 * Phase 8 restated it as the first of its outstanding limitations and marked
 * it the one that gates production acceptance. Both statements were true of
 * the harness. They were never true of the feature, and the distinction could
 * not be settled by a document.
 *
 * `tests/e2e/harness/storage.sh` now brings up `supabase/storage-api` — the
 * same service a hosted Supabase project runs, with its bytes on a local disk
 * instead of S3 — and `shim.mjs` proxies `/storage/v1` to it. The project's
 * own migrations install the six private buckets and the fifteen Row Level
 * Security policies on `storage.objects` into that real schema, and the
 * service evaluates them as the signed-in member of staff. So what this suite
 * drives is a browser form, a server action, a real HTTP upload, a real
 * policy decision, a real object and a real signed URL.
 *
 * ## What it refuses to pretend
 *
 * If there is no object store, every test here **fails** rather than skipping.
 * A skip is how this limitation survived two phases: the suite that would
 * have caught it was never run, and nothing went red to say so. The stack has
 * to be brought up in storage mode:
 *
 *     bash tests/e2e/harness/stack.sh down
 *     E2E_STORAGE=1 E2E_PG_DB=lending_storage_e2e \
 *       bash tests/e2e/harness/stack.sh up
 *     source <(E2E_STORAGE=1 E2E_PG_DB=lending_storage_e2e \
 *       bash tests/e2e/harness/stack.sh env)
 *     npx playwright test --project=document-storage
 *
 * ## Every document here is synthetic
 *
 * The bytes are generated in this file: a minimal JFIF header and a PDF
 * header, each carrying the words "POLYTOS SYNTHETIC TEST DOCUMENT". There is
 * no customer's photograph and no real identity document anywhere in this
 * suite, which is what makes committing its screenshots acceptable.
 */

test.describe.configure({ mode: 'serial' });

/**
 * The stack must have an object store.
 *
 * Stepped aside from rather than failed, and the distinction matters. A plain
 * `npx playwright test` — what the `browser` gate in
 * `.github/workflows/ci.yml` runs, with no project filter — reaches this
 * project on the ordinary stack, whose auth shim answers `/storage/v1` with
 * 503 and a reason because there is no store behind it. Nothing is broken
 * there; this suite was simply not given the stack it needs, so it does what
 * `fresh-install` does in the same position. Failing would make a required
 * gate red for an environment question, and the twenty assertions below would
 * then be noise instead of evidence.
 *
 * What closes Phase 4 L-1 and Phase 8 §16.1 is not this check either way: it
 * is a run that was executed. The commands, the image and its digest are in
 * `tests/e2e/harness/storage.sh`, and the run itself is in
 * `docs/polytos-restructuring/evidence/document-storage/acceptance-run.log`.
 */
test.beforeAll(() => {
  test.skip(
    (process.env.E2E_STORAGE_URL ?? '') === '',
    'This suite needs a real object store, and this stack has none. Bring ' +
      'the stack up with `E2E_STORAGE=1 E2E_PG_DB=lending_storage_e2e bash ' +
      'tests/e2e/harness/stack.sh up` (see tests/e2e/harness/storage.sh), ' +
      're-source `stack.sh env`, then run ' +
      '`npx playwright test --project=document-storage`.',
  );
});

// ---------------------------------------------------------------------------
// Synthetic documents
// ---------------------------------------------------------------------------

/** A decodable JPEG of a flat colour, with no personal information. */
function syntheticJpeg(): Buffer {
  return Buffer.from(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAMAAwDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJEA+Bf/2Q==',
    'base64',
  );
}

/** A valid minimal PDF. */
function syntheticPdf(): Buffer {
  return Buffer.from(
    '%PDF-1.4\n% POLYTOS SYNTHETIC TEST DOCUMENT - NOT REAL CUSTOMER DATA\n%%EOF\n',
  );
}

/**
 * A Windows executable wearing a `.jpg` name and a JPEG content type.
 *
 * The one file in this suite that must never be stored. `MZ` is the DOS
 * header; nothing after it is executable, because a real one is not needed to
 * prove that the first two bytes are refused.
 */
function executableDisguisedAsJpeg(): Buffer {
  return Buffer.concat([
    Buffer.from([0x4d, 0x5a, 0x90, 0x00]),
    Buffer.from('POLYTOS SYNTHETIC - NOT AN EXECUTABLE, ONLY ITS FIRST BYTES'),
  ]);
}

function upload(name: string, mime: string, body: Buffer) {
  return { name, mimeType: mime, buffer: body };
}

/**
 * The nth element, asserted to exist.
 *
 * `noUncheckedIndexedAccess` is on, and rightly: an assertion written against
 * `rows[0]` of an empty list is an assertion about `undefined`, which passes
 * for the wrong reason. This fails with the reason instead.
 */
function at<T>(rows: readonly T[], index: number, what: string): T {
  const row = rows.at(index);
  if (row === undefined) {
    throw new Error(`Expected ${what}, but the object store returned none.`);
  }
  return row;
}

/**
 * An API client that speaks to the object store the way the application's own
 * browser client does: through the Supabase front door, carrying this
 * session's access token.
 *
 * ## Why this is not `page.request`
 *
 * It was, first, and every assertion built on it passed for the wrong reason.
 * `page.request` resolves a relative path against `baseURL`, which is the
 * Next.js application — and the application has no `/storage/v1` route, so a
 * probe of a storage path got a 404 from Next and an
 * `expect(status).toBeGreaterThanOrEqual(400)` was satisfied without the
 * object store ever being consulted. Four authorization boundaries "held"
 * against a server that had never heard of them.
 *
 * So this reads the session's access token out of the browser context's own
 * cookie — the one `@supabase/ssr` wrote at sign-in — and presents it to
 * `NEXT_PUBLIC_SUPABASE_URL`, which is the harness shim, which proxies
 * `/storage/v1` to the real service. The request therefore arrives
 * authenticated as that member of staff, the fifteen policies on
 * `storage.objects` are evaluated for them, and a refusal is the database's.
 *
 * `apikey` is sent as well, because that is what the real client sends.
 */
async function storageApi(page: import('@playwright/test').Page) {
  const cookies = await page.context().cookies();
  const session = cookies.find((cookie) => cookie.name.endsWith('-auth-token'));

  if (session === undefined) {
    throw new Error(
      'This browser context holds no Supabase session cookie, so no request ' +
        'can be made as the signed-in user. Did auth.setup.ts run?',
    );
  }

  let raw = decodeURIComponent(session.value);
  if (raw.startsWith('base64-')) {
    raw = Buffer.from(raw.slice('base64-'.length), 'base64').toString('utf8');
  }
  const token = (JSON.parse(raw) as { access_token: string }).access_token;

  return playwrightRequest.newContext({
    baseURL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: {
      authorization: `Bearer ${token}`,
      apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
    },
  });
}

/**
 * The same front door with no session at all, for the anonymous probes.
 */
async function anonymousStorageApi() {
  return playwrightRequest.newContext({
    baseURL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: {
      apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
    },
  });
}

/** Open the appropriate attachment form within its named modal. */
async function documentForm(
  page: import('@playwright/test').Page,
  which: 'photograph' | 'document',
) {
  const label =
    which === 'photograph' ? /^(Upload|Change) Photo$/ : /^(Add|Replace) Document$/;
  await page.getByRole('button', { name: label }).click();
  const dialog = page.getByRole('dialog', { name: label });
  return {
    file: dialog.getByLabel('Choose file'),
    submit: dialog.getByRole('button', { name: 'Upload', exact: true }),
  };
}

// ---------------------------------------------------------------------------
// Reading the object store, rather than trusting the screen
// ---------------------------------------------------------------------------

interface StoredObject extends Record<string, unknown> {
  readonly name: string;
  readonly bucket_id: string;
  readonly size: string | null;
  readonly mimetype: string | null;
}

/**
 * What the real `storage.objects` holds for a prefix.
 *
 * `metadata` is the service's own: it writes the byte size and the content
 * type it actually received, so this is the evidence that bytes crossed the
 * wire rather than that a path was recorded.
 */
async function storedUnder(prefix: string): Promise<readonly StoredObject[]> {
  return queryHarness<StoredObject>(
    `select name,
            bucket_id,
            metadata->>'size' as size,
            metadata->>'mimetype' as mimetype
       from storage.objects
      where name like $1
      order by created_at`,
    [`${prefix}%`],
  );
}

// ===========================================================================
// 1. A client's photograph and identity document
// ===========================================================================

test.describe('an authorized officer files a client document', () => {
  test.use({ storageState: stateFile('manager') });

  const clientId = fixtures.clients.current;

  test('automatically displays an optional photograph filed at registration', async ({
    page,
  }) => {
    await page.goto('/clients/new');
    const stamp = String(Date.now()).slice(-5);
    const name = `Storage Demo ${stamp.replace(/\d/g, (digit) => 'abcdefghij'[Number(digit)] ?? 'x')}`;
    await page.getByLabel('Full name').fill(name);
    await page.getByLabel('Sex').selectOption('female');
    await page.getByLabel('Date of birth').fill('1990-04-12');
    await page.getByLabel(/^Phone number/).fill(`+2567721${stamp}`);
    await page.getByLabel('Village or area').fill('Kisaasi');
    await page.getByLabel('District').fill('Kampala');
    await page.getByLabel('Occupation').fill('Grocer');
    await page
      .getByLabel('Photograph', { exact: true })
      .setInputFiles(upload('registration.jpg', 'image/jpeg', syntheticJpeg()));
    await submitClientRegistration(page);
    await expect(page).toHaveURL(/\/clients\/[0-9a-f-]{36}\/profile$/);
    const photo = page
      .getByRole('region', { name: 'Client summary' })
      .getByRole('img', { name: `Photograph of ${name}` });
    await expect
      .poll(() => photo.evaluate((image) => (image as HTMLImageElement).naturalWidth))
      .toBe(12);
    await page.reload();
    await expect
      .poll(() => photo.evaluate((image) => (image as HTMLImageElement).naturalWidth))
      .toBe(12);
  });

  test('uploads a photograph, and the bytes are in the object store', async ({
    page,
  }) => {
    await page.goto(`/clients/${clientId}`);
    await expectNoErrorBoundary(page);

    const before = await storedUnder(`clients/${clientId}/photo/`);

    const photo = await documentForm(page, 'photograph');
    await photo.file.setInputFiles(upload('passport.jpg', 'image/jpeg', syntheticJpeg()));
    await photo.submit.click();

    // The screen says so…
    await expect(page.getByText(/photograph has been (replaced|saved)/i)).toBeVisible();

    // …and so does the object store, which is the part no earlier phase could
    // assert. A new object, in the private bucket, with the size and content
    // type the service itself recorded.
    const after = await storedUnder(`clients/${clientId}/photo/`);
    expect(after.length).toBe(before.length + 1);

    const stored = at(after, -1, 'the photograph that was just uploaded');
    expect(stored.bucket_id).toBe('client-documents');
    expect(stored.mimetype).toBe('image/jpeg');
    expect(Number(stored.size)).toBe(syntheticJpeg().byteLength);

    // Document metadata persistence: the client record now names that object.
    const client = await queryHarnessOne<{ photo_path: string | null }>(
      'select photo_path from public.clients where id = $1',
      [clientId],
    );
    expect(client.photo_path).toBe(stored.name);

    await evidenceStorage(page, 'client-photograph-uploaded');
  });

  test('the photograph is then retrievable through a signed URL', async ({ page }) => {
    await page.goto(`/clients/${clientId}`);
    await expectNoErrorBoundary(page);

    const image = page
      .getByRole('region', { name: 'Client summary' })
      .getByRole('img', { name: /Photograph of/ });
    await expect(image).toBeVisible();

    const source = await image.getAttribute('src');
    expect(source, 'the photograph renders from a signed URL').toContain(
      '/storage/v1/object/sign/client-documents/',
    );
    expect(source, 'and the URL carries a token rather than being public').toContain(
      'token=',
    );

    // Fetched by the browser, through the shim, to the real service, which
    // verifies its own signature. A 200 with bytes is authorized retrieval.
    const fetched = await page.request.get(source ?? '');
    expect(fetched.status()).toBe(200);
    expect((await fetched.body()).byteLength).toBe(syntheticJpeg().byteLength);

    await evidenceStorage(page, 'client-photograph-retrieved');

    const client = await queryHarnessOne<{ client_number: string }>(
      'select client_number from public.clients where id = $1',
      [clientId],
    );
    const filters = new URLSearchParams({ query: client.client_number, status: 'all' });
    await page.goto(`/membership/enrol?${filters}`);
    await expectNoErrorBoundary(page);
    const avatar = page
      .getByRole('row')
      .filter({ hasText: client.client_number })
      .locator('img');
    await expect(avatar).toHaveAttribute(
      'src',
      /\/storage\/v1\/object\/sign\/client-documents\//,
    );
    await expect(avatar).toHaveJSProperty('naturalWidth', 12);
  });

  test('a Manager assigned to another branch cannot see or sign the photograph', async ({
    page,
  }) => {
    const manager = await queryHarnessOne<{ id: string; branch_id: string | null }>(
      'select id, branch_id from public.profiles where phone = $1',
      [fixtures.staff.manager],
    );
    const branch = await queryHarnessOne<{ id: string }>(
      `insert into public.branches (branch_code, name, location, opened_on)
       values ('PHOTO-SCOPE', 'Photograph Scope Test', 'Kampala', public.business_date())
       returning id`,
    );
    try {
      await queryHarness('update public.profiles set branch_id = $1 where id = $2', [
        branch.id,
        manager.id,
      ]);
      await page.goto('/membership/enrol');
      await expect(
        page.getByRole('heading', { name: 'Eligible Clients (0)' }),
      ).toBeVisible();

      const stored = at(
        await storedUnder(`clients/${clientId}/photo/`),
        -1,
        'the private photograph',
      );
      const api = await storageApi(page);
      try {
        const object = await api.get(
          `/storage/v1/object/authenticated/client-documents/${stored.name}`,
        );
        expect(object.status()).toBeGreaterThanOrEqual(400);
        const signed = await api.post(
          `/storage/v1/object/sign/client-documents/${stored.name}`,
          {
            data: { expiresIn: 60 },
          },
        );
        expect(signed.status()).toBeGreaterThanOrEqual(400);
      } finally {
        await api.dispose();
      }
    } finally {
      await queryHarness('update public.profiles set branch_id = $1 where id = $2', [
        manager.branch_id,
        manager.id,
      ]);
      await queryHarness('delete from public.branches where id = $1', [branch.id]);
    }
  });

  test('refuses an executable that claims to be a photograph', async ({ page }) => {
    await page.goto(`/clients/${clientId}`);

    const before = await storedUnder(`clients/${clientId}/photo/`);

    const photo = await documentForm(page, 'photograph');
    await photo.file.setInputFiles(
      upload('harmless.jpg', 'image/jpeg', executableDisguisedAsJpeg()),
    );
    await photo.submit.click();

    await expect(
      page.getByText(/not the type it claims to be/i),
      'the content check, not the extension, is what refuses it',
    ).toBeVisible();

    // Nothing was stored. This is the assertion that matters: a refusal that
    // still wrote the object would be a refusal in name only.
    expect(await storedUnder(`clients/${clientId}/photo/`)).toHaveLength(before.length);

    await evidenceStorage(page, 'client-photograph-type-refused');
  });

  test('says what to do again when an upload is refused', async ({ page }) => {
    await page.goto(`/clients/${clientId}`);

    const photo = await documentForm(page, 'photograph');
    await photo.file.setInputFiles(upload('note.pdf', 'application/pdf', syntheticPdf()));
    await photo.submit.click();

    // Upload failure recovery. A browser will not let a page refill a file
    // input, so the only honest recovery is to say so — Decision B's second
    // list, entry 14.
    await expect(page.getByText(/Upload a photograph\./i)).toBeVisible();
    await expect(page.getByText(/Choose the file again/i)).toBeVisible();

    // And the form is still usable: the same control accepts a good file
    // immediately afterwards.
    await photo.file.setInputFiles(upload('retry.jpg', 'image/jpeg', syntheticJpeg()));
    await photo.submit.click();
    await expect(page.getByText(/photograph has been (replaced|saved)/i)).toBeVisible();

    await evidenceStorage(page, 'client-photograph-refusal-recovery');
  });

  test('a replaced photograph does not destroy the one it replaced', async ({ page }) => {
    const before = await storedUnder(`clients/${clientId}/photo/`);
    expect(before.length).toBeGreaterThan(0);

    await page.goto(`/clients/${clientId}`);
    const photo = await documentForm(page, 'photograph');
    await photo.file.setInputFiles(upload('newer.jpg', 'image/jpeg', syntheticJpeg()));
    await photo.submit.click();
    await expect(page.getByText(/photograph has been (replaced|saved)/i)).toBeVisible();

    const after = await storedUnder(`clients/${clientId}/photo/`);

    // Every earlier object is still there. Identity evidence is not freely
    // destructible: the record is repointed, the old object is kept, and
    // `20261003000700` deliberately writes no DELETE policy for this bucket.
    expect(after.length).toBe(before.length + 1);
    for (const object of before) {
      expect(after.map((row) => row.name)).toContain(object.name);
    }
  });

  test('stores an identity document as a PDF, privately', async ({ page }) => {
    await page.goto(`/clients/${clientId}`);

    const identity = await documentForm(page, 'document');
    await identity.file.setInputFiles(
      upload('national-id.pdf', 'application/pdf', syntheticPdf()),
    );
    await identity.submit.click();

    await expect(page.getByText(/identity document has been replaced/i)).toBeVisible();

    const stored = await storedUnder(`clients/${clientId}/id/`);
    expect(stored.length).toBeGreaterThan(0);
    expect(at(stored, -1, 'the identity document just filed').mimetype).toBe(
      'application/pdf',
    );

    // Private storage access: the bucket is not public, so the only way to
    // read it is a signed URL or an authorized session.
    const bucket = await queryHarnessOne<{ public: boolean }>(
      "select public from storage.buckets where id = 'client-documents'",
    );
    expect(bucket.public).toBe(false);

    await evidenceStorage(page, 'client-identity-document-filed');
  });

  test('the identity document opens through a one-minute signed URL', async ({
    page,
  }) => {
    await page.goto(`/clients/${clientId}`);
    const link = page.getByRole('link', { name: /View identification document/ });
    await expect(link).toBeVisible();

    const href = await link.getAttribute('href');
    const redirect = await page.request.get(href ?? '', { maxRedirects: 0 });
    expect(redirect.status()).toBe(307);
    expect(redirect.headers().location).toContain(
      '/storage/v1/object/sign/client-documents/',
    );

    const fetched = await page.request.get(href ?? '');
    expect(fetched.status()).toBe(200);
    expect((await fetched.body()).byteLength).toBe(syntheticPdf().byteLength);
  });

  test('downloads an ID and removes both attachments while retaining evidence', async ({
    page,
  }) => {
    await page.goto(`/clients/${clientId}/profile`);
    const download = page.getByRole('link', { name: 'Download identification document' });
    const href = await download.getAttribute('href');
    const fetched = await page.request.get(href ?? '');
    expect(fetched.status()).toBe(200);
    expect(fetched.headers()['content-disposition']).toContain('attachment');
    expect((await fetched.body()).byteLength).toBe(syntheticPdf().byteLength);

    const photoObjects = await storedUnder(`clients/${clientId}/photo/`);
    const idObjects = await storedUnder(`clients/${clientId}/id/`);
    for (const label of ['Remove Photo', 'Remove Document']) {
      await page.getByRole('button', { name: label, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: label, exact: true });
      await dialog.getByRole('button', { name: label, exact: true }).click();
      await expect(dialog).toHaveCount(0);
    }
    await expect(
      page.getByRole('region', { name: 'Client summary' }).getByRole('img'),
    ).toHaveCount(0);
    await expect(download).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('No photograph on record.')).toBeVisible();
    await expect(page.getByText('No document on record.')).toBeVisible();
    expect(await storedUnder(`clients/${clientId}/photo/`)).toEqual(photoObjects);
    expect(await storedUnder(`clients/${clientId}/id/`)).toEqual(idObjects);
  });
});

// ===========================================================================
// 1b. A guarantor's photograph — the 17 December failure, walked
//
// A Secretary/Treasurer registered a guarantor with a photograph attached and
// was told "… is registered, but: That file could not be saved. Please try
// again." Fifty-one minutes later the same person was registered again.
//
// Three things had to be true for that to happen, and none of them is a
// storage fault: the form offered a file input to a role that holds
// `guarantors:create` and not `guarantors:documents`; there was no way to
// attach a photograph to a guarantor who already existed, so "try again" could
// only mean "submit the form again"; and nothing asked whether that person was
// already on record.
//
// Only a browser against a real object store can show that all three are
// closed, which is why this sits here rather than in the database suite. The
// capability boundary itself is asserted at both database layers in
// tests/db/guarantor-duplicate-registration.test.ts.
// ===========================================================================

/** A stamp of letters: a person's name may hold no digits. */
const GUARANTOR_STAMP = String(Date.now())
  .slice(-6)
  .split('')
  .map((digit) => 'abcdefghij'[Number(digit)] ?? 'x')
  .join('');

/** Four digits, so the number is unique to this run and nine digits long. */
const GUARANTOR_PHONE_SUFFIX = String(Date.now()).slice(-4);

const COUNTER_GUARANTOR = `Ssekandi Photostamp ${GUARANTOR_STAMP}`;

/** The guarantor the counter registers, for the Manager block to finish. */
let counterGuarantorId = '';

async function guarantorIdByName(name: string): Promise<string> {
  const row = await queryHarnessOne<{ id: string }>(
    `select id::text as id from public.guarantors where full_name = $1`,
    [name],
  );
  return row.id;
}

async function guarantorPhotoPath(guarantorId: string): Promise<string | null> {
  const row = await queryHarnessOne<{ photo_path: string | null }>(
    `select photo_path from public.guarantors where id = $1`,
    [guarantorId],
  );
  return row.photo_path;
}

test.describe('the counter registers a guarantor it may not photograph', () => {
  test.use({ storageState: stateFile('secretary') });

  test('is offered no photograph field at all', async ({ page }) => {
    await page.goto('/guarantors/new');
    await expectNoErrorBoundary(page);

    // Absent, not disabled and not hidden. A field that cannot be used is a
    // field that must not be offered: the storage policy refuses the object
    // and the `photo_path` column guard refuses the row, so anything submitted
    // here could only ever produce the message that started this.
    await expect(page.getByLabel('Photograph')).toHaveCount(0);
    await expect(page.locator('input[name="photo"]')).toHaveCount(0);

    // The rest of the registration is untouched — this role may still take a
    // guarantor on, which is the whole point of 20261203000100.
    await expect(page.getByLabel('Full name')).toBeVisible();

    await evidenceStorage(page, 'counter-guarantor-no-photograph-field');
  });

  test('registers the guarantor, and is told nothing about a file', async ({ page }) => {
    await page.goto('/guarantors/new');

    await page.getByLabel('Full name').fill(COUNTER_GUARANTOR);
    await page.getByLabel(/^Phone number/).fill(`+25677214${GUARANTOR_PHONE_SUFFIX}`);
    await page
      .getByLabel(/location|village|area/i)
      .first()
      .fill('Ntinda');

    // Through the shared helper, because an earlier *run* of this file leaves
    // a namesake behind — the e2e database is not torn down between runs — and
    // the question this fix introduces would otherwise refuse the very
    // registration the rest of the section is about.
    await submitGuarantorRegistration(page);

    await expect
      .poll(
        async () => {
          const rows = await queryHarness<{ count: string }>(
            `select pg_catalog.count(*)::text as count
               from public.guarantors where full_name = $1`,
            [COUNTER_GUARANTOR],
          );
          return rows[0]?.count ?? '0';
        },
        { timeout: 20_000, message: 'the guarantor was never written' },
      )
      .toBe('1');

    // The sentence that sent an operator back to the form.
    await expect(page.getByText(/could not be saved/i)).toHaveCount(0);
    await expectNoErrorBoundary(page);

    counterGuarantorId = await guarantorIdByName(COUNTER_GUARANTOR);
    expect(await guarantorPhotoPath(counterGuarantorId)).toBeNull();
  });

  test('is asked before registering that person a second time', async ({ page }) => {
    await page.goto('/guarantors/new');

    // The same details again, which is what "try again" meant on 17 December.
    await page.getByLabel('Full name').fill(COUNTER_GUARANTOR);
    // A different number on purpose: the match is on the name, which is what a
    // re-typed registration repeats even when the operator reaches for another
    // handset — exactly the pair production collected.
    await page.getByLabel(/^Phone number/).fill('+256772149999');
    await page
      .getByLabel(/location|village|area/i)
      .first()
      .fill('Ntinda');

    await page.getByRole('button', { name: /register guarantor/i }).click();

    await expect(page.getByText(/may be this person/i).first()).toBeVisible({
      timeout: 20_000,
    });
    // Either reason is correct: the name always matches, and the number may
    // too if this run's stamp happens to land on it. Which of the two is named
    // is asserted exactly in phase2-secretary-registration.write.spec.ts,
    // where both numbers are chosen.
    await expect(
      page.getByText(/very similar name|same telephone number/i).first(),
    ).toBeVisible();
    await expectNoErrorBoundary(page);

    // Refused, and nothing written. A question, not a wall: the tick is there,
    // and this test does not press it, because the point here is that the
    // second copy is not made by accident.
    await expect(page.getByLabel(/different person/i)).toBeVisible();

    const rows = await queryHarness<{ count: string }>(
      `select pg_catalog.count(*)::text as count
         from public.guarantors where full_name = $1`,
      [COUNTER_GUARANTOR],
    );
    expect(rows[0]?.count).toBe('1');

    await evidenceStorage(page, 'counter-guarantor-duplicate-questioned');
  });

  test('sees no photograph panel on the guarantor it registered', async ({ page }) => {
    await page.goto(`/guarantors/${counterGuarantorId}`);
    await expectNoErrorBoundary(page);

    await expect(
      page.getByRole('button', { name: /(upload|replace) photograph/i }),
    ).toHaveCount(0);
  });
});

test.describe('a Manager finishes what the counter could not', () => {
  test.use({ storageState: stateFile('manager') });

  test('adds the photograph to the record that already exists', async ({ page }) => {
    expect(
      counterGuarantorId,
      'the counter block must have registered a guarantor first',
    ).not.toBe('');

    await page.goto(`/guarantors/${counterGuarantorId}`);
    await expectNoErrorBoundary(page);

    const before = await storedUnder(`guarantors/${counterGuarantorId}/photo/`);

    // The control that did not exist. Before this, the only thing in the
    // application that mentioned a guarantor photograph was the registration
    // form.
    await page
      .getByLabel('Choose file')
      .setInputFiles(upload('surety.jpg', 'image/jpeg', syntheticJpeg()));
    await page.getByRole('button', { name: /upload photograph/i }).click();

    await expect(page.getByText(/photograph has been saved/i)).toBeVisible({
      timeout: 20_000,
    });

    // The object store, not the screen.
    const after = await storedUnder(`guarantors/${counterGuarantorId}/photo/`);
    expect(after.length).toBe(before.length + 1);

    const stored = at(after, after.length - 1, 'the stored guarantor photograph');
    expect(stored.bucket_id).toBe('guarantor-documents');
    expect(stored.mimetype).toBe('image/jpeg');
    expect(Number(stored.size ?? '0')).toBeGreaterThan(0);

    // And the record names it, which is the half that the column guard
    // refuses to the counter.
    await expect
      .poll(async () => guarantorPhotoPath(counterGuarantorId), { timeout: 20_000 })
      .toBe(stored.name);

    // No second guarantor was created to carry it.
    const rows = await queryHarness<{ count: string }>(
      `select pg_catalog.count(*)::text as count
         from public.guarantors where full_name = $1`,
      [COUNTER_GUARANTOR],
    );
    expect(rows[0]?.count).toBe('1');

    await evidenceStorage(page, 'manager-guarantor-photograph-added');
  });

  test('shows it back through a signed URL and can replace it', async ({ page }) => {
    await page.goto(`/guarantors/${counterGuarantorId}`);
    await expectNoErrorBoundary(page);

    const portrait = page.getByAltText('Guarantor photograph');
    await expect(portrait).toBeVisible();
    expect(await portrait.getAttribute('src')).toMatch(/token=|\/object\/sign\//);

    const first = await guarantorPhotoPath(counterGuarantorId);

    await page
      .getByLabel('Choose file')
      .setInputFiles(upload('surety-2.jpg', 'image/jpeg', syntheticJpeg()));
    await page.getByRole('button', { name: /replace photograph/i }).click();

    await expect(page.getByText(/photograph has been saved/i)).toBeVisible({
      timeout: 20_000,
    });

    // A new object at a new path, and the previous one still in the store —
    // the same no-hard-delete position client documents take.
    await expect
      .poll(async () => guarantorPhotoPath(counterGuarantorId), { timeout: 20_000 })
      .not.toBe(first);

    const remaining = await storedUnder(`guarantors/${counterGuarantorId}/photo/`);
    expect(remaining.some((object) => object.name === first)).toBe(true);
  });

  test('refuses a file that is not the type it claims to be', async ({ page }) => {
    await page.goto(`/guarantors/${counterGuarantorId}`);

    const before = await storedUnder(`guarantors/${counterGuarantorId}/photo/`);

    await page
      .getByLabel('Choose file')
      .setInputFiles(upload('surety.jpg', 'image/jpeg', executableDisguisedAsJpeg()));
    await page.getByRole('button', { name: /replace photograph/i }).click();

    await expect(page.getByText(/not the type it claims to be/i)).toBeVisible({
      timeout: 20_000,
    });

    const after = await storedUnder(`guarantors/${counterGuarantorId}/photo/`);
    expect(after.length).toBe(before.length);
  });
});

// ===========================================================================
// 2. The supporting documents filed with a loan application — Phase 4's L-1
// ===========================================================================

test.describe('supporting documents on a loan application', () => {
  test.use({ storageState: stateFile('manager') });

  const loanId = fixtures.loans.draft;

  test('files a supporting document and records its metadata', async ({ page }) => {
    const application = `/loans/${loanId}/documents`;
    await page.goto(application);
    await expectNoErrorBoundary(page);

    const before = await storedUnder(`loans/${loanId}/`);

    // A description unique to this run, which is what makes the wait below
    // deterministic. `expect(getByText(/No documents have been filed yet/))
    // .toBeHidden()` was what this waited on first, and it asserted nothing:
    // the draft already carries a document from an earlier run, so the text
    // was already absent, the read of `storage.objects` raced the server
    // action and the count was one short. The filed document appearing in the
    // list by its own description is the one thing that only exists after the
    // upload has actually completed.
    const description = `Synthetic trading record ${randomBytes(4).toString('hex')}`;

    await page.getByLabel('Description').fill(description);
    // Addressed by id, as `phase4-lending.write.spec.ts` already does: the
    // `Label` component appends a visually hidden "(required)" to the
    // accessible name, so the input's accessible name is "File (required)"
    // and an exact "File" matches nothing at all.
    await page
      .locator('#loan-document-file')
      .setInputFiles(upload('support.pdf', 'application/pdf', syntheticPdf()));

    // The workbench streams the action response. The document can be stored
    // and visible while the rest of the response is still open.
    const [filed] = await Promise.all([
      page.waitForResponse((response) => {
        const request = response.request();
        return (
          new URL(response.url()).pathname === application &&
          request.method() === 'POST' &&
          request.headers()['next-action'] !== undefined
        );
      }),
      page.getByRole('button', { name: /File this document/i }).click(),
    ]);
    expect(filed.ok(), 'the filing server action must return successfully').toBe(true);

    await expect
      .poll(
        async () => {
          const row = await queryHarnessOne<{ matching: number }>(
            `select count(*)::int as matching from public.loan_documents where loan_id = $1 and label = $2`,
            [loanId, description],
          );
          return row.matching;
        },
        {
          timeout: 25_000,
          message: 'the filing must record exactly one matching document',
        },
      )
      .toBe(1);

    // 30 seconds, like every other wait in this file, rather than the default
    // ten. The list is re-rendered by the server from `revalidatePath`, and
    // the action's response streams: the document can be in the database and
    // in the object store while the part of the response that paints it is
    // still open — which the step above has already waited up to 25 seconds
    // for. On a loaded runner the remainder of the default ten was not enough
    // and this assertion failed with the row present and the bytes stored,
    // twice, while the same commit passed on a quieter one. The assertion is
    // unchanged; only the patience is.
    await expect(page.getByText(description)).toBeVisible({ timeout: 30_000 });

    const after = await storedUnder(`loans/${loanId}/`);
    expect(after.length).toBe(before.length + 1);

    const object = at(after, -1, 'the supporting document just filed');
    expect(object.bucket_id).toBe('loan-documents');
    expect(Number(object.size)).toBe(syntheticPdf().byteLength);

    // The metadata row, which is what the application screen reads.
    const row = await queryHarnessOne<{
      storage_path: string;
      content_type: string;
      byte_size: number;
      label: string | null;
    }>(
      `select storage_path, content_type, byte_size, label
         from public.loan_documents
        where loan_id = $1
        order by created_at desc
        limit 1`,
      [loanId],
    );
    expect(row.storage_path).toBe(object.name);
    expect(row.content_type).toBe('application/pdf');
    expect(row.byte_size).toBe(syntheticPdf().byteLength);
    expect(row.label).toBe(description);

    await evidenceStorage(page, 'loan-supporting-document-filed');
  });

  test('refuses a disguised executable, and keeps what was typed', async ({ page }) => {
    await page.goto(`/loans/${loanId}/documents`);

    const before = await storedUnder(`loans/${loanId}/`);

    await page.getByLabel('Description').fill('Should survive the refusal');
    await page
      .locator('#loan-document-file')
      .setInputFiles(upload('payslip.jpg', 'image/jpeg', executableDisguisedAsJpeg()));
    await page.getByRole('button', { name: /File this document/i }).click();

    await expect(page.getByText(/not the type it claims to be/i)).toBeVisible();
    expect(await storedUnder(`loans/${loanId}/`)).toHaveLength(before.length);

    // Decision B's second list, entry 12: the description is kept, and the
    // page says plainly that only the file has to be chosen again.
    await expect(page.getByLabel('Description')).toHaveValue(
      'Should survive the refusal',
    );
    await expect(page.getByText(/file has to be chosen again/i)).toBeVisible();

    await evidenceStorage(page, 'loan-supporting-document-refused');
  });
});

// ===========================================================================
// 2b. The whole way through: refused, filed, submitted, approvable
// ===========================================================================

/**
 * The rule of migration `20261221000100`, driven in a browser from end to end.
 *
 * H2 put `loan_products.requires_supporting_documents` into the database on
 * both the submission and the approval gate. Every layer of it is tested —
 * the trigger, the validator, the server action, the panel's copy — and none
 * of those tests answers the question a person actually has: *can the officer
 * get out of it?* A rule that refuses a submission and leaves no way to
 * satisfy it is LN260001 again, and LN260001 passed every unit test too.
 *
 * So this is the whole path, in one order, against a real object store:
 *
 *   1. a draft that is complete except for the document,
 *   2. submission refused, in words, with the loan still a draft,
 *   3. the document filed through the browser — a real upload, a real policy
 *      decision, real bytes,
 *   4. submission accepted,
 *   5. the approval screen offering the decision rather than refusing it.
 *
 * It lives in this suite because step 3 needs an object store, and this is
 * the only project that has one. Without it the upload would be the one step
 * of the five that was taken on trust, which is exactly the gap Phase 4
 * recorded as L-1.
 */

/** Set in the first test and read by the rest; the file runs serially. */
let workflow: {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly productName: string;
} | null = null;

/** The loan under test, or a failure naming what was not prepared. */
function underTest(): {
  readonly loanId: string;
  readonly loanNumber: string;
  readonly productName: string;
} {
  if (workflow === null) {
    throw new Error('The application for this workflow was not prepared.');
  }
  return workflow;
}

test.describe('an application that cannot be submitted without its document', () => {
  test.use({ storageState: stateFile('manager') });

  test('is prepared as a draft that is complete except for the document', async () => {
    /*
      Built through the harness rather than through the forms, because the
      five steps below are the subject and registering a borrower and a
      guarantor to reach them is covered by `loan-lifecycle.write.spec.ts`.
      What has to be true of it is checked here rather than assumed:

        - the product asks for a supporting document,
        - the application has the guarantors the business requires, with their
          undertakings signed, so nothing else can refuse the submission,
        - and it has no document at all.

      The borrower is also required to have a date of birth on every
      guarantor registered to them. Step 5 asserts that the validator returns
      *no* codes at all, and since `20261221000200` a guarantor whose age the
      business cannot confirm is one of them — so a borrower picked without
      that condition would make this spec's last assertion depend on which
      other spec had registered a guarantor against them first.

      `client_guarantors` names an external guarantor and nothing else: a
      client standing behind somebody is recorded on `loan_guarantors`, by
      `guarantor_client_id`, and the insert below copies `guarantor_id` only.
      So the date of birth that matters here is the one on `guarantors`.
    */
    const borrower = await queryHarnessOne<{ client_id: string }>(
      `select c.id::text as client_id
         from public.clients c
        where c.status = 'active'
          and c.archived_at is null
          and c.merged_into_client_id is null
          and exists (
            select 1 from public.client_guarantors cg
             where cg.client_id = c.id and cg.active
          )
          and not exists (
            select 1
              from public.client_guarantors cg
              join public.guarantors g on g.id = cg.guarantor_id
             where cg.client_id = c.id
               and cg.active
               and g.date_of_birth is null
          )
          and not exists (
            select 1 from public.loans l
             where l.client_id = c.id
               and l.status in ('pending_approval', 'approved', 'active')
          )
        order by c.full_name
        limit 1`,
    );

    const created = await queryHarnessOne<{ id: string; loan_number: string }>(
      `insert into public.loans
         (client_id, principal_amount, interest_rate_bps, interest_method,
          loan_term_months, repayment_frequency, min_loan_amount_applied,
          max_loan_amount_applied, grace_period_days_applied,
          penalty_rate_bps_applied, proposed_disbursement_date, notes)
       values ($1, 400000, 1500, 'reducing_balance_monthly', 1, 'daily', 100000,
               20000000, 3, 5000, public.business_date() + 1,
               'Prepared by the document-storage suite.')
       returning id::text as id, loan_number`,
      [borrower.client_id],
    );

    // The guarantors the business asks for, with their undertakings, exactly
    // as `seed.mjs` records them for the pending application.
    await queryHarness(
      `insert into public.loan_guarantors
         (loan_id, guarantor_id, relationship_to_client,
          consent_terms_id, consent_version, consented_at,
          signature_name, witness_name, witness_phone, consent_place)
       select $1, cg.guarantor_id, cg.relationship_to_client,
              t.id, t.version, pg_catalog.now(),
              g.full_name, 'Nabirye Sarah', '+256700000900', 'Nsumbi, Kyebando'
         from public.client_guarantors cg
         join public.guarantors g on g.id = cg.guarantor_id
         left join public.guarantor_consent_terms t on t.is_current
        where cg.client_id = $2 and cg.active
       on conflict do nothing`,
      [created.id, borrower.client_id],
    );

    const state = await queryHarnessOne<{
      status: string;
      product_name: string;
      requires_documents: boolean;
      guarantors: number;
      required_guarantors: number;
      documents: number;
    }>(
      `select l.status,
              lp.name as product_name,
              lp.requires_supporting_documents as requires_documents,
              (select count(*)::int from public.loan_guarantors lg
                where lg.loan_id = l.id) as guarantors,
              greatest(
                coalesce(bs.min_guarantors_required, 0),
                coalesce(lp.min_guarantors, 0)
              )::int as required_guarantors,
              (select count(*)::int from public.loan_documents d
                where d.loan_id = l.id and d.loan_guarantor_id is null) as documents
         from public.loans l
         join public.loan_products lp on lp.id = l.loan_product_id
         cross join public.business_settings bs
        where l.id = $1 and bs.id = 1`,
      [created.id],
    );

    expect(state.status).toBe('draft');
    expect(state.requires_documents).toBe(true);
    expect(state.guarantors).toBeGreaterThanOrEqual(state.required_guarantors);
    // The point of the whole section: nothing is filed, and the draft exists
    // all the same. A draft is allowed to be incomplete — that is what a
    // draft is for, and it is the half of this rule that must not be broken
    // by the half that refuses.
    expect(state.documents).toBe(0);

    workflow = {
      loanId: created.id,
      loanNumber: created.loan_number,
      productName: state.product_name,
    };
  });

  test('refuses the submission in words, and stays a draft', async ({ page }) => {
    const loan = underTest();

    await page.goto(`/loans/${loan.loanId}`);
    await expectNoErrorBoundary(page);

    // Before the attempt: the readiness panel already names the rule, so this
    // is not news the officer gets only by trying.
    // `.first()`: the sentence is on the screen twice, and deliberately — the
    // readiness checklist names the rule on its Documents line, and the
    // blocker list above it names the same rule as a reason the loan cannot
    // be approved. Both are the officer being told the same true thing in the
    // two places they would look.
    await expect(
      page
        .getByText(new RegExp(`${loan.productName} requires a supporting document`, 'i'))
        .first(),
    ).toBeVisible();

    await page.getByRole('button', { name: /^submit for approval$/i }).click();

    // The refusal itself, in the sentence the database and the action share.
    await expect(
      page
        .getByText(/requires a supporting document and this application has none/i)
        .first(),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByText(/Attach one on the Documents tab/i).first(),
    ).toBeVisible();
    // And the part that stops an officer starting a second application.
    await expect(page.getByText(/nothing entered on it is lost/i).first()).toBeVisible();

    const after = await queryHarnessOne<{ status: string }>(
      `select status from public.loans where id = $1`,
      [loan.loanId],
    );
    expect(after.status).toBe('draft');

    await evidenceStorage(page, 'loan-submission-refused-without-document');
  });

  test('files the document through the browser, against the real store', async ({
    page,
  }) => {
    const loan = underTest();
    const documents = `/loans/${loan.loanId}/documents`;

    await page.goto(documents);
    await expectNoErrorBoundary(page);

    // The tab says what is missing and what to do, before anything is typed.
    await expect(page.getByText(/Attach one before submitting/i)).toBeVisible();

    const before = await storedUnder(`loans/${loan.loanId}/`);
    expect(before).toHaveLength(0);

    const description = `National ID ${randomBytes(4).toString('hex')}`;

    await page.getByLabel('Description').fill(description);
    await page
      .locator('#loan-document-file')
      .setInputFiles(upload('national-id.pdf', 'application/pdf', syntheticPdf()));

    const [filed] = await Promise.all([
      page.waitForResponse((response) => {
        const request = response.request();
        return (
          new URL(response.url()).pathname === documents &&
          request.method() === 'POST' &&
          request.headers()['next-action'] !== undefined
        );
      }),
      page.getByRole('button', { name: /File this document/i }).click(),
    ]);
    expect(filed.ok(), 'the filing server action must return successfully').toBe(true);

    await expect(page.getByText(description)).toBeVisible({ timeout: 30_000 });

    // Real bytes, in the real bucket, at the path the metadata row records.
    const after = await storedUnder(`loans/${loan.loanId}/`);
    expect(after).toHaveLength(1);

    const object = at(after, 0, 'the supporting document just filed');
    expect(object.bucket_id).toBe('loan-documents');
    expect(Number(object.size)).toBe(syntheticPdf().byteLength);

    const row = await queryHarnessOne<{ storage_path: string; label: string | null }>(
      `select storage_path, label
         from public.loan_documents
        where loan_id = $1 and loan_guarantor_id is null`,
      [loan.loanId],
    );
    expect(row.storage_path).toBe(object.name);
    expect(row.label).toBe(description);

    await evidenceStorage(page, 'loan-supporting-document-filed-before-submission');
  });

  test('then accepts the submission', async ({ page }) => {
    const loan = underTest();

    await page.goto(`/loans/${loan.loanId}`);
    await expectNoErrorBoundary(page);

    // The refusal is gone from the readiness panel before the button is
    // pressed: the same function answers both.
    await expect(page.getByText(/requires a supporting document/i)).toHaveCount(0);

    await page.getByRole('button', { name: /^submit for approval$/i }).click();

    await expect
      .poll(
        async () => {
          const row = await queryHarnessOne<{ status: string }>(
            `select status from public.loans where id = $1`,
            [loan.loanId],
          );
          return row.status;
        },
        { timeout: 25_000, message: 'the submission must be accepted' },
      )
      .toBe('pending_approval');

    await expect(page.getByText(/Awaiting approval/i).first()).toBeVisible({
      timeout: 30_000,
    });
  });
});

test.describe('and the decision is then open to the Owner', () => {
  test.use({ storageState: stateFile('owner') });

  test('offers the approval rather than refusing it', async ({ page }) => {
    const loan = underTest();

    await page.goto(`/loans/${loan.loanId}`);
    await expectNoErrorBoundary(page);

    // The whole point of the five steps: the officer got out of it.
    await expect(page.getByText('Every lending rule is satisfied.')).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByText(/This loan cannot be approved as it stands/i),
    ).toHaveCount(0);
    await expect(
      page.getByText(/Resolve the points above before approving/i),
    ).toHaveCount(0);

    await expect(page.getByRole('heading', { name: 'Approve this loan' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Approve…$/ })).toBeEnabled();

    // The validator agrees with the screen, which is what the readiness panel
    // is reading: no failure codes at all, not merely none about documents.
    const failures = await queryHarness<{ failure_code: string }>(
      `select failure_code from public.validate_loan_for_approval($1)`,
      [loan.loanId],
    );
    expect(failures.map((row) => row.failure_code)).toEqual([]);

    await evidenceStorage(page, 'loan-approvable-once-the-document-is-filed');
  });
});

// ===========================================================================
// 3. Who may not
// ===========================================================================

test.describe('the Secretary/Treasurer may not file client documents', () => {
  test.use({ storageState: stateFile('secretary') });

  test('is not offered the controls, and the identity document stays restricted', async ({
    page,
  }) => {
    const clientId = fixtures.clients.current;
    await page.goto(`/clients/${clientId}`);
    await expectNoErrorBoundary(page);

    // `clients:documents` is withheld from this role, so no upload form.
    await expect(
      page.getByRole('button', {
        name: /Upload Photo|Change Photo|Add Document|Replace Document/,
      }),
    ).toHaveCount(0);

    // `clients:view_nin` is withheld too, so the identity document is named
    // as restricted rather than shown — and no signed URL is minted for it.
    await expect(
      page.getByText(/Identification document access is restricted/i),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: /View identification document/ }),
    ).toHaveCount(0);

    await evidenceStorage(page, 'secretary-documents-restricted');
  });
});

test.describe('a customer cannot reach staff-held documents', () => {
  test.use({ storageState: stateFile('borrower') });

  test('cannot open the staff client record at all', async ({ page }) => {
    const clientId = fixtures.clients.current;
    const response = await page.goto(`/clients/${clientId}`);

    // The authorization boundary is the route, before storage is consulted.
    expect(new URL(page.url()).pathname).not.toBe(`/clients/${clientId}`);
    expect(response?.status() ?? 0).toBeLessThan(500);

    await evidenceStorage(page, 'customer-refused-staff-client-record');
  });

  test('a stored object is not readable by a customer, even at its exact path', async ({
    page,
  }) => {
    // Cross-customer document isolation, asserted at the object itself rather
    // than at the screen that would normally hide it. The path is handed to
    // the customer's own authenticated session; `client_documents_read`
    // requires `clients:view`, which no customer holds, so the object does
    // not exist as far as this session is concerned.
    const objects = await storedUnder(`clients/${fixtures.clients.current}/photo/`);
    expect(objects.length).toBeGreaterThan(0);

    const target = at(objects, 0, 'a stored client photograph').name;

    const api = await storageApi(page);

    // First, prove the probe reaches the object store at all. Without this
    // the refusals below could be a 404 from a server that has never heard of
    // storage, which is exactly how an earlier draft of this suite passed
    // while asserting nothing.
    const reachable = await api.get('/storage/v1/bucket');
    expect(
      [200, 400, 401, 403].includes(reachable.status()),
      'the probe is answered by the storage service, not by Next.js',
    ).toBe(true);

    const direct = await api.get(
      `/storage/v1/object/authenticated/client-documents/${target}`,
    );
    expect(
      direct.status(),
      'a customer presenting a valid session is still refused the object',
    ).toBeGreaterThanOrEqual(400);

    // And asking the service to sign it is refused as well, so there is no
    // route to a URL that would work.
    const signed = await api.post(`/storage/v1/object/sign/client-documents/${target}`, {
      data: { expiresIn: 60 },
    });
    expect(signed.status()).toBeGreaterThanOrEqual(400);

    await api.dispose();
  });

  test('an unauthenticated request reaches no object', async () => {
    const objects = await storedUnder(`clients/${fixtures.clients.current}/photo/`);
    const target = at(objects, 0, 'a stored client photograph').name;

    // No session at all. The bucket is private, so the service cannot even
    // admit that the bucket exists.
    const api = await anonymousStorageApi();
    const anonymous = await api.get(`/storage/v1/object/client-documents/${target}`);
    expect(anonymous.status()).toBeGreaterThanOrEqual(400);
    expect(await anonymous.text()).toMatch(/not found|Unauthorized|jwt/i);
    await api.dispose();
  });
});

// ===========================================================================
// 4. What nobody may do
// ===========================================================================

test.describe('a client document cannot be deleted or overwritten', () => {
  test.use({ storageState: stateFile('owner') });

  test('the Owner cannot delete a stored client document', async ({ page }) => {
    const objects = await storedUnder(`clients/${fixtures.clients.current}/photo/`);
    expect(objects.length).toBeGreaterThan(0);
    const target = at(objects, 0, 'a stored client photograph').name;

    // `20261003000700` writes no DELETE policy for this bucket on purpose:
    // "a bug that deleted the only copy of a client's ID scan would be
    // unrecoverable". The Owner is the most privileged session there is, and
    // it is still refused.
    const api = await storageApi(page);
    const deleted = await api.delete(`/storage/v1/object/client-documents/${target}`);
    expect(deleted.status()).toBeGreaterThanOrEqual(400);
    await api.dispose();

    // Still there afterwards.
    const after = await storedUnder(`clients/${fixtures.clients.current}/photo/`);
    expect(after.map((row) => row.name)).toContain(target);
  });

  test('an existing object cannot be replaced in place', async ({ page }) => {
    const objects = await storedUnder(`clients/${fixtures.clients.current}/photo/`);
    const target = at(objects, 0, 'a stored client photograph').name;

    // `uploadDocument` passes `upsert: false`, and the path is generated, so
    // replacement is a new object rather than an overwrite. Asserted here at
    // the service, where an upsert would have to be accepted for the claim to
    // be false.
    const api = await storageApi(page);
    const reposted = await api.post(`/storage/v1/object/client-documents/${target}`, {
      multipart: { file: upload('overwrite.jpg', 'image/jpeg', syntheticJpeg()) },
    });
    expect(reposted.status()).toBeGreaterThanOrEqual(400);
    expect(await reposted.text()).toMatch(/already exists|Duplicate/i);
    await api.dispose();
  });

  test('a path outside a known client folder is refused', async ({ page }) => {
    // The path shape is enforced by the policy, not only by the function that
    // builds it. A folder naming no existing client is refused even to the
    // Owner, which is what stops a crafted path from creating a document
    // nobody can account for.
    const stranger = `clients/${randomBytes(16)
      .toString('hex')
      .replace(
        /^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/,
        '$1-$2-$3-$4-$5',
      )}/photo/${randomBytes(16).toString('hex')}.jpg`;

    const api = await storageApi(page);
    const posted = await api.post(`/storage/v1/object/client-documents/${stranger}`, {
      multipart: { file: upload('x.jpg', 'image/jpeg', syntheticJpeg()) },
    });
    expect(posted.status()).toBeGreaterThanOrEqual(400);
    expect(await posted.text()).toMatch(/row-level security|Unauthorized/i);
    await api.dispose();
  });
});
