import 'server-only';

import { mapDatabaseError } from '@/lib/db-errors';
import { addBusinessDays, toBusinessDate } from '@/lib/domain/datetime';
import { LIVE_MEMBERSHIP_STATUSES } from '@/lib/domain/membership';
import { signedDocumentUrl } from '@/lib/storage/documents';
import { createSupabaseServerClient } from '@/lib/supabase/server';

export const ENROLMENT_STATUSES = {
  eligible: 'Eligible',
  pending: 'Pending application',
  enrolled: 'Enrolled',
  ineligible: 'Ineligible',
  all: 'All statuses',
} as const;

export const ENROLMENT_SORTS = {
  name: 'Name (A–Z)',
  'name-desc': 'Name (Z–A)',
  newest: 'Newest clients',
  number: 'Client number',
} as const;

export const ENROLMENT_PAGE_SIZES = [10, 20, 50] as const;

export interface EnrolmentFilter {
  readonly query: string;
  readonly status: keyof typeof ENROLMENT_STATUSES;
  readonly branch: string;
  readonly sort: keyof typeof ENROLMENT_SORTS;
  readonly size: (typeof ENROLMENT_PAGE_SIZES)[number];
  readonly page: number;
}

export type EnrolmentClientStatus = Exclude<EnrolmentFilter['status'], 'all'>;

interface CandidateRow {
  readonly id: string;
  readonly full_name: string;
  readonly phone: string | null;
  readonly village_area: string | null;
  readonly district: string | null;
  readonly client_number: string;
  readonly status: string;
  readonly photo_path?: string | null;
  readonly live: readonly { readonly status: string }[];
}

export interface EnrolmentCandidate {
  readonly id: string;
  readonly name: string;
  readonly number: string;
  readonly phone: string | null;
  readonly village: string | null;
  readonly district: string | null;
  readonly status: EnrolmentClientStatus;
  readonly photoUrl: string | null;
}

export async function getEnrolmentBranchScope(): Promise<string | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc('current_user_branch_id');
  if (error !== null) throw mapDatabaseError(error, 'membership');
  return data;
}

export async function listEnrolmentBranches(scope: string | null) {
  const supabase = await createSupabaseServerClient();
  let query = supabase.from('branches').select('id, name').order('name').order('id');
  if (scope !== null) query = query.eq('id', scope);
  const { data, error } = await query;
  if (error !== null) throw mapDatabaseError(error, 'membership');
  return data ?? [];
}

export async function listEnrolmentCandidates(
  filter: EnrolmentFilter,
  scope: string | null,
  includePhoto: boolean,
) {
  const supabase = await createSupabaseServerClient();
  // The membership relation is filtered before its presence is tested. This
  // keeps withdrawn/deceased memberships out of the live-membership check.
  const liveEmbed = 'live:memberships(status)';
  const columns = 'id, full_name, phone, village_area, district, client_number, status';
  const photo = includePhoto ? ', photo_path' : '';
  const branch = scope ?? filter.branch;
  const selection = (head: boolean) => {
    let query = supabase
      .from('clients')
      .select(head ? `id, ${liveEmbed}` : `${columns}${photo}, ${liveEmbed}`, {
        count: 'exact',
        head,
      })
      .neq('status', 'archived')
      .in('live.status', LIVE_MEMBERSHIP_STATUSES);

    if (branch !== '') query = query.eq('branch_id', branch);
    return query;
  };

  let clients = selection(false);
  switch (filter.status) {
    case 'eligible':
      clients = clients.eq('status', 'active').is('live', null);
      break;
    case 'pending':
      clients = clients.eq('live.status', 'pending').not('live', 'is', null);
      break;
    case 'enrolled':
      clients = clients
        .in('live.status', ['active', 'suspended'])
        .not('live', 'is', null);
      break;
    case 'ineligible':
      clients = clients.neq('status', 'active').is('live', null);
      break;
    case 'all':
      break;
  }

  if (filter.query !== '') {
    // Quote the PostgREST value separately from escaping SQL LIKE wildcards.
    const term = filter.query.replace(/[\\%_*]/g, '\\$&');
    const pattern = JSON.stringify(`%${term}%`);
    clients = clients.or(
      ['full_name', 'client_number', 'phone', 'alternative_phone']
        .map((column) => `${column}.ilike.${pattern}`)
        .join(','),
    );
  }

  if (filter.sort === 'newest') {
    clients = clients.order('registered_at', { ascending: false });
  } else if (filter.sort === 'number') {
    clients = clients.order('client_number');
  } else {
    clients = clients.order('full_name', { ascending: filter.sort === 'name' });
  }

  const from = (filter.page - 1) * filter.size;
  clients = clients.order('id');
  const [result, eligible] = await Promise.all([
    clients.range(from, from + filter.size - 1),
    selection(true).eq('status', 'active').is('live', null),
  ]);

  if (eligible.error !== null) throw mapDatabaseError(eligible.error, 'membership');

  // A bookmarked page can fall past the end when the register shrinks.
  if (result.error?.code === 'PGRST103' && filter.page > 1) {
    const first = await clients.range(0, 0);
    if (first.error !== null) throw mapDatabaseError(first.error, 'membership');
    return { candidates: [], total: first.count ?? 0, eligible: eligible.count ?? 0 };
  }
  if (result.error !== null) throw mapDatabaseError(result.error, 'membership');

  // The checked-in types omit this foreign key relationship. PostgREST
  // resolves memberships.client_id against the actual database constraint.
  const rows = (result.data ?? []) as unknown as CandidateRow[];
  const candidates = await Promise.all(
    rows.map(async (row): Promise<EnrolmentCandidate> => {
      const membership = row.live[0];
      const status =
        membership?.status === 'pending'
          ? 'pending'
          : membership !== undefined
            ? 'enrolled'
            : row.status === 'active'
              ? 'eligible'
              : 'ineligible';
      return {
        id: row.id,
        name: row.full_name,
        number: row.client_number,
        phone: row.phone,
        village: row.village_area,
        district: row.district,
        status,
        photoUrl: await signedDocumentUrl('clients', row.photo_path ?? null),
      };
    }),
  );

  return { candidates, total: result.count ?? 0, eligible: eligible.count ?? 0 };
}

export async function getEnrolmentMembershipCounts(branch: string) {
  const supabase = await createSupabaseServerClient();
  const date = await supabase.rpc('business_date');
  if (date.error !== null) throw mapDatabaseError(date.error, 'membership');

  const businessDate = toBusinessDate(date.data);
  const membershipCount = () => {
    const query = supabase
      .from('memberships')
      .select('id', { count: 'exact', head: true });
    return branch === '' ? query : query.eq('branch_id', branch);
  };
  const [pending, recent] = await Promise.all([
    membershipCount().eq('status', 'pending'),
    membershipCount()
      .gte('activated_on', addBusinessDays(businessDate, -6))
      .lte('activated_on', businessDate),
  ]);
  const error = pending.error ?? recent.error;
  if (error !== null) throw mapDatabaseError(error, 'membership');
  return { pending: pending.count ?? 0, recent: recent.count ?? 0 };
}
