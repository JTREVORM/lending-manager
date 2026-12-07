import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Money } from '@/components/ui/money';
import { DateValue } from '@/components/ui/data-value';
import { paymentMethodLabel, type PaymentMethodLabels } from '@/lib/domain/payment';
import { MEMBERSHIP_STATUS_LABELS, type MembershipStatus } from '@/lib/domain/membership';
import type { MembershipDetail } from '@/lib/data/membership';
import type { FeeReceiptSummary } from '@/lib/data/savings';

/**
 * A member's own membership record — Polytos Phase 3, §8.
 *
 * ## Why this is not `ClientMembershipPanel` with a flag
 *
 * The staff panel carries the status-management controls, the internal notes
 * field, and who changed the status and when. The member must see none of
 * those: two are things §7 forbids showing them, and the third is a control
 * they do not hold. A shared component with an `audience` prop deciding
 * whether internal notes render is a component one careless edit away from
 * rendering them to the person they are written about — which would be the
 * single worst leak this system could have.
 *
 * So there are two panels. The figures are the same figures, from the same
 * view, read as the member through the self-clause on `clients.profile_id`.
 *
 * ## What it says about status, and in whose words
 *
 * The status label comes from the shared domain constants, so the member and
 * the counter call it the same thing. The *explanation* beneath it is written
 * for the member: `MEMBERSHIP_STATUS_DESCRIPTIONS` is the counter's wording
 * and talks about applications being taken and savings accruing, which is the
 * business describing its own process. `statusReason` is deliberately not
 * rendered either — it is the note staff wrote when they changed the status,
 * and it is written about the member rather than to them.
 *
 * ## The policy gates, as entitlements rather than switches
 *
 * `policySavingsEnabled` and the rest are the gates on the policy version this
 * member was enrolled under. They are shown as what the membership entitles
 * them to, which is what a member asked. A gate that is off is stated as not
 * yet available rather than hidden: a member who was told at the counter that
 * benefits were coming should not find the subject missing.
 */
