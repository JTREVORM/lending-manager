import { AlertTriangle, CalendarClock, CheckCircle2, Clock } from 'lucide-react';
import Link from 'next/link';

import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Money } from '@/components/ui/money';
import { DateValue } from '@/components/ui/data-value';
import { ROUTES } from '@/config/app';
import type { TodayPosition, TodayStatus } from '@/lib/domain/portal-dashboard';
import { cn } from '@/lib/utils/cn';

/**
 * Where the borrower stands today — the authorization's §C.
 *
 * ## Arrears are never folded into today's figure
 *
 * Three lines, always, and in this order: what falls due today, what has
 * already been met of it, and what is left on it. Then arrears, on their own
 * line, labelled as being from earlier collections. Only then the total, which
 * is labelled as the sum.
 *
 * That separation is the requirement, and it is also the only honest reading.
 * A borrower shown one combined figure cannot tell whether they are behind;
 * a borrower who *is* behind needs to be told in those words, because the
 * remedy is different — today's collection is paid at the counter, and arrears
 * are a conversation with staff.
 *
 * ## The colour follows the status, and the status is also in words
 *
 * `TodayStatus` is decided in the domain module from the figures, not here
 * from their colours. The badge states it in words and the icon repeats it in
 * shape, so the card works for a colour-blind reader, in a printout, and for
 * somebody hearing it read aloud. Colour alone carries nothing.
 *
 * ## There is no payment control, and that is deliberate
 *
 * Nothing on this card initiates, records or promises a payment. Every
 * transaction in this system is recorded by authorised staff against a
 * receipt, and a *Pay now* button on a customer's screen would promise
 * something the portal cannot do and the ledger would not reflect. The links
 * out of this card go to the schedule and the history — the two things a
 * borrower can actually read.
 */

const PRESENTATION: Readonly<
  Record<
    TodayStatus,
    {
      readonly label: string;
      readonly tone: 'success' | 'warning' | 'danger' | 'neutral';
      readonly frame: string;
      readonly icon: typeof Clock;
    }
  >
> = {
  overdue: {
    label: 'Overdue',
    tone: 'danger',
    frame: 'border-danger/30 bg-danger-surface',
    icon: AlertTriangle,
  },
  partially_paid: {
    label: 'Part paid today',
    tone: 'warning',
    frame: 'border-warning/30 bg-warning-surface',
    icon: Clock,
  },
  due: {
    label: 'Due today',
    tone: 'warning',
    frame: 'border-warning/30 bg-warning-surface',
    icon: Clock,
  },
  paid: {
    label: 'Paid today',
    tone: 'success',
    frame: 'border-success/30 bg-success-surface',
    icon: CheckCircle2,
  },
  clear: {
    label: 'Nothing due today',
    tone: 'neutral',
    frame: 'border-border bg-surface-sunken',
    icon: CalendarClock,
  },
};

export function TodayCard({ today }: { readonly today: TodayPosition }) {
  const presentation = PRESENTATION[today.status];
  const Icon = presentation.icon;

  return (
    <Card className={cn('min-w-0 border', presentation.frame)}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Icon aria-hidden="true" className="text-text-muted size-5 shrink-0" />
          <h2 className="t-card-title text-text">Today</h2>
        </div>
        <Badge tone={presentation.tone}>{presentation.label}</Badge>
      </div>

      <div className="bg-surface border-border mt-3 min-w-0 rounded-lg border p-3">
        <p className="text-text-muted text-xs font-semibold tracking-wide uppercase">
          Total you owe right now
        </p>
        <Money amount={today.totalDue} className="t-metric text-text mt-1 block" />
        <p className="text-text-muted mt-1 text-xs">
          {today.overdue > 0
            ? "What is left of today's collection plus everything missed before it"
            : "What is left of today's collection"}
        </p>
      </div>

      <dl className="mt-3 grid min-w-0 grid-cols-2 gap-x-4 gap-y-3">
        <div className="min-w-0">
          <dt className="text-text-muted text-xs">Due today</dt>
          <dd className="t-metric-sm text-text mt-0.5">
            <Money amount={today.dueToday} />
          </dd>
          <dd className="text-text-muted mt-0.5 text-[11px] leading-snug">
            {today.installmentsDueToday === 0
              ? 'No collection falls due today'
              : today.installmentsDueToday === 1
                ? 'Scheduled for today'
                : `${String(today.installmentsDueToday)} collections scheduled for today`}
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-text-muted text-xs">Already paid today</dt>
          <dd className="t-metric-sm text-success mt-0.5">
            <Money amount={today.paidToday} />
          </dd>
          <dd className="text-text-muted mt-0.5 text-[11px] leading-snug">
            Posted against today&rsquo;s collection
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-text-muted text-xs">Still due today</dt>
          <dd className="t-metric-sm text-text mt-0.5">
            <Money amount={today.remainingToday} />
          </dd>
          <dd className="text-text-muted mt-0.5 text-[11px] leading-snug">
            Today&rsquo;s collection only
          </dd>
        </div>

        <div className="min-w-0">
          <dt className="text-text-muted text-xs">Missed earlier</dt>
          <dd
            className={cn(
              't-metric-sm mt-0.5',
              today.overdue > 0 ? 'text-danger' : 'text-text',
            )}
          >
            <Money amount={today.overdue} />
          </dd>
          <dd className="text-text-muted mt-0.5 text-[11px] leading-snug">
            {today.overdue > 0
              ? 'From collections before today'
              : 'Nothing missed. Thank you'}
          </dd>
        </div>
      </dl>

      <div className="border-border/70 mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <p className="text-text-muted min-w-0 text-xs">
          Next collection date{' '}
          <span className="text-text font-semibold">
            {today.nextDueDate === null ? (
              'nothing outstanding'
            ) : (
              <DateValue value={today.nextDueDate} />
            )}
          </span>
        </p>
        <Link
          href={`${ROUTES.portalRepayments}#payment-schedule`}
          className="text-brand-700 text-xs font-semibold hover:underline"
        >
          See your full schedule
        </Link>
      </div>
    </Card>
  );
}
