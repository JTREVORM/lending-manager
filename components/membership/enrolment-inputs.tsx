'use client';

import { useState, type ReactNode } from 'react';

export function EnrolmentAvatar({
  name,
  photoUrl,
}: {
  readonly name: string;
  readonly photoUrl: string | null;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => Array.from(part)[0]);
  return (
    <span
      aria-hidden="true"
      className="bg-accent-surface text-accent relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg text-xs font-bold @min-[760px]:size-7"
    >
      {initials.length > 1
        ? `${initials[0]}${initials.at(-1)}`.toUpperCase()
        : (initials[0]?.toUpperCase() ?? '–')}
      {photoUrl === null || failedUrl === photoUrl ? null : (
        // The URL is short-lived and signed by private storage as the viewer.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoUrl}
          alt=""
          className="absolute inset-0 size-full object-cover"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(photoUrl)}
        />
      )}
    </span>
  );
}

export function EnrolmentPageSize({
  size,
  sizes,
  children,
}: {
  readonly size: number;
  readonly sizes: readonly number[];
  readonly children: ReactNode;
}) {
  return (
    <form className="flex items-center gap-2 text-xs" method="get">
      {children}
      <label htmlFor="enrolment-size" className="shrink-0 whitespace-nowrap">
        Rows per page
      </label>
      <select
        id="enrolment-size"
        name="size"
        defaultValue={size}
        onChange={(event) => event.currentTarget.form?.requestSubmit()}
        className="border-border bg-surface min-h-11 min-w-17 rounded-md border pr-7 pl-2 text-sm md:min-h-8"
      >
        {sizes.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit">Apply</button>
      </noscript>
    </form>
  );
}
