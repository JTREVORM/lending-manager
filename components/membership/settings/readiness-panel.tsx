import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader } from '@/components/ui/card';
import { ROUTES } from '@/config/app';
import { MEMBERSHIP_ACTIVITY_LABELS } from '@/lib/domain/membership';
import {
  describeMissingSettings,
  settingLabel,
  settingSection,
} from '@/lib/domain/membership-settings';
import type { MembershipActivityState } from '@/lib/data/membership-settings';

/**
 * What is available, and what each unavailable thing is waiting for.
 *
 * ## Why this is the first thing on the settings screen
 *
 * Because it is the question the Owner came with. §9 of the brief asks that a
 * feature the business has not enabled show a clear explanation, and that a
 * feature intentionally disabled *"must not appear broken"*. Those are two
 * different sentences, and the panel distinguishes three states rather than
 * two:
 *
 *   * **Available** — offered, decided, in force. A counter can act on it.
 *   * **Not offered** — the business turned it off, and its own sentence says
 *     why. Nothing is broken and nothing is waiting on anybody.
 *   * **Waiting on a setting** — offered, and held up by named settings, each
 *     linking to the section that asks for it.
 *
 * A fourth line appears where a setting limits an activity without closing
 * it: member lending is open on the weekly cadence before the monthly
 * repayment convention is chosen, and reporting that as "closed" would be
 * false while reporting it as "available" without qualification would be
 * misleading.
 */
export function MembershipReadinessPanel({
  states,
  canManage,
}: {
  readonly states: readonly MembershipActivityState[];
  readonly canManage: boolean;
}) {
  if (states.length === 0) {
    return (
      <Alert tone="warning" title="The membership programme’s state could not be read">
        Tell your administrator if this persists. Until it can be read, nothing is treated
        as available.
      </Alert>
    );
  }

  const nothingStarted = states.every((state) => !state.started);

  return (
    <section aria-label="What the business is running" className="min-w-0 space-y-3">
      <Card>
        <CardHeader
          as="h2"
          title="What the business is running"
          description={
            nothingStarted
              ? canManage
                ? 'Nothing is running yet. Fill in a section below and save it, and what that section opens becomes available straight away.'
                : 'Nothing is running yet. An Owner or Administrator saves these settings.'
              : 'Each part of the membership programme, and what any unavailable part is waiting for.'
          }
        />

        <ul className="divide-border mt-3 min-w-0 divide-y">
          {states.map((state) => (
            <li key={state.activity} className="min-w-0 py-3 first:pt-0 last:pb-0">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-text min-w-0 text-sm font-medium">
                  {MEMBERSHIP_ACTIVITY_LABELS[state.activity]}
                </span>

                {state.open ? (
                  <Badge tone="success">Available</Badge>
                ) : state.offered ? (
                  <Badge tone="warning">Waiting on a setting</Badge>
                ) : (
                  <Badge tone="neutral">Not offered</Badge>
                )}
              </div>

              {/* Not offered: the business's own sentence, and nothing about
                  policy versions — it is a choice, not a fault. */}
              {!state.offered ? (
                <p className="text-text-muted mt-1 text-sm">
                  {state.withheldReason ??
                    'The business is not offering this at the moment.'}
                </p>
              ) : null}

              {/* Offered and closed: exactly which settings, each a link. */}
              {state.offered && !state.open ? (
                <div className="mt-1 min-w-0 space-y-1">
                  {state.missingSettings.length === 0 ? (
                    <p className="text-text-muted text-sm">
                      {state.started
                        ? 'Waiting on settings that have not been saved yet.'
                        : 'Membership settings have not been saved yet.'}
                    </p>
                  ) : (
                    <>
                      <p className="text-text-muted text-sm">
                        {describeMissingSettings(state.missingSettings)}
                      </p>
                      <ul className="min-w-0 space-y-0.5">
                        {state.missingSettings.map((key) => (
                          <li key={key} className="text-sm">
                            <SettingLink settingKey={key} canManage={canManage} />
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              ) : null}

              {/* Open, and limited. Stated as a limit, because it is one. */}
              {state.open && state.limitedBySettings.length > 0 ? (
                <p className="text-text-muted mt-1 text-sm">
                  Available, with one limit:{' '}
                  {state.limitedBySettings.map((key, index) => (
                    <span key={key}>
                      {index > 0 ? ', ' : ''}
                      <SettingLink settingKey={key} canManage={canManage} />
                    </span>
                  ))}
                  . Member loans collected monthly cannot be scheduled until it is chosen;
                  weekly ones are unaffected.
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

/**
 * One missing setting, as a link to the section that asks for it.
 *
 * A reader who cannot change settings gets the label without the link: a link
 * to a form they will be refused is worse than no link.
 */
function SettingLink({
  settingKey,
  canManage,
}: {
  readonly settingKey: string;
  readonly canManage: boolean;
}) {
  const label = settingLabel(settingKey);
  const section = settingSection(settingKey);

  if (!canManage || section === null) {
    return <span className="text-text">{label}</span>;
  }

  return (
    <a
      className="text-accent underline"
      href={`${ROUTES.membershipSettings}?section=${section}#${section}-heading`}
    >
      {label}
    </a>
  );
}
