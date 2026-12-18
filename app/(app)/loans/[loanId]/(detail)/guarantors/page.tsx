import { notFound } from 'next/navigation';

import { LoanGuarantorSection } from '@/components/loans/loan-guarantor-section';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { PhoneValue } from '@/components/ui/data-value';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import {
  getCurrentConsentTerms,
  getLoanGuarantorEvidence,
  getLoanGuarantors,
  listRegisteredGuarantorCandidates,
  searchGuarantorCandidates,
} from '@/lib/data/loan-application';
import {
  getLoan,
  getLoanClientSnapshot,
  getLoanIdentitySnapshots,
} from '@/lib/data/loans';
import { getLoanProduct } from '@/lib/data/products';
import { loanApprovalFailures } from '@/lib/data/loans';
import { formatClientLocation, formatRecordedDate, maskNin } from '@/lib/domain/client';
import { termsAreEditable } from '@/lib/domain/loan';

export const metadata = { title: 'Loan guarantors' };

/**
 * Who stands behind this loan.
 *
 * ## One screen, not two
 *
 * Guarantors used to be captured on `/loans/<id>/application` and read back
 * on `/loans/<id>`, which meant two lists of the same people with different
 * controls, different wording and different rules about what could be
 * changed. A staff member who found a gap on the loan page had to work out
 * that the thing to do about it lived on another address.
 *
 * This is both: the people, what each of them is still missing against the
 * approval rule, the controls to fix it while a decision is outstanding, and
 * the frozen evidence once the loan is past approval.
 *
 * ## What is editable, and when
 *
 * *Which people* stand behind an application freezes at submission — that is
 * what the approver decides on, and `loan_guarantors_check_eligibility`
 * refuses a change. A guarantor's own file and an undertaking nobody has
 * signed yet do not freeze, in the schema or in the business, which is the
 * distinction LN260050 turned on. Both rules are the database's; this page
 * reads them off the loan's status rather than restating them.
 */
