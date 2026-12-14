import { ClientLoanSummary } from '@/components/clients/client-loan-summary';
import { contextCan } from '@/lib/auth/context';
import { guardClientDetail } from '@/lib/clients/detail-context';
import type { ClientDetailParams } from '@/lib/clients/detail-routes';
import { listClientLoans } from '@/lib/data/reports';
import type { ParamRecord } from '@/lib/reports/filters';

export const metadata = { title: 'Client Loans' };

export default async function LoansPage({
  params,
  searchParams,
}: {
  readonly params: ClientDetailParams;
  readonly searchParams: Promise<ParamRecord>;
}) {
  const { clientId } = await params;
  const { context } = await guardClientDetail(clientId, 'loans');
  const [loans, filters] = await Promise.all([
    // The client file is where a correction is audited, so a withdrawn
    // agreement is listed here. `ClientLoanSummary` keeps it out of every
    // total, which is the part that must not count it twice.
    listClientLoans(clientId, { strict: true, includeWithdrawn: true }),
    searchParams,
  ]);

  return (
    <ClientLoanSummary
      loans={loans}
      filters={filters}
      canSeeSchedule={contextCan(context, 'schedules:view')}
    />
  );
}
