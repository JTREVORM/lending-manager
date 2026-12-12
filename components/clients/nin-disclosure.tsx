'use client';

import { useState } from 'react';

import { maskNin } from '@/lib/domain/client';

export function NinDisclosure({ value }: { readonly value: string }) {
  const [shown, setShown] = useState(false);

  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <span className="font-mono">{shown ? value : maskNin(value)}</span>
      <button
        type="button"
        aria-label={`${shown ? 'Hide' : 'Show'} National Identification Number`}
        aria-pressed={shown}
        className="text-accent min-h-9 font-semibold hover:underline"
        onClick={() => setShown(!shown)}
      >
        {shown ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}
