import { Smartphone } from 'lucide-react';

import { RegisterPage } from '@/components/ui/register-page';
import { AgencyReadError } from '@/components/agency/read-failure';

import {
  FloatStatementForm,
  FloatStatementRegister,
} from '@/components/agency/reconciliation-forms';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { getAgencyFloatBalances, getAgencyFloatStatements } from '@/lib/data/agency';

export const metadata = { title: 'Electronic float reconciliation' };

/**
 * Agreeing our float with the provider's own figure.
 *
 * The same two-officer shape as the cash count, against a different kind of
 * reading: not what is in the drawer but what the provider's system says the
 * till holds. Every till the officer may see is offered, including a
 * provisional provider's - a provider whose terms are not approved yet can
 * still have float sitting in it, and refusing to reconcile that would leave
 * a real balance unexamined.
 */
async function AgencyFloatReconciliationPage() {
  const context = await guardPermission(ROUTES.agencyFloatCount, 'agency:reconcile');

  const [rows, tills] = await Promise.all([
    getAgencyFloatStatements({ limit: 100 }),
    getAgencyFloatBalances(),
  ]);

  const canAdjust = contextCan(context, 'agency:variance_adjustment');

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        eyebrow="Agency Banking"
        icon={Smartphone}
        title="Electronic float reconciliation"
        description="Compare a provider's statement with the float our books hold."
        back={{ href: ROUTES.agencyFloat, label: 'Float and tills' }}
      />

      <Alert tone="info">
        Enter the provider&rsquo;s figure as it stands, even where it looks wrong. The
        difference is what the reconciliation exists to record; it is not a reason to
        adjust the reading.
      </Alert>

      {/*
        Each half stands or falls on its own read. A form with no tills to
        choose and a register with no rows look the same whether the
        database answered or not, so each says which it was.
      */}
      {tills.ok ? (
        <FloatStatementForm tills={tills.rows} />
      ) : (
        <AgencyReadError failure={tills} />
      )}

      {rows.ok ? (
        <FloatStatementRegister
          rows={rows.rows}
          profileId={context.profileId}
          canAdjust={canAdjust}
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
export default async function AgencyFloatReconciliationPageRegister() {
  return <RegisterPage>{await AgencyFloatReconciliationPage()}</RegisterPage>;
}
