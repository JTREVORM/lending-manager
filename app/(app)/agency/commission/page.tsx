import { HandCoins } from 'lucide-react';

import { RegisterPage } from '@/components/ui/register-page';
import { AgencyReadError } from '@/components/agency/read-failure';

import { CommissionSettlementRegister } from '@/components/agency/settlement-registers';
import { CommissionSettlementForm } from '@/components/agency/settlement-forms';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { Money, MoneyStat } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { Alert } from '@/components/ui/alert';
import { EmptyTableRow } from '@/components/ui/states';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { getAgencyCommission, getAgencyCommissionSettlements } from '@/lib/data/agency';
import { getLedgerAccounts } from '@/lib/data/finance';
import { toUgx } from '@/lib/domain/money';

export const metadata = { title: 'Commission' };

/**
 * Commission earned, received and still outstanding.
 *
 * Every column comes from `agency_commission_summary`, which attributes GL
 * 1310 per provider and per branch by source entity — the account is shared
 * between providers, so an account-level total would mix them. Nothing on
 * this page adds a provider's figures up differently from the database.
 */
async function AgencyCommissionPage() {
  const context = await guardPermission(ROUTES.agencyCommission, 'agency:reports');

  const [rows, settlements, accounts] = await Promise.all([
    getAgencyCommission(),
    getAgencyCommissionSettlements({ limit: 100 }),
    getLedgerAccounts({ cashOnly: true, activeOnly: true }),
  ]);

  const receiving = accounts
    .filter((a) => a.cashKind === 'cash_at_hand' || a.cashKind === 'bank')
    .map((a) => ({
      accountId: a.accountId,
      code: a.code,
      name: a.name,
      branchId: a.branchId,
    }));

  const canSettle = contextCan(context, 'agency:settlements');

  const header = (
    <PageHeader
      eyebrow="Agency Banking"
      icon={HandCoins}
      title="Commission"
      description="What the providers owe us, what they have remitted, and what is still due."
      back={{ href: ROUTES.agency, label: 'Agency Services' }}
    />
  );

  // The position drives the three figures, the table and the form's choice
  // of provider. Without it there is nothing to show and nothing to settle
  // against: a form offering "no provider has commission outstanding" would
  // be stating a position that was never read.
  if (!rows.ok) {
    return (
      <div className="min-w-0 space-y-4">
        {header}
        <AgencyReadError failure={rows} />
      </div>
    );
  }

  const earned = rows.rows.reduce((sum, r) => sum + r.earned, 0);
  const received = rows.rows.reduce((sum, r) => sum + r.received, 0);
  const outstanding = rows.rows.reduce((sum, r) => sum + r.outstanding, 0);

  return (
    <div className="min-w-0 space-y-4">
      {header}

      <div className="grid min-w-0 gap-3 sm:grid-cols-3">
        <MoneyStat label="Earned" amount={toUgx(earned)} note="Recognised at posting" />
        <MoneyStat label="Received" amount={toUgx(received)} note="Remitted to us" />
        <MoneyStat label="Outstanding" amount={toUgx(outstanding)} note="Still owed" />
      </div>

      <DataTable caption="Commission by provider and branch" stickyHeader>
        <thead>
          <tr>
            <TableHead width="name">Provider</TableHead>
            <TableHead width="ref">Branch</TableHead>
            <TableHead align="numeric" width="money">
              Earned
            </TableHead>
            <TableHead align="numeric" width="money">
              Received
            </TableHead>
            <TableHead align="numeric" width="money">
              Returned
            </TableHead>
            <TableHead align="numeric" width="money">
              Outstanding
            </TableHead>
          </tr>
        </thead>
        <tbody>
          {rows.rows.length === 0 ? (
            <EmptyTableRow colSpan={6}>
              No commission has accrued at a branch you can see.
            </EmptyTableRow>
          ) : (
            rows.rows.map((r) => (
              <TableRow key={`${r.providerId}-${r.branchId}`}>
                <TableCell header>{r.providerName}</TableCell>
                <TableCell>{r.branchCode}</TableCell>
                <TableCell align="numeric">
                  <span className="tabular-nums">
                    <Money amount={r.earned} />
                  </span>
                </TableCell>
                <TableCell align="numeric">
                  <span className="tabular-nums">
                    <Money amount={r.received} />
                  </span>
                </TableCell>
                <TableCell align="numeric">
                  <span className="tabular-nums">
                    <Money amount={r.returned} />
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

      {canSettle ? (
        <CommissionSettlementForm rows={rows.rows} accounts={receiving} />
      ) : (
        <Alert tone="info">
          Recording a remittance needs the settlement capability. You can see what is
          outstanding but not clear it.
        </Alert>
      )}

      {settlements.ok ? (
        <CommissionSettlementRegister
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
export default async function AgencyCommissionPageRegister() {
  return <RegisterPage>{await AgencyCommissionPage()}</RegisterPage>;
}
