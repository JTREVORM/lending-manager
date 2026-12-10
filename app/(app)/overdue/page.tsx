import { AlertTriangle } from 'lucide-react';
import { RegisterPage } from '@/components/ui/register-page';
import { OverdueList } from '@/components/delinquency/overdue-list';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getCompanyBranding } from '@/lib/data/company';
import { countByDelinquencyState, listDelinquentLoans } from '@/lib/data/delinquency';
import { businessToday } from '@/lib/domain/datetime';
import { isDelinquencyState, type DelinquencyState } from '@/lib/domain/delinquency';

export const metadata = { title: 'Overdue' };

/**
 * The overdue list.
 *
 * ## Why this route has its own capability
 *
 * `delinquency:view`, checked by `guardPermission` against the route map.
 * Phase 3 shipped `/clients` behind `dashboard:view` and Phase 6 found the
 * same defect on `/payments`; a route that lists every borrower who is behind
 * on a payment is not a route to make that mistake on a third time.
 *
 * The guard is not the only control — the policies on `loans`, `clients` and
 * `loan_penalties` decide which rows the view returns, and they would refuse a
 * caller who reached the data another way. But a borrower who followed a link
 * here should be turned away at the door rather than shown an empty table.
 *
 * ## Nothing is materialised by loading this page
 *
 * A loan past its grace deadline shows its pending penalty as pending. The
 * charge is written to the ledger by the next transaction that touches the
 * loan — `post_payment` materialises it before reading any balance — because a
 * page load is a read, and a read that wrote financial records would be a
 * surprise nobody asked for. The figures here are honest about which charges
 * exist and which are due to be made.
 */
async function OverduePage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardPermission(ROUTES.overdue, 'delinquency:view');

  const params = await searchParams;

  const single = (key: string): string | undefined => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };

  const rawState = single('state');
  const states: readonly DelinquencyState[] | undefined =
    rawState !== undefined && rawState !== 'all' && isDelinquencyState(rawState)
      ? [rawState]
      : undefined;

  const rawDays = Number(single('days'));
  const minDaysPastDue = Number.isInteger(rawDays) && rawDays > 0 ? rawDays : undefined;

  const rawPage = Number(single('page'));
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;

  const [{ loans, hasMore }, counts, { branding }] = await Promise.all([
    listDelinquentLoans({
      states,
      minDaysPastDue,
      query: single('query'),
      page,
    }),
    countByDelinquencyState(),
    getCompanyBranding(),
  ]);

  const today = businessToday(new Date(), branding.timezone);

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Delinquency"
        icon={AlertTriangle}
        title="Overdue"
        description="What is due now, how late it is, and whether a charge applies. Settled loans are not listed."
      />

      <OverdueList
        loans={loans}
        page={page}
        hasMore={hasMore}
        counts={counts}
        businessDate={today}
      />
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
export default async function OverduePageRegister(
  props: Parameters<typeof OverduePage>[0],
) {
  return <RegisterPage>{await OverduePage(props)}</RegisterPage>;
}
