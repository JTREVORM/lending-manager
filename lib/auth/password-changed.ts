/**
 * How a completed password change is announced on the page it lands on.
 *
 * ## Why a query parameter and not a flash message in the session
 *
 * The change-password screen used to report success in place: a green line
 * saying "Your password has been changed", the two boxes still holding the
 * password, and the user left on a form whose work was finished. Nothing told
 * them they could now use the system, and the browser's back button brought
 * the completed form straight back.
 *
 * So the action redirects instead, and the confirmation has to survive one
 * navigation. A server-side flash would mean a store to write, a read that
 * consumes it, and a new way for two tabs to steal each other's message. One
 * parameter on the destination URL needs none of that, cannot be read by
 * another session, and is stripped by the banner as soon as it has been shown
 * — so a bookmarked or shared URL does not carry a stale "well done".
 *
 * ## It is a notification, never a capability
 *
 * Nothing is authorised by this parameter and nothing reads it but the banner.
 * Anybody can put `?password=changed` on a URL and see a green bar; what they
 * cannot do is change a password, clear the forced-change flag or reach a page
 * their role does not hold, all of which are decided server-side and none of
 * which looks at this. That is deliberate: a redirect marker that *meant*
 * something would be a decision moved into the address bar.
 *
 * Shared by `lib/auth/actions.ts`, which builds the URL, and the banner in
 * `components/auth/password-changed-banner.tsx`, which reads and then removes
 * it — so the two cannot disagree about the spelling.
 */

/** The query parameter the banner looks for. */
export const PASSWORD_CHANGED_PARAM = 'password';

/** Its one meaningful value. */
export const PASSWORD_CHANGED_VALUE = 'changed';

/**
 * A landing path with the success marker attached.
 *
 * Built with `URL` against a fixed, discarded origin rather than by string
 * concatenation, so a destination that already carries a query string gains
 * the parameter instead of a second `?`, and an existing value is replaced
 * rather than duplicated.
 */
export function passwordChangedPath(path: string): string {
  const url = new URL(path, 'https://placeholder.invalid');
  url.searchParams.set(PASSWORD_CHANGED_PARAM, PASSWORD_CHANGED_VALUE);
  return `${url.pathname}${url.search}`;
}
