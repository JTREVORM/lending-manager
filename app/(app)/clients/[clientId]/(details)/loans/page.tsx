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
    listClientLoans(clientId, { strict: true }),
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
