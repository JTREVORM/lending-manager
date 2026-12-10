import { PiggyBank } from 'lucide-react';

import { RegisterPage } from '@/components/ui/register-page';
import { CapitalRegister } from '@/components/finance/capital-register';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import {
  countOtherCapitalVerifiers,
  getCapitalAccountOptions,
  getCapitalFundings,
  getLedgerAccounts,
  summariseCapital,
} from '@/lib/data/finance';

export const metadata = { title: 'Capital introduced' };

/**
 * The money the business was started and funded with.
 *
 * ## Why this screen exists
 *
 * POLYTOS could account for every shilling that moved through it and not for
 * the shillings it began with. `3000 Owner Capital` has existed since Phase
 * 10 and exactly one thing ever credited it: the Phase 10 backfill, which
 * *derived* an opening balance by finding the deepest the cash position ever
 * reached and crediting the difference so the books would not go negative.
 * That was right for a migration reconstructing history it was not present
 * for. It is not a way to record capital, and there was no other.
 *
 * ## The one distinction the screen is built around
 *
 * Equity is the owner's own money: not repayable, no interest, crediting the
 * 3000 series, and the business's net worth rises by the whole amount.
 * Borrowing is somebody else's: repayable, possibly interest-bearing,
 * crediting a 2300-series liability, and net worth does not change at all.
 * Before this, a lender who advanced 20,000,000 was indistinguishable from an
 * owner who contributed it.
 *
 * ## Why recording and posting are two steps
 *
 * Recording writes a document; checking it against the evidence is what
 * writes the journal. Capital is the largest single entry this business will
 * ever make and the least self-correcting: a short till shows up at the next
 * cash count, a float that is wrong shows up at the next reconciliation, and
 * an equity credit that is wrong shows up nowhere. So the claim is recorded
 * and then confirmed against the evidence before anything moves.
 *
 * ## Who may do the confirming
 *
 * Whoever holds `capital:verify`, and never the person who recorded the entry
 * *while somebody else holds it too*. Where the signed-in officer is the only
 * active holder, the entry would otherwise be unpostable and uncorrectable
 * for ever, so they confirm their own — and the row and the audit trail
 * record that they did it alone. A Manager holds `capital:record` and not
 * `capital:verify`, so what a Manager records always waits for the Owner.
 * `countOtherCapitalVerifiers` is the question this screen asks to tell the
 * two cases apart; `capital_sole_authorized_officer()` is the database
 * asking it again, which is what actually decides.
 */
async function CapitalPage() {
  const context = await guardPermission(ROUTES.capital, 'capital:view');

  const [fundings, accounts, capitalAccounts, otherVerifiers, otherReversers] =
    await Promise.all([
      getCapitalFundings(),
      getLedgerAccounts(),
      getCapitalAccountOptions(),
      // Asked for every viewer who can reach the screen, so each row offers
      // the control that will work rather than the one that will be refused.
      countOtherCapitalVerifiers(context.profileId),
      countOtherCapitalVerifiers(context.profileId, 'capital:reverse'),
    ]);

  // Zero means nobody else holds it, which is what the database's
  // `capital_sole_authorized_officer()` will find as well. A null count is
  // "could not tell", and the control is offered: the database is the arbiter,
  // and hiding a route that works is worse than a refusal that explains
  // itself.
  const canSelfVerify = (otherVerifiers ?? 0) === 0;
  const canSelfReverse = (otherReversers ?? 0) === 0;

  // Capital arrives as money, so it lands where money is held. The database
  // refuses anything else — `capital_funding_accounts_guard()` checks the
  // kind, the branch and the postability under lock — and this list is the
  // same rule, applied early so the picker offers nothing that would fail.
  const destinations = accounts
    .filter(
      (account) =>
        account.isPostable &&
        (account.cashKind === 'cash_at_hand' || account.cashKind === 'bank'),
    )
    .map((account) => ({
      id: account.accountId,
      code: account.code,
      name: account.name,
      // Carried through so the form can narrow the picker to the till for an
      // entry evidenced by an internal cash voucher, which the accounts guard
      // requires. Phase 5, Decision A.
      cashKind:
        account.cashKind === 'bank' ? ('bank' as const) : ('cash_at_hand' as const),
    }));

  return (
    <>
      <PageHeader
        icon={PiggyBank}
        eyebrow="Finance"
        title="Capital introduced"
        description="The owner's own money, and the money the business has borrowed. Record what the evidence says, then confirm it against the evidence — that confirmation is what writes the journal entry. An entry recorded by a Manager is confirmed by an Owner or Administrator; where you are the only officer who can confirm, you confirm your own."
      />

      <CapitalRegister
        fundings={fundings}
        position={summariseCapital(fundings)}
        destinations={destinations}
        equityAccounts={capitalAccounts.equity}
        borrowingAccounts={capitalAccounts.borrowings}
        canRecord={contextCan(context, 'capital:record')}
        canVerify={contextCan(context, 'capital:verify')}
        canReverse={contextCan(context, 'capital:reverse')}
        canSelfVerify={canSelfVerify}
        canSelfReverse={canSelfReverse}
        viewerProfileId={context.profileId}
        className="mt-6"
      />
    </>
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
export default async function CapitalPageRegister() {
  return <RegisterPage>{await CapitalPage()}</RegisterPage>;
}
