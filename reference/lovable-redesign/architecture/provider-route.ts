/** Same existence/module test as the original Mobile Money provider overview. */
export function providerRouteIsValid(
  result: { readonly ok: false } | { readonly ok: true; readonly rows: readonly { readonly code: string; readonly agencyModule: string | null }[] },
  code: string,
): boolean {
  // Failed reads must retain their error handling, never masquerade as 404s.
  return !result.ok || result.rows.some((provider) => provider.code === code && provider.agencyModule === 'mobile_money');
}
