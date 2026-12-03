/**
 * Print the role-permission matrix as Markdown.
 *
 * Polytos Phase 2. The matrix is published as documentation the client reads,
 * and a documented matrix that is written by hand is a matrix that goes stale —
 * which is how the Secretary/Treasurer's own role description came to claim it
 * "registers clients and guarantors" for as long as it could not.
 *
 * So the document is generated from `lib/permissions/permissions.ts`, which a
 * database test already holds identical to `public.role_permissions`.
 *
 *   npx tsx scripts/print-role-matrix.mts
 */
import { PERMISSIONS, ROLE_PERMISSIONS } from '@/lib/permissions';

const COLUMNS = ['secretary_treasurer', 'manager', 'owner_admin'] as const;

const byResource = new Map<string, string[]>();

for (const permission of [...PERMISSIONS].sort()) {
  const resource = permission.split(':')[0] ?? permission;
  const bucket = byResource.get(resource);
  if (bucket === undefined) byResource.set(resource, [permission]);
  else bucket.push(permission);
}

const lines: string[] = [
  '| Capability | Secretary/Treasurer | Manager | Owner/Admin |',
  '| --- | :-: | :-: | :-: |',
];

for (const [resource, capabilities] of [...byResource.entries()].sort()) {
  lines.push(`| **${resource}** | | | |`);
  for (const capability of capabilities) {
    const cells = COLUMNS.map((role) =>
      (ROLE_PERMISSIONS[role] as readonly string[]).includes(capability) ? 'Y' : '·',
    );
    lines.push(`| ${capability} | ${cells.join(' | ')} |`);
  }
}

process.stdout.write(`${lines.join('\n')}\n`);

const totals = (['client', ...COLUMNS] as const)
  .map((role) => `${role} ${ROLE_PERMISSIONS[role].length}`)
  .join(' · ');

process.stderr.write(`totals: ${totals} · of ${PERMISSIONS.length}\n`);
