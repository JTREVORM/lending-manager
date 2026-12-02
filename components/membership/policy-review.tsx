import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import {
  PolicyActivationForm,
  PolicyApprovalForm,
} from '@/components/membership/policy-decision-forms';
import type { MembershipPolicy } from '@/lib/data/membership';
import {
  activityOutstandingDecisions,
  MEMBERSHIP_ACTIVITIES,
  MEMBERSHIP_ACTIVITY_DESCRIPTIONS,
  MEMBERSHIP_ACTIVITY_LABELS,
  outstandingPolicyDecisions,
  UNDECIDED_POLICY_RULE_LABELS,
} from '@/lib/domain/membership';

/**
 * What a policy version will allow, and the act that commits to it.
 *
 * ## Why this is a Server Component
 *
 * It is a list computed from one row: no state, no handlers, nothing a click
 * changes. Rendering it on the server keeps the activity labels, the decision
 * labels and the readiness helpers out of the browser bundle — a module
 * nobody interacts with should not be airtime a field officer pays for. The
 * two forms underneath are the only parts that need a browser, and they take
 * primitives so that `policy-decision-forms.tsx` imports nothing from the
 * domain.
 *
 * ## Why the review exists at all
 *
 * Approval freezes every figure on the version. A version approved with
 * decisions still open has the activities that depend on them closed for
 * good, and publishing a new version is the only way back. The database is
 * right to work that way; a screen that let an Owner reach it with one
 * unlabelled button was not.
 *
 * So this answers, before anything is signed: which parts of the programme
 * will be open, which will be closed, and exactly which unanswered question
 * closes each one. The per-activity mapping is `MEMBERSHIP_ACTIVITY_RULES`,
 * which mirrors the generated readiness columns on the table — so this is the
 * answer the database will give, not a second opinion about it.
 */
export function PolicyReview({
  policy,
  anotherVersionInForce,
}: {
  readonly policy: MembershipPolicy;
  /** True when a different version already holds the single active slot. */
  readonly anotherVersionInForce: boolean;
}) {
  const outstanding = outstandingPolicyDecisions(policy);
  const approved = policy.approvedAt !== null;

  return (
    <div className="min-w-0 space-y-6">
      <Card className="p-4">
        <CardHeader
          as="h2"
          title="What this version will allow"
          description="Checked against the same rules the database applies, one line per part of the programme."
        />

        <ul aria-label="What this version will allow" className="mt-3 space-y-3">
          {MEMBERSHIP_ACTIVITIES.map((activity) => {
            const blocking = activityOutstandingDecisions(policy, activity);
            // Benefits wait on two further answers that are not among the
            // nine. Nullish rather than strict: both are optional on the
            // type, so undefined is reachable, and undefined is an absence
            // too.
            const benefitsExtra =
              activity === 'benefits' &&
              (policy.medicalBenefitYearBasis == null ||
                policy.deathConfirmationsRequired == null);
            const ready = blocking.length === 0 && !benefitsExtra;

            return (
              <li key={activity} className="border-border min-w-0 rounded-md border p-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-text text-sm font-semibold">
                    {MEMBERSHIP_ACTIVITY_LABELS[activity]}
                  </span>
                  <Badge tone={ready ? 'success' : 'warning'}>
                    {ready ? 'Will be open' : 'Will be closed'}
                  </Badge>
                </div>

                <p className="text-text-muted mt-1 text-xs">
                  {MEMBERSHIP_ACTIVITY_DESCRIPTIONS[activity]}
                </p>

                {ready ? null : (
                  <div className="mt-2">
                    <p className="text-text text-xs font-medium">Waiting on:</p>
                    <ul className="text-text-muted mt-1 list-disc space-y-0.5 pl-5 text-xs">
                      {blocking.map((rule) => (
                        <li key={rule}>{UNDECIDED_POLICY_RULE_LABELS[rule]}</li>
                      ))}
                      {activity === 'benefits' &&
                      policy.medicalBenefitYearBasis == null ? (
                        <li>How the benefit year is measured</li>
                      ) : null}
                      {activity === 'benefits' &&
                      policy.deathConfirmationsRequired == null ? (
                        <li>How many death confirmations are required</li>
                      ) : null}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      {approved ? (
        <Activation policy={policy} anotherVersionInForce={anotherVersionInForce} />
      ) : (
        <PolicyApprovalForm
          policyId={policy.id}
          version={policy.version}
          hasEffectiveDate={policy.effectiveFrom !== null}
          outstandingCount={outstanding.length}
        />
      )}
    </div>
  );
}

/** The three standings an approved version can be in. */
function Activation({
  policy,
  anotherVersionInForce,
}: {
  readonly policy: MembershipPolicy;
  readonly anotherVersionInForce: boolean;
}) {
  if (policy.status === 'active') {
    return (
      <Card className="p-4">
        <CardHeader as="h2" title="In force" />
        <Alert tone="success">
          Version {policy.version} is the policy in force. Members can be enrolled under
          it from {policy.effectiveFrom ?? 'its effective date'}.
        </Alert>
      </Card>
    );
  }

  if (policy.status === 'superseded') {
    return (
      <Card className="p-4">
        <CardHeader as="h2" title="Superseded" />
        <p className="text-text-muted text-sm">
          This version has been replaced. Members enrolled under it are still held to it.
        </p>
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <CardHeader
        as="h2"
        title="Put this version in force"
        description="Until a version is in force, no member can be enrolled."
      />

      {anotherVersionInForce ? (
        <Alert tone="info" title="Another version is already in force">
          Replacing the version in force moves every member across to the new terms, so it
          is done through policy transition management rather than from here.
        </Alert>
      ) : (
        <PolicyActivationForm
          policyId={policy.id}
          version={policy.version}
          effectiveFrom={policy.effectiveFrom}
        />
      )}
    </Card>
  );
}
