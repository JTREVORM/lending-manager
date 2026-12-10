// New Cloud-activation verification test, not an original Polytos test.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REASON_PERMISSIONS, SIGN_IN_RATE_LIMIT } from '@/cloud/privileged-policy';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe('Cloud isolation', () => {
  it('does not contain the separate production project reference', () => {
    for (const file of files('src')) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toContain(['lbmgfum', 'mtfqivjrjdcbx'].join(''));
    }
  });

  it('does not contain demo credentials or mock-client imports', () => {
    for (const file of files('src')) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toContain(['Demo', 'Only', '2026'].join('-'));
      expect(text, file).not.toContain(['@', 'mock', ''].join('/'));
    }
  });
});

describe('privileged operation permissions', () => {
  it('requires users:create to create a staff login', () => {
    expect(REASON_PERMISSIONS['create a staff authentication identity']).toBe('users:create');
  });

  it('requires users:reset_password to reset a staff password', () => {
    expect(REASON_PERMISSIONS['reset a staff password']).toBe('users:reset_password');
  });

  it('requires clients:create_login to create a customer login', () => {
    expect(REASON_PERMISSIONS['create a customer portal login']).toBe('clients:create_login');
  });

  it('requires clients:manage_login to reset a customer password', () => {
    expect(REASON_PERMISSIONS['reset a customer portal password']).toBe('clients:manage_login');
  });

  it('requires clients:link_auth to link a customer login', () => {
    expect(REASON_PERMISSIONS['link a client record to a portal login']).toBe('clients:link_auth');
  });

  it('preserves the original eight-attempt, five-minute sign-in limit', () => {
    expect(SIGN_IN_RATE_LIMIT).toEqual({ limit: 8, windowSeconds: 300 });
  });
});
