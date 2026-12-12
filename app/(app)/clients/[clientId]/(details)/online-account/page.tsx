import { OnlineAccountPanel } from '@/components/clients/online-account-panel';
import { Alert } from '@/components/ui/alert';
import { contextCan } from '@/lib/auth/context';
import { guardClientDetail } from '@/lib/clients/detail-context';
import type { ClientDetailParams } from '@/lib/clients/detail-routes';
import { CLIENT_NOTICE_LOGIN_FAILED } from '@/lib/clients/portal-account-state';
import { readPortalAccountState } from '@/lib/clients/portal-accounts';
import type { ParamRecord } from '@/lib/reports/filters';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const metadata = { title: 'Client Online Account' };

const fieldLabels: Readonly<Record<string, string>> = {
  phone: 'primary phone number',
  sex: 'sex',
  dateOfBirth: 'date of birth',
  occupation: 'occupation',
  villageArea: 'village or area',
  district: 'district',
};

export default async function OnlineAccountPage({
  params,
  searchParams,
}: {
  readonly params: ClientDetailParams;
  readonly searchParams: Promise<ParamRecord>;
}) {
  const { clientId } = await params;
  const { context, client } = await guardClientDetail(clientId, 'online-account');
  const canCreate = contextCan(context, 'clients:create_login');
  const [account, query] = await Promise.all([
    readPortalAccountState(clientId),
    searchParams,
  ]);
  let missingDetails: readonly string[] = [];
  if (canCreate && account?.hasAccount === false) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.rpc('client_missing_details', {
      p_client_id: clientId,
    });
    missingDetails = (data ?? []).map((field) => fieldLabels[field] ?? field);
  }

  return (
    <section aria-labelledby="online-account-heading" className="min-w-0 space-y-3">
      <h2 id="online-account-heading" className="text-xl font-bold">
        Online Account
      </h2>
      {query.notice === CLIENT_NOTICE_LOGIN_FAILED ? (
        <Alert tone="warning" title="The online account was not created">
          {client.fullName} is registered as {client.clientNumber}. The sign-in number may
          already be in use. Check the profile and sign-in number before trying again
          here.
        </Alert>
      ) : null}
      <OnlineAccountPanel
        clientId={client.id}
        clientName={client.fullName}
        clientPhone={client.phone}
        account={account}
        canCreate={canCreate}
        canManage={contextCan(context, 'clients:manage_login')}
        missingDetails={missingDetails}
        canEdit={contextCan(context, 'clients:update')}
      />
    </section>
  );
}
