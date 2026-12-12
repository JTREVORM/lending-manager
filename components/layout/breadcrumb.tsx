'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { definitionForPage } from '@/lib/architecture/page-definition';
import { originalPath } from '@/lib/architecture/navigation';
import { isClientDetailPath } from '@/lib/clients/detail-routes';

/**
 * Where you are: Dashboard / module / page.
 *
 * Three levels and no more. With a hundred and one dedicated addresses below
 * sixteen modules, the rail alone no longer answers "what am I looking at" on
 * arrival from a link or a bookmark, and a deeper trail on a two-level
 * hierarchy would be padding.
 *
 * A client component because it needs the path, and the path is the only thing
 * it needs: the name comes from the same table the rail reads, so the trail
 * and the rail cannot disagree. On a detail page — a client, a loan — there is
 * no table entry, and the module is read off the first path segment with the
 * page's own heading as the leaf.
 */
export function PageBreadcrumb({ title }: { readonly title?: string }) {
  const pathname = usePathname();
  if (isClientDetailPath(pathname)) return null;
  const portal = pathname.startsWith('/portal');
  const home = portal ? '/portal' : '/';

  const entry = definitionForPage(pathname);
  const segment = originalPath(pathname).split('/').find(Boolean);
  const area =
    entry?.module ?? (segment === undefined ? 'Dashboard' : segment.replace(/-/g, ' '));
  const leaf = entry?.label ?? title;

  return (
    <nav
      aria-label="Breadcrumb"
      className="text-text-muted mb-3 flex min-w-0 flex-wrap items-center gap-1.5 text-xs print:hidden"
    >
      {/*
        The trail's one link, and the only control on the page small enough to
        be a problem.

        The type stays 12px, which is what the design asks of a breadcrumb.
        What changes is the box around it: 16px of line box is not something a
        thumb hits, and the viewport sweep in `phase4-lending.spec.ts` refuses
        anything under 24px in the main region. The negative margins keep the
        taller hit area from moving the trail or the heading below it.
      */}
      <Link
        href={home}
        className="hover:text-accent focus-visible:outline-accent -mx-1 -my-1.5 inline-flex min-h-6 items-center rounded px-1 py-1.5 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        Dashboard
      </Link>
      {pathname === home ? null : (
        <>
          <span aria-hidden="true">/</span>
          <span className="capitalize">{area}</span>
          {leaf === undefined ? null : (
            <>
              <span aria-hidden="true">/</span>
              <span aria-current="page" className="text-text font-medium">
                {leaf}
              </span>
            </>
          )}
        </>
      )}
    </nav>
  );
}