export default async function LoanGuarantorsPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly loanId: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { loanId } = await params;
  const context = await guardPermission(
    `${ROUTES.loans}/${loanId}/guarantors`,
    'loans:view',
  );

  const loan = await getLoan(loanId);

  if (loan === null) notFound();

  const search = await searchParams;
  const guarantorSearch = typeof search.g === 'string' ? search.g.trim() : '';

  const editable = termsAreEditable(loan.status);
  const awaitingDecision = loan.status === 'draft' || loan.status === 'pending_approval';
  const canLink = contextCan(context, 'guarantors:link');
  const canSeeSensitive = contextCan(context, 'loans:view_sensitive');

  const [guarantors, evidence, terms, product, failures, clientSnapshot, identities] =
    await Promise.all([
      getLoanGuarantors(loanId),
      getLoanGuarantorEvidence(loanId),
      getCurrentConsentTerms(),
      getLoanProduct(loan.productId),
      awaitingDecision ? loanApprovalFailures(loanId) : Promise.resolve([]),
      getLoanClientSnapshot(loanId),
      canSeeSensitive ? getLoanIdentitySnapshots(loanId) : Promise.resolve([]),
    ]);

  const candidates =
    editable && canLink
      ? await searchGuarantorCandidates(
          loanId,
          guarantorSearch === '' ? null : guarantorSearch,
        )
      : [];

  const registered = canLink
    ? await listRegisteredGuarantorCandidates(loan.clientId, loanId)
    : [];

  // The stricter of the two, which is the rule `validate_loan_for_approval`
  // applies: the business's floor is what every product sits above, and a
  // product may ask for more.
  const requiredGuarantors = Math.max(
    product?.minGuarantors ?? 0,
    Number(
      failures.find((failure) => failure.code === 'insufficient_guarantors')?.detail ?? 0,
    ),
  );

  const ninFor = (subjectId: string | null): string | null =>
    subjectId === null
      ? null
      : (identities.find((snapshot) => snapshot.subjectId === subjectId)?.nin ?? null);

  return (
    <div className="min-w-0 space-y-5">
      {/*
        The way out, for the applications the old screen already produced.

        A submitted application cannot have a guarantor added to it — the
        eligibility trigger refuses the write — so one that left draft short of
        its guarantors is stuck. Nothing is attached and no consent is implied:
        putting a named person on the hook for somebody else's debt is a
        decision a member of staff takes with that person.
      */}
      {!editable && awaitingDecision && guarantors.length < requiredGuarantors ? (
        <Alert tone="danger">
          This application has{' '}
          {guarantors.length === 0
            ? 'no guarantor'
            : guarantors.length === 1
              ? 'one guarantor'
              : `${String(guarantors.length)} guarantors`}{' '}
          and needs {requiredGuarantors === 1 ? 'one' : String(requiredGuarantors)}, so
          approval will refuse it. Who stands behind an application cannot be changed once
          it has been submitted.
          {registered.length > 0
            ? ` The borrower already has ${
                registered.length === 1 ? 'a guarantor' : 'guarantors'
              } registered — ${registered
                .map((candidate) => candidate.fullName)
                .join(', ')} — who can be added once it is back in draft.`
            : ''}{' '}
          {contextCan(context, 'loans:submit') &&
          loan.submittedById !== null &&
          loan.submittedById === context.profileId
            ? 'You submitted it, so you can take it back yourself from the Overview.'
            : 'An Owner or Manager returns it for correction from the Overview, which keeps the guarantors already on it.'}
        </Alert>
      ) : null}

      <h2 id="loan-guarantors-heading" className="text-text text-base font-semibold">
        Guarantors
      </h2>

      <LoanGuarantorSection
        loanId={loan.id}
        guarantors={guarantors}
        candidates={candidates}
        registered={registered}
        searchTerm={guarantorSearch}
        terms={terms}
        editable={editable}
        awaitingDecision={awaitingDecision}
        canLink={canLink}
        canCreate={contextCan(context, 'guarantors:create') && canLink}
        canUpdateGuarantor={contextCan(context, 'guarantors:update')}
        requiredCount={requiredGuarantors}
      />

      {/* --- The evidence, once a decision has been taken ---------------- */}
      {evidence.length > 0 ? (
        <section aria-labelledby="evidence-heading" className="min-w-0 space-y-3">
          <h2 id="evidence-heading" className="text-text text-base font-semibold">
            Guarantors, as recorded at approval
          </h2>

          <ul className="space-y-3">
            {evidence.map((guarantor) => (
              <li
                key={`${guarantor.source}-${guarantor.guarantorId ?? guarantor.guarantorClientId ?? guarantor.fullName}`}
                className="border-border bg-surface min-w-0 rounded-lg border p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="text-text font-medium break-words">
                    {guarantor.fullName}
                  </p>
                  <span className="text-text-muted shrink-0 text-sm">
                    {guarantor.subjectKind === 'client'
                      ? 'Existing client'
                      : 'External guarantor'}
                  </span>
                </div>
                <dl className="mt-2 grid min-w-0 gap-3 text-sm sm:grid-cols-2">
                  <Detail label="Relationship">{guarantor.relationshipToClient}</Detail>
                  <Detail label="Phone">
                    <PhoneValue value={guarantor.phone} />
                  </Detail>
                  <Detail label="Occupation">{guarantor.occupation ?? '—'}</Detail>
                  <Detail label="Location">
                    {guarantor.location ?? '—'}
                    {guarantor.district === null ? '' : `, ${guarantor.district}`}
                  </Detail>
                  <Detail label="Photograph on file">
                    {guarantor.hadPhotograph ? 'Yes' : 'No'}
                  </Detail>
                  <Detail label="Undertaking">
                    {guarantor.consentedAt === null
                      ? 'Signed on paper, before this was recorded'
                      : `Version ${guarantor.consentVersion ?? '—'}, signed by ${guarantor.signatureName ?? '—'} and witnessed by ${guarantor.witnessName ?? '—'} on ${formatRecordedDate(guarantor.consentedAt)}`}
                  </Detail>
                  <Detail label="Identification">
                    {!canSeeSensitive ? (
                      <span className="text-text-muted">Restricted.</span>
                    ) : ninFor(guarantor.guarantorId ?? guarantor.guarantorClientId) ===
                      null ? (
                      '—'
                    ) : (
                      <span className="text-text font-mono">
                        {maskNin(
                          ninFor(guarantor.guarantorId ?? guarantor.guarantorClientId) ??
                            '',
                        )}
                      </span>
                    )}
                  </Detail>
                </dl>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* --- The borrower, as the loan recorded them --------------------- */}
      {clientSnapshot !== null ? (
        <section aria-labelledby="borrower-heading" className="min-w-0 space-y-3">
          <h2 id="borrower-heading" className="text-text text-base font-semibold">
            Borrower, as recorded at approval
          </h2>
          <p className="text-text-muted text-sm">
            Captured {formatRecordedDate(clientSnapshot.capturedAt)}. Later changes to the
            client&rsquo;s profile do not alter this.
          </p>

          <Card>
            <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
              <Detail label="Name">{clientSnapshot.fullName}</Detail>
              <Detail label="Client number">
                <span className="font-mono">{clientSnapshot.clientNumber}</span>
              </Detail>
              <Detail label="Phone">
                <PhoneValue value={clientSnapshot.phone} />
              </Detail>
              <Detail label="Occupation">
                {clientSnapshot.occupation ?? <span className="text-text-muted">—</span>}
              </Detail>
              <Detail label="Location">
                {formatClientLocation(
                  clientSnapshot.villageArea,
                  clientSnapshot.district,
                ) ?? <span className="text-text-muted">—</span>}
              </Detail>
              <Detail label="Status at approval">
                {clientSnapshot.clientStatusAtOrigination}
              </Detail>
              <Detail label="Identification">
                {!canSeeSensitive ? (
                  <span className="text-text-muted">
                    Restricted. You do not have permission to view this.
                  </span>
                ) : ninFor(clientSnapshot.clientId) === null ? (
                  '—'
                ) : (
                  <details className="min-w-0">
                    <summary className="text-text min-h-11 cursor-pointer font-mono">
                      {maskNin(ninFor(clientSnapshot.clientId) ?? '')}
                      <span className="text-accent ml-2 font-sans text-sm">Show</span>
                    </summary>
                    <span className="text-text font-mono break-all">
                      {ninFor(clientSnapshot.clientId)}
                    </span>
                  </details>
                )}
              </Detail>
            </dl>
          </Card>
        </section>
      ) : null}
    </div>
  );
}

function Detail({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted text-sm">{label}</dt>
      <dd className="text-text mt-0.5 break-words">{children}</dd>
    </div>
  );
}
