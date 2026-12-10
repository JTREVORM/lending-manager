import { HeartHandshake } from 'lucide-react';

import { RegisterPage } from '@/components/ui/register-page';
import { GuarantorDirectory } from '@/components/guarantors/guarantor-directory';
import { ActionLink, PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { listGuarantors } from '@/lib/data/guarantors';
import { guarantorSearchSchema } from '@/lib/validation/client';

export const metadata = { title: 'Guarantors' };

/**
 * The guarantor directory.
 *
 * Reachable with `guarantors:view`, which no borrower holds — so this screen
 * does not exist for them at any URL, not merely in their navigation.
 */
async function GuarantorsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await guardPermission(ROUTES.guarantors, 'guarantors:view');
  const params = await searchParams;

  const parsed = guarantorSearchSchema.safeParse({
    query: typeof params.q === 'string' ? params.q : '',
    page: typeof params.page === 'string' ? params.page : '1',
  });

  const filter = parsed.success ? parsed.data : { query: null, page: 1 };
  const page = await listGuarantors(filter);

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Loan Security"
        icon={HeartHandshake}
        title="Guarantors"
        description="Search before registering someone new — the same person often stands for more than one client."
        primaryAction={
          /*
            Polytos Phase 2. This screen told the reader to "search before
            registering someone new" and then offered no way to register one.
            `/guarantors/new` existed and was reachable from exactly one place:
            the guarantor panel on a client's own page, with a `clientId` in
            the query string. Somebody capturing a guarantor who had not walked
            in attached to a specific borrower had nowhere to start.

            Gated on the capability the page itself guards, so the button is
            never offered to somebody it would refuse.
          */
          contextCan(context, 'guarantors:create') ? (
            <ActionLink href={`${ROUTES.guarantors}/new`}>Register guarantor</ActionLink>
          ) : null
        }
        secondaryActions={
          /*
            `prefetch={false}`: searching the directory is what this screen is
            for, and the register is a supervisor's read that joins the loan
            book to it.
          */
          <ActionLink
            href={ROUTES.guarantorRegister}
            variant="secondary"
            prefetch={false}
          >
            Exposure register
          </ActionLink>
        }
      />

      <GuarantorDirectory page={page} query={filter.query ?? ''} />
    </div>
  );
}

/*
 * The register layout.
 *
 * `RegisterPage` recomposes what this page returns into the shape every
 * register in the application now shares — banner, page-scoped counts, then
 * one panel holding the actions, the filters, the table, the count and the
 * pagination. It is applied here, around the page's own output, rather than
 * inside the return above: the page keeps deciding what it shows, who may see
 * it and what it queries, and this decides only how those parts are arranged.
 */
export default async function GuarantorsPageRegister(
  props: Parameters<typeof GuarantorsPage>[0],
) {
  return <RegisterPage>{await GuarantorsPage(props)}</RegisterPage>;
}
