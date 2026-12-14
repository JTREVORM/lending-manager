import { Badge } from '@/components/ui/badge';
import { CLIENT_STATUS_LABELS, type ClientStatus } from '@/lib/domain/client';

/**
 * Tones carry no meaning on their own — the label always states the status in
 * words, so this reads correctly for a colour-blind user and in a printout.
 *
 * `blacklisted` and `suspended` are both restrictions, and they are
 * deliberately given different tones: a suspension is temporary and expected
 * to be resolved, while a blacklisting is a standing decision. Showing them
 * identically would flatten a distinction the business cares about.
 */
const TONES: Readonly<
  Record<ClientStatus, 'success' | 'neutral' | 'warning' | 'danger'>
> = {
  active: 'success',
  inactive: 'neutral',
  suspended: 'warning',
  blacklisted: 'danger',
  archived: 'neutral',
  // F6. Not a restriction and not a judgement: the file is simply not a
  // person. Neutral, like an archived record, because there is nothing for an
  // officer to act on.
  merged: 'neutral',
};

export function ClientStatusBadge({ status }: { readonly status: ClientStatus }) {
  return <Badge tone={TONES[status]}>{CLIENT_STATUS_LABELS[status]}</Badge>;
}
