import Link from '@/shims/next/link';
import { definitionForPage } from './page-definition';
import { originalPath } from './navigation';

export function PageBreadcrumb({ pathname, title }: { readonly pathname: string; readonly title: string }) {
  const entry = definitionForPage(pathname);
  const base = originalPath(pathname);
  const segment = base.split('/').filter(Boolean)[0];
  const module = entry?.module ?? (segment ? segment.replace(/-/g, ' ') : 'Dashboard');
  return <nav aria-label="Breadcrumb" className="text-text-muted mb-4 flex min-w-0 flex-wrap items-center gap-2 text-xs">
    <Link href={pathname.startsWith('/portal') ? '/portal' : '/'}>Dashboard</Link>
    {pathname !== '/' && pathname !== '/portal' ? <><span aria-hidden="true">/</span><span className="capitalize">{module}</span><span aria-hidden="true">/</span><span aria-current="page">{entry?.label ?? title}</span></> : null}
  </nav>;
}
