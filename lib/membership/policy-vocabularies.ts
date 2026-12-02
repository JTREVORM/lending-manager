import type { PolicyVocabularies } from '@/components/membership/policy-draft-form';
import {
  MEMBER_INTEREST_BASIS_LABELS,
  MEMBER_INTEREST_METHOD_LABELS,
  PROFIT_DISTRIBUTION_BASIS_LABELS,
  SAVINGS_WITHDRAWAL_RULE_LABELS,
} from '@/lib/domain/membership';

/**
 * The four vocabularies the policy configuration form offers, read on the
 * server.
 *
 * The form is a client component — it has conditional fields and a server
 * action's result to hold — and importing these label maps into it would pull
 * `lib/domain/membership` into the browser bundle to render four selects.
 * Reading them here and passing them down keeps the domain module on the
 * server while leaving it the one place each vocabulary is spelled.
 */
export function policyVocabularies(): PolicyVocabularies {
  const choices = (labels: Readonly<Record<string, string>>) =>
    Object.entries(labels).map(([value, label]) => ({ value, label }));

  return {
    interestBasis: choices(MEMBER_INTEREST_BASIS_LABELS),
    interestMethod: choices(MEMBER_INTEREST_METHOD_LABELS),
    savingsWithdrawal: choices(SAVINGS_WITHDRAWAL_RULE_LABELS),
    profitDistribution: choices(PROFIT_DISTRIBUTION_BASIS_LABELS),
  };
}
