import { NotFoundCard } from '@/components/layout/not-found-card';

export const metadata = { title: 'Page not found' };

/**
 * A URL that matches nothing in the route tree.
 *
 * There is no shell here — the root layout renders straight into `<body>` —
 * so this one owns the `<main>` landmark. The copies inside `(app)` and
 * `(portal)` deliberately do not; see `NotFoundCard`.
 */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md items-center justify-center px-4 py-10">
      <NotFoundCard />
    </main>
  );
}
