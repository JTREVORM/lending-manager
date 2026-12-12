import type { ReactNode } from 'react';

import { Card } from '@/components/ui/card';

export function ClientMetrics({
  items,
}: {
  readonly items: readonly { readonly label: string; readonly value: ReactNode }[];
}) {
  return (
    <dl className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
      {items.map(({ label, value }) => (
        <Card key={label} className="min-w-0 p-3">
          <dt className="text-text-muted text-xs font-medium sm:text-sm">{label}</dt>
          <dd className="text-text mt-1 text-sm font-semibold tabular-nums sm:text-base [&_span]:whitespace-normal">
            {value}
          </dd>
        </Card>
      ))}
    </dl>
  );
}
