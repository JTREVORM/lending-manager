/**
 * What staff may know about a customer's online account.
 *
 * Its own module, with no `server-only` marker, because the panel that renders
 * it is a Client Component and the function that reads it is not. The reader
 * is `readPortalAccountState` in `portal-accounts.ts`, which re-exports this
 * type so a caller needs only one import.
 *
 * Note what is absent. There is no password, no hash and no `auth_user_id` —
 * the database function this mirrors does not return them, and the test in
 * `tests/db/customer-online-accounts.test.ts` asserts its column list so that
 * a later change cannot quietly add one. `mustChangePassword` and
 * `passwordSetAt` are state rather than credentials: they are the two facts
 * the panel exists to show.
 */
export interface PortalAccountState {
  /** A profile exists and is linked to this customer. */
  readonly hasAccount: boolean;
  /**
   * That profile has an authentication identity, so the customer can actually
   * sign in. False with `hasAccount` true is a provisioning that stopped half
   * way: inert, because the profile resolves to no identity, and completable
   * without registering anybody again.
   */
  readonly hasLogin: boolean;
  readonly profileId: string | null;
  /** The number they sign in with. Not necessarily their registered number. */
  readonly phone: string | null;
  readonly fullName: string | null;
  readonly status: string | null;
  readonly mustChangePassword: boolean;
  readonly passwordSetAt: string | null;
  readonly lastSignInAt: string | null;
  readonly createdAt: string | null;
}

/**
 * The one thing a redirect has to carry away from a registration.
 *
 * Polytos Phase 3, Track A. `createClientAndRedirect` sends the officer to
 * the customer's page on success, and a registration whose online account was
 * refused *is* a success — §6 requires the customer record and the client
 * number to stand. The warning it composed is therefore returned to a form
 * nobody is looking at any more, and the officer reads "has no online
 * account" with nothing to say their request was refused.
 *
 * So the fact travels in the address as this fixed token, matched exactly,
 * and the client page renders a sentence of its own. Nothing from the URL is
 * displayed: text carried through a redirect is text whoever wrote the link
 * chose.
 *
 * It lives here rather than beside the action because `lib/clients/actions.ts`
 * is a `'use server'` module, every export of which must be an async
 * function — a `const` there silently empties the module's export list and
 * breaks every form that imports from it.
 */
export const CLIENT_NOTICE_LOGIN_FAILED = 'login-not-created';
