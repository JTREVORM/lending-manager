import { Children, cloneElement, createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { CheckCircle2, CirclePause, List, ShieldBan, Users, Banknote } from 'lucide-react';

type Element = ReactElement<Record<string, unknown>>;
function nameOf(element: Element): string {
  return typeof element.type === 'function' ? ((element.type as { __polytosName?: string }).__polytosName ?? element.type.name) : '';
}

/** Only existing list pages qualify; never apply a register shell to a form/detail page. */
export function isRegisterPageSource(file: string, code: string): boolean {
  return file.includes('/src/app/(app)/') && file.endsWith('/page.tsx') && !/\[|\/(new|edit|enrol)\//.test(file)
    && !/\/(?:settings|agency)\/page\.tsx$/.test(file)
    && code.includes('<PageHeader') && (/<(?:DataTable|\w*(?:Register|Directory|Queue|Worklist)|OverdueList|AuditLog|AgentAccountTable)[\s>]/.test(code) || file.endsWith('/agency/lines/page.tsx'))
    && (/<div className="/.test(code) || /return\s*\(\s*<>/.test(code));
}

function rowsIn(node: ReactNode): readonly Record<string, unknown>[] | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<Record<string, unknown>>(child)) continue;
    for (const key of ['rows', 'users', 'records', 'members', 'meetings', 'entries']) {
      const records = child.props[key];
      if (Array.isArray(records)) return records as Record<string, unknown>[];
    }
    const page = child.props['page'];
    if (page && typeof page === 'object') {
      const rows = Object.values(page).find((value) => Array.isArray(value));
      if (Array.isArray(rows)) return rows as Record<string, unknown>[];
    }
    const nested = rowsIn(child.props['children'] as ReactNode);
    if (nested) return nested;
  }
  return undefined;
}

function containsSummary(node: ReactNode): boolean {
  return Children.toArray(node).some((child) => isValidElement<Record<string, unknown>>(child)
    && (child.type === 'dl' || /(?:Stat|Metric|Summary)Card/.test(nameOf(child)) || containsSummary(child.props['children'] as ReactNode)));
}

function PageSummary({ rows, title }: { rows: readonly Record<string, unknown>[]; title: string }) {
  const loan = rows.some((row) => 'loanNumber' in row) || /Loan|Application/i.test(title);
  const cards = [
    { label: 'Records shown', value: rows.length, Icon: List, tone: 'accent' },
    { label: 'Active', value: rows.filter((row) => row['status'] === 'active').length, Icon: CheckCircle2, tone: 'success' },
    { label: loan ? 'Pending approval' : 'Inactive', value: rows.filter((row) => loan ? row['workflowStage'] === 'pending_approval' : row['status'] === 'inactive').length, Icon: CirclePause, tone: 'warning' },
    { label: loan ? 'Cleared' : 'Suspended / blacklisted', value: rows.filter((row) => loan ? row['status'] === 'cleared' : ['suspended', 'blacklisted'].includes(String(row['status']))).length, Icon: ShieldBan, tone: 'danger' },
  ];
  const classified = loan || rows.some((row) => ['active', 'inactive', 'suspended', 'blacklisted'].includes(String(row['status']))) || /Client/i.test(title);
  // Counts describe the already-authorised, filtered page, not invented portfolio totals.
  return <section className="register-summary" aria-label="Summary of records on this page">
    {(classified ? cards : cards.slice(0, 1)).map(({ label, value, Icon, tone }) => <div key={label} className="register-summary-card" data-tone={tone}>
      <Icon aria-hidden="true" className="register-summary-icon" />
      <div className="min-w-0"><p className="register-summary-label">{label}</p><p className="register-summary-value">{value}</p><p className="register-summary-note">On this page</p></div>
    </div>)}
  </section>;
}

/** Recompose only presentation. The same guarded actions, filters and lists are retained. */
export function registerLayoutProjection(element: Element, pageTitle?: string): Element {
  if (element.props['data-register-page'] === undefined) return element;
  const children = Children.toArray(element.props['children'] as ReactNode);
  const header = children.find((child): child is Element => isValidElement<Record<string, unknown>>(child) && nameOf(child) === 'PageHeader');
  if (!header) return element;
  const remaining = children.filter((child) => child !== header);
  const summaries = remaining.filter(containsSummary);
  const content = remaining.filter((child) => !summaries.includes(child));
  const rows = rowsIn(content);
  const title = pageTitle ?? (typeof header.props['title'] === 'string' ? header.props['title'] : 'Register');
  const actions = [header.props['primaryAction'], header.props['secondaryActions']] as ReactNode[];
  const icon = header.props['icon'] ?? (/Loan|Application/i.test(title) ? Banknote : Users);
  return cloneElement(element, { className: 'register-page min-w-0', 'data-register-page': '' },
    cloneElement(header, { primaryAction: undefined, secondaryActions: undefined, icon, className: 'register-page-header' }),
    ...(summaries.length ? summaries : rows ? [createElement(PageSummary, { rows, title, key: 'summary' })] : []),
    createElement('section', { className: 'register-panel', 'aria-label': `${title} records`, key: 'panel' },
      actions.some(Boolean) ? createElement('div', { className: 'register-actions print:hidden' }, ...actions) : null,
      ...content,
    ),
  );
}