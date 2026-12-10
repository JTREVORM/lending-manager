import {
  Banknote,
  CheckCircle2,
  CirclePause,
  List,
  ShieldBan,
  Users,
  type LucideIcon,
} from 'lucide-react';
import {
  Children,
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from 'react';

import { PageHeader } from '@/components/ui/page-header';
import { RegisterPageTools } from '@/components/ui/register-page-tools';

/**
 * The unified register layout.
 *
 * Forty-odd screens in this application are the same shape — a banner, a
 * couple of actions, a filter card, a table, a count, pagination — and before
 * this they each arranged that shape slightly differently. A reader moving
 * from the client register to the loan register to the agent account roster
 * had to re-learn where the search box was.
 *
 * This composes the parts a register page already returns into one order: the
 * banner, then page-scoped summary counts, then a single bordered panel
 * holding the actions, the filters, the table, the count and the pagination.
 * It recomposes; it does not replace. Every child it is given is the page's
 * own — the same guarded actions, the same query, the same table — and a page
 * that already carries its own summary keeps it rather than being given
 * counts it did not ask for.
 *
 * ## Why this is a wrapper and not a transform
 *
 * The Lovable build rewrote each page's rendered element tree in the browser.
 * A server component cannot be walked that way: its children are rendered by
 * React after it returns, not by us. So the shell takes the children as
 * children, which is both simpler and the reason it can match on component
 * identity (`child.type === PageHeader`) rather than on `type.name` — a name
 * that minification is free to change and that the Lovable build had to pin
 * with an injected property on every component in the application.
 */

type Element = ReactElement<Record<string, unknown>>;

function isElement(node: ReactNode): node is Element {
  return isValidElement<Record<string, unknown>>(node);
}

/**
 * The rows the page is showing, wherever it keeps them.
 *
 * Registers hand their rows to a table under one of a handful of prop names,
 * or inside a `page` object alongside a total and a page number. Reading them
 * off the props the page already passed is what keeps the summary honest:
 * these are the rows this reader was authorised to see and has filtered to,
 * not a second query of the whole book.
 */
function rowsIn(node: ReactNode): readonly Record<string, unknown>[] | undefined {
  for (const child of Children.toArray(node)) {
    if (!isElement(child)) continue;

    for (const key of ['rows', 'users', 'records', 'members', 'meetings', 'entries']) {
      const records = child.props[key];
      if (Array.isArray(records)) return records as Record<string, unknown>[];
    }

    const page = child.props.page;
    if (page !== null && typeof page === 'object') {
      const rows = Object.values(page).find((value) => Array.isArray(value));
      if (Array.isArray(rows)) return rows as Record<string, unknown>[];
    }

    const nested = rowsIn(child.props.children as ReactNode);
    if (nested) return nested;
  }

  return undefined;
}

/** A page that already summarises itself keeps its own summary. */
function containsSummary(node: ReactNode): boolean {
  return Children.toArray(node).some((child) => {
    if (!isElement(child)) return false;
    if (child.type === 'dl') return true;
    if (child.props['data-register-summary'] !== undefined) return true;
    return containsSummary(child.props.children as ReactNode);
  });
}

/**
 * Counts for the rows on this page, and nothing more.
 *
 * Each card says "On this page" in so many words. The alternative — a card
 * reading "Active 412" above a filtered, paginated table of twenty — is a
 * portfolio total the query never returned, and on a lending book that is not
 * a cosmetic error. A register whose rows carry no status gets the one card
 * that is true of every register: how many records are shown.
 */
function PageSummary({
  rows,
  title,
}: {
  readonly rows: readonly Record<string, unknown>[];
  readonly title: string;
}) {
  const loan = rows.some((row) => 'loanNumber' in row) || /Loan|Application/i.test(title);

  const cards = [
    { label: 'Records shown', value: rows.length, Icon: List, tone: 'accent' },
    {
      label: 'Active',
      value: rows.filter((row) => row.status === 'active').length,
      Icon: CheckCircle2,
      tone: 'success',
    },
    {
      label: loan ? 'Pending approval' : 'Inactive',
      value: rows.filter((row) =>
        loan ? row.workflowStage === 'pending_approval' : row.status === 'inactive',
      ).length,
      Icon: CirclePause,
      tone: 'warning',
    },
    {
      label: loan ? 'Cleared' : 'Suspended / blacklisted',
      value: rows.filter((row) =>
        loan
          ? row.status === 'cleared'
          : ['suspended', 'blacklisted'].includes(String(row.status)),
      ).length,
      Icon: ShieldBan,
      tone: 'danger',
    },
  ];

  const classified =
    loan ||
    rows.some((row) =>
      ['active', 'inactive', 'suspended', 'blacklisted'].includes(String(row.status)),
    ) ||
    /Client/i.test(title);

  return (
    <section className="register-summary" aria-label="Summary of records on this page">
      {(classified ? cards : cards.slice(0, 1)).map(({ label, value, Icon, tone }) => (
        <div key={label} className="register-summary-card" data-tone={tone}>
          <Icon aria-hidden="true" className="register-summary-icon" />
          <div className="min-w-0">
            <p className="register-summary-label">{label}</p>
            <p className="register-summary-value">{value}</p>
            <p className="register-summary-note">On this page</p>
          </div>
        </div>
      ))}
    </section>
  );
}

/**
 * The page's own parts, whichever wrapper it returns them in.
 *
 * A register page returns its content inside one `<div className="space-y-4">`
 * or a fragment. That wrapper is the arrangement this shell replaces, so it is
 * looked through rather than preserved — which is also what lets the shell be
 * applied by wrapping a page's output instead of editing the inside of forty
 * return statements.
 */
function partsOf(children: ReactNode): readonly ReactNode[] {
  const parts = Children.toArray(children);
  if (parts.length !== 1) return parts;

  const only = parts[0];
  if (!isElement(only) || only.type === PageHeader) return parts;

  const inner = only.props.children;
  return inner === undefined ? parts : Children.toArray(inner as ReactNode);
}

export function RegisterPage({
  children,
  title,
  icon,
}: {
  readonly children: ReactNode;
  /** Overrides the banner's own title in the panel's accessible name. */
  readonly title?: string;
  readonly icon?: LucideIcon;
}) {
  const parts = partsOf(children);
  const header = parts.find(
    (child): child is Element => isElement(child) && child.type === PageHeader,
  );

  // A page this shell cannot recognise is returned untouched rather than
  // rearranged on a guess.
  if (header === undefined) return <div className="min-w-0">{children}</div>;

  const rest = parts.filter((child) => child !== header);
  const ownSummaries = rest.filter((child) => containsSummary(child));
  const content = rest.filter((child) => !ownSummaries.includes(child));
  const rows = rowsIn(content);

  const headerTitle = header.props.title;
  const name = title ?? (typeof headerTitle === 'string' ? headerTitle : 'Register');

  const actions = [
    header.props.primaryAction,
    header.props.secondaryActions,
  ] as ReactNode[];
  const bannerIcon =
    icon ??
    (header.props.icon as LucideIcon | undefined) ??
    (/Loan|Application/i.test(name) ? Banknote : Users);

  return (
    <div className="register-page min-w-0">
      {cloneElement(header, {
        primaryAction: undefined,
        secondaryActions: undefined,
        icon: bannerIcon,
        className: 'register-page-header',
      })}

      {ownSummaries.length > 0 ? (
        ownSummaries
      ) : rows === undefined ? null : (
        <PageSummary rows={rows} title={name} />
      )}

      <section className="register-panel" aria-label={`${name} records`}>
        {actions.some(Boolean) ? (
          <div className="register-actions print:hidden">{actions}</div>
        ) : null}
        <RegisterPageTools name={name} />
        {content}
      </section>
    </div>
  );
}
