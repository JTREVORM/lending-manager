import { BadgeCheck } from 'lucide-react';

import { RegisterPage } from '@/components/ui/register-page';
import { AgencyReadError } from '@/components/agency/read-failure';

import { AgencyTransactionRegister } from '@/components/agency/transaction-register';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { getAgencyTransactions, getCategoriesForModule } from '@/lib/data/agency';
import { AGENCY_MODULE_META, readAgencyModule } from '@/lib/agency/modules';

type SearchParams = Record<string, string | string[] | undefined>;

export async function generateMetadata({
  searchParams,
}: {
  readonly searchParams: Promise<SearchParams>;
}): Promise<{ readonly title: string }> {
  const agencyModule = readAgencyModule(await searchParams);
  return {
    title:
      agencyModule === null
        ? 'Pending verification'
        : `${AGENCY_MODULE_META[agencyModule].label} — pending verification`,
  };
}

/**
 * What is waiting for a second officer.
 *
 * Everyone with `agency:reports` can see the queue; only a manager can act on
 * it, and never on their own entry. The note below says so to the officer who
 * cannot act, rather than presenting an empty-looking screen.
 *
 * ## Why it narrows by module
 *
 * Phase 6 §6.1 lists Pending verification as a section of each module, and a
 * queue is only a queue if it is the one the officer is responsible for. The
 * Agent Banking queue therefore carries that module's `provider_category`
 * values and holds no Mobile Money entry, and the Mobile Money queue holds no
 * bank's. Unscoped — `/agency/pending` with no module — it is the whole
 * counter, as it was before this phase.
 */
async function AgencyPendingPage({
  searchParams,
}: {
  readonly searchParams: Promise<SearchParams>;
}) {
  const context = await guardPermission(ROUTES.agencyPending, 'agency:reports');
  const agencyModule = readAgencyModule(await searchParams);
  const categories = await getCategoriesForModule(agencyModule);

  const rows = await getAgencyTransactions({
    statuses: ['awaiting_verification', 'returned'],
    limit: 100,
    ...(categories === null ? {} : { categories }),
  });

  const canVerify = contextCan(context, 'agency:verify');

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        eyebrow={
          agencyModule === null ? 'Agency' : AGENCY_MODULE_META[agencyModule].label
        }
        icon={BadgeCheck}
        title="Pending verification"
        description="Recorded at the counter and waiting for a second officer to post it."
        back={{ href: ROUTES.agency, label: 'Agency Services' }}
      />

      {canVerify ? (
        <Alert tone="info">
          Open a transaction to verify or return it. You cannot verify one you recorded
          yourself — the database refuses it, whoever you are.
        </Alert>
      ) : (
        <Alert tone="info">
          You can see this queue but not act on it: verification is a manager&rsquo;s, and
          it is what writes the journal.
        </Alert>
      )}

      {rows.ok ? (
        <AgencyTransactionRegister
          rows={rows.rows}
          caption="Agency transactions awaiting verification or returned for correction"
          emptyMessage="Nothing is waiting."
        />
      ) : (
        <AgencyReadError failure={rows} />
      )}
    </div>
  );
}

/*
 * The register layout.
 *
 * `RegisterPage` recomposes what this page returns into the shape every
 * register in the application now shares — banner, page-scoped counts, then
 * one panel holding the actions, the filters, the table, the count and the
 * pagination. It is applied here, around the page's own output, rather than
 * inside the return above: the page keeps deciding what it shows, who may see
 * it and what it queries, and this decides only how those parts are arranged.
 */
export default async function AgencyPendingPageRegister(
  props: Parameters<typeof AgencyPendingPage>[0],
) {
  return <RegisterPage>{await AgencyPendingPage(props)}</RegisterPage>;
}
