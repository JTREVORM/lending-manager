import { redirect } from 'next/navigation';

import { guardClientDetail } from '@/lib/clients/detail-context';
import { clientDetailHref, type ClientDetailParams } from '@/lib/clients/detail-routes';
import { CLIENT_NOTICE_LOGIN_FAILED } from '@/lib/clients/portal-account-state';
import type { ParamRecord } from '@/lib/reports/filters';

export default async function ClientDetailEntry({
  params,
  searchParams,
}: {
  readonly params: ClientDetailParams;
  readonly searchParams: Promise<ParamRecord>;
}) {
  const { clientId } = await params;
  await guardClientDetail(clientId);
  const query = await searchParams;

  // Registration may succeed even if the separate login provisioning fails.
  if (query.notice === CLIENT_NOTICE_LOGIN_FAILED) {
    redirect(
      `${clientDetailHref(clientId, 'online-account')}?notice=${CLIENT_NOTICE_LOGIN_FAILED}`,
    );
  }

  redirect(clientDetailHref(clientId, 'profile'));
}
