'use client';

import { useCallback, useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { Alert } from '@/components/ui/alert';
import {
  PASSWORD_CHANGED_PARAM,
  PASSWORD_CHANGED_VALUE,
} from '@/lib/auth/password-changed';

/** How long the confirmation stays before it takes itself off the screen. */
const VISIBLE_MS = 10_000;

/**
 * "Your new password is set" — on the page the user actually lands on.
 *
 * ## Why it lives in the shells rather than on each dashboard
 *
 * A password change can end on any of several destinations: the staff
 * dashboard, the customer portal, or `/account` for a role that holds neither.
 * Putting the banner in the two layouts means every one of those is covered by
 * one component, and a role added later gets the confirmation without anybody
 * remembering to add it. The alternative — a copy on each landing page,
 * reading its own `searchParams` — is three places for the message to drift
 * and one place for it to be forgotten.
 *
 * ## The URL is the only state
 *
 * The banner renders when the marker is on the URL and stops when it is not.
 * There is no `visible` flag, and that is deliberate rather than minimalism:
 * for staff the redirect stays inside the `(app)` route group, so this
 * component is **not remounted** by the navigation — a flag initialised on
 * mount would have been initialised before the change happened and the
 * confirmation would never appear. Rendering from the live search params has
 * no such failure mode.
 *
 * It also keeps the one effect here honest. The effect sets no state; it only
 * schedules the navigation that removes the marker, which is the external
 * system this component synchronises with. React's own guidance, and this
 * project's `react-hooks/set-state-in-effect` rule, both point the same way.
 *
 * ## It removes the marker after a few seconds, or when dismissed
 *
 * `router.replace` with the parameter stripped, so no history entry is
 * created. Three things follow, all wanted: a URL copied out of the address
 * bar does not carry a congratulation to whoever it is sent to; the back
 * button, which the redirect already pointed past the form, is not given a
 * second entry to step through; and the message is *brief*, which is what a
 * confirmation should be — it says the password is set and then gets out of
 * the way of the figures the page exists to show.
 *
 * ## It authorises nothing
 *
 * The marker is a notification and this treats it as one. Anybody may put
 * `?password=changed` on a URL and read a green bar; nothing about their
 * session, their capabilities or the forced-change flag is affected, because
 * all three are decided server-side and none of them looks at this.
 */
export function PasswordChangedBanner() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();

  const announced = searchParams.get(PASSWORD_CHANGED_PARAM) === PASSWORD_CHANGED_VALUE;

  // Serialised rather than passed as an object, so the callback and the effect
  // below depend on the *contents* of the query string and not on the
  // identity of a params object that is new on every render.
  const query = searchParams.toString();

  const clear = useCallback(() => {
    const remaining = new URLSearchParams(query);
    remaining.delete(PASSWORD_CHANGED_PARAM);
    const rest = remaining.toString();

    router.replace(rest === '' ? pathname : `${pathname}?${rest}`, { scroll: false });
  }, [pathname, query, router]);

  useEffect(() => {
    if (!announced) return;

    const timer = setTimeout(clear, VISIBLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [announced, clear]);

  if (!announced) return null;

  return (
    <Alert tone="success" title="Your new password is set" className="mb-4">
      <p>
        Use it next time you sign in. The temporary one no longer works.{' '}
        <button type="button" onClick={clear} className="text-brand-700 underline">
          Dismiss
        </button>
      </p>
    </Alert>
  );
}
