'use client';

import { RowLink } from '@/components/ui/row-link';

import {
  DataTable,
  NotRecorded,
  TableCell,
  TableHead,
  TableLead,
  TableRow,
} from '@/components/ui/data-table';
import {
  RegisterCount,
  RegisterFilters,
  RegisterPagination,
} from '@/components/ui/register';
import { EmptyState } from '@/components/ui/states';
import { Money } from '@/components/ui/money';
import { Badge } from '@/components/ui/badge';
import { DateValue } from '@/components/ui/data-value';
import { LoanStatusBadge } from './loan-status-badge';
import { LOAN_WORKFLOW_LABELS } from '@/lib/domain/loan';
import { toUgx } from '@/lib/domain/money';
import { formatBps, toBps } from '@/lib/domain/rate';
import { Eye, FileText, Pencil, SearchX } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';

import {
  ActionMenu,
  IconAction,
  RowsPerPage,
  SortButton,
  downloadCsv,
  nextSort,
  sortRows,
  toCsv,
  useSelection,
  type SortState,
} from '@/components/ui/register-toolkit';
import { RegisterToolsBar } from '@/components/ui/register-tools-bar';
import { loanActions, loanCanEdit } from '@/lib/registers/row-actions';
import type { LoanPage, LoanSummary } from '@/lib/data/loans';

/**
 * The loan register.
 *
 * ## The shape of the table
 *
 * Ten columns, each with a floor from the shared scale, so the table reaches
 * about 1,280px with every column shown. The content area is the viewport
 * less the 256px rail, so that fits a 1920px screen and not a 1366px one:
 * there the term and the rate step out — both stated in full on the loan's
 * own page — and the eight that remain come to about 1,120px against 1,070,
 * so the register scrolls by a column's width rather than by three.
 *
 * `2xl` rather than `xl` for exactly that reason: `xl` is 1280px of
 * *viewport*, which a 1366px laptop clears while still only having 1,070px
 * to draw in. The first pass used `xl` and pushed `Status` off the right
 * edge.
 *
 * Three columns step out, not two. With the term and the rate gone the table
 * still came to 1,116px and clipped `Stage` — and `Stage` is the bucket the
 * whole register is organised around, the thing the sidebar navigates by.
 * The start date went with them: it is a date on a row a reader opens for
 * the date, where `Stage` is what they are scanning the register to find. At
 * 1,012px the laptop now shows every remaining column with nothing to
 * scroll.
 *
 * What the table never does is squeeze a borrower's name until it folds,
 * which is what `w-full` auto layout did to this screen before.
 *
 * Name and product clamp at two lines and carry their full value as a
 * tooltip; every row links to the loan, which holds both in full. Nothing
 * that identifies the loan — its number, its client's number, its figures —
 * is ever truncated.
 *
 * Cards on a phone, the table from `md` up.
 *
 * ## Zero and absent are different facts
 *
 * `totalExpectedRepayment` is `0` only while a loan's schedule has not been
 * computed — the database forbids a partial total, and from approval onward
 * requires one at least as large as the principal. So a zero there means "not
 * worked out yet", and the register says that rather than printing `UGX 0`
 * at a borrower who owes nothing of the sort.
 *
 * ## The register controls
 *
 * Sorting, selection, how many rows are shown and the two extra filters all
 * act on the page the server returned; the loan count still comes from the
 * server's own query. The row actions are links to the loan's own pages — its
 * application, its lifecycle section, the repayment form — so approving,
 * rejecting and disbursing all still happen behind their own guards, their own
 * confirmations and the maker-checker rule. Nothing in this component moves
 * money or changes a stage.
 */
type LoanSortKey =
  'number' | 'client' | 'product' | 'principal' | 'repayable' | 'started' | 'stage';

function sortValue(loan: LoanSummary, key: LoanSortKey): string | number {
  switch (key) {
    case 'number':
      return loan.loanNumber;
    case 'client':
      return loan.clientName;
    case 'product':
      return loan.productName;
    case 'principal':
      return loan.principalAmount;
    case 'repayable':
      return loan.totalExpectedRepayment;
    case 'started':
      return loan.createdAt;
    case 'stage':
      return loan.workflowStage;
  }
}

