import { Users } from 'lucide-react';
import { RegisterPage } from '@/components/ui/register-page';
import { ClientDirectory } from '@/components/clients/client-directory';
import { ActionLink, PageHeader } from '@/components/ui/page-header';
import { ROUTES } from '@/config/app';
import { contextCan } from '@/lib/auth/context';
import { guardPermission } from '@/lib/auth/guard';
import { importClientsAction } from '@/lib/clients/import-actions';
import { listClients } from '@/lib/data/clients';
import { clientSearchSchema } from '@/lib/validation/client';

export const metadata = { title: 'Clients' };

/**
 * The client directory.
 *
 * Guarded three times: the proxy refuses an anonymous request, the layout
 * applies the route requirement, and this page states `clients:view` again
 * explicitly so the requirement stays visible at the surface that depends on
 * it. Beneath all of it, Row Level Security means a caller without the
 * capability gets no rows however they ask — and a borrower gets at most their
 * own, through the identity clause rather than through a capability.
 */
async function ClientsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const context = await guardPermission(ROUTES.clients, 'clients:view');
  const params = await searchParams;

  const parsed = clientSearchSchema.safeParse({
    query: typeof params.q === 'string' ? params.q : '',
    status: typeof params.status === 'string' ? params.status : '',
    profile: typeof params.profile === 'string' ? params.profile : '',
    page: typeof params.page === 'string' ? params.page : '1',
  });

  // A malformed filter in the URL falls back to the default view rather than
  // erroring: the filter is a convenience, not a control.
  const filter = parsed.success
    ? parsed.data
    : { query: null, status: null, profile: null, page: 1 };

  const page = await listClients(filter);

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        eyebrow="Borrower Register"
        icon={Users}
        title="Clients"
        description="Search by name, client number or phone number."
        primaryAction={
          contextCan(context, 'clients:create') ? (
            <ActionLink href={`${ROUTES.clients}/new`}>Register client</ActionLink>
          ) : null
        }
      />

      <ClientDirectory
        page={page}
        filter={{
          query: filter.query ?? '',
          status: filter.status ?? '',
          profile: filter.profile ?? '',
        }}
        permissions={context.permissions}
        {...(contextCan(context, 'clients:create')
          ? { onImport: importClientsAction }
          : {})}
      />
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
export default async function ClientsPageRegister(
  props: Parameters<typeof ClientsPage>[0],
) {
  return <RegisterPage>{await ClientsPage(props)}</RegisterPage>;
}