export function PortalMembershipPanel({
  membership,
  feeReceipt,
  methodLabels,
}: {
  readonly membership: MembershipDetail;
  /** The registration fee as receipted, or null if none is posted. */
  readonly feeReceipt: FeeReceiptSummary | null;
  /**
   * Phase 7, F17. The display names from the payment channel register, so a
   * fee receipted through a channel the business registered reads as that
   * channel's name. Optional, because `paymentMethodLabel` falls back to the
   * historical names for a code recorded before the register existed — §8's
   * requirement that an old receipt keeps reading correctly.
   */
  readonly methodLabels?: PaymentMethodLabels;
}) {
  return (
    <div className="min-w-0 space-y-4">
      <Card className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-text min-w-0 text-base font-semibold">
            Membership <span className="font-mono">{membership.membershipNumber}</span>
          </h2>
          <Badge tone={statusTone(membership.status)}>
            {MEMBERSHIP_STATUS_LABELS[membership.status]}
          </Badge>
        </div>

        <p className="text-text-muted mt-1 text-sm">
          {statusSentence(membership.status)}
        </p>

        <dl className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-text-muted text-sm">Member</dt>
            <dd className="text-text break-words">{membership.fullName}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-text-muted text-sm">Customer number</dt>
            <dd className="text-text font-mono break-words">{membership.clientNumber}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-text-muted text-sm">Applied on</dt>
            <dd className="text-text">
              <DateValue value={membership.appliedOn} />
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-text-muted text-sm">Member since</dt>
            <dd className="text-text">
              {membership.activatedOn === null ? (
                'Not yet active'
              ) : (
                <DateValue value={membership.activatedOn} />
              )}
            </dd>
          </div>
          {membership.endedOn === null ? null : (
            <div className="min-w-0">
              <dt className="text-text-muted text-sm">Ended on</dt>
              <dd className="text-text">
                <DateValue value={membership.endedOn} />
              </dd>
            </div>
          )}
          {membership.branchName === null ? null : (
            <div className="min-w-0">
              <dt className="text-text-muted text-sm">Branch</dt>
              <dd className="text-text break-words">{membership.branchName}</dd>
            </div>
          )}
          <div className="min-w-0">
            <dt className="text-text-muted text-sm">Terms you agreed to</dt>
            <dd className="text-text break-words">Version {membership.policyVersion}</dd>
            <dd className="text-text-muted text-xs">
              The rules in force when you joined. They do not change under you
            </dd>
          </div>
        </dl>
      </Card>

      <Card className="min-w-0">
        <h3 className="text-text text-sm font-semibold">Your registration fee</h3>

        {feeReceipt === null ? (
          <p className="text-text-muted mt-1 text-sm">
            We have no record of a registration fee on your membership yet. If you have
            paid one, please bring your receipt and our staff will check it with you.
          </p>
        ) : (
          <>
            <dl className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="min-w-0">
                <dt className="text-text-muted text-sm">Amount paid</dt>
                <dd className="text-text tabular-nums">
                  <Money amount={feeReceipt.amount} />
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-text-muted text-sm">Receipt number</dt>
                <dd className="text-text font-mono break-words">
                  {feeReceipt.receiptNumber}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-text-muted text-sm">Paid on</dt>
                <dd className="text-text">
                  <DateValue value={feeReceipt.businessDate} />
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-text-muted text-sm">How you paid</dt>
                <dd className="text-text break-words">
                  {paymentMethodLabel(feeReceipt.paymentMethod, methodLabels)}
                  {feeReceipt.externalReference === null
                    ? ''
                    : ` · ${feeReceipt.externalReference}`}
                </dd>
              </div>
            </dl>

            {/* `recordedByLabel` is on this record and is not rendered: who
                took the fee is internal information about the business's own
                people, and the member's question is whether it was received. */}

            {feeReceipt.reversedAt === null ? null : (
              <Alert tone="warning" className="mt-3">
                This receipt has since been withdrawn. Please speak to our staff — bring
                the receipt and they will explain and correct it with you.
              </Alert>
            )}
          </>
        )}
      </Card>

      <Card className="min-w-0">
        <h3 className="text-text text-sm font-semibold">What your membership includes</h3>
        <ul className="mt-3 min-w-0 space-y-2">
          <Entitlement
            label="A savings account with us"
            enabled={membership.policySavingsEnabled}
          />
          <Entitlement
            label="Borrowing against your savings"
            enabled={membership.policyMemberLendingEnabled}
          />
          <Entitlement
            label="Member benefits you can claim"
            enabled={membership.policyBenefitsEnabled}
          />
          <Entitlement
            label="A share of the profits"
            enabled={membership.policyProfitSharingEnabled}
          />
        </ul>
        <p className="text-text-muted mt-3 text-sm">
          These are the terms of version {membership.policyVersion}, the rules in force
          when you joined. Anything shown as not yet available is something the business
          has not opened yet — please ask our staff.
        </p>
      </Card>
    </div>
  );
}

function Entitlement({
  label,
  enabled,
}: {
  readonly label: string;
  readonly enabled: boolean;
}) {
  return (
    <li className="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <span className="text-text min-w-0 text-sm">{label}</span>
      <Badge tone={enabled ? 'success' : 'neutral'}>
        {enabled ? 'Included' : 'Not yet available'}
      </Badge>
    </li>
  );
}

function statusTone(
  status: MembershipStatus,
): 'success' | 'info' | 'warning' | 'neutral' {
  switch (status) {
    case 'active':
      return 'success';
    case 'pending':
      return 'info';
    case 'suspended':
      return 'warning';
    default:
      return 'neutral';
  }
}

/**
 * The status, said to the member rather than about them.
 *
 * `MEMBERSHIP_STATUS_DESCRIPTIONS` exists and is not used here: it is the
 * counter's wording — "an application has been taken", "savings accrue" — and
 * describes the business's own process in the third person. §11 asks for the
 * customer's language.
 */
function statusSentence(status: MembershipStatus): string {
  switch (status) {
    case 'active':
      return 'Your membership is active and in good standing.';
    case 'pending':
      return 'Your membership is still being completed. Our staff will tell you what is still needed.';
    case 'suspended':
      return 'Your membership is suspended, so member services are not available to you at the moment. Please speak to our staff.';
    case 'withdrawn':
      return 'Your membership has ended. Your records are kept, and our staff can explain what that means for you.';
    case 'deceased':
      return 'This membership is closed. Please speak to our staff.';
  }
}
