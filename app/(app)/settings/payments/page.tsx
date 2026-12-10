import { CreditCard } from 'lucide-react';

import {
  CategoryForm as RegistryForm,
  type CategoryField as RegistryField,
  type Choice,
} from '@/components/agency/category-forms';
import { RegisterPage } from '@/components/ui/register-page';
import { AgencyReadError } from '@/components/agency/read-failure';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { Money } from '@/components/ui/money';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyTableRow } from '@/components/ui/states';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import {
  getAccountLowBalanceFloors,
  getCashAccountKindRegister,
  getLedgerAccounts,
  getPaymentChannelRegister,
  getPaymentRegistryRevisions,
  type CashAccountKindRow,
  type PaymentChannelRow,
  type PaymentRegistryRevision,
} from '@/lib/data/finance';
import {
  registerCashAccountKindAction,
  registerPaymentChannelAction,
  reviseCashAccountKindAction,
  revisePaymentChannelAction,
  setCashAccountKindActiveAction,
  setLowBalanceThresholdAction,
  setPaymentChannelActiveAction,
} from '@/lib/finance/actions';

export const metadata = { title: 'Payment methods and cash accounts' };

/**
 * A revision form's three answers: yes, no, and leave it alone.
 *
 * A checkbox cannot express the third. An unticked box and an absent field
 * both arrive as "nothing", so a revision form built from checkboxes would
 * turn every field the Owner did not touch into `false` — silently telling a
 * channel it no longer needs a transaction reference because the form that
 * renamed it had an unticked box on it.
 */
const TRI_STATE: readonly Choice[] = [
  { value: '', label: 'Leave it as it is' },
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
];

/** The first of those, reused as the placeholder of every revisable select. */
const LEAVE_IT: readonly Choice[] = [{ value: '', label: 'Leave it as it is' }];

/** Retiring a row, or bringing a retired one back. */
const STATUS_CHOICES: readonly Choice[] = [
  { value: 'false', label: 'Retire it' },
  { value: 'true', label: 'Bring it back' },
];

/** What a cash kind admits, in one phrase, for the register's table. */
function admitsPhrase(kind: CashAccountKindRow): string {
  const parts: string[] = [];
  parts.push(
    kind.branchProvisioned
      ? kind.singleAccountPerBranch
        ? 'One account per branch'
        : 'Several accounts per branch'
      : 'Not opened per branch',
  );
  parts.push(
    kind.confirmsReceipts
      ? 'a receipt into it waits for a second officer'
      : 'a receipt into it waits for nobody',
  );
  if (!kind.spendableAtCounter) parts.push('not spendable at the counter');
  return parts.join(' · ');
}

/** One history line, said in words rather than as two columns of nulls. */
function changePhrase(entry: PaymentRegistryRevision): string {
  const parts: string[] = [];
  if (entry.previousName !== null && entry.newName !== null) {
    parts.push(`renamed from “${entry.previousName}” to “${entry.newName}”`);
  }
  if (entry.previousCashKind !== null && entry.newCashKind !== null) {
    parts.push(`settles into ${entry.newCashKind} instead of ${entry.previousCashKind}`);
  }
  if (entry.previousIsActive !== null && entry.newIsActive !== null) {
    parts.push(entry.newIsActive ? 'brought back' : 'retired');
  }
  if (entry.newThreshold !== null) {
    parts.push(`floor set to ${String(entry.newThreshold)}`);
  } else if (entry.previousThreshold !== null) {
    parts.push('floor removed');
  }
  // A registration changes nothing because there was nothing to change, so it
  // is said as what it is rather than left as an empty cell — an empty cell
  // in an audit trail reads as a change nobody recorded.
  return parts.length === 0 ? entry.action.replace(/_/g, ' ') : parts.join('; ');
}

