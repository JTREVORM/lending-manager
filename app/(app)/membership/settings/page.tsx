import { SlidersHorizontal } from 'lucide-react';
import Link from 'next/link';

import { BenefitSettingsForm } from '@/components/membership/settings/benefits-form';
import { GeneralMembershipSettingsForm } from '@/components/membership/settings/general-form';
import { MemberLendingSettingsForm } from '@/components/membership/settings/lending-form';
import { MembershipReadinessPanel } from '@/components/membership/settings/readiness-panel';
import { ProfitSharingSettingsForm } from '@/components/membership/settings/profit-sharing-form';
import { SavingsSettingsForm } from '@/components/membership/settings/savings-form';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { PageHeader, SectionHeader } from '@/components/ui/page-header';
import { SectionTabs } from '@/components/ui/section-tabs';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { getMembershipTermsBaseline } from '@/lib/data/membership';
import {
  MEMBER_INTEREST_BASIS_LABELS,
  MEMBER_INTEREST_METHOD_LABELS,
  PROFIT_DISTRIBUTION_BASIS_LABELS,
  SAVINGS_WITHDRAWAL_RULE_LABELS,
} from '@/lib/domain/membership';
import {
  getMembershipActivityStates,
  getMembershipSettingsEffects,
  getMonthlyRepaymentConvention,
} from '@/lib/data/membership-settings';
import {
  MEMBERSHIP_SETTINGS_SECTION_DESCRIPTIONS,
  MEMBERSHIP_SETTINGS_SECTION_LABELS,
  MEMBERSHIP_SETTINGS_SECTIONS,
  MONTH_ANCHOR_LABELS,
  type MembershipSettingsSection,
} from '@/lib/domain/membership-settings';
import { bpsToPercent, toBps } from '@/lib/domain/rate';

export const metadata = { title: 'Membership settings' };

/**
 * Membership Settings — the whole of Phase 8's user-facing answer.
 *
 * ## What this screen replaced
 *
 * Four screens and a sequence an Owner had to learn: a policy register, a new
 * draft form, a version page whose Record-date, Approve and Activate buttons
 * each appeared only once the one before it had been pressed, and a
 * policy-transition management page. The brief's §2 lists the seven concepts
 * that workflow made a business user handle — *"Membership Policy Version 1,
 * Membership Policy Version 2, draft policy, approve policy, publish policy,
 * put policy in force, policy transition management"* — and asks for none of
 * them.
 *
 * So: five sections, one Save each, and the database does the sequence in one
 * transaction. The ordinary workflow the brief asks for —
 *
 *     Open Membership Settings → Configure rules → Review effects
 *       → Save settings → Relevant functionality becomes available
 *
 * — is the literal shape of every section on this page.
 *
 * ## What it deliberately did not replace
 *
 * The versioning underneath. Every save still mints an effective-dated,
 * approved version, still freezes it, still records who saved it and when,
 * and still leaves existing members on the terms they accepted. §3 of the
 * brief: *"Do not discard the existing financial integrity mechanisms merely
 * to simplify the interface."* The configuration history at
 * `/membership/policies` is where that record is read, and it is linked from
 * the foot of this page rather than hidden.
 *
 * ## Why a Secretary sees this page at all
 *
 * `membership:view` guards the `/membership` prefix, so a Secretary/Treasurer
 * reaches it — and should. *"What does it cost to join"* and *"are we taking
 * savings at the moment"* are counter questions, and the counter should not
 * have to ring the Owner to answer them. They see the configuration and the
 * readiness panel, and not one control that would change either:
 * `membership_policy:manage` is Owner/Administrator-only, the forms are
 * rendered only behind it, and the database refuses the write regardless.
 */

const SECTION_HEADINGS: Readonly<Record<MembershipSettingsSection, string>> = {
  general: 'general-heading',
  savings: 'savings-heading',
  lending: 'lending-heading',
  benefits: 'benefits-heading',
  profit_sharing: 'profit-sharing-heading',
};

