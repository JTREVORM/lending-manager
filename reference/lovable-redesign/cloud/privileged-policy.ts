import type { Permission } from '@/lib/permissions';

/** Fixed server-side mapping; a browser-supplied reason never grants access by itself. */
export const REASON_PERMISSIONS: Readonly<Record<string, Permission>> = {
  'create a staff authentication identity': 'users:create',
  'reset a staff password': 'users:reset_password',
  'roll back an incomplete staff account': 'users:create',
  'create a customer portal login': 'clients:create_login',
  'reset a customer portal password': 'clients:manage_login',
  'link a client record to a portal login': 'clients:link_auth',
};

/** Mirrors the original auth.sign-in rule in src/lib/security/rate-limit.ts. */
export const SIGN_IN_RATE_LIMIT = { limit: 8, windowSeconds: 300 } as const;
