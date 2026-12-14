import {
  ArrowLeft,
  CreditCard,
  Ellipsis,
  MapPin,
  Pencil,
  Phone,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { ClientDetailNav } from '@/components/clients/client-detail-nav';
import { ClientPortrait } from '@/components/clients/client-portrait';
import { ClientStatusBadge } from '@/components/clients/client-status-badge';
import { Alert } from '@/components/ui/alert';
import { PhoneValue } from '@/components/ui/data-value';
import { ActionLink } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import {
  canManageClientStatus,
  guardClientDetail,
  readClientIdentity,
  readClientPhoto,
} from '@/lib/clients/detail-context';
import {
  CLIENT_DETAIL_TABS,
  clientDetailHref,
  type ClientDetailParams,
} from '@/lib/clients/detail-routes';
import {
  CLIENT_STATUS_LABELS,
  describeMissingDetails,
  formatClientLocation,
  formatRecordedDate,
  maskNin,
} from '@/lib/domain/client';

export default async function ClientDetailsLayout({
  params,
  children,
}: {
  readonly params: ClientDetailParams;
  readonly children: ReactNode;
}) {
  const { clientId } = await params;
  const { context, client } = await guardClientDetail(clientId);
  const canSeeNin = contextCan(context, 'clients:view_nin');
  const [identity, photoUrl] = await Promise.all([
    canSeeNin ? readClientIdentity(clientId) : null,
    readClientPhoto(client.photoPath),
  ]);
  const visible = CLIENT_DETAIL_TABS.filter(({ permission }) =>
    contextCan(context, permission),
  ).map(({ segment }) => segment);
  const canManageStatus = canManageClientStatus(context);

  return (
    <div className="min-w-0 space-y-5">
      <header className="space-y-3">
        <nav
          aria-label="Breadcrumb"
          className="text-text-muted flex flex-wrap items-center gap-2 text-sm"
        >
          <Link href={ROUTES.clients} className="hover:underline">
            Clients
          </Link>
          {client.status !== 'archived' ? (
            <>
              <span aria-hidden="true">/</span>
              <Link
                href={`${ROUTES.clients}/${client.status}`}
                className="hover:underline"
              >
                {CLIENT_STATUS_LABELS[client.status]} Clients
              </Link>
            </>
          ) : null}
          <span aria-hidden="true">/</span>
          <span aria-current="page" className="text-text font-medium">
            Client Details
          </span>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-text flex items-center gap-2 text-2xl font-bold sm:text-3xl">
            <Users aria-hidden="true" className="text-accent size-7 shrink-0" /> Client
            Details
          </h1>
          <div className="flex flex-wrap items-center gap-2 [&_a]:min-h-11 [&_a]:px-3 [&_a]:text-sm sm:[&_a]:min-h-10 sm:[&_a]:px-4">
            <ActionLink href={ROUTES.clients} variant="secondary">
              <ArrowLeft aria-hidden="true" /> Back to Clients
            </ActionLink>
            {contextCan(context, 'clients:update') ? (
              <ActionLink href={`${clientDetailHref(clientId)}/edit`}>
                <Pencil aria-hidden="true" /> Edit Client
              </ActionLink>
            ) : null}
            {canManageStatus ? (
              <details className="relative">
                <summary
                  aria-label="Additional client actions"
                  className="border-border bg-surface hover:bg-surface-hover flex min-h-11 w-11 cursor-pointer list-none items-center justify-center rounded-md border shadow-xs [&::-webkit-details-marker]:hidden"
                >
                  <Ellipsis aria-hidden="true" className="size-5" />
                </summary>
                <div className="border-border bg-surface absolute right-0 z-10 mt-1 w-max rounded-md border p-1 shadow-md">
                  <Link
                    href={`${clientDetailHref(clientId, 'profile')}#client-status`}
                    className="hover:bg-surface-hover flex min-h-11 items-center rounded px-3 text-sm"
                  >
                    Manage client status
                  </Link>
                </div>
              </details>
            ) : null}
          </div>
        </div>
      </header>

      <section
        aria-label="Client summary"
        className="relative isolate flex min-w-0 flex-wrap items-center gap-4 overflow-hidden rounded-xl bg-linear-to-r from-[#0b2b57] to-[#0759b7] p-4 text-white sm:flex-nowrap sm:gap-6 sm:p-5"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -bottom-28 -z-10 h-64 w-80 rotate-[-29deg] rounded-[45%] border-t-32 border-[#3ca9f3]/45 bg-[#2586db]/40"
        />
        <ClientPortrait
          name={client.fullName}
          url={photoUrl}
          className="h-24 w-22 shrink-0 overflow-hidden rounded-xl border-2 border-white/80 sm:h-33 sm:w-29"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="text-xl font-bold [overflow-wrap:anywhere] sm:text-3xl">
              {client.fullName}
            </h2>
            <ClientStatusBadge status={client.status} />
          </div>
          <p className="mt-1 font-mono text-sm [overflow-wrap:anywhere] text-blue-50 sm:text-base">
            {client.clientNumber}
          </p>
          <ul className="mt-3 flex min-w-0 flex-wrap gap-x-5 gap-y-2 text-sm text-blue-50">
            <li className="flex min-w-0 items-center gap-2">
              <Phone aria-hidden="true" className="size-[18px] shrink-0" />
              <span className="sr-only">Primary phone</span>
              <PhoneValue
                value={client.phone}
                placeholder="Not provided"
                className="text-inherit"
              />
            </li>
            <li className="flex min-w-0 items-center gap-2">
              <CreditCard aria-hidden="true" className="size-[18px] shrink-0" />
              <span className="sr-only">National Identification Number</span>
              {!canSeeNin
                ? 'Restricted'
                : identity?.nin
                  ? maskNin(identity.nin)
                  : 'Not provided'}
            </li>
            <li className="flex min-w-0 items-center gap-2">
              <MapPin aria-hidden="true" className="size-[18px] shrink-0" />
              <span className="sr-only">Location</span>
              <span className="[overflow-wrap:anywhere]">
                {formatClientLocation(client.villageArea, client.district) ??
                  'Not provided'}
              </span>
            </li>
          </ul>
        </div>
      </section>

      <ClientDetailNav clientId={client.id} visible={visible} />

      {/*
        F6. A file that is not a person.

        It is kept, rather than deleted, because twenty-six tables that name a
        client refuse UPDATE — payments, savings transactions, memberships,
        fines, journal entries, every snapshot — so the history written against
        this record cannot be moved onto the survivor and is read through this
        pointer instead. An officer who arrives here from an old receipt or a
        search needs to be told that, and told where the person is now.
      */}
      {client.mergedInto !== null && client.mergedInto !== undefined ? (
        <Alert tone="warning" title="This file is a duplicate that has been merged">
          <p>
            It was found to be the same person as{' '}
            <Link
              href={`/clients/${client.mergedInto.clientId}/profile`}
              className="font-semibold underline"
            >
              {client.mergedInto.clientNumber}
            </Link>
            {client.mergedInto.mergedAt
              ? ` on ${formatRecordedDate(client.mergedInto.mergedAt)}`
              : ''}
            . Make any change on that record, not this one.
          </p>
          {client.mergedInto.reason !== null ? (
            <p className="mt-2">{client.mergedInto.reason}</p>
          ) : null}
          <p className="mt-2">
            The repayments, savings, membership and journal entries recorded against this
            file are still here and still count. They name the file they were written
            against, which is why it is kept.
          </p>
        </Alert>
      ) : null}

      {client.status === 'blacklisted' || client.status === 'suspended' ? (
        <Alert tone={client.status === 'blacklisted' ? 'danger' : 'warning'}>
          <strong>This client is {client.status}.</strong>{' '}
          {client.statusReason ?? 'No reason was recorded.'}
          {client.statusChangedAt
            ? ` (${formatRecordedDate(client.statusChangedAt)})`
            : ''}
        </Alert>
      ) : null}

      {/*
        A profile a new loan cannot yet be issued against.

        `loans_require_complete_client_profile` refuses a new loan while any of
        the six is missing, and it refuses it at submission, at approval and at
        disbursement — so an officer who does not know could fill in a whole
        application and be stopped at the end of it. Forty-one of the
        forty-eight borrowers carried in from the paper register are in this
        state and nothing anywhere said so, which is how an officer came to
        register a second client record for a borrower rather than complete the
        first.

        Warning rather than danger: nothing is wrong with this borrower. A
        detail the paper register never carried is missing, their repayments
        are unaffected, and the remedy is on the next screen.
      */}
      {client.profileIncomplete && client.status !== 'archived' ? (
        <Alert tone="warning" title="This profile is incomplete">
          <p>
            {client.missingDetails.length === 1
              ? 'One detail is missing: '
              : `${String(client.missingDetails.length)} details are missing: `}
            <strong>{describeMissingDetails(client.missingDetails)}</strong>. This
            borrower cannot be given a new loan until all six are recorded. Repayments on
            existing loans are unaffected.
          </p>
          {contextCan(context, 'clients:update') ? (
            <p className="mt-2">
              <Link
                href={`${ROUTES.clients}/${client.id}/edit`}
                className="text-accent font-medium underline-offset-2 hover:underline"
              >
                Complete the profile
              </Link>{' '}
              — what is known can be saved now and the rest added later.
            </p>
          ) : null}
        </Alert>
      ) : null}

      {children}
    </div>
  );
}
