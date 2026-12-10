import { Landmark } from 'lucide-react';

import { RegisterPage } from '@/components/ui/register-page';
import { AgencyReadError } from '@/components/agency/read-failure';

import { PayableSettlementRegister } from '@/components/agency/settlement-registers';
import { PayableSettlementForm } from '@/components/agency/settlement-forms';
import { Alert } from '@/components/ui/alert';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { Money, MoneyStat } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyTableRow } from '@/components/ui/states';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { getAgencyPayables, getAgencyPayableSettlements } from '@/lib/data/agency';
import { getLedgerAccounts } from '@/lib/data/finance';
import { toUgx } from '@/lib/domain/money';

export const metadata = { title: 'Provider remittances' };

/**
 * Money collected on a provider's behalf, and what has been handed over.
 *
 * Attributed per provider and per branch by `agency_payable_summary`, never
 * from the shared 2200-series accounts: every partner bank posts to 2220, so
 * one bank's collections must never appear to fund another's remittance.
 */
async function AgencyPayablesPage() {
  const context = await guardPermission(ROUTES.agencyPayables, 'agency:reports');

  const [rows, settlements, accounts] = await Promise.all([
    getAgencyPayables(),
    getAgencyPayableSettlements({ limit: 100 }),
    getLedgerAccounts({ cashOnly: true, activeOnly: true }),
  ]);

  const paying = accounts
    .filter((a) => a.cashKind === 'cash_at_hand' || a.cashKind === 'bank')
    .map((a) => ({
      accountId: a.accountId,
      code: a.code,
      name: a.name,
      branchId: a.branchId,
    }));

  const header = (
    <PageHeader
      eyebrow="Agency Banking"
      icon={Landmark}
      title="Provider remittances"
      description="Collected at the counter on somebody else's behalf, and owed out."
      back={{ href: ROUTES.agency, label: 'Agency Services' }}
    />
  );

  // What is owed out drives every figure here and the remittance form's
  // choice of provider. A failed read must not render as "nothing is owed".
  if (!rows.ok) {
    return (
      <div className="min-w-0 space-y-4">
        {header}
        <AgencyReadError failure={rows} />
      </div>
    );
  }

  const collected = rows.rows.reduce((sum, r) => sum + r.collected, 0);
  const remitted = rows.rows.reduce((sum, r) => sum + r.remitted, 0);
  const outstanding = rows.rows.reduce((sum, r) => sum + r.outstanding, 0);

  return (
    <div className="min-w-0 space-y-4">
      {header}

      <div className="grid min-w-0 gap-3 sm:grid-cols-3">
        <MoneyStat
          label="Collected"
          amount={toUgx(collected)}
          note="On providers' behalf"
        />
        <MoneyStat label="Remitted" amount={toUgx(remitted)} note="Handed over" />
        <MoneyStat
          label="Still held"
          amount={toUgx(outstanding)}
          note="Owed out, not ours"
        />
      </div>

      <DataTable caption="Provider payables by provider and branch" stickyHeader>
        <thead>
          <tr>
            <TableHead width="name">Provider</TableHead>
            <TableHead width="ref">Branch</TableHead>
            <TableHead align="numeric" width="money">
              Collected
            </TableHead>
            <TableHead align="numeric" width="money">
              Remitted
            </TableHead>
            <TableHead align="numeric" width="money">
              Reversed
            </TableHead>
            <TableHead align="numeric" width="money">
              Still held
            </TableHead>
          </tr>
        </thead>
        <tbody>
          {rows.rows.length === 0 ? (
            <EmptyTableRow colSpan={6}>
              Nothing has been collected on a provider&rsquo;s behalf at a branch you can
              see.
            </EmptyTableRow>
          ) : (
            rows.rows.map((r) => (
              <TableRow key={`${r.providerId}-${r.branchId}`}>
                <TableCell header>{r.providerName}</TableCell>
                <TableCell>{r.branchCode}</TableCell>
                <TableCell align="numeric">
                  <span className="tabular-nums">
                    <Money amount={r.collected} />
                  </span>
                </TableCell>
                <TableCell align="numeric">
                  <span className="tabular-nums">
                    <Money amount={r.remitted} />
                  </span>
                </TableCell>
                <TableCell align="numeric">
                  <span className="tabular-nums">
                    <Money amount={r.remittanceReversed} />
                  </span>
                </TableCell>
                <TableCell align="numeric">
                  <span className="font-semibold tabular-nums">
                    <Money amount={r.outstanding} />
                  </span>
                </TableCell>
              </TableRow>
            ))
          )}
        </tbody>
      </DataTable>

      {contextCan(context, 'agency:settlements') ? (
        <PayableSettlementForm rows={rows.rows} accounts={paying} />
      ) : (
        <Alert tone="info">
          Handing collections over needs the settlement capability.
        </Alert>
      )}

      {settlements.ok ? (
        <PayableSettlementRegister
          rows={settlements.rows}
          canReverse={contextCan(context, 'agency:reverse')}
        />
      ) : (
        <AgencyReadError failure={settlements} />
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
export default async function AgencyPayablesPageRegister() {
  return <RegisterPage>{await AgencyPayablesPage()}</RegisterPage>;
}
