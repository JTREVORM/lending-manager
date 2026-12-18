import { UserCheck } from 'lucide-react';

import { GuarantorMergeHistory } from '@/components/guarantors/guarantor-merge-history';
import { GuarantorMergeWorklist } from '@/components/guarantors/guarantor-merge-worklist';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getCompanyBranding } from '@/lib/data/company';
import {
  listGuarantorDuplicateCandidates,
  listGuarantorMerges,
} from '@/lib/data/corrections';

export const metadata = { title: 'Possible duplicate guarantors' };

/**
 * One guarantor, one record.
 *
 * ## What the screen is for
 *
 * A guarantor entered twice has their undertakings split across two records,
 * and neither record is the whole truth about them: one holds the
 * identification and the photograph, the other is the one a loan names. The
 * loan is then refused approval for a fact the business is holding on the
 * other record — and the counter's only visible lever is to register the
 * person again, which makes a third record.
 *
 * The matching is `guarantor_duplicate_candidates()`, in the database: a
 * shared national identification number, a shared telephone, or two names
 * similar enough to be the same person. It is read rather than repeated here,
 * because a second matcher in TypeScript would eventually offer a pair the
 * merge then refused.
 *
 * ## Why the worklist can be empty and still be right
 *
 * The matcher is deliberately broad — it would rather show a pair that turns
 * out to be two brothers than miss one — and an empty list means nothing in
 * the directory looks like a duplicate. It does not mean there are none: two
 * records with different spellings, no shared number and no shared telephone
 * look like two people to any matcher, and are found by somebody who knows
 * the guarantor rather than by this page.
 */
export default async function DuplicateGuarantorsPage() {
  await guardPermission(ROUTES.guarantorDuplicates, 'guarantors:merge');

  const [candidates, merges, branding] = await Promise.all([
    listGuarantorDuplicateCandidates(),
    listGuarantorMerges({ limit: 10 }),
    getCompanyBranding(),
  ]);

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Guarantors"
        icon={UserCheck}
        back={{ href: ROUTES.guarantors, label: 'Guarantor Directory' }}
        title="Possible duplicate guarantors"
        description="Where the directory may hold two records of one guarantor. Choose which record is kept, say what establishes that they are the same person, and the database moves every undertaking, association, identification number and photograph onto it."
      />

      <Alert tone="info" title="What a merge will refuse">
        <p>
          Two records that carry <strong>different</strong> identification numbers are
          refused: two numbers are evidence of two people, whatever the names say. Two
          records standing behind the <strong>same</strong> loan are refused as well,
          because merging them would quietly halve that loan&rsquo;s guarantor count —
          detach one of them from the loan first. In both cases the records themselves
          have to be put right, and a merged record cannot be edited afterwards.
        </p>
      </Alert>

      <section aria-labelledby="worklist-heading" className="min-w-0 space-y-3">
        <h2 id="worklist-heading" className="text-text text-lg font-semibold">
          To decide
        </h2>
        <GuarantorMergeWorklist
          candidates={candidates}
          timeZone={branding.branding.timezone}
        />
      </section>

      <section aria-labelledby="merge-history-heading" className="min-w-0 space-y-3">
        <h2 id="merge-history-heading" className="text-text text-lg font-semibold">
          Records already merged
        </h2>
        <GuarantorMergeHistory merges={merges} timeZone={branding.branding.timezone} />
      </section>
    </div>
  );
}
