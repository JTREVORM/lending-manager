import { cn } from '@/lib/utils/cn';

/**
 * A circular percentage indicator.
 *
 * ## Geometry only — it never sees money
 *
 * It takes a whole-number percentage somebody else computed (in
 * `lib/domain/portal-dashboard.ts`, in exact integer arithmetic) and draws a
 * circle. It contains no amount, no currency and no division of one figure by
 * another, which is why it is not in the financial-arithmetic audit's file
 * list: there is nothing financial in it to get wrong. The arithmetic below is
 * on an SVG path length.
 *
 * ## Why an inline SVG rather than a conic gradient
 *
 * `conic-gradient` would be three lines of CSS and would print as a grey
 * square: background images are dropped by most print stylesheets, and a
 * customer printing their position is a thing this portal expects. Two stroked
 * circles print.
 *
 * ## The number is inside the ring, and also in words
 *
 * The ring is a picture of a figure, so the figure is drawn in the middle of
 * it. For a screen reader the ring itself is `aria-hidden` and the sentence
 * beside it carries the meaning — a dash-offset is not something to announce.
 */
export function ProgressRing({
  percent,
  label,
  caption,
  size = 'md',
  tone = 'brand',
  className,
}: {
  /** 0–100, already whole. Values outside are clamped rather than drawn. */
  readonly percent: number;
  /** What the figure is, in the middle under the number. */
  readonly label: string;
  /** The sentence a screen reader hears in place of the drawing. */
  readonly caption: string;
  readonly size?: 'sm' | 'md';
  readonly tone?: 'brand' | 'success';
  readonly className?: string;
}) {
  const bounded = percent < 0 ? 0 : percent > 100 ? 100 : Math.trunc(percent);

  // A 100-unit viewBox, so the radius and the stroke are plain numbers and the
  // element scales with its container rather than with a pixel size.
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  // The gap is what is *not* yet repaid. Integer percentage over a path
  // length: no money, and the only division is by a literal 100 on a
  // geometric quantity.
  const offset = circumference - (circumference * bounded) / 100;

  return (
    <div
      className={cn(
        'relative shrink-0',
        size === 'sm' ? 'size-20' : 'size-28 sm:size-32',
        className,
      )}
    >
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          strokeWidth="9"
          // The track: the page's own border tone, so the unfilled part reads
          // as "the rest of the plan" rather than as a second value.
          className="text-border stroke-current"
        />
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className={cn(
            'stroke-current',
            tone === 'success' ? 'text-success' : 'text-accent',
          )}
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span
          aria-hidden="true"
          className={cn(
            'tabular font-black',
            size === 'sm' ? 'text-base' : 'text-2xl',
            tone === 'success' ? 'text-success' : 'text-accent',
          )}
        >
          {bounded}%
        </span>
        <span
          aria-hidden="true"
          className="text-text-muted mt-0.5 px-2 text-[10px] leading-tight font-semibold tracking-wide uppercase"
        >
          {label}
        </span>
      </div>

      <span className="sr-only">{caption}</span>
    </div>
  );
}
