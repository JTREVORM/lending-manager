import { ClientRemarks } from '@/components/clients/client-remarks';
import { contextCan } from '@/lib/auth/context';
import { guardClientDetail } from '@/lib/clients/detail-context';
import type { ClientDetailParams } from '@/lib/clients/detail-routes';
import { listClientRemarks } from '@/lib/data/clients';

export const metadata = { title: 'Client Remarks' };

export default async function RemarksPage({
  params,
}: {
  readonly params: ClientDetailParams;
}) {
  const { clientId } = await params;
  const { context } = await guardClientDetail(clientId, 'remarks');
  const remarks = await listClientRemarks(clientId, { strict: true });

  return (
    <section aria-labelledby="remarks-heading" className="min-w-0 space-y-4">
      <div>
        <h2 id="remarks-heading" className="text-xl font-bold">
          Client Remarks
        </h2>
        <p className="text-text-muted text-sm">Internal staff notes.</p>
      </div>
      <ClientRemarks
        clientId={clientId}
        remarks={remarks}
        canCreate={contextCan(context, 'clients:remarks_create')}
      />
    </section>
  );
}
