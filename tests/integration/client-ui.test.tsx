import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ClientDirectory } from '@/components/clients/client-directory';
import { ClientForm } from '@/components/clients/client-form';
import { OnlineAccountPanel } from '@/components/clients/online-account-panel';
import { ClientRemarks } from '@/components/clients/client-remarks';
import { ClientStatusBadge } from '@/components/clients/client-status-badge';
import { GuarantorDirectory } from '@/components/guarantors/guarantor-directory';
import { GuarantorForm } from '@/components/guarantors/guarantor-form';
import { GuarantorPhotoPanel } from '@/components/guarantors/guarantor-photo-panel';
import { CLIENT_STATUSES } from '@/lib/domain/client';
import type { ClientDetail, ClientPage } from '@/lib/data/clients';
import type { ClientRemark } from '@/lib/data/clients';
import type { GuarantorPage } from '@/lib/data/guarantors';

/**
 * The Phase 3 screens.
 *
 * Browser-level layout verification needs a live Supabase instance, which this
 * environment cannot run. These assertions cover what can be checked without
 * one, and they are the parts that break silently:
 *
 *   - the structural choices that keep a screen usable at 320px, where a
 *     grid item's default `min-width: auto` is enough to push a page sideways;
 *   - the accessibility wiring of each control, which is invisible when it is
 *     wrong;
 *   - that untrusted text is rendered as text, which is the actual
 *     cross-site-scripting defence.
 */