/** A number as a form field: empty where the business has not decided. */
function field(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

/** A rate held in basis points, as the percentage a person typed. */
function rateField(bps: number | null | undefined): string {
  return bps === null || bps === undefined ? '' : String(bpsToPercent(toBps(bps)));
}

/** A savings multiple held in basis points, as the multiple a person typed. */
function multipleField(bps: number | null | undefined): string {
  if (bps === null || bps === undefined) return '';

  const times = bps / 10000;

  return Number.isInteger(times)
    ? String(times)
    : times.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

/** A yes/no decision as the select's value: empty where it is undecided. */
function booleanField(value: boolean | null | undefined): string {
  return value === null || value === undefined ? '' : value ? 'yes' : 'no';
}

export default async function MembershipSettingsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await guardPermission(ROUTES.membershipSettings, 'membership:view');

  const params = await searchParams;
  const raw = Array.isArray(params.section) ? params.section[0] : params.section;
  // An unrecognised section opens the page at the top rather than erroring, as
  // the company settings page does: a hand-edited query string is not a
  // reason to refuse a settings screen.
  const openAt =
    raw === undefined ? undefined : SECTION_HEADINGS[raw as MembershipSettingsSection];

  const [terms, states, effects, convention] = await Promise.all([
    getMembershipTermsBaseline(),
    getMembershipActivityStates(),
    getMembershipSettingsEffects(),
    getMonthlyRepaymentConvention(),
  ]);

  const canManage = contextCan(context, 'membership_policy:manage');

  /**
   * The activity whose availability switch a section carries.
   *
   * General carries enrolment's, because "is the business taking members" is
   * the general question. The other three map to themselves.
   */
  const activityFor = (
    section: MembershipSettingsSection,
  ): 'enrolment' | 'savings' | 'lending' | 'benefits' | 'profit_sharing' =>
    section === 'general' ? 'enrolment' : section;

  const offered = (section: MembershipSettingsSection): boolean =>
    states.find((state) => state.activity === activityFor(section))?.offered ?? true;

  const withheldReason = (section: MembershipSettingsSection): string =>
    states.find((state) => state.activity === activityFor(section))?.withheldReason ?? '';

  const nothingInForce = states.every((state) => !state.started);

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Membership Programme"
        icon={SlidersHorizontal}
        back={{ href: ROUTES.membership, label: 'Membership' }}
        title="Membership settings"
        description="What the business offers its members, what it costs them, and what they have to do to qualify. Save a section and what it opens becomes available."
        status={canManage ? null : <Badge tone="neutral">Read-only</Badge>}
      />

      {terms === null ? (
        <Alert tone="danger" title="The membership programme could not be read">
          Tell your administrator. Nothing is treated as available until it can be read.
        </Alert>
      ) : (
        <>
          {/* §9: a feature the business has not enabled gets a clear
              explanation, and a disabled one must not look broken. This panel
              is where that is said, and it is first because it is what the
              reader came to find out. */}
          <MembershipReadinessPanel states={states} canManage={canManage} />

          {nothingInForce && canManage ? (
            <Alert tone="info" title="Start here">
              <p>
                Fill in a section below and press its Save button. There is no draft to
                approve and no version to publish — saving a section puts it in force from
                today, records who saved it, and opens whatever that section governs.
              </p>
              <p className="mt-2">
                The figures already on the forms are the programme your management
                recorded. Change what you want to change and save; leave the rest.
              </p>
            </Alert>
          ) : null}

          {canManage ? null : (
            <Alert tone="info" title="You can read these settings, not change them">
              An Owner or Administrator sets the membership programme&rsquo;s rules.
              Everything below is what they have saved.
            </Alert>
          )}

          <SectionTabs
            label="Membership settings sections"
            initial={openAt}
            tabs={MEMBERSHIP_SETTINGS_SECTIONS.map((section) => ({
              id: SECTION_HEADINGS[section],
              label: MEMBERSHIP_SETTINGS_SECTION_LABELS[section],
            }))}
          />

          {/* --- 1. General ------------------------------------------------ */}
          <section aria-labelledby={SECTION_HEADINGS.general}>
            <SectionHeader
              id={SECTION_HEADINGS.general}
              title={MEMBERSHIP_SETTINGS_SECTION_LABELS.general}
              description={MEMBERSHIP_SETTINGS_SECTION_DESCRIPTIONS.general}
            />

            {canManage ? (
              <GeneralMembershipSettingsForm
                pendingApplications={effects?.membershipApplicationsPending ?? 0}
                stored={{
                  programmeName: terms.title,
                  enrolmentOffered: offered('general'),
                  enrolmentWithheldReason: withheldReason('general'),
                  registrationFee: field(terms.registrationFee),
                  savingsQualifyingMonths: field(terms.savingsQualifyingMonths),
                  meetingAbsenceFine: field(terms.meetingAbsenceFine),
                }}
              />
            ) : (
              <Card>
                <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
                  <Reading label="Programme" value={terms.title} />
                  <Reading
                    label="Taking new members"
                    value={offered('general') ? 'Yes' : withheldReason('general')}
                  />
                  <Reading
                    label="Registration fee"
                    value={`UGX ${terms.registrationFee.toLocaleString('en-UG')}`}
                  />
                  <Reading
                    label="Qualifying months of savings"
                    value={`${String(terms.savingsQualifyingMonths)} months`}
                  />
                  <Reading
                    label="Meeting absence charge"
                    value={
                      terms.meetingAbsenceFine === null
                        ? 'Not charged'
                        : `UGX ${terms.meetingAbsenceFine.toLocaleString('en-UG')}`
                    }
                  />
                </dl>
              </Card>
            )}
          </section>

          {/* --- 2. Savings ----------------------------------------------- */}
          <section aria-labelledby={SECTION_HEADINGS.savings}>
            <SectionHeader
              id={SECTION_HEADINGS.savings}
              title={MEMBERSHIP_SETTINGS_SECTION_LABELS.savings}
              description={MEMBERSHIP_SETTINGS_SECTION_DESCRIPTIONS.savings}
            />

            {canManage ? (
              <SavingsSettingsForm
                openAccounts={effects?.savingsAccountsOpen ?? 0}
                stored={{
                  savingsOffered: offered('savings'),
                  savingsWithheldReason: withheldReason('savings'),
                  monthlySavingsMinimum: field(terms.monthlySavingsMinimum),
                  qualifyingMonthsConsecutive: booleanField(
                    terms.qualifyingMonthsConsecutive,
                  ),
                  savingsWithdrawalWithActiveLoan:
                    terms.savingsWithdrawalWithActiveLoan ?? '',
                }}
              />
            ) : (
              <Card>
                <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
                  <Reading
                    label="Taking member savings"
                    value={offered('savings') ? 'Yes' : withheldReason('savings')}
                  />
                  <Reading
                    label="Minimum monthly contribution"
                    value={`UGX ${terms.monthlySavingsMinimum.toLocaleString('en-UG')}`}
                  />
                  <Reading
                    label="Must qualifying months run consecutively?"
                    value={
                      terms.qualifyingMonthsConsecutive === null
                        ? 'Not chosen yet'
                        : terms.qualifyingMonthsConsecutive
                          ? 'Yes'
                          : 'No'
                    }
                  />
                  <Reading
                    label="Withdrawing savings while a member loan is outstanding"
                    value={
                      terms.savingsWithdrawalWithActiveLoan === null
                        ? 'Not chosen yet'
                        : SAVINGS_WITHDRAWAL_RULE_LABELS[
                            terms.savingsWithdrawalWithActiveLoan
                          ]
                    }
                  />
                </dl>
              </Card>
            )}
          </section>

          {/* --- 3. Member lending ---------------------------------------- */}
          <section aria-labelledby={SECTION_HEADINGS.lending}>
            <SectionHeader
              id={SECTION_HEADINGS.lending}
              title={MEMBERSHIP_SETTINGS_SECTION_LABELS.lending}
              description={MEMBERSHIP_SETTINGS_SECTION_DESCRIPTIONS.lending}
            />

            {canManage ? (
              <MemberLendingSettingsForm
                outstandingLoans={effects?.memberLoansOutstanding ?? 0}
                monthAnchorDecided={convention.anchor !== null}
                stored={{
                  memberLendingOffered: offered('lending'),
                  memberLendingWithheldReason: withheldReason('lending'),
                  memberLoanInterestRate: rateField(terms.memberLoanInterestRateBps),
                  interestBasis: terms.interestBasis ?? '',
                  interestMethod: terms.interestMethod ?? '',
                  savingsToLoanMultiplier: multipleField(
                    terms.savingsToLoanMultiplierBps,
                  ),
                  memberLoanMaxTermMonths: field(terms.memberLoanMaxTermMonths),
                  memberLoanWeeklyCadenceMaxMonths: field(
                    terms.memberLoanWeeklyCadenceMaxMonths,
                  ),
                  nonMemberLoanMaxTermMonths: field(terms.nonMemberLoanMaxTermMonths),
                  monthAnchor: convention.anchor ?? '',
                }}
              />
            ) : (
              <Card>
                <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
                  <Reading
                    label="Offering member loans"
                    value={offered('lending') ? 'Yes' : withheldReason('lending')}
                  />
                  <Reading
                    label="Interest rate"
                    value={`${rateField(terms.memberLoanInterestRateBps)}%`}
                  />
                  <Reading
                    label="How often the rate is charged"
                    value={
                      terms.interestBasis === null
                        ? 'Not chosen yet'
                        : MEMBER_INTEREST_BASIS_LABELS[terms.interestBasis]
                    }
                  />
                  <Reading
                    label="What the rate is charged on"
                    value={
                      terms.interestMethod === null
                        ? 'Not chosen yet'
                        : MEMBER_INTEREST_METHOD_LABELS[terms.interestMethod]
                    }
                  />
                  <Reading
                    label="How much a member may borrow against their savings"
                    value={
                      terms.savingsToLoanMultiplierBps === null
                        ? 'Not chosen yet'
                        : `${multipleField(terms.savingsToLoanMultiplierBps)} times their savings`
                    }
                  />
                  <Reading
                    label="Longest member loan"
                    value={`${String(terms.memberLoanMaxTermMonths)} months`}
                  />
                  <Reading
                    label="Weekly collection up to"
                    value={`${String(terms.memberLoanWeeklyCadenceMaxMonths)} months`}
                  />
                  <Reading
                    label="Monthly repayment date convention"
                    value={
                      convention.anchor === null
                        ? 'Not chosen yet'
                        : MONTH_ANCHOR_LABELS[convention.anchor]
                    }
                  />
                </dl>
              </Card>
            )}
          </section>

          {/* --- 4. Benefits ---------------------------------------------- */}
          <section aria-labelledby={SECTION_HEADINGS.benefits}>
            <SectionHeader
              id={SECTION_HEADINGS.benefits}
              title={MEMBERSHIP_SETTINGS_SECTION_LABELS.benefits}
              description={MEMBERSHIP_SETTINGS_SECTION_DESCRIPTIONS.benefits}
            />

            {canManage ? (
              <BenefitSettingsForm
                decidedClaims={effects?.benefitClaimsDecided ?? 0}
                stored={{
                  benefitsOffered: offered('benefits'),
                  benefitsWithheldReason: withheldReason('benefits'),
                  medicalBenefitRate: rateField(terms.medicalBenefitRateBps),
                  medicalBenefitMinAdmissionDays: field(
                    terms.medicalBenefitMinAdmissionDays,
                  ),
                  medicalBenefitCapMode: terms.medicalBenefitCapMode ?? '',
                  medicalBenefitAnnualCap: field(terms.medicalBenefitAnnualCap),
                  medicalBenefitClaimsPerYear: field(terms.medicalBenefitClaimsPerYear),
                  medicalBenefitYearBasis: terms.medicalBenefitYearBasis ?? '',
                  benefitQualificationBasis: terms.benefitQualificationBasis ?? '',
                  benefitWaitingPeriodDays: field(terms.benefitWaitingPeriodDays),
                  familyCondolenceBenefit: field(terms.familyCondolenceBenefit),
                  memberBereavementBenefit: field(terms.memberBereavementBenefit),
                  deathConfirmationsRequired: field(terms.deathConfirmationsRequired),
                }}
              />
            ) : (
              <Card>
                <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
                  <Reading
                    label="Offering membership benefits"
                    value={offered('benefits') ? 'Yes' : withheldReason('benefits')}
                  />
                  <Reading
                    label="Medical benefit share of the bill"
                    value={`${rateField(terms.medicalBenefitRateBps)}%`}
                  />
                  <Reading
                    label="Yearly ceiling on the medical benefit"
                    value={
                      terms.medicalBenefitCapMode === null
                        ? 'Not chosen yet'
                        : terms.medicalBenefitCapMode === 'no_separate_cap'
                          ? 'No yearly ceiling'
                          : `UGX ${(terms.medicalBenefitAnnualCap ?? 0).toLocaleString('en-UG')}`
                    }
                  />
                  <Reading
                    label="Family condolence payment"
                    value={`UGX ${terms.familyCondolenceBenefit.toLocaleString('en-UG')}`}
                  />
                  <Reading
                    label="Member bereavement payment"
                    value={`UGX ${terms.memberBereavementBenefit.toLocaleString('en-UG')}`}
                  />
                </dl>
              </Card>
            )}
          </section>

          {/* --- 5. Profit sharing ---------------------------------------- */}
          <section aria-labelledby={SECTION_HEADINGS.profit_sharing}>
            <SectionHeader
              id={SECTION_HEADINGS.profit_sharing}
              title={MEMBERSHIP_SETTINGS_SECTION_LABELS.profit_sharing}
              description={MEMBERSHIP_SETTINGS_SECTION_DESCRIPTIONS.profit_sharing}
            />

            {canManage ? (
              <ProfitSharingSettingsForm
                stored={{
                  profitSharingOffered: offered('profit_sharing'),
                  profitSharingWithheldReason: withheldReason('profit_sharing'),
                  profitDistributionBasis: terms.profitDistributionBasis ?? '',
                }}
              />
            ) : (
              <Card>
                <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
                  <Reading
                    label="Sharing profit with members"
                    value={
                      offered('profit_sharing') ? 'Yes' : withheldReason('profit_sharing')
                    }
                  />
                  <Reading
                    label="How the share is worked out"
                    value={
                      terms.profitDistributionBasis === null
                        ? 'Not chosen yet'
                        : PROFIT_DISTRIBUTION_BASIS_LABELS[terms.profitDistributionBasis]
                    }
                  />
                </dl>
              </Card>
            )}
          </section>

          {/* §12: historical configuration records are preserved, and
              reachable. Last, because a business user does not need them to
              do their job — and present, because an auditor does. */}
          <section aria-labelledby="history-heading" className="min-w-0 space-y-3">
            <SectionHeader
              id="history-heading"
              title="Configuration history"
              description="Every set of terms the business has had, the exact period each was in force for, and who saved it."
            />
            <Card>
              <p className="text-text-muted text-sm">
                A member is held to the terms they joined under, so a superseded set of
                terms is still somebody&rsquo;s agreement. Nothing is deleted.
              </p>
              <p className="mt-3">
                <Link
                  className="text-accent text-sm underline"
                  href={ROUTES.membershipPolicies}
                >
                  Open the configuration history
                </Link>
              </p>
            </Card>
          </section>
        </>
      )}
    </div>
  );
}

/** One setting, as a reader who may not change it sees it. */
function Reading({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-text-muted text-xs">{label}</dt>
      <dd className="text-text mt-0.5 text-sm break-words">{value}</dd>
    </div>
  );
}
