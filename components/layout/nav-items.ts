import {
  BadgeCheck,
  Banknote,
  CalendarDays,
  Bell,
  ChartColumn,
  Landmark,
  LayoutDashboard,
  Network,
  HandCoins,
  PiggyBank,
  Receipt,
  Settings,
  HeartHandshake,
  ShieldAlert,
  Smartphone,
  UserCircle,
  Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { canonicalDestination } from '@/lib/architecture/navigation';
import { ROUTES } from '@/config/app';
import {
  AGENCY_MODULE_META,
  agencyModuleSections,
  type AgencyModuleSection,
} from '@/lib/agency/modules';
import type { Permission } from '@/lib/permissions';

/**
 * One destination in a menu.
 *
 * `href` may carry a query string and a fragment. Most of this rail is
 * **filtered views of screens that already read those filters** — the loan
 * register's ten workflow stages, the client register's statuses, Debt &
 * Security's five views, the collection summary's five slices — because a
 * label does not earn a route. `navPath` and `navQuery` split an href back
 * apart for the two jobs that need the pieces: matching the capability map,
 * and deciding which single entry is the page being viewed.
 */
/**
 * Polytos Phase 3. Which fact about the signed-in customer's own records a
 * portal entry depends on.
 *
 * Deliberately a closed union rather than a free string: an entry naming a
 * feature the shell does not resolve would be an entry that silently never
 * appears, which is the failure this field exists to prevent.
 *
 * The values are resolved by `getPortalFeatures()` in `lib/data/portal.ts`,
 * whose doc comment carries the reasoning.
 */
export type PortalFeatureKey = 'membership' | 'savings' | 'benefits';

export interface NavItem {
  readonly href: string;
  readonly label: string;
  /**
   * Shorter label for a bottom-bar cell.
   *
   * Only the borrower portal renders a bar, so only its entries need one; the
   * staff rail carries full labels at every width.
   */
  readonly shortLabel?: string;
  readonly icon?: LucideIcon;
  /**
   * The capability that opens the *route* behind this entry.
   *
   * The same map the route guard reads, so a visible link and a protected
   * route cannot disagree. Asserted against `permissionForPath` by the
   * navigation parity test, on the path — a query string is a filter, not a
   * permission.
   */
  readonly permission: Permission;
  /**
   * Further capabilities the destination itself demands, beyond the one its
   * route prefix requires.
   *
   * `/loans/new` sits under the `loans:view` prefix and guards `loans:create`.
   * `/reports/penalties` sits under `reports:view_operational` and guards
   * `reports:view_financial` and `penalties:view`. `/guarantors/register`
   * sits under `guarantors:view` and reads the narrower ones itself. Listing
   * them here means the rail offers no entry that would refuse the person who
   * clicks it, while `permission` stays exactly what the prefix map says.
   *
   * Hiding is never the protection. The pages guard themselves and Row Level
   * Security refuses the rows; this only stops staff clicking into a refusal.
   */
  readonly requires?: readonly Permission[];
  /** The delivery phase that implements this destination. */
  readonly phase: number;
  /** Rank in a bottom bar, lowest first. Portal only. */
  readonly bottomBarRank?: number;
  /**
   * Polytos Phase 3. The customer's own record that has to say this section
   * applies to them, beyond any capability.
   *
   * Portal only, and it exists because membership is **data, not a role**: a
   * client who enrols keeps the one login they already had, so every member
   * and every non-member holds exactly the same three capabilities and
   * `canReachNavItem` cannot tell them apart. Savings, Membership and
   * Benefits would otherwise be offered to every borrower, and §8 is explicit
   * that unavailable functionality must not be displayed.
   *
   * Hiding is **never** the protection here, any more than it is for
   * `requires`. The pages themselves read through policies carrying a
   * `profile_id = current_profile_id()` self-clause, so an ordinary borrower
   * who types `/portal/savings` gets a page with nothing in it. This only
   * stops a customer being offered a section that is not theirs.
   */
  readonly portalFeature?: PortalFeatureKey;
  /**
   * Whether the rail prefetches this destination. Defaults to on.
   *
   * Phase 14's reason, and it still holds: prefetching a dynamic route runs
   * the page server-side, and Debt & Security reads a grouping-sets aggregate
   * over the whole active book. Every visit to any screen would have computed
   * the portfolio's PAR whether or not anybody looked at it.
   *
   * Collapsing the rail into modules reduced the pressure sharply — a closed
   * module renders no links at all, so a cold load now prefetches the
   * dashboard and nothing else — but the opt-out stays on the entries whose
   * destination is expensive to render, because opening that module should
   * not fire five aggregates either.
   */
  readonly prefetch?: boolean;
}

/**
 * A collapsible module in the staff rail.
 *
 * The rail used to carry four broad blocks — Operations, Finance, Insights,
 * Administration — with every destination inside them and all of them open.
 * By Phase 17 that had become twenty flat rows in which lending, collections,
 * arrears, recovery and notifications were one undifferentiated list under
 * "Operations", and the reporting surface — ten reports, an export pipeline
 * and three capabilities of its own — read as a single link under "Insights".
 *
 * These are the business's own divisions instead, each closed until somebody
 * asks for it.
 */
/**
 * A collapsible branch *inside* a module: the rail's third level, and with a
 * nested `groups`, its fourth.
 *
 * ## Why the rail grew a level
 *
 * The Agency module had fourteen entries in one flat list: a counter screen, a
 * verification queue, two reconciliations, a commission screen, a remittance
 * screen, a Mobile Money screen, a provider register and a line register, all
 * siblings. Nothing in it said that recording a customer's deposit and
 * configuring a bank are different kinds of act, or that MTN and Airtel are
 * two businesses rather than one link called "Mobile Money". A reader looking
 * for "Stanbic's agent accounts" had no row to aim at and no reason to think
 * the application held the answer.
 *
 * The client's confirmed requirements are explicit that Agent Banking and
 * Mobile Money are separate operational modules, each with its own providers,
 * accounts, transactions, float, commissions and reports. That is a tree, and
 * a tree does not fit in two levels.
 *
 * ## Data-driven, and only where the data is the structure
 *
 * `items` is static: the operations a module offers do not depend on what is
 * registered. `groups` may be either — the Agency branch's static groups are
 * declared below, and the per-bank, per-provider and per-line groups are built
 * from the database by `agencyNavGroups()`, because which banks exist and which
 * lines are registered is business data and hard-coding it is how STANBIC
 * becomes the only bank the application can ever have.
 *
 * A dynamic group carries **no icon**. A Lucide icon is a React component and
 * a component cannot be passed from a Server Component to a Client Component,
 * so anything resolved server-side must be plain serialisable data. The
 * static groups above them carry the icons that name the branch.
 */
export interface NavGroup {
  /**
   * Stable within the whole rail, because it is what "which groups are open"
   * is keyed on. Dynamic groups derive theirs from the provider code or the
   * account id rather than from a position in a list, so re-ordering the data
   * does not move somebody's open branch.
   */
  readonly id: string;
  readonly label: string;
  readonly icon?: LucideIcon;
  /**
   * A short line under the label — a float balance, a status, a count.
   *
   * Only dynamic groups use it, and only for a fact the reader needs before
   * they click: that a line is suspended, or that a bank has no accounts yet.
   */
  readonly note?: string;
  /** The destinations directly inside this group. */
  readonly items: readonly NavItem[];
  /** Branches inside this branch. */
  readonly groups?: readonly NavGroup[];
  /**
   * Shown in place of the group's contents when it has none.
   *
   * A registered provider with no agent accounts yet is a real and common
   * state, and a branch that opened onto nothing would read as a fault. The
   * empty state says what is missing; the `items` that remain are how a
   * permitted reader fixes it.
   */
  readonly emptyLabel?: string;
}

export interface NavModule {
  readonly id: NavModuleId;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly items: readonly NavItem[];
  /** Collapsible branches below `items`. See `NavGroup`. */
  readonly groups?: readonly NavGroup[];
}

export const NAV_MODULE_IDS = [
  'clients',
  'membership',
  'savings',
  // Polytos Phase 3. After Savings, because a member loan is secured against
  // a savings balance and that is where a reader looks for it next, and before
  // Loans, because it is the membership programme's lending rather than the
  // whole book.
  'member_loans',
  // Polytos Phase 4. After Member Lending, because a benefit is the other
  // thing the membership programme pays out and that is where a reader looks
  // for it next; and before Loans, because both belong to the programme
  // rather than to the whole book.
  'benefits',
  'meetings',
  'loans',
  'collections',
  'debt',
  'finance',
  'agency',
  'reports',
  'branches',
  'administration',
] as const;

export type NavModuleId = (typeof NAV_MODULE_IDS)[number];

/**
 * How many destinations a bottom bar holds before "More".
 *
 * Four, not ten. The pre-Phase-9 bar tried to fit every entry across 390px
 * and produced labels reading `H…`, `Cli…`, `B…`. Only the borrower portal
 * renders a bar now, and it has two entries, but the rule is kept because the
 * portal is the thing that would break if it were deleted.
 */
export const BOTTOM_BAR_SLOTS = 4;

// ---------------------------------------------------------------------------
// The two standalone rows
// ---------------------------------------------------------------------------

/**
 * The dashboard, pinned above the modules as its own row.
 *
 * Reached often enough that opening a module to find it would be a cost.
 */
export const DASHBOARD_ITEM: NavItem = {
  href: canonicalDestination(ROUTES.dashboard),
  label: 'Dashboard',
  shortLabel: 'Home',
  icon: LayoutDashboard,
  permission: 'dashboard:view',
  phase: 1,
};

/**
 * Notifications, pinned below the modules as its own row.
 *
 * Standalone for the same reason as the dashboard and a different one
 * besides: the header's bell is how somebody reaches this most of the time,
 * and the row is for the person who wants the history and the filters. It
 * belongs to no module because it is *about* every module.
 *
 * The bell itself is untouched — it holds the five most recent unread, which
 * is what somebody standing at the counter needs.
 */
export const NOTIFICATIONS_ITEM: NavItem = {
  href: canonicalDestination(ROUTES.notifications),
  label: 'Notifications',
  shortLabel: 'Alerts',
  icon: Bell,
  permission: 'notifications:view',
  phase: 15,
};

// ---------------------------------------------------------------------------
// The modules
// ---------------------------------------------------------------------------

/**
 * Staff navigation, as the business's own modules.
 *
 * `docs/NAVIGATION-MAP.md` records every mapping, and the handful of labels
 * that were asked for and left out because this system has nothing behind
 * them yet.
 */
/**
 * One of a module's destinations, as a rail row.
 *
 * The entry itself is declared in `lib/agency/modules.ts`, beside the sections
 * that fold in behind it, so the rail and the in-module navigation are one
 * list read twice rather than two lists maintained separately. All this adds
 * is the delivery phase, which is a property of the rail and not of the
 * module.
 *
 * The rail now carries every destination the module offers rather than three
 * of them. §6.1's three-entry shape existed because the other twenty-four
 * were `?section=` and `?module=` views of shared screens, and a rail branch
 * standing in for a tab strip is what it forbade. Each of them is a page in
 * its own right now, so listing them is listing pages, and `AgencyModuleNav`
 * still offers them on every screen inside the module.
 */
function moduleNavItem(entry: AgencyModuleSection): NavItem {
  return {
    href: canonicalDestination(entry.href),
    label: entry.label,
    permission: entry.permission,
    ...(entry.requires === undefined ? {} : { requires: entry.requires }),
    phase: 6,
  };
}

export const NAV_MODULES: readonly NavModule[] = [
  {
    id: 'clients',
    label: 'Clients',
    icon: Users,
    items: [
      {
        href: canonicalDestination(ROUTES.clients),
        label: 'Client Register',
        permission: 'clients:view',
        phase: 3,
      },
      {
        href: canonicalDestination(`${ROUTES.clients}/new`),
        label: 'New Client',
        permission: 'clients:view',
        requires: ['clients:create'],
        phase: 3,
      },
      {
        href: canonicalDestination(`${ROUTES.clients}?status=active`),
        label: 'Active Clients',
        permission: 'clients:view',
        phase: 3,
      },
      {
        href: canonicalDestination(`${ROUTES.clients}?status=inactive`),
        label: 'Inactive Clients',
        permission: 'clients:view',
        phase: 3,
      },
      {
        href: canonicalDestination(`${ROUTES.clients}?status=suspended`),
        label: 'Suspended Clients',
        permission: 'clients:view',
        phase: 3,
      },
      {
        href: canonicalDestination(`${ROUTES.clients}?status=blacklisted`),
        label: 'Blacklisted Clients',
        permission: 'clients:view',
        phase: 3,
      },
      {
        // F6. Where the register may hold two records of one borrower. Behind
        // `clients:merge`, the Owner's, rather than `clients:view`: reading
        // the directory is ordinary counter work, and deciding that two files
        // are one person — and which client number survives — is not.
        href: canonicalDestination(ROUTES.clientDuplicates),
        label: 'Possible Duplicates',
        permission: 'clients:merge',
        phase: 3,
      },
      {
        // The audit trail filtered to client records: who changed what, and
        // when. The only history of a client this system keeps.
        href: canonicalDestination(`${ROUTES.audit}?entity=client`),
        label: 'Client History',
        permission: 'audit:view',
        phase: 2,
      },
    ],
  },
  {
    // Polytos Phase 1. Membership, immediately after Clients, because a
    // membership is a fact about a client and that is where a reader looks
    // for it.
    //
    // Eight entries: enrolment, the register, its four status views, the
    // read-only configuration, and the audit trail filtered to membership.
    //
    // Phase 1 had no "Enrol member" entry, because a rail entry opening onto
    // a form that could not complete would have been the system telling a
    // clerk that members could be taken on. Polytos Phase 2 built enrolment,
    // so the entry is here — behind `membership:create`, so a Secretary who
    // may read the register is not offered a form they cannot submit.
    //
    // Savings have a module of their own rather than entries here: the work
    // is a register a counter lives in all day, and burying it two levels
    // down inside Membership would make the most-used screen in the phase
    // the hardest to reach. Benefit claims and the profit share are still
    // absent, and the rules behind both are undecided.
    id: 'membership',
    label: 'Membership',
    icon: BadgeCheck,
    items: [
      {
        href: canonicalDestination(ROUTES.membership),
        label: 'Membership Register',
        permission: 'membership:view',
        phase: 21,
      },
      {
        // `permission` stays what the route prefix map says — the path is
        // under `/membership`, so `membership:view` — and `requires` carries
        // what the page itself demands. The rail then offers no entry that
        // would refuse the person who clicks it.
        href: canonicalDestination(ROUTES.enrolMember),
        label: 'Enrol a Member',
        permission: 'membership:view',
        requires: ['membership:create'],
        phase: 22,
      },
      {
        // Beside enrolment, not under it: the officer knows which of the two
        // they are doing before they reach the rail, because they know
        // whether the person in front of them is in the register.
        href: canonicalDestination(ROUTES.registerMember),
        label: 'Register a Member',
        permission: 'membership:view',
        requires: ['membership:create', 'clients:create'],
        phase: 22,
      },
      {
        href: canonicalDestination(`${ROUTES.membership}?status=active`),
        label: 'Active Members',
        permission: 'membership:view',
        phase: 21,
      },
      {
        href: canonicalDestination(`${ROUTES.membership}?status=pending`),
        label: 'Pending Applications',
        permission: 'membership:view',
        phase: 21,
      },
      {
        href: canonicalDestination(`${ROUTES.membership}?status=suspended`),
        label: 'Suspended Members',
        permission: 'membership:view',
        phase: 21,
      },
      {
        href: canonicalDestination(`${ROUTES.membership}?status=withdrawn`),
        label: 'Former Members',
        permission: 'membership:view',
        phase: 21,
      },
      // Polytos Phase 8. "Membership Policy" has become "Membership
      // Settings". "Where do I change the registration fee" is not a question
      // answered by a link called "Policy", and before Phase 8 that link led
      // to a register of versions with a New-version button on it.
      //
      // One entry, not five. The first cut gave each section its own entry —
      // Savings Rules, Member Lending Rules, Benefit Rules — on the reasoning
      // that it is how somebody looks for them. It is also three rail entries
      // that all open the same screen, and the rail is already eleven entries
      // deep in this module. The screen's own section chips do that job
      // beside the content they move to, where a reader can see all five at
      // once.
      {
        href: canonicalDestination(ROUTES.membershipSettings),
        label: 'Membership Settings',
        permission: 'membership:view',
        phase: 21,
      },
      {
        // The history, behind the capability that changes the settings rather
        // than the one that reads them. A Secretary sees the settings in
        // force on the settings page; the register of every version the
        // business has ever had is an Owner's and an auditor's screen.
        href: canonicalDestination(ROUTES.membershipPolicies),
        label: 'Configuration History',
        permission: 'membership_policy:manage',
        phase: 21,
      },
      {
        // The audit trail filtered to membership records: who enrolled whom,
        // who changed a status, and when. The same shape the Clients module
        // gives its own history entry.
        href: canonicalDestination(`${ROUTES.audit}?entity=membership`),
        label: 'Membership History',
        permission: 'audit:view',
        phase: 21,
      },
    ],
  },
  {
    // Polytos Phase 2. Savings, immediately after Membership, because a
    // savings account belongs to a membership and that is where a reader
    // looks for it next.
    //
    // Five entries. The register is first because it is the screen a
    // Secretary spends the day in; the three status views mirror the shape
    // every other module uses; and the withdrawal queue is last and behind
    // `savings:approve_withdrawal`, because it is a different person's work —
    // a Manager's list of decisions, not a view of the register.
    //
    // There is no "Record a deposit" entry. A deposit is always to a
    // *particular* member's account, so the entry would open a chooser that
    // the register already is, one tap earlier.
    id: 'savings',
    label: 'Member Savings',
    icon: PiggyBank,
    items: [
      {
        href: canonicalDestination(ROUTES.savings),
        label: 'Savings Register',
        permission: 'savings:view',
        phase: 22,
      },
      {
        href: canonicalDestination(`${ROUTES.savings}?status=active`),
        label: 'Active Accounts',
        permission: 'savings:view',
        phase: 22,
      },
      {
        href: canonicalDestination(`${ROUTES.savings}?status=dormant`),
        label: 'Dormant Accounts',
        permission: 'savings:view',
        phase: 22,
      },
      {
        href: canonicalDestination(ROUTES.savingsWithdrawals),
        label: 'Withdrawal Requests',
        permission: 'savings:approve_withdrawal',
        phase: 22,
      },
      {
        // Who took a deposit, who approved a withdrawal, who reversed what.
        // The same shape the Clients and Membership modules give their own
        // history entries.
        href: canonicalDestination(`${ROUTES.audit}?entity=savings`),
        label: 'Savings History',
        permission: 'audit:view',
        phase: 22,
      },
    ],
  },
  {
    // Polytos Phase 3. Member lending.
    //
    // Four entries, and the first two are the two questions this section is
    // opened with: who can borrow, and who has borrowed. They are sidebar
    // entries rather than a strip of tabs above the register, which is the
    // Phase 21 decision restated — a strip would be a second copy of this
    // navigation, and the only one of the two that could fall out of step.
    //
    // There is no "Member Loan" detail entry. A member loan is a row in
    // `loans`, so it opens in the loan register like every other loan with a
    // membership panel on it; a second detail route would be a second set of
    // controls over one agreement.
    //
    // `member_loans:view_eligibility` on the reads, because an assessment is a
    // lending offer rather than a view of savings. `member_loans:create` on
    // the application, because opening one commits the business to lending
    // against member savings — which is why the Secretary/Treasurer sees the
    // first three entries and not the fourth.
    id: 'member_loans',
    label: 'Member Lending',
    icon: HandCoins,
    items: [
      {
        href: canonicalDestination(`${ROUTES.memberLoans}?tab=members`),
        label: 'Who Can Borrow',
        permission: 'member_loans:view_eligibility',
        phase: 23,
      },
      {
        href: canonicalDestination(`${ROUTES.memberLoans}?tab=loans`),
        label: 'Member Loans',
        permission: 'member_loans:view_eligibility',
        phase: 23,
      },
      {
        href: canonicalDestination(
          `${ROUTES.memberLoans}?tab=members&qualified=qualified`,
        ),
        label: 'Qualified Members',
        permission: 'member_loans:view_eligibility',
        phase: 23,
      },
      {
        href: canonicalDestination(ROUTES.newMemberLoan),
        label: 'New Application',
        permission: 'member_loans:create',
        phase: 23,
      },
    ],
  },
  {
    // Polytos Phase 4. Benefits.
    //
    // Seven entries, and the order is the order a claim moves: the dashboard,
    // the register, a new claim, the two queues, the payment history and the
    // beneficiary register.
    //
    // The two queues are sidebar entries behind the capability that works
    // them — `benefits:assess` for the claims waiting to be checked,
    // `benefits:approve` for the ones waiting for a decision, `benefits:pay`
    // for the money. That is three different people, and offering any of them
    // a screen the route guard refuses would teach them the system is
    // unreliable. The savings module learned this with its withdrawal queue.
    //
    // Beneficiaries are here as well as on the membership profile, and the
    // two answer different questions. The panel on a member's record is where
    // a nomination is taken. This entry answers "which members have an
    // unverified one" — and an unverified beneficiary is a bereavement
    // benefit that cannot be paid, which nobody discovers at a convenient
    // moment.
    id: 'benefits',
    label: 'Member Benefits',
    icon: HeartHandshake,
    items: [
      {
        href: canonicalDestination(ROUTES.benefits),
        label: 'Benefits Dashboard',
        permission: 'benefits:view',
        phase: 24,
      },
      {
        href: canonicalDestination(ROUTES.benefitClaims),
        label: 'Claims Register',
        permission: 'benefits:view',
        phase: 24,
      },
      {
        href: canonicalDestination(ROUTES.newBenefitClaim),
        label: 'New Claim',
        permission: 'benefits:view',
        requires: ['benefits:claim'],
        phase: 24,
      },
      {
        // Claims submitted and waiting for somebody to check the documents.
        href: canonicalDestination(`${ROUTES.benefitClaims}?status=submitted`),
        label: 'Awaiting Verification',
        permission: 'benefits:view',
        requires: ['benefits:assess'],
        phase: 24,
      },
      {
        href: canonicalDestination(ROUTES.benefitApprovals),
        label: 'Approval Queue',
        permission: 'benefits:approve',
        phase: 24,
      },
      {
        href: canonicalDestination(ROUTES.benefitPayments),
        label: 'Benefit Payments',
        permission: 'benefits:pay',
        phase: 24,
      },
      {
        href: canonicalDestination(ROUTES.benefitReports),
        label: 'Benefits Reports',
        permission: 'benefits:view',
        phase: 24,
      },
      {
        href: canonicalDestination(ROUTES.beneficiaries),
        label: 'Beneficiary Register',
        permission: 'beneficiaries:view',
        phase: 24,
      },
      {
        // Who recorded a beneficiary, who verified it, who assessed a claim
        // and who approved it. The same shape the Clients, Membership and
        // Savings modules give their own history entries.
        href: canonicalDestination(`${ROUTES.audit}?entity=benefit_claim`),
        label: 'Benefits History',
        permission: 'audit:view',
        phase: 24,
      },
    ],
  },
  {
    // Polytos Phase 4. Monthly meetings.
    //
    // Four entries. The calendar is first because the question this section
    // is opened with is almost always "when is the next one"; the upcoming
    // and past views are the two halves of that; and scheduling is behind
    // `meetings:manage`.
    //
    // There is nothing here about standing, attendance thresholds or
    // consequences, because the client's documents establish none — and the
    // schema has no column that would support one. See
    // lib/domain/meetings.ts.
    id: 'meetings',
    label: 'Meetings',
    icon: CalendarDays,
    items: [
      {
        href: canonicalDestination(ROUTES.meetings),
        label: 'Meetings Calendar',
        permission: 'meetings:view',
        phase: 24,
      },
      {
        href: canonicalDestination(`${ROUTES.meetings}?status=upcoming`),
        label: 'Upcoming Meetings',
        permission: 'meetings:view',
        phase: 24,
      },
      {
        href: canonicalDestination(`${ROUTES.meetings}?status=held`),
        label: 'Past Meetings',
        permission: 'meetings:view',
        phase: 24,
      },
      {
        href: canonicalDestination(ROUTES.newMeeting),
        label: 'Schedule Meeting',
        permission: 'meetings:view',
        requires: ['meetings:manage'],
        phase: 24,
      },
    ],
  },
  {
    // Phase 13 reorganised the register around the workflow, and its ten
    // stages are exactly the views this module needs — one query, ten `where`
    // clauses, so no two entries here can disagree about what "in arrears"
    // means.
    id: 'loans',
    label: 'Loan Management',
    icon: Banknote,
    items: [
      {
        href: canonicalDestination(ROUTES.loans),
        label: 'Loan Register',
        permission: 'loans:view',
        phase: 4,
      },
      {
        href: canonicalDestination(`${ROUTES.loans}/new`),
        label: 'New Loan Application',
        permission: 'loans:view',
        requires: ['loans:create'],
        phase: 4,
      },
      {
        href: canonicalDestination(`${ROUTES.loans}?stage=draft`),
        label: 'Draft Applications',
        permission: 'loans:view',
        phase: 13,
      },
      {
        href: canonicalDestination(`${ROUTES.loans}?stage=pending_approval`),
        label: 'Pending Approval',
        permission: 'loans:view',
        phase: 13,
      },
      {
        href: canonicalDestination(`${ROUTES.loans}?stage=approved`),
        label: 'Approved Loans',
        permission: 'loans:view',
        phase: 13,
      },
      {
        href: canonicalDestination(`${ROUTES.loans}?stage=awaiting_disbursement`),
        label: 'Awaiting Disbursement',
        permission: 'loans:view',
        phase: 13,
      },
      {
        href: canonicalDestination(`${ROUTES.loans}?stage=active`),
        label: 'Active Loans',
        permission: 'loans:view',
        phase: 13,
      },
      {
        href: canonicalDestination(`${ROUTES.loans}?stage=grace_period`),
        label: 'Grace Period',
        permission: 'loans:view',
        phase: 13,
      },
      {
        href: canonicalDestination(`${ROUTES.loans}?stage=arrears`),
        label: 'Arrears',
        permission: 'loans:view',
        phase: 13,
      },
      {
        href: canonicalDestination(`${ROUTES.loans}?stage=cleared`),
        label: 'Cleared Loans',
        permission: 'loans:view',
        phase: 13,
      },
      {
        // Two stages, two entries. The workflow distinguishes a decision that
        // went against the applicant from an application they withdrew, and
        // one row cannot point at both.
        href: canonicalDestination(`${ROUTES.loans}?stage=rejected`),
        label: 'Rejected',
        permission: 'loans:view',
        phase: 13,
      },
      {
        href: canonicalDestination(`${ROUTES.loans}?stage=withdrawn`),
        label: 'Cancelled',
        permission: 'loans:view',
        phase: 13,
      },
      {
        // F1. Records withdrawn in favour of a corrected agreement. Its own
        // entry, and not folded into Cancelled: these are loans the business
        // did collect against, and somebody checking a correction needs to
        // find them without knowing which borrower to look under.
        href: canonicalDestination(`${ROUTES.loans}?stage=restated`),
        label: 'Withdrawn and Corrected',
        permission: 'loans:view',
        phase: 13,
      },
      {
        // The product breakdown is a monthly management read; the register's
        // own link to it is `prefetch={false}` for the same reason.
        href: canonicalDestination(`${ROUTES.loans}/by-product`),
        label: 'Loans by Product',
        permission: 'loans:view',
        phase: 13,
        prefetch: false,
      },
      {
        // F2. An agreement made outside this system that the business is
        // already collecting on. Behind `loans:take_on`, the Owner's: it puts
        // a receivable and a journal entry on the books from figures typed by
        // hand, which is not what `loans:create` is for.
        href: canonicalDestination(ROUTES.registerExistingLoan),
        label: 'Register an Existing Loan',
        permission: 'loans:take_on',
        phase: 13,
      },
      {
        href: canonicalDestination(`${ROUTES.audit}?entity=loan`),
        label: 'Loan History',
        permission: 'audit:view',
        phase: 2,
      },
    ],
  },
  {
    id: 'collections',
    label: 'Collections',
    icon: Receipt,
    items: [
      {
        href: canonicalDestination(`${ROUTES.payments}/new`),
        label: 'Collect Payment',
        permission: 'payments:view',
        requires: ['payments:create'],
        phase: 6,
      },
      {
        href: canonicalDestination(ROUTES.payments),
        label: 'Payment History',
        permission: 'payments:view',
        phase: 6,
      },
      {
        // `period=today` resolves in the *business* timezone, which is why
        // this points at the report rather than at a hand-built date range on
        // the register.
        href: canonicalDestination(`${ROUTES.reports}/collections?period=today`),
        label: "Today's Collections",
        permission: 'reports:view_operational',
        requires: ['payments:view'],
        phase: 8,
      },
      {
        href: canonicalDestination(`${ROUTES.payments}?status=reversed`),
        label: 'Reversals',
        permission: 'payments:view',
        phase: 6,
      },
      {
        href: canonicalDestination(ROUTES.collectionSummary),
        label: 'Collection Summary',
        permission: 'payments:view',
        phase: 13,
      },
      // The summary reads the register once and sums it five ways, so these
      // are sections of one page rather than four more queries. The by-branch
      // slice belongs to Branch Network, which is the module a reader asking
      // a branch question opens.
      {
        href: canonicalDestination(
          `${ROUTES.collectionSummary}?section=method#by-method`,
        ),
        label: 'Collections by Payment Method',
        permission: 'payments:view',
        phase: 13,
      },
      {
        href: canonicalDestination(`${ROUTES.collectionSummary}?section=staff#by-staff`),
        label: 'Collections by Staff',
        permission: 'payments:view',
        phase: 13,
      },
      {
        href: canonicalDestination(
          `${ROUTES.collectionSummary}?section=product#by-product`,
        ),
        label: 'Collections by Loan Product',
        permission: 'payments:view',
        phase: 13,
      },
    ],
  },
  {
    // Phase 14. `/overdue` is the morning worklist a collections officer
    // opens standing up; `/recovery` is the hub above it, with five views in
    // the URL so the server fetches the one being read. Both are here,
    // because both answer "who is behind and what is being done about it".
    id: 'debt',
    label: 'Debt & Security',
    icon: ShieldAlert,
    items: [
      {
        href: canonicalDestination(ROUTES.overdue),
        label: 'Overdue Loans',
        permission: 'delinquency:view',
        phase: 7,
      },
      {
        href: canonicalDestination(ROUTES.recovery),
        label: 'Aging Buckets',
        permission: 'recovery:view',
        phase: 14,
        prefetch: false,
      },
      {
        href: canonicalDestination(`${ROUTES.recovery}?view=risk`),
        label: 'Risk Monitoring',
        permission: 'recovery:view',
        phase: 14,
        prefetch: false,
      },
      {
        href: canonicalDestination(`${ROUTES.recovery}?view=follow-ups`),
        label: 'Follow-Ups',
        permission: 'recovery:view',
        phase: 14,
        prefetch: false,
      },
      {
        href: canonicalDestination(`${ROUTES.recovery}?view=promises`),
        label: 'Promise to Pay',
        permission: 'recovery:view',
        phase: 14,
        prefetch: false,
      },
      {
        href: canonicalDestination(`${ROUTES.recovery}?view=security`),
        label: 'Collateral / Security',
        permission: 'recovery:view',
        phase: 14,
        prefetch: false,
      },
      {
        // The register — who stands for whom, for how much, and whether the
        // undertaking still binds. This is the one the brief means by "the
        // main Guarantors Register", and it belongs here: a guarantor is
        // security on a loan.
        href: canonicalDestination(ROUTES.guarantorRegister),
        label: 'Guarantors',
        permission: 'guarantors:view',
        phase: 14,
        prefetch: false,
      },
      {
        // The people records, where a new guarantor is captured. Distinct
        // from the register above, which is the undertakings.
        href: canonicalDestination(ROUTES.guarantors),
        label: 'Guarantor Directory',
        permission: 'guarantors:view',
        phase: 3,
      },
      {
        // Polytos Phase 2. Registration had no rail entry at all, and the
        // directory it belongs to offered no button either, so the only way in
        // was from a client's own guarantor panel. The counter role can now
        // register a guarantor, which is worth nothing if the form cannot be
        // found.
        //
        // `requires` carries what the page guards, so the entry disappears
        // rather than refuses for a role holding only `guarantors:view`.
        href: canonicalDestination(`${ROUTES.guarantors}/new`),
        label: 'Register a Guarantor',
        permission: 'guarantors:view',
        requires: ['guarantors:create'],
        phase: 3,
      },
      {
        // Where the directory may hold two records of one guarantor. Behind
        // `guarantors:merge` rather than `guarantors:view`: a counter role
        // that registered the second record can see both, and deciding they
        // are one person — and which record every loan names afterwards — is
        // the Owner's or the Manager's.
        href: canonicalDestination(ROUTES.guarantorDuplicates),
        label: 'Possible Duplicates',
        permission: 'guarantors:merge',
        phase: 3,
      },
      {
        href: canonicalDestination(`${ROUTES.reports}/guarantors`),
        label: 'Guarantor Exposure',
        permission: 'reports:view_operational',
        requires: ['reports:view_financial', 'guarantors:view'],
        phase: 16,
        prefetch: false,
      },
      {
        // "Arrears Report", not "Arrears": Loan Management already carries
        // the arrears *stage* of the register, and two rows called the same
        // thing is a screen reader reading one name twice.
        href: canonicalDestination(`${ROUTES.reports}/arrears`),
        label: 'Arrears Report',
        permission: 'reports:view_operational',
        requires: ['delinquency:view'],
        phase: 8,
        prefetch: false,
      },
      {
        href: canonicalDestination(`${ROUTES.reports}/penalties`),
        label: 'Penalties',
        permission: 'reports:view_operational',
        requires: ['reports:view_financial', 'penalties:view'],
        phase: 8,
        prefetch: false,
      },
      {
        // The recovery file: every call, visit, message, notice and promise
        // recorded against a loan, in the order it happened.
        href: canonicalDestination(`${ROUTES.reports}/recovery`),
        label: 'Recovery Notes',
        permission: 'reports:view_operational',
        requires: ['recovery:view'],
        phase: 16,
        prefetch: false,
      },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    icon: Landmark,
    items: [
      {
        href: canonicalDestination(ROUTES.finance),
        label: 'Cash Position',
        permission: 'ledger:view',
        phase: 11,
      },
      {
        href: canonicalDestination(ROUTES.transfers),
        label: 'Transfers',
        permission: 'transfers:view',
        phase: 11,
      },
      {
        href: canonicalDestination(ROUTES.expenses),
        label: 'Expenses',
        permission: 'expenses:view',
        phase: 11,
      },
      {
        href: canonicalDestination(ROUTES.otherIncome),
        label: 'Other Income',
        permission: 'income:view',
        phase: 11,
      },
      {
        // Decision A. What has come in and has not been counted yet. Placed
        // before Reconciliation because confirming a receipt is a daily act
        // and counting a drawer is a periodic one.
        href: canonicalDestination(ROUTES.receipts),
        label: 'Cash Received',
        permission: 'receipts:view',
        phase: 11,
      },
      {
        href: canonicalDestination(ROUTES.deposits),
        label: 'Bank Deposits',
        permission: 'deposits:view',
        phase: 11,
      },
      {
        href: canonicalDestination(ROUTES.reconciliation),
        label: 'Reconciliation',
        permission: 'reconciliation:view',
        phase: 11,
      },
      {
        // Operational task 3. The money the business was started and funded
        // with. Beside the ledger rather than in settings, because it is
        // accounting: an equity contribution and a bank loan each post a
        // journal entry, and the register is read beside the trial balance
        // it explains.
        href: canonicalDestination(ROUTES.capital),
        label: 'Capital',
        permission: 'capital:view',
        phase: 11,
      },
      {
        href: canonicalDestination(ROUTES.ledger),
        label: 'General Ledger',
        permission: 'ledger:view',
        phase: 11,
      },
      {
        // Phase 18. The statement over the ledger, read from
        // `public.trial_balance`.
        //
        // `Account Activity` and `Liquidity Position` are deliberately not
        // rows of their own: account activity *is* the general ledger
        // narrowed by `?account=`, reached from the account chips on that
        // page, and the liquidity position is the total on the cash position
        // cards. A third and fourth row pointing at those two screens would
        // be the same figures under two more names.
        href: canonicalDestination(ROUTES.trialBalance),
        label: 'Trial Balance',
        permission: 'ledger:view',
        phase: 18,
      },
    ],
  },
  {
    /*
      AGENCY — exactly two modules, because the client's §6.1 names two.

      What this replaces, and why. The rail carried three top-level groups:
      Agent Banking with twelve direct entries and a nested branch of four,
      Mobile Money with two, and "Consolidated Agency Reports" with nine. The
      client's §6.1 asks for this instead, and for nothing else:

          Agency
          ├── Agent Banking
          │   ├── Record Transaction
          │   ├── Register Bank
          │   └── Reports
          └── Mobile Money
              ├── Record Transaction
              ├── Register Line
              └── Reports

      Three things were wrong beyond the shape. Mobile Money had no Record
      Transaction and no Register Line although both screens existed and were
      reachable by typing the URL (F12). "Register an agent account" pointed
      at a screen that rendered no form (F14). And seven of the nine
      consolidated entries were `?section=` views of one screen, which is a
      branch of a rail standing in for a tab strip.

      Nothing is deleted to get here — §6.1 forbids that in terms: "Float,
      commission, settlement and reconciliation screens must be **preserved as
      tabs or sections, not deleted**." All twenty-seven destinations survive.
      The six entries below are the rail; the other twenty-one are offered by
      `AgencyModuleNav` on every screen inside the module that owns them.

      Both the entries and the sections come from `lib/agency/modules.ts`, so
      the rail and the screens cannot disagree about what the module offers.
      That is how F12 and F14 happened: two lists of the same thing, edited
      separately.

      The per-bank, per-provider and per-line branches that used to hang off
      these groups are gone from the rail and have not been lost. Which banks
      are configured and which lines are registered is business data and still
      is: it is read by the register, the roster, the provider selectors and
      the reports' own provider filter, which is where a reader acts on it.
      Putting it in the rail cost a database read on every authenticated page
      in the application and produced a tree §6.1 does not describe. Nothing
      in this file names STANBIC, MTN or Airtel, and nothing in it ever did.
    */
    id: 'agency',
    label: 'Agency',
    icon: Network,
    // No direct entries: every Agency destination belongs to one of the two
    // modules, and a loose row above them would belong to neither.
    items: [],
    groups: [
      {
        id: 'agency-banking',
        label: AGENCY_MODULE_META.banking.label,
        icon: Landmark,
        items: agencyModuleSections('banking').map(moduleNavItem),
        emptyLabel: 'No bank is configured yet',
      },
      {
        id: 'agency-money',
        label: AGENCY_MODULE_META.mobile_money.label,
        icon: Smartphone,
        items: agencyModuleSections('mobile_money').map(moduleNavItem),
        emptyLabel: 'No Mobile Money provider is configured yet',
      },
    ],
  },
  {
    // Phase 16 declared every report once, in `lib/reports/registry.ts`, and
    // grouped them four ways. Those groups are this module's entries: the
    // Centre stays the place a report is chosen, filtered and exported from,
    // and ten report definitions in a rail would be the contents of a module
    // inside its own menu.
    id: 'reports',
    label: 'Reports',
    icon: ChartColumn,
    items: [
      {
        href: canonicalDestination(ROUTES.reports),
        label: 'Reports Centre',
        permission: 'reports:view_operational',
        phase: 8,
      },
      {
        href: canonicalDestination(`${ROUTES.reports}?group=money-in`),
        label: 'Collections Reports',
        permission: 'reports:view_operational',
        requires: ['payments:view'],
        phase: 16,
      },
      {
        href: canonicalDestination(`${ROUTES.reports}?group=behind`),
        label: 'Arrears & Risk Reports',
        permission: 'reports:view_operational',
        requires: ['delinquency:view'],
        phase: 16,
      },
      {
        href: canonicalDestination(`${ROUTES.reports}?group=book`),
        label: 'Loan & Client Reports',
        permission: 'reports:view_operational',
        requires: ['clients:view'],
        phase: 16,
      },
      {
        href: canonicalDestination(`${ROUTES.reports}?group=security`),
        label: 'Security & Guarantee Reports',
        permission: 'reports:view_operational',
        requires: ['reports:view_financial', 'guarantors:view'],
        phase: 16,
      },
    ],
  },
  {
    // A cross-cutting module, and openly so. Phase 9 has no standalone
    // branch screen: a branch is a dimension of the cash position, of the
    // collection summary, of the aging report and of the portfolio at risk,
    // and it is configured on the settings page. So this module is four deep
    // links into the places a branch question is actually answered, rather
    // than four new screens that would each re-derive somebody else's
    // figures.
    id: 'branches',
    label: 'Branch Network',
    icon: Network,
    items: [
      {
        href: canonicalDestination(
          `${ROUTES.settings}?section=branches#branches-heading`,
        ),
        label: 'Branches',
        permission: 'settings:view',
        phase: 12,
      },
      {
        href: canonicalDestination(
          `${ROUTES.finance}?section=cash#cash-position-heading`,
        ),
        label: 'Branch Cash Position',
        permission: 'ledger:view',
        phase: 11,
      },
      {
        href: canonicalDestination(
          `${ROUTES.collectionSummary}?section=branch#by-branch`,
        ),
        label: 'Branch Performance',
        permission: 'payments:view',
        phase: 13,
      },
      {
        // The aging report carries a branch column and a branch filter, and
        // is the per-branch view of the live book.
        href: canonicalDestination(`${ROUTES.reports}/aging`),
        label: 'Branch Portfolio',
        permission: 'reports:view_operational',
        requires: ['reports:view_financial', 'delinquency:view'],
        phase: 16,
        prefetch: false,
      },
    ],
  },
  {
    id: 'administration',
    label: 'Administration',
    icon: Settings,
    items: [
      {
        href: canonicalDestination(ROUTES.users),
        label: 'Users',
        permission: 'users:view',
        phase: 2,
      },
      {
        // Beside Settings rather than inside it: a Secretary/Treasurer holds
        // `products:view` and no `settings:view` at all.
        href: canonicalDestination(ROUTES.loanProducts),
        label: 'Loan Products',
        permission: 'products:view',
        phase: 12,
      },
      // The settings subjects are sections of one page. Each entry carries
      // the section twice: as `?section=`, which is what the rail highlights
      // on and what opens the page's chip row at the right section, and as a
      // fragment, which moves the browser with no JavaScript at all.
      // "Branches" is in Branch Network, where a reader looks for it.
      {
        href: canonicalDestination(ROUTES.settings),
        label: 'Company Settings',
        permission: 'settings:view',
        phase: 3,
      },
      {
        href: canonicalDestination(`${ROUTES.settings}?section=lending#rules-heading`),
        label: 'Lending Rules',
        permission: 'settings:view',
        phase: 3,
      },
      {
        href: canonicalDestination(
          `${ROUTES.settings}?section=guarantors#guarantors-heading`,
        ),
        label: 'Guarantor Rules',
        permission: 'settings:view',
        phase: 3,
      },
      {
        href: canonicalDestination(`${ROUTES.settings}?section=finance#finance-heading`),
        label: 'Finance Settings',
        permission: 'settings:view',
        phase: 3,
      },
      {
        href: canonicalDestination(
          `${ROUTES.settings}?section=references#references-heading`,
        ),
        label: 'Reference Numbers',
        permission: 'settings:view',
        phase: 3,
      },
      {
        // Phase 7, F17. Its own destination rather than a section of the
        // settings page, for the reason Loan Products has one: a list, three
        // forms and an audit trail is not a section. And guarded on
        // `finance:settings` rather than `settings:view`, because that is
        // what the seven database functions behind it require — a reader who
        // could open it on `settings:view` alone would meet a refusal on
        // every form.
        href: canonicalDestination(ROUTES.paymentRegistries),
        label: 'Payment Methods',
        permission: 'finance:settings',
        phase: 7,
      },
      {
        href: canonicalDestination(ROUTES.audit),
        label: 'Audit Trail',
        permission: 'audit:view',
        phase: 2,
      },
      {
        href: canonicalDestination(ROUTES.account),
        label: 'My Account',
        permission: 'account:view',
        phase: 2,
      },
    ],
  },
];

// ---------------------------------------------------------------------------
// Walking the tree
// ---------------------------------------------------------------------------

/**
 * Every destination inside a group, including its nested groups'.
 *
 * Depth-first and order-preserving, so "the entries of this branch" reads the
 * same way the rail renders it.
 */
export function groupItems(group: NavGroup): readonly NavItem[] {
  return [...group.items, ...(group.groups ?? []).flatMap((child) => groupItems(child))];
}

/** Every destination in a module: its own entries, then its branches'. */
export function moduleItems(module: NavModule): readonly NavItem[] {
  return [
    ...module.items,
    ...(module.groups ?? []).flatMap((group) => groupItems(group)),
  ];
}

/**
 * Every staff destination, flat: the two pinned rows plus every module.
 *
 * Reads through the groups as well as the items, which is the whole reason
 * `moduleItems` exists. Before the rail grew a third level this was
 * `module.items` alone; leaving it that way would have dropped every Agency
 * destination out of the navigation parity test — the test that asserts a
 * visible link and a guarded route cannot disagree — and it would have done
 * so silently, by passing.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  DASHBOARD_ITEM,
  ...NAV_MODULES.flatMap((module) => moduleItems(module)),
  NOTIFICATIONS_ITEM,
];

/** Borrower navigation. Deliberately tiny, and structurally separate. */
/**
 * The customer portal's menu — Polytos Phase 3, §9.
 *
 * Nine entries, in the order the authorization lists them. Every one is a
 * real destination: a customer can be sent to it, bookmark it and come back
 * to it, which a tab on one long page is not.
 *
 * ## Why the order is this order
 *
 * It follows what a customer came to find out, not the shape of the schema.
 * Dashboard answers "what do I owe and when"; My Loans answers "on what
 * terms"; Repayments answers "what is the plan and what have I paid";
 * Statements answers "give me the paper". Savings, Membership and Benefits
 * then follow for the customers they belong to, because a member's savings
 * are *theirs* while a loan is a debt, and Notifications and My Profile sit
 * last as the two sections nobody opens first.
 *
 * ## The three membership entries and `portalFeature`
 *
 * Savings, Membership and Benefits appear only for a customer whose own
 * records say they apply — see `PortalFeatureKey` above and
 * `getPortalFeatures()` in `lib/data/portal.ts`. A capability could not
 * decide it: membership is data, not a role, and that is deliberate, because
 * a client who becomes a member must keep the one authentication identity
 * they already had.
 *
 * ## The bottom bar carries four of the nine
 *
 * `bottomBarRank` is set on the four a customer opens most, and
 * `splitForBottomBar` puts the rest behind *More* — so the phone layout needs
 * no new mechanics for nine entries. My Profile deliberately holds rank 4
 * rather than a membership entry: the bar must contain the same four
 * destinations for a member and a non-member, or the control a customer
 * reaches for moves under their thumb when staff enrol them.
 */
export const PORTAL_NAV_ITEMS: readonly NavItem[] = [
  {
    href: canonicalDestination(ROUTES.portal),
    label: 'Dashboard',
    shortLabel: 'Home',
    icon: LayoutDashboard,
    permission: 'portal:view',
    phase: 3,
    bottomBarRank: 1,
  },
  {
    href: canonicalDestination(ROUTES.portalLoans),
    label: 'My Loans',
    shortLabel: 'Loans',
    icon: Banknote,
    permission: 'portal:view',
    phase: 3,
    bottomBarRank: 2,
  },
  {
    href: canonicalDestination(ROUTES.portalRepayments),
    label: 'Repayments',
    // Polytos. "Repay" read as an instruction to pay, on a portal that is
    // financially read-only and has no way to take a payment — so the one
    // control a borrower most needed (their schedule) looked like the one
    // thing the portal cannot do. The destination is a schedule and a
    // history; the label now says so.
    shortLabel: 'Schedule',
    icon: CalendarDays,
    permission: 'portal:view',
    phase: 3,
    bottomBarRank: 3,
  },
  {
    href: canonicalDestination(ROUTES.portalStatements),
    label: 'Statements and Receipts',
    shortLabel: 'Receipts',
    icon: Receipt,
    permission: 'portal:view',
    phase: 3,
  },
  {
    href: canonicalDestination(ROUTES.portalSavings),
    label: 'My Savings',
    shortLabel: 'Savings',
    icon: PiggyBank,
    permission: 'portal:view',
    phase: 3,
    portalFeature: 'savings',
  },
  {
    href: canonicalDestination(ROUTES.portalMembership),
    label: 'Membership',
    shortLabel: 'Member',
    icon: BadgeCheck,
    permission: 'portal:view',
    phase: 3,
    portalFeature: 'membership',
  },
  {
    href: canonicalDestination(ROUTES.portalBenefits),
    label: 'Benefits',
    shortLabel: 'Benefits',
    icon: HeartHandshake,
    permission: 'portal:view',
    phase: 3,
    portalFeature: 'benefits',
  },
  {
    href: canonicalDestination(ROUTES.portalNotifications),
    label: 'Notifications',
    shortLabel: 'Alerts',
    icon: Bell,
    permission: 'portal:view',
    phase: 3,
  },
  {
    // `portalProfile`, not `account`. `/account` renders in the staff frame,
    // so a customer who opened it from here lost the portal menu and had only
    // the browser's back button to return with.
    href: canonicalDestination(ROUTES.portalProfile),
    label: 'My Profile',
    shortLabel: 'Me',
    icon: UserCircle,
    permission: 'portal:view',
    phase: 3,
    bottomBarRank: 4,
  },
];

// ---------------------------------------------------------------------------
// Splitting an href
// ---------------------------------------------------------------------------

/** The path part of a nav href, without its query string or fragment. */
export function navPath(href: string): string {
  const cut = href.search(/[?#]/);
  return cut === -1 ? href : href.slice(0, cut);
}

/**
 * The query parameters a nav href pins, as pairs.
 *
 * Pairs rather than a `URLSearchParams`, because what every caller wants is
 * "how many does it pin" and "do they all match", and both are one line over
 * an array.
 */
export function navQuery(href: string): readonly (readonly [string, string])[] {
  const start = href.indexOf('?');
  if (start === -1) return [];
  const end = href.indexOf('#', start);
  const query = href.slice(start + 1, end === -1 ? undefined : end);
  return [...new URLSearchParams(query).entries()];
}

// ---------------------------------------------------------------------------
// Capability filtering
// ---------------------------------------------------------------------------

/**
 * May this set of capabilities reach this destination?
 *
 * The route's own capability *and* anything the page guards on top of it. A
 * Secretary/Treasurer holds `reports:view_operational`, so the reporting
 * prefix is open to them, but the late-payment charges report guards
 * `reports:view_financial` — an entry for it would be an entry that refuses
 * them.
 */
export function canReachNavItem(
  item: NavItem,
  permissions: readonly Permission[],
): boolean {
  if (!permissions.includes(item.permission)) return false;
  return (item.requires ?? []).every((permission) => permissions.includes(permission));
}

/**
 * The entries a given set of capabilities may see.
 *
 * Exported for direct testing: the filtering rule is a visible part of the
 * authorization model and is asserted independently of any component.
 */
export function visibleNavItems(
  items: readonly NavItem[],
  permissions: readonly Permission[],
): readonly NavItem[] {
  return items.filter((item) => canReachNavItem(item, permissions));
}

// ---------------------------------------------------------------------------
// The portal's second filter — Polytos Phase 3
// ---------------------------------------------------------------------------

/**
 * What the signed-in customer's own records say applies to them.
 *
 * Structurally identical to `lib/data/portal.ts`'s `PortalFeatures` and
 * deliberately declared separately: this module is imported by client
 * components, and `lib/data/portal.ts` is `server-only`. Re-exporting the
 * type from there would pull a server module into the browser bundle.
 */
export type PortalFeatureFlags = Readonly<Record<PortalFeatureKey, boolean>>;

/**
 * Every feature off — a customer with no membership, which is most of them.
 *
 * Also the right default for any caller that does not resolve features: an
 * entry it cannot evaluate is omitted rather than offered. Omitting a section
 * a member holds is a navigation defect they can report; offering one to a
 * borrower who has no savings account sends them to an empty page and makes
 * them wonder where their money went.
 */
export const NO_PORTAL_FEATURE_FLAGS: PortalFeatureFlags = {
  membership: false,
  savings: false,
  benefits: false,
};

/** Every feature on. For tests and for a fully enrolled member. */
export const ALL_PORTAL_FEATURE_FLAGS: PortalFeatureFlags = {
  membership: true,
  savings: true,
  benefits: true,
};

/**
 * Whether a portal entry is offered: the capability **and** the data.
 *
 * Both halves, in that order. The capability check is the same one every
 * other menu uses, so a reader who is not a customer is refused the portal
 * menu entirely rather than being filtered down to its non-membership
 * entries.
 */
export function canSeePortalNavItem(
  item: NavItem,
  permissions: readonly Permission[],
  features: PortalFeatureFlags,
): boolean {
  if (!canReachNavItem(item, permissions)) return false;
  if (item.portalFeature === undefined) return true;
  return features[item.portalFeature];
}

/**
 * The portal entries this customer is offered.
 *
 * Exported for direct testing for the same reason `visibleNavItems` is: which
 * sections a member sees and a non-member does not is a claim worth asserting
 * against the rule itself, not only through a rendered component.
 */
export function visiblePortalNavItems(
  items: readonly NavItem[],
  permissions: readonly Permission[],
  features: PortalFeatureFlags,
): readonly NavItem[] {
  return items.filter((item) => canSeePortalNavItem(item, permissions, features));
}

/**
 * One group, with only the entries and branches this person may reach.
 *
 * `null` for a group a reader should not meet, because a header that opens
 * onto nothing is worse than no header.
 *
 * ## Why "empty" is two different things
 *
 * A branch can end up with nothing in it for two unrelated reasons, and they
 * call for opposite answers:
 *
 *   * **no data yet** — a configured bank with no agent account registered
 *     against it, a Mobile Money network with no line. The reader may see the
 *     branch; there is simply nothing in it. That is worth saying, which is
 *     what `emptyLabel` is for, and omitting the branch would make a bank the
 *     Owner has configured look identical to one nobody set up.
 *
 *   * **not yours** — every entry the branch declared was filtered out by the
 *     capability check. Showing an empty state here would tell a borrower
 *     that Mobile Money exists and is empty, which is both untrue and none of
 *     their business.
 *
 * The two are told apart by what the group *declared*: a group that declared
 * nothing of its own had nothing to filter, so an empty result means no data.
 * A group whose declared entries are all gone was filtered, so it is dropped
 * whatever `emptyLabel` says.
 *
 * Getting this wrong is not theoretical — the first version kept any group
 * carrying an `emptyLabel`, and the navigation test caught the Agency module
 * surviving for a borrower who holds no agency capability at all.
 */
export function visibleNavGroup(
  group: NavGroup,
  permissions: readonly Permission[],
): NavGroup | null {
  const items = visibleNavItems(group.items, permissions);
  const groups = (group.groups ?? [])
    .map((child) => visibleNavGroup(child, permissions))
    .filter((child): child is NavGroup => child !== null);

  if (items.length > 0 || groups.length > 0) return { ...group, items, groups };

  const declaredNothing = group.items.length === 0 && (group.groups?.length ?? 0) === 0;
  if (declaredNothing && group.emptyLabel !== undefined) {
    return { ...group, items, groups };
  }

  return null;
}

/**
 * The modules this person may see, each with the entries and branches they
 * may reach.
 *
 * A module that filtered down to nothing is dropped, so a Secretary never
 * meets an "Administration" header that opens onto an empty list. A module
 * whose own `items` are empty but which still has a branch survives — the
 * Agency module is exactly that, and dropping it would hide the whole module
 * from everybody.
 */
export function visibleNavModules(
  permissions: readonly Permission[],
): readonly NavModule[] {
  return NAV_MODULES.map((module) => ({
    ...module,
    items: visibleNavItems(module.items, permissions),
    groups: (module.groups ?? [])
      .map((group) => visibleNavGroup(group, permissions))
      .filter((group): group is NavGroup => group !== null),
  })).filter((module) => module.items.length > 0 || (module.groups?.length ?? 0) > 0);
}

// ---------------------------------------------------------------------------
// Which entry is the page being viewed
// ---------------------------------------------------------------------------

/**
 * Could this entry be the page currently open?
 *
 * Two conditions. The path has to match — exactly, or as the parent of the
 * open subtree, so a loan's detail page keeps the loan register lit. And
 * every parameter the entry pins has to be present and equal in the URL, so
 * `/loans?stage=draft` is not lit by a visit to `/loans`.
 *
 * The dashboard lives at `/`, which prefixes everything, so it matches
 * exactly and nothing else.
 */
export function isNavItemActive(
  href: string,
  pathname: string,
  params?: URLSearchParams | null,
): boolean {
  const path = navPath(href);

  const pathMatches =
    path === ROUTES.dashboard
      ? pathname === ROUTES.dashboard
      : pathname === path || pathname.startsWith(`${path}/`);

  if (!pathMatches) return false;

  return navQuery(href).every(([key, value]) => params?.get(key) === value);
}

/**
 * The one entry that is the page being viewed, or `null`.
 *
 * Several entries can match at once — `/loans`, `/loans?stage=active` and
 * `/loans/{id}` all live under the same prefix — and a rail that lit two of
 * them would be telling the reader they are in two places. The most specific
 * match wins: the longest path first, then the most pinned parameters.
 */
export function currentNavItem(
  items: readonly NavItem[],
  pathname: string,
  params?: URLSearchParams | null,
): NavItem | null {
  const matches = items.filter((item) => isNavItemActive(item.href, pathname, params));
  if (matches.length === 0) return null;

  return matches.reduce((best, item) => {
    const bestPath = navPath(best.href).length;
    const itemPath = navPath(item.href).length;
    if (itemPath !== bestPath) return itemPath > bestPath ? item : best;
    return navQuery(item.href).length > navQuery(best.href).length ? item : best;
  });
}

/**
 * The module holding the page being viewed, or `null` for the two pinned
 * rows.
 *
 * What the rail auto-expands on arrival: navigating to Expenses opens
 * Finance, and opening a promise register opens Debt & Security, without the
 * reader hunting for where they are.
 */
export function currentNavModuleId(
  modules: readonly NavModule[],
  pathname: string,
  params?: URLSearchParams | null,
): NavModuleId | null {
  const current = currentNavItem(
    modules.flatMap((module) => moduleItems(module)),
    pathname,
    params,
  );
  if (current === null) return moduleForArea(modules, pathname);

  return (
    modules.find((module) =>
      moduleItems(module).some((item) => item.href === current.href),
    )?.id ?? null
  );
}

/**
 * The module an unlisted page belongs to, by the area of the application it
 * is in.
 *
 * Every rail entry has its own address now, and the Agency entries all live
 * under `/agency/workspaces/...`. A provider's detail page at
 * `/agency/money/MTN` is therefore no entry's prefix, and the rail would show
 * no module open on a page that plainly belongs to one. The first path
 * segment settles it: the module holding the most entries in that area.
 *
 * Only reached when no entry matched, so it cannot override a real match.
 */
function moduleForArea(
  modules: readonly NavModule[],
  pathname: string,
): NavModuleId | null {
  const area = pathname.split('/').find(Boolean);
  if (area === undefined) return null;

  let best: { id: NavModuleId; count: number } | null = null;

  for (const candidate of modules) {
    const count = moduleItems(candidate).filter(
      (item) => navPath(item.href).split('/').find(Boolean) === area,
    ).length;
    if (count > 0 && (best === null || count > best.count))
      best = { id: candidate.id, count };
  }

  return best?.id ?? null;
}

// ---------------------------------------------------------------------------
// The borrower portal's bottom bar
// ---------------------------------------------------------------------------

/**
 * The entries a bottom bar shows, and the ones behind "More".
 *
 * The bar takes the four highest-ranked destinations this person can reach,
 * in rank order; everything else they can reach goes to the overflow. Both
 * lists come from the same capability filter, so a destination cannot appear
 * in one and be missing from the other.
 *
 * When the overflow would be empty — the borrower portal, which has two
 * entries — the bar takes everything and no "More" button is rendered. A
 * button that opens a list of nothing is worse than no button.
 */
export function splitForBottomBar(
  items: readonly NavItem[],
  permissions: readonly Permission[],
  /**
   * Polytos Phase 3. The customer's own records, for the portal's three
   * membership entries. Defaults to none, so a caller that does not resolve
   * them offers no section that may not apply — see
   * `NO_PORTAL_FEATURE_FLAGS`. The staff bar carries one entry and no
   * `portalFeature`, so the default changes nothing for it.
   */
  features: PortalFeatureFlags = NO_PORTAL_FEATURE_FLAGS,
): { readonly bar: readonly NavItem[]; readonly overflow: readonly NavItem[] } {
  const visible = visiblePortalNavItems(items, permissions, features);

  const ranked = visible
    .filter((item) => item.bottomBarRank !== undefined)
    .toSorted((a, b) => (a.bottomBarRank ?? 0) - (b.bottomBarRank ?? 0));

  const rest = visible.filter((item) => !ranked.includes(item));

  if (visible.length <= BOTTOM_BAR_SLOTS + 1) {
    return { bar: visible, overflow: [] };
  }

  const bar = ranked.slice(0, BOTTOM_BAR_SLOTS);
  const overflow = [...ranked.slice(BOTTOM_BAR_SLOTS), ...rest];

  return { bar, overflow };
}

// ---------------------------------------------------------------------------
// Which branches are open
// ---------------------------------------------------------------------------

/**
 * The ids of every group on the path from a module down to the entry being
 * viewed.
 *
 * What the rail opens by itself on arrival. Opening a line's page should
 * reveal the line under its provider under Mobile Money — three headers — and
 * a reader who had to open three branches to find where they already are is
 * being asked to navigate to their own location.
 *
 * Returns the ancestors rather than just the innermost group, because a
 * branch whose parent is closed is not visible however open it claims to be.
 */
export function activeNavGroupIds(
  module: NavModule,
  current: NavItem | null,
): readonly string[] {
  if (current === null) return [];

  const walk = (groups: readonly NavGroup[]): readonly string[] => {
    for (const group of groups) {
      if (group.items.some((item) => item.href === current.href)) return [group.id];
      const deeper = walk(group.groups ?? []);
      if (deeper.length > 0) return [group.id, ...deeper];
    }
    return [];
  };

  return walk(module.groups ?? []);
}
