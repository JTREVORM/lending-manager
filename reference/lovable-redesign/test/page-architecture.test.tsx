import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { readFileSync, existsSync } from 'node:fs';
import { canonicalDestination, originalPath, pageSearch, submodules } from '@/architecture/navigation';
import { polytosPageArchitecture } from '@/architecture/source-transform';
import { pageProjection } from '@/architecture/page-projection';
import { permissionForPath } from '@/lib/auth/routing';
import { NAV_MODULES, moduleItems, currentNavModuleId } from '@/components/layout/nav-items';
import { providerRouteIsValid } from '@/architecture/provider-route';
import { definitionForPage } from '@/architecture/page-definition';
import routes from '../../tools/route-map.json';

describe('independent original submodules', () => {
  it('retains all 133 original pages and their real source', () => {
    const pages = routes.filter((route) => route.kind === 'page');
    expect(pages).toHaveLength(133);
    for (const page of pages) { expect(existsSync(page.source)).toBe(true); expect(existsSync(page.file)).toBe(true); }
  });
  it('never creates duplicate route destinations', () => {
    expect(new Set(routes.map((route) => route.route)).size).toBe(routes.length);
    expect(new Set(submodules.map((route) => route.path)).size).toBe(submodules.length);
  });
  for (const entry of submodules) {
    it(`${entry.path}: owns a page and preserves exact permission and fixed scope`, () => {
      const route = routes.find((route) => route.route === entry.path);
      expect(route).toBeDefined();
      expect(readFileSync(route!.file, 'utf8')).toContain('function RouteComponent()');
      expect(originalPath(entry.path)).toBe(entry.base);
      expect(permissionForPath(entry.path)).toBe(permissionForPath(entry.base));
      for (const [key, value] of Object.entries(entry.fixed)) {
        expect(pageSearch(entry.path, `?${key}=unrelated&q=synthetic&page=2`).get(key)).toBe(value);
      }
      expect(pageSearch(entry.path, '?q=synthetic&page=2').get('q')).toBe('synthetic');
    });
  }
  it.each(['ui/register', 'reports/report-filters'])('preserves the client directive when adapting %s', (component) => {
    const original = readFileSync(`src/components/${component}.tsx`, 'utf8');
    const result = polytosPageArchitecture().transform(original, `/project/src/components/${component}.tsx`);
    expect(result?.code.trimStart().startsWith("'use client';")).toBe(true);
    expect(result?.code).toContain('import { submoduleForPath }');
  });
  it('opens Agency for a directly accessed original detail URL', () => {
    expect(currentNavModuleId(NAV_MODULES, '/agency/accounts/synthetic-account')).toBe('agency');
  });
  it.each(['active', 'inactive', 'suspended', 'blacklisted'])('the %s client page cannot display a different status', (status) => {
    expect(pageSearch(`/clients/${status}`, '?status=archived').get('status')).toBe(status);
  });
  it.each([
    ['draft', 'draft'], ['pending-approval', 'pending_approval'], ['approved', 'approved'],
    ['awaiting-disbursement', 'awaiting_disbursement'], ['active', 'active'], ['grace-period', 'grace_period'],
    ['arrears', 'arrears'], ['cleared', 'cleared'], ['rejected', 'rejected'], ['withdrawn', 'withdrawn'],
  ])('the %s loan page retains the original workflow stage %s', (path, stage) => {
    expect(pageSearch(`/loans/${path}`, '?stage=unrelated').get('stage')).toBe(stage);
  });
  it('static page names match original sidebar destinations', () => {
    expect(definitionForPage('/reports/aging')?.label).toBe('Branch Portfolio');
    expect(definitionForPage('/settings')?.label).toBe('Company Settings');
    expect(definitionForPage('/clients')?.label).toBe('Client Register');
  });
  it('legacy links become dedicated paths without losing search or pagination', () => {
    expect(canonicalDestination('/clients?status=active&q=Trevor&page=2')).toBe('/clients/active?q=Trevor&page=2');
    expect(canonicalDestination('/member-loans?tab=members&qualified=qualified')).toBe('/member-loans/qualified-members');
    expect(canonicalDestination('/payments/summary?section=staff#by-staff')).toBe('/payments/summary/by-staff');
  });
  it('sidebar children have independent destinations, retaining additional capabilities', () => {
    for (const module of NAV_MODULES) for (const item of moduleItems(module)) {
      expect(item.href).not.toContain('#');
      expect(item.href).not.toContain('?');
      expect(routes.some((route) => route.route === item.href)).toBe(true);
      expect(permissionForPath(item.href)).toBe(item.permission);
    }
  });
  it('a settings page displays only its own original section', () => {
    const entry = submodules.find((item) => item.path === '/settings/branches')!;
    const project = pageProjection(entry);
    expect(project(createElement('section', { 'aria-labelledby': 'branches-heading' }))).not.toBeNull();
    expect(project(createElement('section', { 'aria-labelledby': 'finance-heading' }))).toBeNull();
  });
  it('a collection slice cannot display another slice', () => {
    const entry = submodules.find((item) => item.path === '/payments/summary/by-staff')!;
    function SliceTable(_props: Record<string, unknown>) { return null; }
    const project = pageProjection(entry);
    expect(project(createElement(SliceTable, { id: 'by-staff' }))).not.toBeNull();
    expect(project(createElement(SliceTable, { id: 'by-product' }))).toBeNull();
  });
});

describe('original provider route validity', () => {
  it('rejects an unknown provider on related detail pages', () => {
    expect(providerRouteIsValid({ ok: true, rows: [] }, 'UNKNOWN')).toBe(false);
  });
  it('rejects a banking provider in Mobile Money', () => {
    expect(providerRouteIsValid({ ok: true, rows: [{ code: 'BANK', agencyModule: 'banking' }] }, 'BANK')).toBe(false);
  });
  it('accepts a provider in the correct original module', () => {
    expect(providerRouteIsValid({ ok: true, rows: [{ code: 'MOMO', agencyModule: 'mobile_money' }] }, 'MOMO')).toBe(true);
  });
  it('does not turn a failed original read into a missing provider', () => {
    expect(providerRouteIsValid({ ok: false }, 'MOMO')).toBe(true);
  });
});