export function LoanRegister({
  page,
  filter,
  products,
  permissions,
  byProductHref,
}: {
  readonly page: LoanPage;
  readonly filter: {
    readonly query: string;
    readonly stage: string;
    readonly productId: string;
  };
  /**
   * Phase 13. The products the register can be sliced by. Read server-side,
   * so a product nobody may see is a product nobody can filter on.
   */
  readonly products: readonly { readonly id: string; readonly name: string }[];
  /** The reader's capabilities, resolved on the server. */
  readonly permissions: readonly string[];
  /** Where "By product" goes, when this reader may see that view. */
  readonly byProductHref?: string;
}) {
  const filtered = filter.query !== '' || filter.stage !== '' || filter.productId !== '';
  const held = useMemo(() => new Set(permissions), [permissions]);

  const [sort, setSort] = useState<SortState<LoanSortKey>>(null);
  const [rowsShown, setRowsShown] = useState(20);
  const [minPrincipal, setMinPrincipal] = useState('');
  const [arrearsOnly, setArrearsOnly] = useState(false);

  const predicate = useCallback(
    (loan: LoanSummary) => {
      if (minPrincipal !== '' && loan.principalAmount < Number(minPrincipal))
        return false;
      if (arrearsOnly && !(loan.arrearsAmount !== null && loan.arrearsAmount > 0))
        return false;
      return true;
    },
    [minPrincipal, arrearsOnly],
  );

  const visible = useMemo(
    () => sortRows(page.loans.filter(predicate), sort, sortValue).slice(0, rowsShown),
    [page.loans, predicate, sort, rowsShown],
  );

  const selection = useSelection(visible.map((loan) => loan.id));
  const extraFilters = [minPrincipal !== '', arrearsOnly].filter(Boolean).length;
  const empty = visible.length === 0;

  const onSort = (key: LoanSortKey): void => {
    setSort((current) => nextSort(current, key));
  };

  function exportLoans(): void {
    const rows = selection.someSelected
      ? visible.filter((loan) => selection.selected.has(loan.id))
      : visible;

    downloadCsv(
      `loans-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        [
          'Loan number',
          'Client',
          'Client number',
          'Product',
          'Principal (UGX)',
          'Period (months)',
          'Rate',
          'Total repayable (UGX)',
          'Started',
          'Status',
          'Stage',
          'Arrears (UGX)',
        ],
        rows.map((loan) => [
          loan.loanNumber,
          loan.clientName,
          loan.clientNumber,
          loan.productName,
          loan.principalAmount,
          loan.loanTermMonths,
          formatBps(toBps(loan.interestRateBps)),
          // Zero means the schedule has not been worked out, which is not the
          // same fact as owing nothing; the export says so rather than
          // printing a figure the loan does not have.
          loan.totalExpectedRepayment === 0
            ? 'Not yet calculated'
            : loan.totalExpectedRepayment,
          loan.createdAt.slice(0, 10),
          loan.status,
          LOAN_WORKFLOW_LABELS[loan.workflowStage],
          // Null is "this reader may not see collections", not "none".
          loan.arrearsAmount,
        ]),
      ),
    );
  }

  const checkbox = (loan: LoanSummary) => (
    <input
      type="checkbox"
      className="register-check"
      checked={selection.selected.has(loan.id)}
      onChange={() => {
        selection.toggle(loan.id);
      }}
      aria-label={`Select loan ${loan.loanNumber}`}
    />
  );

  const rowActions = (loan: LoanSummary) => (
    <div className="register-row-actions">
      <IconAction href={`/loans/${loan.id}`} title={`View loan ${loan.loanNumber}`}>
        <Eye aria-hidden="true" className="size-4" />
      </IconAction>

      <IconAction
        href={`/loans/${loan.id}/edit`}
        title={`Edit loan ${loan.loanNumber}`}
        {...(loanCanEdit(loan, held)
          ? {}
          : {
              disabledReason:
                loan.workflowStage === 'draft'
                  ? 'You do not have permission to edit a draft application'
                  : 'Only a draft application can be edited',
            })}
      >
        <Pencil aria-hidden="true" className="size-4" />
      </IconAction>

      <IconAction
        href={`/loans/${loan.id}/statement`}
        title={`Loan statement for ${loan.loanNumber}`}
      >
        <FileText aria-hidden="true" className="size-4" />
      </IconAction>

      <ActionMenu label={`loan ${loan.loanNumber}`} actions={loanActions(loan, held)} />
    </div>
  );

  return (
    <div className="min-w-0 space-y-4">
      <RegisterToolsBar
        onExport={exportLoans}
        exportLabel="Export the ticked loans, or the loans shown, as CSV"
        print
        refresh
        {...(byProductHref === undefined ? {} : { byProductHref })}
        activeFilters={extraFilters}
        filters={
          <div className="register-more-filters">
            <label>
              Principal at least (UGX)
              <input
                type="number"
                min="0"
                step="1000"
                inputMode="numeric"
                value={minPrincipal}
                onChange={(event) => {
                  setMinPrincipal(event.target.value);
                }}
              />
            </label>
            <label>
              <span className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  className="register-check"
                  checked={arrearsOnly}
                  onChange={(event) => {
                    setArrearsOnly(event.target.checked);
                  }}
                />
                In arrears only
              </span>
            </label>
            <p className="register-dialog-note">
              These narrow the loans on this page. Arrears are only visible to a reader
              who may see collections, so this filter shows nothing to one who may not.
            </p>
            {extraFilters > 0 ? (
              <button
                type="button"
                className="register-tool"
                onClick={() => {
                  setMinPrincipal('');
                  setArrearsOnly(false);
                }}
              >
                Clear these filters
              </button>
            ) : null}
          </div>
        }
      />

      <RegisterFilters
        search={{
          id: 'loan-search',
          label: 'Search',
          param: 'q',
          value: filter.query,
          placeholder: 'Loan number, client name or client number',
        }}
        selects={[
          {
            id: 'loan-product',
            label: 'Loan product',
            param: 'productId',
            value: filter.productId,
            options: [
              { value: '', label: 'All products' },
              ...products.map((product) => ({
                value: product.id,
                label: product.name,
              })),
            ],
          },
        ]}
        summary={
          <RegisterCount
            shown={page.loans.length}
            page={page.page}
            hasMore={page.hasMore}
            noun="loan"
          />
        }
      />

      {empty ? (
        <EmptyState
          icon={filtered || extraFilters > 0 ? SearchX : undefined}
          title={
            filtered || extraFilters > 0
              ? 'No loans match this view'
              : 'No loans recorded yet'
          }
          description={
            filtered || extraFilters > 0
              ? 'Clear the search, the extra filters, or choose a different product to widen the result.'
              : 'Loans appear here as soon as the first application is taken.'
          }
        />
      ) : (
        <>
          <ul className="space-y-3 md:hidden">
            {visible.map((loan) => (
              <li key={loan.id} className="record-surface rounded-lg p-4">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      {checkbox(loan)}
                      <RowLink
                        href={`/loans/${loan.id}`}
                        className="focus-visible:outline-accent min-w-0 focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        <p className="text-text font-medium break-words">
                          {loan.clientName}
                        </p>
                        <p className="text-text-muted font-mono text-sm">
                          {loan.loanNumber}
                        </p>
                      </RowLink>
                    </div>
                    <LoanStatusBadge status={loan.status} />
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div className="min-w-0">
                      <dt className="text-text-muted">Principal</dt>
                      <dd className="text-text">
                        <Money amount={toUgx(loan.principalAmount)} />
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-text-muted">Repayable</dt>
                      <dd className="text-text">
                        {loan.totalExpectedRepayment === 0 ? (
                          <NotRecorded />
                        ) : (
                          <Money amount={toUgx(loan.totalExpectedRepayment)} />
                        )}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-text-muted">Period</dt>
                      <dd className="text-text">
                        {String(loan.loanTermMonths)}{' '}
                        {loan.loanTermMonths === 1 ? 'month' : 'months'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-text-muted">Started</dt>
                      <dd className="text-text">
                        <DateValue value={loan.createdAt} />
                      </dd>
                    </div>
                    <div className="col-span-2 min-w-0">
                      <dt className="text-text-muted">Product</dt>
                      <dd className="text-text break-words">{loan.productName}</dd>
                    </div>
                  </dl>

                  <p className="text-text-muted mt-2 text-sm">
                    {LOAN_WORKFLOW_LABELS[loan.workflowStage]}
                    {loan.arrearsAmount !== null && loan.arrearsAmount > 0 ? (
                      <>
                        {' · '}
                        <Money amount={toUgx(loan.arrearsAmount)} /> in arrears
                      </>
                    ) : null}
                  </p>

                  <div className="mt-3 flex justify-end">{rowActions(loan)}</div>
                </div>
              </li>
            ))}
          </ul>

          <div className="hidden min-w-0 md:block">
            <DataTable caption="Loan register, most recently started first">
              <thead>
                <tr>
                  <th scope="col" className="register-check-cell">
                    <input
                      type="checkbox"
                      className="register-check"
                      checked={selection.allSelected}
                      ref={(element) => {
                        if (element) {
                          element.indeterminate =
                            selection.someSelected && !selection.allSelected;
                        }
                      }}
                      onChange={() => {
                        selection.toggleAll();
                      }}
                      aria-label="Select all loans shown"
                    />
                  </th>
                  <TableHead width="ref">
                    <SortButton
                      label="Loan"
                      column="number"
                      sort={sort}
                      onSort={onSort}
                    />
                  </TableHead>
                  <TableHead width="name">
                    <SortButton
                      label="Client"
                      column="client"
                      sort={sort}
                      onSort={onSort}
                    />
                  </TableHead>
                  <TableHead width="product">
                    <SortButton
                      label="Product"
                      column="product"
                      sort={sort}
                      onSort={onSort}
                    />
                  </TableHead>
                  <TableHead width="money" align="numeric">
                    <SortButton
                      label="Principal"
                      column="principal"
                      sort={sort}
                      onSort={onSort}
                    />
                  </TableHead>
                  <TableHead width="count" hideBelow="2xl">
                    Period
                  </TableHead>
                  <TableHead width="rate" align="numeric" hideBelow="2xl">
                    Rate
                  </TableHead>
                  <TableHead width="money" align="numeric">
                    <SortButton
                      label="Repayable"
                      column="repayable"
                      sort={sort}
                      onSort={onSort}
                    />
                  </TableHead>
                  <TableHead width="date" hideBelow="2xl">
                    <SortButton
                      label="Started"
                      column="started"
                      sort={sort}
                      onSort={onSort}
                    />
                  </TableHead>
                  <TableHead width="status">Status</TableHead>
                  <TableHead width="status-wide">
                    <SortButton
                      label="Stage"
                      column="stage"
                      sort={sort}
                      onSort={onSort}
                    />
                  </TableHead>
                  <th scope="col" className="register-actions-head">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((loan) => (
                  <TableRow key={loan.id}>
                    <td className="register-check-cell">{checkbox(loan)}</td>
                    <TableCell width="ref" className="font-mono">
                      <RowLink
                        href={`/loans/${loan.id}`}
                        className="text-accent focus-visible:outline-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        {loan.loanNumber}
                      </RowLink>
                    </TableCell>
                    <TableCell width="name" wrap="wrap">
                      <TableLead
                        primary={loan.clientName}
                        secondary={loan.clientNumber}
                      />
                    </TableCell>
                    <TableCell width="product" wrap="wrap" className="text-text-muted">
                      <TableLead
                        primary={loan.productName}
                        secondary={loan.productCode}
                      />
                    </TableCell>
                    <TableCell width="money" align="numeric">
                      <Money amount={toUgx(loan.principalAmount)} />
                    </TableCell>
                    <TableCell width="count" hideBelow="2xl" className="text-text-muted">
                      {String(loan.loanTermMonths)} mo
                    </TableCell>
                    <TableCell
                      width="rate"
                      align="numeric"
                      hideBelow="2xl"
                      className="text-text-muted"
                    >
                      {formatBps(toBps(loan.interestRateBps))}
                    </TableCell>
                    <TableCell width="money" align="numeric">
                      {loan.totalExpectedRepayment === 0 ? (
                        <NotRecorded />
                      ) : (
                        <Money amount={toUgx(loan.totalExpectedRepayment)} />
                      )}
                    </TableCell>
                    <TableCell width="date" hideBelow="2xl" className="text-text-muted">
                      <DateValue value={loan.createdAt} />
                    </TableCell>
                    <TableCell width="status">
                      <LoanStatusBadge status={loan.status} />
                    </TableCell>
                    <TableCell width="status-wide">
                      <Badge
                        tone={
                          loan.workflowStage === 'arrears'
                            ? 'danger'
                            : loan.workflowStage === 'grace_period'
                              ? 'warning'
                              : 'neutral'
                        }
                      >
                        {LOAN_WORKFLOW_LABELS[loan.workflowStage]}
                      </Badge>
                    </TableCell>
                    <td className="register-actions-cell">{rowActions(loan)}</td>
                  </TableRow>
                ))}
              </tbody>
            </DataTable>
          </div>
        </>
      )}

      <div className="register-footer">
        {selection.someSelected ? (
          <span className="register-dialog-note">{selection.selected.size} selected</span>
        ) : null}
        <RowsPerPage value={rowsShown} onChange={setRowsShown} />
        <RegisterPagination page={page.page} hasMore={page.hasMore} />
      </div>
    </div>
  );
}
