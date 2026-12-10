import type { ReactNode } from 'react';

import { scopeShowsSection } from '@/lib/architecture/page-scope';

/**
 * A section of a multi-section screen, which may have an address of its own.
 *
 * The settings screen is seven sections with a jump-nav, and the rail links to
 * six of them. Each of those links is now a page — `/settings/lending` — and
 * on that page the other sections do not belong: the reader asked for one.
 *
 * So this is a `<section aria-labelledby=…>` that knows whether the page being
 * rendered is about it. On the screen's own address it always renders, and
 * every section is present exactly as before, jump-nav and all.
 */
export function ScopedSection({
  headingId,
  className,
  children,
}: {
  /** The id of this section's own heading; what `aria-labelledby` points at. */
  readonly headingId: string;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  if (!scopeShowsSection(headingId)) return null;

  return (
    <section
      aria-labelledby={headingId}
      {...(className === undefined ? {} : { className })}
    >
      {children}
    </section>
  );
}