/**
 * The payment-method and cash-account registers — Phase 7, F17.
 *
 * ## What this screen replaced
 *
 * Five `CHECK` constraints listing `('cash', 'mtn_mobile_money',
 * 'airtel_money', 'bank')` on five payment tables, a sixth on the ledger's
 * own `cash_kind`; seven more saying "only cash carries no reference"; a
 * `PAYMENT_METHODS` tuple and a `PAYMENT_METHOD_LABELS` record in
 * `lib/domain/payment.ts`; a `CASH_KINDS` tuple and two label records in
 * `lib/domain/finance.ts`; a `z.enum` in the fine-collection validator; and a
 * literal four-option array on every payment form in the application.
 *
 * Taking a fifth channel — a sacco counter, a second wallet, a till at a
 * trading centre — meant a hand-written migration touching every one of them,
 * and a deployment. It is now this screen, and neither.
 *
 * ## Why two registers and not one
 *
 * Because a payment channel and a cash account kind are different things,
 * and the system was conflating them.
 *
 *   * A **cash account kind** is a place money sits: a till, a wallet, a bank
 *     account, cash on its way to the bank, float held with a provider. It
 *     carries a prefix in the chart of accounts, and `ledger_accounts` cites
 *     it.
 *   * A **payment channel** is a way money arrives: what the cashier chooses
 *     on a payment form. It settles *into* a cash kind.
 *
 * They are not one-to-one in either direction. Two channels can settle into
 * one kind — cash over the counter and cash from a field officer both land in
 * the till — and a kind can have no channel at all, which is exactly what
 * agency float and cash in transit are: money the business holds that no
 * customer ever pays it through.
 *
 * And neither is an agency provider. §4: "Avoid making an ordinary customer
 * Mobile Money repayment behave like an agency cash-in or cash-out
 * transaction. These are financially distinct operations." `payment_channels`
 * carries no provider reference and the agency posting engine never reads it,
 * so the two cannot be confused by a later change either.
 *
 * ## What this screen deliberately cannot do
 *
 * §5: "Do not allow arbitrary journal formulas or unrestricted account
 * mappings that could corrupt the ledger."
 *
 * No form here names a ledger account. A cash kind carries a four-digit
 * prefix, constrained to the chart's 1000 asset block, and
 * `ensure_branch_cash_account()` mints the account under it;
 * `ledger_accounts_cash_is_asset` refuses anything else. A channel carries a
 * cash kind. So there is no field on this screen through which money could be
 * aimed somewhere of the sender's choosing — and `spendable_at_counter` is
 * not offered at all, because what may be spent at a till is an accounting
 * judgement rather than a configuration field.
 *
 * ## Why nothing here deletes
 *
 * A `BEFORE DELETE` trigger refuses every delete on both registers, and six
 * `ON DELETE RESTRICT` foreign keys sit behind them. Retiring is the
 * operation, and it takes nothing away: a retired channel keeps every payment
 * ever taken through it, with its receipt and its place in every report, and
 * a retired cash kind keeps reporting its balance on the cash position for as
 * long as a branch holds money under it. §8. What stops is new use.
 */
