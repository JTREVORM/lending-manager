import { Users } from 'lucide-react';

import { MergeHistory } from '@/components/corrections/correction-history';
import { MergeWorklist } from '@/components/corrections/merge-worklist';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { guardPermission } from '@/lib/auth/guard';
import { getCompanyBranding } from '@/lib/data/company';
import { listClientMerges, listDuplicateCandidates } from '@/lib/data/corrections';

export const metadata = { title: 'Possible duplicate records' };

/**
 * One borrower, one record.
 *
 * ## What the screen is for
 *
 * A borrower entered twice has their loans, payments and history split across
 * two files, and every figure about them is then wrong in both directions:
 * neither file shows what they owe, and a second loan can be written to
 * somebody who already has one.
 *
 * The matching is `client_duplicate_candidates()`, in the database: a shared
 * national identification number, a shared telephone, or two names similar
 * enough to be the same person. It is read rather than repeated here, because
 * a second matcher in TypeScript would eventually offer a pair the merge then
 * refused.
 *
 * ## Why the worklist can be empty and still be right
 *
 * The matcher is deliberately broad — it would rather show a pair that turns
 * out to be two brothers than miss one — and an empty list means nothing in
 * the register looks like a duplicate. It does not mean there are none: two
 * records with different spellings, no shared number and no shared telephone
 * look like two people to any matcher, and are found by somebody who knows
 * the borrower rather than by this page.
 */
export default async function DuplicateClientsPage() {
  await guardPermission(ROUTES.clientDuplicates, 'clients:merge');

  const [candidates, merges, branding] = await Promise.all([
    listDuplicateCandidates(),
    listClientMerges({ limit: 10 }),
    getCompanyBranding(),
  ]);

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Clients"
        icon={Users}
        back={{ href: ROUTES.clients, label: 'Clients' }}
        title="Possible duplicate records"
        description="Where the register may hold two records of one borrower. Choose which record is kept, say what establishes that they are the same person, and the database moves everything onto it."
      />

      <Alert tone="info" title="Before merging, put the identification right">
        <p>
          A merge refuses two records that carry different national identification
          numbers, and a merged record cannot be edited afterwards. Where the two files
          disagree about who this is, correct the identification on the records themselves
          first — otherwise the wrong number is the one that survives, on the record the
          borrower is known by from then on.
        </p>
      </Alert>

      <section aria-labelledby="worklist-heading" className="min-w-0 space-y-3">
        <h2 id="worklist-heading" className="text-text text-lg font-semibold">
          To decide
        </h2>
        <MergeWorklist candidates={candidates} />
      </section>

      <section aria-labelledby="merge-history-heading" className="min-w-0 space-y-3">
        <h2 id="merge-history-heading" className="text-text text-lg font-semibold">
          Records already merged
        </h2>
        <MergeHistory merges={merges} timeZone={branding.branding.timezone} />
      </section>
    </div>
  );
}
