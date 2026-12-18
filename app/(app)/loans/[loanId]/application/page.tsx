import { permanentRedirect } from 'next/navigation';

import { ROUTES } from '@/config/app';

/**
 * The application screen, which is now the loan screen.
 *
 * ## Why it is gone
 *
 * There were two screens for one loan. `/loans/<id>` read the loan back and
 * `/loans/<id>/application` collected it, and because a guarantor, a document
 * and a product question all exist in both acts, each of the three was built
 * twice — two guarantor lists with different wording and different rules
 * about what could be changed, two document panels, two accounts of what was
 * still outstanding. A member of staff who found a gap on one screen had to
 * work out that the control for it lived on the other.
 *
 * The loan screen's tabs are now one screen per concern, each of which both
 * reads and collects, under the rules the database already enforces. There is
 * nothing left for this address to show.
 *
 * ## Why it still exists
 *
 * Addresses that were handed out stay honoured. A loan number written on a
 * piece of paper, a link in an old notification, a bookmark — all of them
 * land on the loan, rather than on a 404 that reads as "the application was
 * deleted". `permanentRedirect` answers 308, so the browser and anything
 * caching it learn the new address rather than asking again every time.
 */
export default async function LoanApplicationPage({
  params,
}: {
  readonly params: Promise<{ readonly loanId: string }>;
}) {
  const { loanId } = await params;

  permanentRedirect(`${ROUTES.loans}/${loanId}`);
}
