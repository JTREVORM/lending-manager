import { Landmark } from 'lucide-react';

import { RegisterPage } from '@/components/ui/register-page';
import { IncomeRegister } from '@/components/finance/registers';
import { ActionLink, PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { getOtherIncome } from '@/lib/data/finance';

export const metadata = { title: 'Other income' };

/**
 * Fees and income that is not interest or a penalty.
 *
 * Interest and penalty income are deliberately not recordable here: they are
 * written by the lending functions from a payment's own allocation
 * components, and `record_other_income` refuses an account of either kind.
 * Allowing a hand-typed fee into Interest Income would break the Phase 10
 * reconciliation that proves interest income equals interest collected.
 */
async function OtherIncomePage() {
  const context = await guardPermission(ROUTES.otherIncome, 'income:view');
  const rows = await getOtherIncome({ limit: 50 });

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        eyebrow="Financial Ledger"
        icon={Landmark}
        title="Other income"
        description="Fees and other income that is not interest or a penalty."
        back={{ href: ROUTES.finance, label: 'Finance' }}
        primaryAction={
          contextCan(context, 'income:create') ? (
            <ActionLink href={ROUTES.newIncome}>Record income</ActionLink>
          ) : undefined
        }
      />

      <IncomeRegister rows={rows} canReverse={contextCan(context, 'income:create')} />

      {/* Kept: recording recovered principal here would count the same
          money twice. */}
      <p className="text-text-muted text-xs">
        Principal recovered is not income. Interest and penalties collected are, and the
        payment posts them itself.
      </p>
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
export default async function OtherIncomePageRegister() {
  return <RegisterPage>{await OtherIncomePage()}</RegisterPage>;
}
