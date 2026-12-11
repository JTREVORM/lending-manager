'use server';

/**
 * The borrower's registered guarantors, fetched as the borrower is chosen.
 *
 * ## Why this exists as an action rather than page data
 *
 * The one-page application asks for the borrower and the guarantors on the
 * same screen, so which guarantors are available is not known when the page
 * is rendered — it depends on an answer the staff member has not given yet.
 * The alternatives were to ship every client's register to the browser with
 * the page, which grows with the client list and sends staff more personal
 * data than the screen will use, or to make the guarantor picker a navigation,
 * which is what the five-screen workflow did and what this page replaced.
 *
 * So the register is read when the borrower is picked, by a Server Action,
 * under the caller's own policies: `readRegisteredGuarantorCandidates` runs
 * `public.registered_guarantor_candidates` as the caller, so a reader without
 * `guarantors:view` gets nothing, and the capability for *using* the result is
 * checked again by `attachRegisteredGuarantorAction` when the application is
 * submitted.
 *
 * Nothing about the loan is written here and nothing is trusted from it: it
 * answers a question the screen asks in order to show a list.
 */
import { requirePermission } from '@/lib/auth/context';
import {
  readRegisteredGuarantorCandidates,
  type RegisteredGuarantorCandidate,
} from '@/lib/data/loan-application';
import { logger } from '@/lib/logger';

export interface RegisteredGuarantorOptions {
  /** The borrower these belong to, echoed so a late answer can be discarded. */
  readonly clientId: string;
  readonly candidates: readonly RegisteredGuarantorCandidate[];
  /** True when the register could not be read at all, rather than being empty. */
  readonly unavailable: boolean;
}

export async function loadRegisteredGuarantorOptions(
  clientId: string,
): Promise<RegisteredGuarantorOptions> {
  // A UUID or nothing. The identifier comes from a select whose options the
  // server rendered, and a malformed one is a bug rather than a search.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)) {
    return { clientId, candidates: [], unavailable: false };
  }

  try {
    await requirePermission('guarantors:view');
  } catch {
    return { clientId, candidates: [], unavailable: true };
  }

  try {
    const read = await readRegisteredGuarantorCandidates(clientId, null);

    // A read that failed is reported as unavailable, never as an empty
    // register. The screen says "could not be read" rather than "nobody is
    // registered", so nobody is told the profile they are looking at is empty
    // because a query went wrong.
    return { clientId, candidates: read.candidates, unavailable: read.failed };
  } catch (error) {
    logger.warn("A borrower's guarantor register could not be read for the form.", {
      failed: error instanceof Error,
    });
    return { clientId, candidates: [], unavailable: true };
  }
}
