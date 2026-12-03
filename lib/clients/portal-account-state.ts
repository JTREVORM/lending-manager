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
