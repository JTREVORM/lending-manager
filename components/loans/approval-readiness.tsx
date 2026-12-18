import { AlertTriangle, Check, Info } from 'lucide-react';
import Link from 'next/link';

import { Card } from '@/components/ui/card';
import type { LoanReadinessCheck } from '@/lib/domain/loan';
import { cn } from '@/lib/utils/cn';

/**
 * The approver's checklist.
 *
 * Four lines, each answering one of the questions somebody actually asks
 * before releasing money: is the application complete, is there a guarantor
 * and are they who they say they are, did they sign, and what is behind the
 * loan. Every line is decided by `validate_loan_for_approval` — this adds no
 * rule — and a line that is not satisfied says which rule refuses it and links
 * to the tab where it is resolved.
 *
 * The fourth line is the one that was missing. Security is optional on most
 * products, and a screen that simply left it out had approvers asking whether
 * they had forgotten something.
 */
export function ApprovalReadiness({
  checks,
  base,
}: {
  readonly checks: readonly LoanReadinessCheck[];
  readonly base: string;
}) {
  return (
    <Card className="space-y-3">
      <h2 id="readiness-heading" className="text-text text-base font-semibold">
        Approval readiness
      </h2>

      <ul className="min-w-0 space-y-3">
        {checks.map((check) => (
          <li key={check.item} className="flex min-w-0 gap-2.5">
            <span
              aria-hidden
              className={cn(
                'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full',
                check.state === 'satisfied'
                  ? 'bg-success-surface text-success'
                  : check.state === 'outstanding'
                    ? 'bg-danger-surface text-danger'
                    : 'bg-surface-sunken text-text-muted',
              )}
            >
              {check.state === 'satisfied' ? (
                <Check className="size-4" strokeWidth={3} />
              ) : check.state === 'outstanding' ? (
                <AlertTriangle className="size-3.5" />
              ) : (
                <Info className="size-3.5" />
              )}
            </span>

            <div className="min-w-0">
              <p className="text-text text-sm font-semibold">
                {check.label}
                <span className="sr-only">
                  {check.state === 'satisfied'
                    ? ': satisfied'
                    : check.state === 'outstanding'
                      ? ': outstanding'
                      : ': optional'}
                </span>
              </p>

              {check.reasons.length === 0 ? (
                <p className="text-text-muted mt-0.5 text-sm break-words">
                  {check.summary}
                </p>
              ) : (
                <ul className="mt-0.5 space-y-1">
                  {check.reasons.map((reason) => (
                    <li key={reason.code} className="text-text-muted text-sm break-words">
                      {reason.explanation}{' '}
                      {/*
                        `data-blocker` carries the database's own refusal code
                        onto the element that acts on it, so a test can hold
                        the screen to what `validate_loan_for_approval`
                        returned rather than to a list it invented. It is read
                        by `tests/e2e/specs/phase4-lending.write.spec.ts`.

                        Underlined, not coloured: two links told apart by
                        colour alone was F-P3-5, and the correction applies
                        here before anybody has to find it a second time.
                      */}
                      {reason.selfService ? (
                        <Link
                          data-blocker={reason.code}
                          href={check.segment === '' ? base : `${base}/${check.segment}`}
                          className="text-accent font-medium underline underline-offset-2"
                        >
                          {reason.remedy}
                        </Link>
                      ) : (
                        <span data-blocker={reason.code}>{reason.remedy}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
