'use client';

import { useState } from 'react';

export function ClientPortrait({
  name,
  url,
  className,
}: {
  readonly name: string;
  readonly url: string | null;
  readonly className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join('')
    .toLocaleUpperCase();

  return (
    <div className={className}>
      {url && failedUrl !== url ? (
        // eslint-disable-next-line @next/next/no-img-element -- A private signed URL must not be cached by the image optimizer.
        <img
          src={url}
          alt={`Photograph of ${name}`}
          className="size-full object-cover"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <span
          aria-hidden="true"
          className="flex size-full items-center justify-center bg-[#dfeafb] text-3xl font-semibold text-[#16386a]"
        >
          {initials || '?'}
        </span>
      )}
    </div>
  );
}