vi.mock('next/navigation', () => ({
  usePathname: () => '/clients',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

/**
 * The Server Action modules are stubbed out.
 *
 * They are `'use server'` modules that reach the privileged Supabase client
 * and the storage helper, both of which carry `import 'server-only'` and
 * refuse to load in a client-component graph — correctly, since that guard is
 * what keeps the secret key out of the browser bundle.
 *
 * Nothing is lost by stubbing them here. What these tests are about is the
 * markup a form produces: its labels, its groups, its required-state
 * semantics, its escaping. What the actions *do* is tested where it is
 * actually enforced — `tests/db/rls-clients.test.ts` drives every write as a
 * real database role, and `tests/unit/client-validation.test.ts` drives the
 * schemas directly.
 */
vi.mock('@/lib/clients/portal-account-actions', () => ({
  createClientLoginAction: vi.fn(),
  resetClientLoginPasswordAction: vi.fn(),
  setClientPortalAccessAction: vi.fn(),
}));

vi.mock('@/lib/clients/actions', () => ({
  createClientAndRedirect: vi.fn(),
  createClientAction: vi.fn(),
  updateClientAction: vi.fn(),
  updateClientIdentityAction: vi.fn(),
  changeClientStatusAction: vi.fn(),
  replaceClientDocumentAction: vi.fn(),
  createRemarkAction: vi.fn(),
  retractRemarkAction: vi.fn(),
  linkClientProfileAction: vi.fn(),
}));

vi.mock('@/lib/guarantors/actions', () => ({
  createGuarantorAction: vi.fn(),
  updateGuarantorAction: vi.fn(),
  linkGuarantorAction: vi.fn(),
  detachGuarantorAction: vi.fn(),
  replaceGuarantorPhotoAction: vi.fn(),
}));

const CLIENT_PAGE: ClientPage = {
  clients: [
    {
      id: '0f8fad5b-d9cb-469f-a165-70867728950e',
      clientNumber: 'CL26001',
      fullName: 'Nakato Beatrice',
      phone: '+256771234567',
      villageArea: 'Kalerwe',
      district: 'Kampala',
      status: 'active',
      registeredAt: '2026-09-01T06:30:00Z',
      hasPortalLogin: true,
      profileIncomplete: false,
    },
    {
      id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
      clientNumber: 'CL26002',
      fullName: 'Okello Joseph',
      phone: '+256781234567',
      villageArea: 'Bweyogerere',
      district: 'Wakiso',
      status: 'blacklisted',
      registeredAt: '2026-09-05T06:30:00Z',
      hasPortalLogin: false,
      profileIncomplete: false,
    },
  ],
  page: 1,
  hasMore: false,
};

describe('the client directory', () => {
  it('offers a labelled search box and status filter', () => {
    render(
      <ClientDirectory
        page={CLIENT_PAGE}
        filter={{ query: '', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    // `getByLabelText` only finds these if the label is genuinely associated,
    // which is the thing worth asserting.
    expect(screen.getByLabelText('Search')).toBeTruthy();
    expect(screen.getByLabelText('Status')).toBeTruthy();
  });

  it('offers every status as a filter', () => {
    render(
      <ClientDirectory
        page={CLIENT_PAGE}
        filter={{ query: '', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    const select = screen.getByLabelText('Status');
    const options = within(select).getAllByRole('option');

    // Every status plus the default "active and inactive" view.
    expect(options).toHaveLength(CLIENT_STATUSES.length + 1);
  });

  it('renders both a card list and a table, so neither layout is a scroll', () => {
    const { container } = render(
      <ClientDirectory
        page={CLIENT_PAGE}
        filter={{ query: '', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    // Cards up to `md`, a table from `md`. A table at 320px either scrolls
    // sideways or crushes its columns, and neither is usable one-handed.
    expect(container.querySelector('ul.md\\:hidden')).toBeTruthy();
    expect(container.querySelector('.hidden.md\\:block')).toBeTruthy();
  });

  it('gives the table a caption for screen readers', () => {
    render(
      <ClientDirectory
        page={CLIENT_PAGE}
        filter={{ query: '', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    expect(screen.getByText(/Client directory, newest registration first/)).toBeTruthy();
  });

  it('announces the result count politely rather than silently', () => {
    const { container } = render(
      <ClientDirectory
        page={CLIENT_PAGE}
        filter={{ query: '', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    const live = container.querySelector('[aria-live="polite"]');
    expect(live).toBeTruthy();
    expect(live?.textContent).toMatch(/2 clients/);
  });

  it('constrains every card and cell against a 320px overflow', () => {
    const { container } = render(
      <ClientDirectory
        page={CLIENT_PAGE}
        filter={{ query: '', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    // A grid item defaults to `min-width: auto`, so one long unbroken value
    // widens the whole row past the viewport. `min-w-0` plus `truncate` is
    // what prevents it.
    const minWidthZero = container.querySelectorAll('.min-w-0');
    expect(minWidthZero.length).toBeGreaterThan(4);
  });

  it('shows no National Identification Number anywhere', () => {
    const { container } = render(
      <ClientDirectory
        page={CLIENT_PAGE}
        filter={{ query: '', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    // Not a display decision: the column lives in a different table behind a
    // different policy, so the component has nothing to render even if it
    // tried. This asserts the shape of the data it receives.
    expect(container.textContent).not.toMatch(/C[MF]\d{8}/);
    expect(container.textContent).not.toMatch(/nin/i);
  });

  it('states the status in words, not only in colour', () => {
    render(
      <ClientDirectory
        page={CLIENT_PAGE}
        filter={{ query: '', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    // Colour alone fails a colour-blind reader and a printout.
    expect(screen.getAllByText('Active').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Blacklisted').length).toBeGreaterThan(0);
  });

  it('explains an empty result instead of showing a blank page', () => {
    render(
      <ClientDirectory
        page={{ clients: [], page: 1, hasMore: false }}
        filter={{ query: 'zzz', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    expect(screen.getByText(/No clients match this search/)).toBeTruthy();
    expect(screen.getByText(/Try a shorter search/)).toBeTruthy();
  });

  it('suggests registering the first client when nothing is filtered', () => {
    render(
      <ClientDirectory
        page={{ clients: [], page: 1, hasMore: false }}
        filter={{ query: '', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    // An unfiltered empty directory says so, and offers the next step rather
    // than only naming the emptiness.
    expect(screen.getByText(/No clients registered yet/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Register a client/ })).toBeTruthy();
  });

  it('labels its pagination and disables the unavailable direction', () => {
    render(
      <ClientDirectory
        page={{ ...CLIENT_PAGE, page: 1, hasMore: true }}
        filter={{ query: '', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    expect(screen.getByRole('navigation', { name: 'Pagination' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Previous' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByRole('button', { name: 'Next' })).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('renders a hostile name as text rather than as markup', () => {
    const { container } = render(
      <ClientDirectory
        page={{
          ...CLIENT_PAGE,
          clients: [
            {
              ...CLIENT_PAGE.clients[0]!,
              fullName: '<img src=x onerror="alert(1)">',
              villageArea: '<script>alert(2)</script>',
            },
          ],
        }}
        filter={{ query: '', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    // React escapes interpolated text. The payload must appear as characters
    // on the page and not as elements in the tree.
    expect(container.querySelector('img[onerror]')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
  });
});

/** One registered client, for the tests that need an edit form. */
const CLIENT_DETAIL: ClientDetail = {
  id: '11111111-2222-4333-8444-555555555555',
  clientNumber: 'CL-0001',
  fullName: 'Nakato Beatrice',
  phone: '+256771234567',
  villageArea: 'Kalerwe',
  district: 'Kampala',
  status: 'active',
  registeredAt: '2026-01-05',
  hasPortalLogin: false,
  sex: 'female',
  dateOfBirth: '1990-05-12',
  alternativePhone: null,
  occupation: 'Trader',
  businessType: 'Produce',
  photoPath: null,
  statusReason: null,
  statusChangedAt: null,
  notes: null,
  profileId: null,
  createdAt: '2026-01-05T08:00:00Z',
  updatedAt: '2026-01-05T08:00:00Z',
  profileIncomplete: false,
  missingDetails: [],
};

describe('the online account panel on a client record', () => {
  const BASE = {
    clientId: CLIENT_DETAIL.id,
    clientName: CLIENT_DETAIL.fullName,
    clientPhone: CLIENT_DETAIL.phone,
  };

  const SIGNED_IN = {
    hasAccount: true,
    hasLogin: true,
    profileId: '99999999-2222-4333-8444-555555555555',
    phone: '+256771234567',
    fullName: 'Nakato Beatrice',
    status: 'active',
    mustChangePassword: false,
    passwordSetAt: '2026-11-02T09:00:00Z',
    lastSignInAt: '2026-12-01T06:30:00Z',
    createdAt: '2026-11-02T08:00:00Z',
  };

  const NO_ACCOUNT = {
    ...SIGNED_IN,
    hasAccount: false,
    hasLogin: false,
    profileId: null,
    phone: null,
    fullName: null,
    status: null,
    mustChangePassword: false,
    passwordSetAt: null,
    lastSignInAt: null,
    createdAt: null,
  };

  it('says plainly when a customer has no account, and offers to create one', () => {
    render(<OnlineAccountPanel {...BASE} account={NO_ACCOUNT} canCreate canManage />);

    expect(screen.getByText(/has no online account/)).toBeTruthy();
    expect(screen.getByLabelText(/Phone number for signing in/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create online account' })).toBeTruthy();
  });

  it('offers no controls to somebody without the capability', () => {
    render(
      <OnlineAccountPanel
        {...BASE}
        account={NO_ACCOUNT}
        canCreate={false}
        canManage={false}
      />,
    );

    expect(screen.queryByLabelText(/Temporary password/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Create online account/ })).toBeNull();
    expect(screen.getByText(/needs permission you do not have/)).toBeTruthy();
  });

  it('offers to finish a provisioning that stopped half way', () => {
    // §6. The customer record stands and the retry completes the account
    // rather than creating a second one.
    render(
      <OnlineAccountPanel
        {...BASE}
        account={{ ...SIGNED_IN, hasLogin: false }}
        canCreate
        canManage
      />,
    );

    expect(screen.getByText(/started but never finished/i)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Finish the online account' }),
    ).toBeTruthy();
  });

  it('reports the state of a working account without showing a credential', () => {
    const { container } = render(
      <OnlineAccountPanel {...BASE} account={SIGNED_IN} canCreate canManage />,
    );

    expect(screen.getByText('Signs in with')).toBeTruthy();
    // Twice: the fact in the summary list, and the heading of the switch
    // that changes it.
    expect(screen.getAllByText('Online access').length).toBe(2);
    expect(screen.getByText('Last signed in')).toBeTruthy();

    // §5: never display existing passwords. There is nothing to display —
    // the database function returns no credential and no hash — and the only
    // password control on the panel is an empty box for issuing a new one.
    for (const input of container.querySelectorAll('input[type="password"]')) {
      expect((input as HTMLInputElement).value).toBe('');
    }
  });

  it('describes turning access off as a suspension, not a deletion', () => {
    render(<OnlineAccountPanel {...BASE} account={SIGNED_IN} canCreate canManage />);

    expect(screen.getByRole('button', { name: 'Turn online access off' })).toBeTruthy();
    expect(screen.getByText(/history are not affected/)).toBeTruthy();
  });

  it('offers to turn access back on for a deactivated customer', () => {
    render(
      <OnlineAccountPanel
        {...BASE}
        account={{ ...SIGNED_IN, status: 'inactive' }}
        canCreate
        canManage
      />,
    );

    expect(screen.getByRole('button', { name: 'Turn online access on' })).toBeTruthy();
    expect(screen.getByText(/password is unchanged/)).toBeTruthy();
  });

  it('leaves a suspended account to the Owner', () => {
    render(
      <OnlineAccountPanel
        {...BASE}
        account={{ ...SIGNED_IN, status: 'suspended' }}
        canCreate
        canManage
      />,
    );

    expect(
      screen.getByText(/Only the Owner or Administrator can restore it/),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Turn online access/ })).toBeNull();
  });

  it('withholds the reset and the switch from somebody who may not manage one', () => {
    render(
      <OnlineAccountPanel
        {...BASE}
        account={SIGNED_IN}
        canCreate={false}
        canManage={false}
      />,
    );

    expect(screen.queryByLabelText(/New temporary password/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Turn online access/ })).toBeNull();
  });
});

describe('the client registration form', () => {
  it('groups its fields, each group announced to assistive technology', () => {
    render(<ClientForm canRecordNin canUploadDocuments />);

    // A `fieldset` with a `legend` is what tells a screen reader these
    // controls belong together, so "NIN" is heard as "Identification, NIN".
    for (const group of [
      'Personal information',
      'Identification',
      'Location',
      'Work',
      'Photograph and documents',
      'Notes',
    ]) {
      expect(screen.getByRole('group', { name: group }), group).toBeTruthy();
    }
  });

  it('labels every control', () => {
    render(<ClientForm canRecordNin canUploadDocuments />);

    for (const label of [
      'Full name',
      'Sex',
      'Date of birth',
      'Phone number',
      'Alternative phone',
      'National Identification Number',
      'Village or area',
      'District',
      'Occupation',
      'Business type',
      'Photograph',
      'Identification document',
      'Notes',
    ]) {
      expect(screen.getByLabelText(new RegExp(label)), label).toBeTruthy();
    }
  });

  it('marks required fields in a way that is announced, not only drawn', () => {
    const { container } = render(<ClientForm canRecordNin canUploadDocuments />);

    // An asterisk alone is `aria-hidden`; the screen-reader text is what
    // carries the meaning.
    expect(container.querySelectorAll('.sr-only').length).toBeGreaterThan(3);
    expect(screen.getByLabelText(/Full name/)).toHaveProperty('required', true);
  });

  it('hides the identification section from somebody who may not record one', () => {
    render(<ClientForm canRecordNin={false} canUploadDocuments={false} />);

    // Not merely cosmetic: the policy on `client_identities` would refuse the
    // insert, so offering the field would be offering work that cannot save.
    expect(screen.queryByRole('group', { name: 'Identification' })).toBeNull();
    expect(screen.queryByLabelText(/National Identification Number/)).toBeNull();
  });

  it('hides the upload section from somebody without the documents capability', () => {
    render(<ClientForm canRecordNin canUploadDocuments={false} />);

    expect(screen.queryByLabelText('Photograph')).toBeNull();
  });

  it('offers the online account only to somebody who may create one', () => {
    render(<ClientForm canRecordNin canUploadDocuments />);
    expect(screen.queryByRole('group', { name: 'Online account' })).toBeNull();

    render(<ClientForm canRecordNin canUploadDocuments canCreateLogin />);
    expect(screen.getByRole('group', { name: 'Online account' })).toBeTruthy();
  });

  it('keeps the online account optional and its box clear', () => {
    render(<ClientForm canRecordNin canUploadDocuments canCreateLogin />);

    const box = screen.getByLabelText(/Create online account for this customer/);
    expect(box).toHaveProperty('checked', false);

    // §3. Nothing below the box exists until it is ticked, so an officer
    // registering a customer who does not want a login reads one line and
    // moves on.
    expect(screen.queryByLabelText(/Phone number for signing in/)).toBeNull();
    expect(screen.queryByLabelText(/Temporary password/)).toBeNull();
  });

  it('asks for a sign-in number and a temporary password once it is ticked', async () => {
    const { default: userEvent } = await import('@testing-library/user-event');
    render(<ClientForm canRecordNin canUploadDocuments canCreateLogin />);

    await userEvent.click(
      screen.getByLabelText(/Create online account for this customer/),
    );

    expect(screen.getByLabelText(/Phone number for signing in/)).toBeTruthy();
    const password = screen.getByLabelText(/Temporary password/);
    // Masked by default, with its own show/hide control: staff type long
    // passwords at a counter and need to be able to check them.
    expect(password).toHaveProperty('type', 'password');
  });

  it('does not offer to edit the login from the client edit form', () => {
    render(
      <ClientForm
        client={CLIENT_DETAIL}
        canRecordNin={false}
        canUploadDocuments={false}
        canCreateLogin
      />,
    );

    // An existing customer's account is managed from their own page, where the
    // state of it can be shown. An edit form that offered to create one would
    // be offering it without knowing whether they already have one.
    expect(screen.queryByRole('group', { name: 'Online account' })).toBeNull();
  });

  it('accepts no SVG upload', () => {
    render(<ClientForm canRecordNin canUploadDocuments />);

    const photo = screen.getByLabelText('Photograph');
    const accept = photo.getAttribute('accept') ?? '';

    // An SVG is a document that can carry script. The `accept` attribute is a
    // courtesy; the server checks the magic bytes.
    expect(accept).not.toContain('svg');
    expect(accept).toContain('image/jpeg');
  });

  it('turns off the browser’s own validation bubbles', () => {
    const { container } = render(<ClientForm canRecordNin canUploadDocuments />);

    // They cannot be styled, are announced inconsistently, and would show a
    // message that disagrees with the server's.
    expect(container.querySelector('form')?.hasAttribute('noValidate')).toBe(true);
  });

  it('sets multipart encoding, without which the files never arrive', () => {
    const { container } = render(<ClientForm canRecordNin canUploadDocuments />);

    expect(container.querySelector('form')?.getAttribute('enctype')).toBe(
      'multipart/form-data',
    );
  });

  it('explains the phone format rather than rejecting silently', () => {
    render(<ClientForm canRecordNin canUploadDocuments />);

    expect(screen.getByText(/07xx xxx xxx, or \+256/)).toBeTruthy();
  });

  it('says the minimum age up front', () => {
    render(<ClientForm canRecordNin canUploadDocuments />);

    expect(screen.getByText(/at least 18/)).toBeTruthy();
  });
});

describe('client remarks', () => {
  const REMARKS: readonly ClientRemark[] = [
    {
      id: 'aaaaaaaa-1111-4111-8111-111111111111',
      body: 'Payment was two weeks late in March.',
      category: 'payment_concern',
      authorLabel: 'Aisha Nakato',
      createdAt: '2026-09-10T06:30:00Z',
      retractsRemarkId: null,
      retracted: true,
    },
    {
      id: 'bbbbbbbb-2222-4222-8222-222222222222',
      body: 'Recorded against the wrong client.',
      category: 'retraction',
      authorLabel: 'Aisha Nakato',
      createdAt: '2026-09-11T06:30:00Z',
      retractsRemarkId: 'aaaaaaaa-1111-4111-8111-111111111111',
      retracted: false,
    },
  ];

  it('warns that a remark is permanent before one is written', () => {
    render(
      <ClientRemarks
        clientId="0f8fad5b-d9cb-469f-a165-70867728950e"
        remarks={[]}
        canCreate
      />,
    );

    // Somebody about to write something permanent should know it is
    // permanent. Hiding that would be the unkind choice.
    expect(screen.getByText(/cannot be\s+edited or deleted/)).toBeTruthy();
  });

  it('offers no edit or delete control, because none exists', () => {
    render(
      <ClientRemarks
        clientId="0f8fad5b-d9cb-469f-a165-70867728950e"
        remarks={REMARKS}
        canCreate
      />,
    );

    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
  });

  it('shows a withdrawn remark struck through, with the withdrawal beneath', () => {
    const { container } = render(
      <ClientRemarks
        clientId="0f8fad5b-d9cb-469f-a165-70867728950e"
        remarks={REMARKS}
        canCreate
      />,
    );

    // Hiding a withdrawn remark would make the history look like it never
    // happened, which is the opposite of what an append-only table is for.
    expect(screen.getByText('Withdrawn')).toBeTruthy();
    expect(container.querySelector('.line-through')).toBeTruthy();
    expect(screen.getByText(/Recorded against the wrong client/)).toBeTruthy();
  });

  it('does not list a retraction as an event of its own', () => {
    render(
      <ClientRemarks
        clientId="0f8fad5b-d9cb-469f-a165-70867728950e"
        remarks={REMARKS}
        canCreate
      />,
    );

    // Two rows for one event reads as two events.
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(1);
  });

  it('hides the compose form from somebody who may only read', () => {
    render(
      <ClientRemarks
        clientId="0f8fad5b-d9cb-469f-a165-70867728950e"
        remarks={REMARKS}
        canCreate={false}
      />,
    );

    expect(screen.queryByLabelText(/^Remark/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Withdraw/ })).toBeNull();
  });

  it('renders a hostile remark body as text', () => {
    const { container } = render(
      <ClientRemarks
        clientId="0f8fad5b-d9cb-469f-a165-70867728950e"
        remarks={[
          {
            ...REMARKS[0]!,
            body: '<img src=x onerror="alert(1)">',
            retracted: false,
          },
        ]}
        canCreate
      />,
    );

    expect(container.querySelector('img[onerror]')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
  });

  it('preserves the line breaks a person typed, without using raw HTML', () => {
    const { container } = render(
      <ClientRemarks
        clientId="0f8fad5b-d9cb-469f-a165-70867728950e"
        remarks={[{ ...REMARKS[0]!, body: 'Line one\nLine two', retracted: false }]}
        canCreate
      />,
    );

    // `whitespace-pre-wrap` rather than replacing newlines with `<br>` via
    // `dangerouslySetInnerHTML`, which is how this is usually got wrong.
    expect(container.querySelector('.whitespace-pre-wrap')).toBeTruthy();
  });

  it('says so plainly when there are none', () => {
    render(
      <ClientRemarks
        clientId="0f8fad5b-d9cb-469f-a165-70867728950e"
        remarks={[]}
        canCreate={false}
      />,
    );

    expect(screen.getByText('No remarks have been recorded.')).toBeTruthy();
  });
});

describe('the guarantor directory', () => {
  const GUARANTOR_PAGE: GuarantorPage = {
    guarantors: [
      {
        id: 'cccccccc-3333-4333-8333-333333333333',
        fullName: 'Okello John',
        phone: '+256781234567',
        location: 'Bweyogerere',
        occupation: 'Teacher',
        createdAt: '2026-09-01T06:30:00Z',
        activeClientCount: 3,
      },
    ],
    page: 1,
    hasMore: false,
  };

  it('shows how many clients each guarantor stands for', () => {
    render(<GuarantorDirectory page={GUARANTOR_PAGE} query="" />);

    // The number that matters when deciding whether to accept them again. It
    // is invisible if the same person has been entered three times.
    expect(screen.getByText('3 clients')).toBeTruthy();
  });

  it('uses the singular for one client', () => {
    render(
      <GuarantorDirectory
        page={{
          ...GUARANTOR_PAGE,
          guarantors: [{ ...GUARANTOR_PAGE.guarantors[0]!, activeClientCount: 1 }],
        }}
        query=""
      />,
    );

    expect(screen.getByText('1 client')).toBeTruthy();
  });

  it('says so when a guarantor stands for nobody', () => {
    render(
      <GuarantorDirectory
        page={{
          ...GUARANTOR_PAGE,
          guarantors: [{ ...GUARANTOR_PAGE.guarantors[0]!, activeClientCount: 0 }],
        }}
        query=""
      />,
    );

    expect(screen.getByText('No clients')).toBeTruthy();
  });

  it('shows no identification number', () => {
    const { container } = render(<GuarantorDirectory page={GUARANTOR_PAGE} query="" />);

    expect(container.textContent).not.toMatch(/C[MF]\d{8}/);
  });

  it('points somebody at the client page to register one', () => {
    render(
      <GuarantorDirectory
        page={{ guarantors: [], page: 1, hasMore: false }}
        query="zzz"
      />,
    );

    expect(screen.getByText(/registered from a client/)).toBeTruthy();
  });
});

/**
 * The registration screen, and the one control that broke production.
 *
 * On 17 December the counter was offered a photograph field it had no
 * capability to use: the storage policy refused the object, the record was
 * written without it, and the screen said "… is registered, but: That file
 * could not be saved. Please try again." The operator tried again, and the
 * register gained a second copy of the same person. The field is the defect,
 * so the field is what is asserted here.
 */
describe('the guarantor registration form', () => {
  it('offers no photograph field to somebody who may not upload one', () => {
    render(<GuarantorForm canRecordNin={false} canUploadPhoto={false} />);

    // Not merely hidden: absent, so nothing is submitted and no message about
    // a file is ever produced.
    expect(screen.queryByLabelText('Photograph')).toBeNull();
    expect(document.querySelector('input[name="photo"]')).toBeNull();
    expect(screen.queryByText(/Up to 5 MB/)).toBeNull();
  });

  it('offers it to somebody who may', () => {
    render(<GuarantorForm canRecordNin={false} canUploadPhoto />);

    expect(screen.getByLabelText('Photograph')).toBeTruthy();
    expect(document.querySelector('input[name="photo"]')).toBeTruthy();
  });

  it('defaults to withholding it, so a caller that forgets the prop is safe', () => {
    render(<GuarantorForm canRecordNin={false} />);

    expect(document.querySelector('input[name="photo"]')).toBeNull();
  });

  it('withholds the identification field on the same principle', () => {
    render(<GuarantorForm canRecordNin={false} canUploadPhoto />);

    expect(screen.queryByLabelText(/National Identification Number/)).toBeNull();
  });

  it('still collects everything a registration needs without either', () => {
    render(<GuarantorForm canRecordNin={false} canUploadPhoto={false} />);

    // A guarantor registered without a photograph is a complete record. If
    // this ever stops being true, the message the counter saw becomes correct
    // and the fix becomes wrong.
    for (const label of ['Full name', 'Phone number', 'Location']) {
      expect(screen.getByLabelText(new RegExp(`^${label}`)), label).toBeTruthy();
    }
  });

  it('no longer asks the six that no rule reads', () => {
    render(<GuarantorForm canRecordNin canUploadPhoto />);

    for (const label of [
      'Sex',
      'Date of birth',
      'Alternative phone',
      'District',
      'Occupation',
      'Employer',
    ]) {
      expect(screen.queryByLabelText(new RegExp(`^${label}`)), label).toBeNull();
    }
  });
});

/**
 * The retry path, which is the half of the failure nobody could work around:
 * there was no control anywhere that attached a photograph to a guarantor who
 * already existed.
 */
describe('the guarantor photograph panel', () => {
  const GUARANTOR_ID = 'dddddddd-4444-4444-8444-444444444444';

  it('offers an upload against the existing record', () => {
    render(
      <GuarantorPhotoPanel
        guarantorId={GUARANTOR_ID}
        guarantorName="Okello John"
        hasPhoto={false}
      />,
    );

    expect(screen.getByLabelText('Choose file')).toBeTruthy();
    expect(screen.getByRole('button', { name: /upload photograph/i })).toBeTruthy();

    // The record is named in the submission, so the upload lands on the
    // guarantor who already exists rather than making a new one.
    const hidden = document.querySelector('input[name="guarantorId"]');
    expect(hidden?.getAttribute('value')).toBe(GUARANTOR_ID);
  });

  it('says a record without a photograph is not a failed one', () => {
    render(
      <GuarantorPhotoPanel
        guarantorId={GUARANTOR_ID}
        guarantorName="Okello John"
        hasPhoto={false}
      />,
    );

    expect(screen.getByText(/complete record, not a failed one/)).toBeTruthy();
  });

  it('offers a replacement when one is already on file', () => {
    render(
      <GuarantorPhotoPanel
        guarantorId={GUARANTOR_ID}
        guarantorName="Okello John"
        hasPhoto
      />,
    );

    expect(screen.getByRole('button', { name: /replace photograph/i })).toBeTruthy();
    expect(screen.getByText(/retained for audit purposes/)).toBeTruthy();
  });

  it('renders a guarantor name as text', () => {
    const { container } = render(
      <GuarantorPhotoPanel
        guarantorId={GUARANTOR_ID}
        guarantorName={'<img src=x onerror="alert(1)">'}
        hasPhoto={false}
      />,
    );

    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
  });
});

describe('the client status badge', () => {
  it.each(CLIENT_STATUSES)('names %s in words', (status) => {
    const { container } = render(<ClientStatusBadge status={status} />);

    expect(container.textContent?.length).toBeGreaterThan(0);
    // Never only a colour.
    expect(container.textContent).not.toBe('');
  });

  it('distinguishes a temporary restriction from a standing one', () => {
    const suspended = render(<ClientStatusBadge status="suspended" />);
    const blacklisted = render(<ClientStatusBadge status="blacklisted" />);

    // A suspension is expected to be resolved; a blacklisting is a decision.
    // Showing them identically would flatten a distinction the business cares
    // about.
    expect(suspended.container.innerHTML).not.toBe(blacklisted.container.innerHTML);
  });
});

/**
 * A borrower the paper register carried, missing three of the six details a
 * new loan needs.
 */
const INCOMPLETE_CLIENT: ClientDetail = {
  ...CLIENT_DETAIL,
  sex: null,
  dateOfBirth: null,
  occupation: null,
  profileIncomplete: true,
  missingDetails: ['sex', 'dateOfBirth', 'occupation'],
};

describe('completing a profile the register left short', () => {
  it('says what is missing, before anything is filled in', () => {
    render(<ClientForm client={INCOMPLETE_CLIENT} canRecordNin canUploadDocuments />);

    // The screens said nothing at all about this, so the refusal arrived at
    // submission with a borrower standing at the counter. The form now opens
    // with the list.
    expect(screen.getByText('This profile is incomplete')).toBeTruthy();
    const alert = screen.getByText('This profile is incomplete').closest('div');
    expect(alert?.textContent).toContain('sex');
    expect(alert?.textContent).toContain('date of birth');
    expect(alert?.textContent).toContain('occupation');
  });

  it('does not require the missing fields, so part of it can be saved', () => {
    render(<ClientForm client={INCOMPLETE_CLIENT} canRecordNin canUploadDocuments />);

    // A borrower who remembers their occupation but must bring their date of
    // birth tomorrow should not be turned away twice. `required` here would
    // make the browser refuse the save the officer can actually make.
    for (const label of ['Sex', 'Date of birth', 'Occupation']) {
      expect(
        screen.getByLabelText<HTMLInputElement>(label, { exact: false }).required,
      ).toBe(false);
    }
  });

  it('still requires every field when the profile is complete', () => {
    render(<ClientForm client={CLIENT_DETAIL} canRecordNin canUploadDocuments />);

    // The relaxation is for completing a record the register left short, not a
    // general licence to save a half-filled client. A complete profile cannot
    // be emptied through this form.
    expect(
      screen.getByLabelText<HTMLInputElement>('Date of birth', { exact: false }).required,
    ).toBe(true);
  });

  it('still requires every field when registering somebody new', () => {
    render(<ClientForm canRecordNin canUploadDocuments />);

    expect(
      screen.getByLabelText<HTMLInputElement>('Date of birth', { exact: false }).required,
    ).toBe(true);
    expect(screen.queryByText('This profile is incomplete')).toBeNull();
  });
});

describe('finding the borrowers who cannot be given a loan', () => {
  const INCOMPLETE_PAGE: ClientPage = {
    ...CLIENT_PAGE,
    clients: [
      { ...CLIENT_PAGE.clients[0]!, profileIncomplete: true },
      CLIENT_PAGE.clients[1]!,
    ],
  };

  it('marks the rows whose profile is short', () => {
    render(
      <ClientDirectory
        page={INCOMPLETE_PAGE}
        filter={{ query: '', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    // Said on the row, because the officer's question at the counter is which
    // record to open — not which of the six details is missing, which is on
    // the client's own page.
    expect(
      screen.getAllByText('Profile incomplete — no new loan').length,
    ).toBeGreaterThan(0);
  });

  it('offers the filter that finds them all', () => {
    render(
      <ClientDirectory
        page={CLIENT_PAGE}
        filter={{ query: '', status: '', profile: '' }}
        permissions={[]}
      />,
    );

    // Forty-one of the register's borrowers are in this state. Without a
    // filter the only way to find them was to open each record in turn, which
    // is why nobody did.
    const select = screen.getByLabelText<HTMLSelectElement>('Profile');
    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      '',
      'incomplete',
    ]);
  });
});