async function PaymentRegistriesPage() {
  await guardPermission(ROUTES.paymentRegistries, 'finance:settings');

  const [kinds, channels, history, accounts, accountFloors] = await Promise.all([
    getCashAccountKindRegister(),
    getPaymentChannelRegister(),
    getPaymentRegistryRevisions(60),
    // QA-D2. Every account that holds cash of a registered kind, an agent
    // line's float included — which `cashOnly` excludes, rightly, and which
    // is the balance §11.17 most wants a floor on. Retired accounts are
    // listed too, so a floor already set against one can be cleared.
    getLedgerAccounts({ anyCashKind: true }),
    getAccountLowBalanceFloors(),
  ]);

  const header = (
    <PageHeader
      eyebrow="Settings"
      icon={CreditCard}
      title="Payment methods and cash accounts"
      description="The ways money arrives, the places it sits, and what counts as running low."
      back={{ href: ROUTES.settings, label: 'Settings' }}
    />
  );

  // "No payment channel is registered" is a claim that the business cannot
  // take money. It is not something to say because a query failed.
  if (!kinds.ok) {
    return (
      <div className="min-w-0 space-y-4">
        {header}
        <AgencyReadError failure={kinds} />
      </div>
    );
  }

  const kindRows = kinds.rows;
  const liveKinds = kindRows.filter((kind) => kind.isActive);

  /** Every kind, for a revise form. A retired one is still revisable. */
  const kindChoices: readonly Choice[] = kindRows.map((kind) => ({
    value: kind.code,
    label: kind.isActive
      ? `${kind.name} (${kind.code})`
      : `${kind.name} (${kind.code}) — retired`,
  }));

  /**
   * Only live kinds, for a channel's destination.
   *
   * A channel pointed at a retired kind would take money into an account
   * nobody may open. `payment_channel_cash_kind_guard()` refuses it, and this
   * narrowing keeps the mistake off the screen rather than instead of it.
   */
  const liveKindChoices: readonly Choice[] = liveKinds.map((kind) => ({
    value: kind.code,
    label: `${kind.name} (${kind.code})`,
  }));

  /**
   * The kinds whose floor this screen may set.
   *
   * The five that `finance_settings` owns are excluded, because the settings
   * form is their write path and a trigger mirrors it here (§12 — Phase 8's
   * settings are approved work and this phase does not rewrite them).
   * `set_low_balance_threshold` refuses them and says where to go; offering
   * them here would be inviting a refusal.
   */
  const floorChoices: readonly Choice[] = liveKinds.map((kind) => ({
    value: kind.code,
    label:
      kind.settingsColumn === null
        ? `${kind.name} (${kind.code})`
        : `${kind.name} (${kind.code}) — one account only`,
  }));

  /**
   * One account of a kind, for the narrower floor.
   *
   * QA-D2, and §11.17: "a newly registered line is monitored, and a till in a
   * busy branch can carry a different floor from one in a quiet branch
   * without changing the kind's." `set_low_balance_threshold()` has taken an
   * account since F17 and `notify_low_float()` has preferred it to the kind's
   * floor since F17; no form sent one, so the figure could not be set.
   *
   * The kind is in every label because the function refuses an account that
   * is not of the kind chosen — a mismatch is a mistake worth a sentence,
   * and naming the kind here is how the Owner avoids earning it. A retired
   * account is labelled as such rather than hidden: its floor is still a row
   * and clearing it is still an instruction somebody may need to give.
   */
  const accountFloorChoices: readonly Choice[] = accounts
    .filter((account) => account.cashKind !== null)
    .map((account) => ({
      value: account.accountId,
      label: `${account.code} ${account.name} — ${
        kindRows.find((kind) => kind.code === account.cashKind)?.name ??
        account.cashKind ??
        'unknown kind'
      }${account.status === 'active' ? '' : ' (closed)'}`,
    }));

  /** The account-level floors that exist, named from the chart just read. */
  const accountFloorRows = (accountFloors.ok ? accountFloors.rows : []).map((floor) => {
    const account = accounts.find((a) => a.accountId === floor.accountId);
    return {
      ...floor,
      accountCode: account?.code ?? null,
      accountName: account?.name ?? null,
      kindName: kindRows.find((kind) => kind.code === floor.cashKind)?.name ?? null,
    };
  });

  const channelRows: readonly PaymentChannelRow[] = channels.ok ? channels.rows : [];
  const channelChoices: readonly Choice[] = channelRows.map((channel) => ({
    value: channel.code,
    label: channel.isActive
      ? `${channel.name} (${channel.code})`
      : `${channel.name} (${channel.code}) — retired`,
  }));

  const reasonField: RegistryField = {
    kind: 'text',
    name: 'reason',
    label: 'Because',
    required: true,
    wide: true,
    hint: 'Kept on the register’s audit history permanently. The one thing only you know.',
  };

  return (
    <div className="min-w-0 space-y-4">
      {header}

      <Alert tone="info">
        A payment method is not a provider, and a cash account is not either. A{' '}
        <strong>method</strong> is what the cashier chooses when money arrives; a{' '}
        <strong>cash account</strong> is where it then sits. Registering either needs no
        migration and no deployment, and neither can be aimed at an arbitrary ledger
        account: a cash account carries a prefix in the chart&rsquo;s asset block, and a
        method carries a cash account. Agency providers and their float are configured
        separately, under Agency Services.
      </Alert>

      {/* ------------------------------------------------------------------ */}
      {/* Payment channels                                                   */}
      {/* ------------------------------------------------------------------ */}

      <Card>
        <CardHeader
          title="Payment methods"
          description="Every way money may arrive, live and retired. A retired one is offered on no form and keeps every payment ever taken through it."
          as="h2"
        />
        {channels.ok ? null : (
          <div className="mb-3">
            <AgencyReadError failure={channels} />
          </div>
        )}
        <div className="mt-2 min-w-0">
          <DataTable caption="Payment methods">
            <thead>
              <tr>
                <TableHead width="ref">Code</TableHead>
                <TableHead width="name">Method</TableHead>
                <TableHead width="name">Settles into</TableHead>
                <TableHead width="prose">Transaction reference</TableHead>
                <TableHead width="status">State</TableHead>
              </tr>
            </thead>
            <tbody>
              {channelRows.length === 0 ? (
                <EmptyTableRow colSpan={5}>
                  No payment method is registered. Register one below; until one exists no
                  payment can be recorded at all.
                </EmptyTableRow>
              ) : (
                channelRows.map((channel) => (
                  <TableRow key={channel.id}>
                    <TableCell header>
                      <span className="font-mono text-xs">{channel.code}</span>
                    </TableCell>
                    <TableCell wrap="wrap">
                      {channel.name}
                      {channel.description === null ? null : (
                        <span className="text-text-muted mt-0.5 block text-[10px]">
                          {channel.description}
                        </span>
                      )}
                    </TableCell>
                    <TableCell wrap="wrap">
                      {channel.cashKindName}
                      <span className="text-text-muted mt-0.5 block font-mono text-[10px]">
                        {channel.cashKind}
                      </span>
                      {channel.cashKindIsActive ? null : (
                        // The one combination worth calling out: money would
                        // arrive into an account nobody may open.
                        <span className="text-warning mt-0.5 block text-[10px] font-medium">
                          That cash account is retired
                        </span>
                      )}
                    </TableCell>
                    <TableCell wrap="wrap">
                      {channel.requiresExternalReference
                        ? 'Required — the cashier must enter one'
                        : 'Not required'}
                    </TableCell>
                    <TableCell>
                      <Badge tone={channel.isActive ? 'success' : 'neutral'} shape="pill">
                        {channel.isActive ? 'Offered' : 'Retired'}
                      </Badge>
                      {channel.isSystem ? (
                        <span className="text-text-muted mt-1 block text-[10px]">
                          Predates Phase 7
                        </span>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </tbody>
          </DataTable>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Register a payment method"
          description="It appears on every payment form at once — no deployment, and no migration."
          as="h2"
        />
        {liveKindChoices.length === 0 ? (
          <Alert tone="warning" className="mb-3" title="No cash account is available">
            A method has to settle into a cash account, and none is live. Register one
            below first.
          </Alert>
        ) : null}
        <RegistryForm
          action={registerPaymentChannelAction}
          submit="Register the method"
          fields={[
            {
              kind: 'text',
              name: 'code',
              label: 'Code',
              required: true,
              hint: 'Lower-case letters, digits and underscores — sacco_counter, equity_bank. It becomes the identifier every payment taken through this method carries, and it can never be changed.',
            },
            {
              kind: 'text',
              name: 'name',
              label: 'Name',
              required: true,
              hint: 'What the cashier sees in the dropdown. This can be revised later; the code cannot.',
            },
            {
              kind: 'select',
              name: 'cashKind',
              label: 'Settles into',
              required: true,
              placeholder: 'Choose a cash account…',
              options: liveKindChoices,
              hint: 'Where money taken this way lands. A payment through this method debits the branch’s account of that kind, so this is the one decision on the form with an accounting consequence.',
            },
            {
              kind: 'text',
              name: 'description',
              label: 'Description',
              hint: 'Optional. Shown beside the method where there is room for it.',
            },
            {
              kind: 'checkboxes',
              name: 'requiresExternalReference',
              legend: 'Transaction reference',
              options: [
                {
                  value: 'on',
                  label: 'The cashier must enter a transaction reference',
                },
              ],
              initial: ['on'],
              hint: 'Tick this for anything that produces a reference the business could be asked to produce — a wallet transaction ID, a bank slip number. Leave it clear only for money handed over in person, where there is nothing to quote.',
            },
            reasonField,
          ]}
        />
      </Card>

      <Card>
        <CardHeader
          title="Revise a payment method"
          description="Its name, its description, where it settles and whether it needs a reference. Not its code: every payment ever taken cites that."
          as="h2"
        />
        <Alert tone="warning" className="mb-3">
          <p>
            <strong>No posted payment is altered by anything on this form.</strong>{' '}
            Changing where a method settles changes where the <em>next</em> payment
            through it lands; every payment already taken keeps the account it was posted
            to, and both mappings are kept in the history below.
          </p>
        </Alert>
        <RegistryForm
          action={revisePaymentChannelAction}
          submit="Revise the method"
          empty={
            channelRows.length === 0
              ? 'There is no payment method to revise yet. Register one above first.'
              : undefined
          }
          fields={[
            {
              kind: 'select',
              name: 'code',
              label: 'Method',
              required: true,
              placeholder: 'Choose a method…',
              options: channelChoices,
            },
            {
              kind: 'text',
              name: 'name',
              label: 'New name',
              hint: 'Leave blank to keep the current one.',
            },
            {
              kind: 'select',
              name: 'cashKind',
              label: 'Settles into',
              options: [...LEAVE_IT, ...liveKindChoices],
              hint: 'Refused while it would leave the method settling into a retired cash account.',
            },
            {
              kind: 'text',
              name: 'description',
              label: 'New description',
              hint: 'Leave blank to keep the current one.',
            },
            {
              kind: 'select',
              name: 'requiresExternalReference',
              label: 'Reference required',
              options: TRI_STATE,
              hint: 'Answering “No” is refused while the method is one whose payments all carry a reference today — the database checks, so a historical receipt cannot be left citing a rule the method no longer has.',
            },
            reasonField,
          ]}
        />
      </Card>

      <Card>
        <CardHeader
          title="Retire or reinstate a payment method"
          description="Retiring takes nothing away. It is offered on no form from now on; every payment through it keeps its receipt and its place in the reports."
          as="h2"
        />
        <RegistryForm
          action={setPaymentChannelActiveAction}
          submit="Change the method’s state"
          empty={
            channelRows.length === 0
              ? 'There is no payment method to retire yet.'
              : undefined
          }
          fields={[
            {
              kind: 'select',
              name: 'code',
              label: 'Method',
              required: true,
              placeholder: 'Choose a method…',
              options: channelChoices,
            },
            {
              kind: 'select',
              name: 'isActive',
              label: 'What to do',
              required: true,
              placeholder: 'Choose…',
              options: STATUS_CHOICES,
            },
            reasonField,
          ]}
        />
      </Card>

      {/* ------------------------------------------------------------------ */}
      {/* Cash account kinds                                                 */}
      {/* ------------------------------------------------------------------ */}

      <Card>
        <CardHeader
          title="Cash accounts"
          description="Every place the business’s money sits. The cash position reports one line per kind, so registering one here adds a column there."
          as="h2"
        />
        <div className="mt-2 min-w-0">
          <DataTable caption="Cash account kinds">
            <thead>
              <tr>
                <TableHead width="ref">Code</TableHead>
                <TableHead width="name">Cash account</TableHead>
                <TableHead align="numeric" width="ref">
                  Chart prefix
                </TableHead>
                <TableHead width="prose">How it is opened</TableHead>
                <TableHead align="numeric" width="ref">
                  In use
                </TableHead>
                <TableHead align="numeric" width="money">
                  Running low below
                </TableHead>
                <TableHead width="status">State</TableHead>
              </tr>
            </thead>
            <tbody>
              {kindRows.length === 0 ? (
                <EmptyTableRow colSpan={7}>
                  No cash account kind is registered. Nothing can be banked, held or paid
                  until one exists.
                </EmptyTableRow>
              ) : (
                kindRows.map((kind) => (
                  <TableRow key={kind.id}>
                    <TableCell header>
                      <span className="font-mono text-xs">{kind.code}</span>
                    </TableCell>
                    <TableCell wrap="wrap">
                      {kind.name}
                      {kind.description === null ? null : (
                        <span className="text-text-muted mt-0.5 block text-[10px]">
                          {kind.description}
                        </span>
                      )}
                    </TableCell>
                    <TableCell align="numeric">
                      <span className="font-mono text-xs">{kind.accountCodePrefix}</span>
                    </TableCell>
                    <TableCell wrap="wrap">{admitsPhrase(kind)}</TableCell>
                    <TableCell align="numeric">
                      <span className="tabular-nums">
                        {kind.activeAccountCount} account
                        {kind.activeAccountCount === 1 ? '' : 's'}
                      </span>
                      <span className="text-text-muted mt-0.5 block text-[10px]">
                        {kind.activeChannelCount} method
                        {kind.activeChannelCount === 1 ? '' : 's'} settle here
                      </span>
                    </TableCell>
                    <TableCell align="numeric">
                      {kind.lowBalanceThreshold === null ? (
                        // Not a zero. A floor of zero warns the moment an
                        // account goes negative; no floor warns never, and
                        // rendering the second as the first would claim the
                        // business is watching an account it is not.
                        <span className="text-text-muted">No floor</span>
                      ) : (
                        <Money amount={kind.lowBalanceThreshold} />
                      )}
                      {kind.settingsColumn === null ? null : (
                        <span className="text-text-muted mt-0.5 block text-[10px]">
                          Set on the settings form
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge tone={kind.isActive ? 'success' : 'neutral'} shape="pill">
                        {kind.isActive ? 'Available' : 'Retired'}
                      </Badge>
                      {kind.isSystem ? (
                        <span className="text-text-muted mt-1 block text-[10px]">
                          Predates Phase 7
                        </span>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </tbody>
          </DataTable>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Register a cash account"
          description="A new place for money to sit — a safe at head office, a second bank, a till at a trading centre."
          as="h2"
        />
        <RegistryForm
          action={registerCashAccountKindAction}
          submit="Register the cash account"
          fields={[
            {
              kind: 'text',
              name: 'code',
              label: 'Code',
              required: true,
              hint: 'Lower-case letters, digits and underscores — head_office_safe, centenary_bank. Every ledger account opened under this kind cites it, and it can never be changed.',
            },
            {
              kind: 'text',
              name: 'name',
              label: 'Name',
              required: true,
              hint: 'What the cash position calls this line. Revisable later; the code is not.',
            },
            {
              kind: 'text',
              name: 'accountCodePrefix',
              label: 'Chart of accounts prefix',
              required: true,
              hint: 'Four digits beginning with 1, such as 1060 — cash is an asset, so it lives in the chart’s 1000 block, and a prefix outside it is refused. The branch’s account is minted under this prefix. It cannot be changed afterwards, because accounts already carrying it would disagree with the register about where they live.',
              wide: true,
            },
            {
              kind: 'text',
              name: 'description',
              label: 'Description',
              hint: 'Optional. Shown beside the kind on this register.',
            },
            {
              kind: 'checkboxes',
              name: 'kindRules',
              legend: 'How accounts of this kind are opened and used',
              options: [
                {
                  value: 'branchProvisioned',
                  label: 'Each branch gets its own account',
                },
                {
                  value: 'singleAccountPerBranch',
                  label: 'At most one account per branch',
                },
                {
                  value: 'confirmsReceipts',
                  label: 'A receipt into it waits for a second officer',
                },
              ],
              // The two protective rules start ticked and the restrictive one
              // does not, and that asymmetry is deliberate. "A receipt waits
              // for a second officer" guards money, so the safe default is on
              // and the Owner clears it knowingly. "At most one account per
              // branch" guards nothing — it only forbids a shape — and a
              // business commonly runs several lines with one provider, which
              // is the case this phase exists to support. Ticked by default it
              // would quietly cap a new Mobile Money kind at one line per
              // branch, and the Owner would meet the limit later, at the
              // counter, with no idea they had chosen it.
              initial: ['branchProvisioned', 'confirmsReceipts'],
              hint: 'Tick the second only where the business will never hold more than one such account at a branch — one till, one bank account it banks into. Leave it clear for anything it may hold several of, such as two Mobile Money lines on the same network. Leave the third clear only where money arriving needs no second pair of eyes, which for anything handed over at a counter it does.',
            },
            reasonField,
          ]}
        />
      </Card>

      <Card>
        <CardHeader
          title="Revise a cash account"
          description="Its name, its description, and whether receipts into it need confirming. Not its code or its prefix: accounts already open cite both."
          as="h2"
        />
        <RegistryForm
          action={reviseCashAccountKindAction}
          submit="Revise the cash account"
          empty={
            kindRows.length === 0
              ? 'There is no cash account to revise yet. Register one above first.'
              : undefined
          }
          fields={[
            {
              kind: 'select',
              name: 'code',
              label: 'Cash account',
              required: true,
              placeholder: 'Choose a cash account…',
              options: kindChoices,
            },
            {
              kind: 'text',
              name: 'name',
              label: 'New name',
              hint: 'Leave blank to keep the current one. Renaming changes what every screen calls this line; it changes no balance and no journal entry.',
            },
            {
              kind: 'text',
              name: 'description',
              label: 'New description',
              hint: 'Leave blank to keep the current one.',
            },
            {
              kind: 'select',
              name: 'confirmsReceipts',
              label: 'Receipts need confirming',
              options: TRI_STATE,
              hint: 'Turning this off while a receipt into an account of this kind is waiting for confirmation is refused — the waiting receipt would be left under a rule that no longer exists.',
            },
            reasonField,
          ]}
        />
      </Card>

      <Card>
        <CardHeader
          title="Retire or reinstate a cash account"
          description="Retiring stops new accounts being opened. Every balance already held keeps reporting on the cash position, and every past report is unchanged."
          as="h2"
        />
        <RegistryForm
          action={setCashAccountKindActiveAction}
          submit="Change the cash account’s state"
          empty={
            kindRows.length === 0 ? 'There is no cash account to retire yet.' : undefined
          }
          fields={[
            {
              kind: 'select',
              name: 'code',
              label: 'Cash account',
              required: true,
              placeholder: 'Choose a cash account…',
              options: kindChoices,
            },
            {
              kind: 'select',
              name: 'isActive',
              label: 'What to do',
              required: true,
              placeholder: 'Choose…',
              options: STATUS_CHOICES,
            },
            reasonField,
          ]}
        />
      </Card>

      {/* ------------------------------------------------------------------ */}
      {/* Low-balance floors                                                 */}
      {/* ------------------------------------------------------------------ */}

      <Card>
        <CardHeader
          title="What counts as running low"
          description="A floor per cash account. An account that falls below its floor is flagged on the cash position, in amber and in words."
          as="h2"
        />
        <Alert tone="info" className="mb-3">
          <p>
            A floor can be set for <strong>a whole kind</strong> — every account of it —
            or for <strong>one account</strong>, which is then watched against its own
            figure rather than its kind&rsquo;s. One agent line can carry a different
            floor from another, and a till in a busy branch a different floor from one in
            a quiet branch, without changing anything else.
          </p>
          <p className="mt-2">
            The kind-level floors for the till, the two mobile money lines, the bank and
            agency float are set on the <strong>finance settings form</strong>, which
            remains their one write path; this register mirrors them and shows them above.
            Choosing one of those five here without naming an account is refused, and the
            refusal says where to go. Naming an account is accepted for every kind.
          </p>
          <p className="mt-2">
            <strong>Blank removes the floor; zero is a floor.</strong> They are different
            instructions: a floor of zero warns the moment an account goes negative, and
            no floor warns never. Removing an account&rsquo;s own floor puts it back under
            its kind&rsquo;s.
          </p>
        </Alert>
        <RegistryForm
          action={setLowBalanceThresholdAction}
          submit="Set the floor"
          empty={
            floorChoices.length === 0
              ? 'No cash account kind is in use, so there is no floor to set.'
              : undefined
          }
          fields={[
            {
              kind: 'select',
              name: 'cashKind',
              label: 'Cash account kind',
              required: true,
              placeholder: 'Choose a cash account kind…',
              options: floorChoices,
            },
            {
              // QA-D2. Optional, and last of the two, because the kind is
              // what the floor is filed against either way: an account-level
              // row names both, and the function refuses an account that is
              // not of the kind chosen rather than quietly filing it under
              // the account's own.
              kind: 'select',
              name: 'accountId',
              label: 'One account only',
              placeholder: 'Every account of that kind',
              options: accountFloorChoices,
              hint: 'Optional. Choose an account to give it a floor of its own, which wins over its kind’s. Leave it for a floor on every account of the kind.',
            },
            {
              kind: 'text',
              name: 'threshold',
              label: 'Running low below',
              hint: 'A whole number of shillings — 500000 or 500,000. Leave blank to remove the floor: a kind’s, or one account’s, whichever this form names.',
            },
            {
              kind: 'text',
              name: 'note',
              label: 'Note',
              hint: 'Optional. Why this figure, for whoever reads the warning.',
            },
            reasonField,
          ]}
        />

        {/* QA-D2. The kinds table above shows each kind's own floor; an
            account's floor appeared nowhere, so a figure that had been set
            could not be read back, checked or cleared from any screen. */}
        <div className="mt-4 min-w-0">
          <h3 className="text-sm font-semibold">Floors set for one account</h3>
          {accountFloors.ok ? null : (
            <div className="mt-2">
              <AgencyReadError failure={accountFloors} />
            </div>
          )}
          {accountFloors.ok && accountFloorRows.length === 0 ? (
            <p className="text-text-muted mt-1 text-xs">
              None. Every account is watched against its kind&rsquo;s floor.
            </p>
          ) : null}
          {accountFloorRows.length === 0 ? null : (
            <div className="mt-2">
              <DataTable caption="Floors set for one account rather than a whole kind">
                <thead>
                  <tr>
                    <TableHead width="ref">Account</TableHead>
                    <TableHead width="name">Name</TableHead>
                    <TableHead width="name">Kind</TableHead>
                    <TableHead align="numeric" width="money">
                      Running low below
                    </TableHead>
                    <TableHead width="prose">Note</TableHead>
                  </tr>
                </thead>
                <tbody>
                  {accountFloorRows.map((floor) => (
                    <TableRow key={floor.id}>
                      <TableCell header>
                        <span className="font-mono text-xs">
                          {floor.accountCode ?? '—'}
                        </span>
                      </TableCell>
                      <TableCell wrap="wrap">
                        {floor.accountName ?? 'Not readable from here'}
                      </TableCell>
                      <TableCell wrap="wrap">
                        {floor.kindName ?? floor.cashKind}
                      </TableCell>
                      <TableCell align="numeric">
                        <Money amount={floor.threshold} />
                      </TableCell>
                      <TableCell wrap="wrap">
                        {floor.note ?? <span className="text-text-muted">—</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                </tbody>
              </DataTable>
            </div>
          )}
        </div>
      </Card>

      {/* ------------------------------------------------------------------ */}
      {/* History                                                            */}
      {/* ------------------------------------------------------------------ */}

      <Card>
        <CardHeader
          title="What has been changed"
          description="Every registration, revision, retirement and floor, with who made it and why. Append-only: a trigger refuses every update and every delete."
          as="h2"
        />
        {history.ok ? null : (
          <div className="mb-3">
            <AgencyReadError failure={history} />
          </div>
        )}
        {history.ok ? (
          <div className="mt-2 min-w-0">
            <DataTable caption="Payment registry history">
              <thead>
                <tr>
                  <TableHead width="date">When</TableHead>
                  <TableHead width="name">What</TableHead>
                  <TableHead width="prose">Change</TableHead>
                  <TableHead width="prose">Because</TableHead>
                  <TableHead width="name">By</TableHead>
                </tr>
              </thead>
              <tbody>
                {history.rows.length === 0 ? (
                  <EmptyTableRow colSpan={5}>
                    Nothing has been changed yet. The rows above are what the business
                    started with.
                  </EmptyTableRow>
                ) : (
                  history.rows.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell>
                        <span className="text-xs">{entry.changedAt.slice(0, 16)}</span>
                      </TableCell>
                      <TableCell wrap="wrap">
                        <span className="font-mono text-xs">{entry.code}</span>
                        <span className="text-text-muted mt-0.5 block text-[10px]">
                          {entry.registry.replace(/_/g, ' ')}
                        </span>
                      </TableCell>
                      <TableCell wrap="wrap">{changePhrase(entry)}</TableCell>
                      <TableCell wrap="wrap">{entry.reason ?? '—'}</TableCell>
                      <TableCell wrap="wrap">{entry.changedByName ?? '—'}</TableCell>
                    </TableRow>
                  ))
                )}
              </tbody>
            </DataTable>
          </div>
        ) : null}
      </Card>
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
export default async function PaymentRegistriesPageRegister() {
  return <RegisterPage>{await PaymentRegistriesPage()}</RegisterPage>;
}
