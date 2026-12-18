import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

/**
 * What ends up in the browser.
 *
 * ## Why this is asserted and not just measured
 *
 * The people using this system are on phones, on mobile data, in Uganda. Every
 * kilobyte is somebody's airtime, and a bundle only ever grows by accident —
 * one import of a date library, one chart package, one `export *` from a
 * server module. A number in a report is forgotten by the next phase; a test
 * fails.
 *
 * It needs `.next/static` to exist, so it skips when there is no build rather
 * than failing: `npm run verify` builds before this runs, and a developer
 * running the suite alone should not be told their tests are broken.
 *
 * ## The budget
 *
 * Measured gzipped, because that is what crosses the network. The figures
 * recorded when this was written: the four largest chunks were 88, 71, 38 and
 * 35 KB gzipped, 410 KB for all forty, and 155-165 KB of JavaScript on a
 * measured page load. The ceilings below leave room to work and not room to
 * drift.
 */

const CHUNKS = join(process.cwd(), '.next/static/chunks');
const describeBundle = existsSync(CHUNKS) ? describe : describe.skip;

function gzippedSize(path: string): number {
  // `gzipSync` rather than shelling out, so this measures the same thing on
  // every machine.
  return gzipSync(readFileSync(path), { level: 9 }).length;
}

const chunks = existsSync(CHUNKS)
  ? globSync('**/*.js', { cwd: CHUNKS }).map((name) => join(CHUNKS, name))
  : [];

describeBundle('the browser bundle', () => {
  it('ships no Supabase client runtime at all', () => {
    // Not a size claim — an architectural one, and the strongest single fact
    // about this bundle.
    //
    // Every read and write in this application is a Server Component or a
    // Server Action, so nothing in the browser needs a Supabase client. The
    // unused `lib/supabase/client.ts` was removed in Phase 9 to make the
    // session cookie `HttpOnly`, and removing it also dropped GoTrue,
    // PostgREST's query builder and the Realtime client out of the bundle
    // entirely. If any of them reappears, something in a Client Component has
    // started talking to the database directly — which would also break
    // authentication, because it cannot read the session.
    for (const marker of [
      'GoTrueClient',
      'PostgrestQueryBuilder',
      'RealtimeChannel',
      'SupabaseAuthClient',
      'createBrowserClient',
    ]) {
      const guilty = chunks.filter((path) => readFileSync(path, 'utf8').includes(marker));
      expect(
        guilty.map((p) => p.split('/').pop()),
        marker,
      ).toEqual([]);
    }
  });

  it('carries no chart, date or utility library it does not need', () => {
    // §94. A bar is a div with a width; a date is a string in the business
    // timezone. Each of these would be a large dependency for a small need.
    const manifest = JSON.parse(
      readFileSync(join(process.cwd(), 'package.json'), 'utf8'),
    ) as { dependencies?: Record<string, string> };

    const dependencies = Object.keys(manifest.dependencies ?? {});

    for (const library of [
      'recharts',
      'chart.js',
      'd3',
      'victory',
      'echarts',
      'moment',
      'dayjs',
      'date-fns',
      'luxon',
      'lodash',
      'axios',
    ]) {
      expect(dependencies, library).not.toContain(library);
    }
  });

  it('keeps the largest single chunk under 120 KB gzipped', () => {
    const largest = chunks
      .map((path) => ({ path, size: gzippedSize(path) }))
      .sort((a, b) => b.size - a.size)[0];

    expect(largest).toBeDefined();
    expect(
      Math.round((largest?.size ?? 0) / 1024),
      `largest chunk is ${largest?.path.split('/').pop() ?? '?'}`,
    ).toBeLessThanOrEqual(120);
  });

  it('keeps every chunk the application has under 925 KB gzipped in total', () => {
    // The sum of every chunk, which is the ceiling on what the application
    // could *ever* ask a phone to download across a whole session. It was
    // 410 KB over forty chunks when this was written, and 506 KB over
    // fifty-seven after Phase 14 added four routes and ten components for
    // Debt & Security.
    //
    // Raised from 480 to 520 with that phase, deliberately and not far: the
    // growth was spread across small per-route chunks with no new dependency
    // behind it — the largest chunk is unchanged and its own assertion still
    // holds — and a whole module's screens genuinely add to this total. The
    // headroom is for one more phase, not for four, so the next phase to
    // cross it has to make its own case.
    //
    // ## 520 → 545, for the table design system
    //
    // That phase is this one, and the case is the same shape, which is why
    // the rise is 25 KB and not 80:
    //
    //   - **No new dependency.** Nothing was added to `package.json`. The
    //     four largest chunks are byte-identical to the previous build at
    //     90, 72, 39 and 35 KB, and the 120 KB largest-chunk assertion above
    //     — the one that actually catches a library creeping in — is
    //     untouched.
    //   - **It is re-splitting, not weight.** The refactor replaced fourteen
    //     hand-written tables with two shared components and moved the
    //     registers' filter, count and pagination into one shared client
    //     module. Code that was duplicated inline in each route is now a
    //     module several routes share, so Turbopack re-cuts the graph: 62
    //     chunks became 70, and the growth is spread across them at 1–9 KB
    //     each. The source is some 1,500 lines shorter than it was.
    //   - **What a page costs did not move.** That is the figure that is
    //     somebody's airtime, and it is asserted in a real browser by
    //     `tests/e2e/specs/performance.spec.ts`, which still passes on every
    //     route this work touched — `/clients`, `/loans`, `/payments`,
    //     `/overdue`, `/recovery` — in both the desktop and the mobile
    //     profile, against unchanged ceilings.
    //
    // 545 leaves about the same headroom over the measured 542 as 520 left
    // over 517. The next phase to cross it still has to make its own case.
    //
    // ## 545 → 550, for Polytos Phase 3 member lending
    //
    // That phase is this one, and the case is the smallest of the three:
    //
    //   - **No new dependency.** Nothing was added to `package.json`, and the
    //     120 KB largest-chunk assertion above — the one that actually catches
    //     a library creeping in — is untouched. The largest chunk in fact
    //     *fell*, from 90 KB to 72 KB, because the re-split below moved weight
    //     out of it.
    //   - **Five kilobytes, spread over twelve chunks.** 70 chunks became 82
    //     and the measured total went 542 → 547, so the growth is well under
    //     half a kilobyte per chunk. Three new client components arrived — the
    //     eligibility register, the member loan register and the application
    //     form — and each is built from the shared `DataTable`, `Money` and
    //     `Register*` primitives rather than from markup of its own, which is
    //     why a whole module's screens cost this little.
    //   - **What a page costs did not move.** That is the figure that is
    //     somebody's airtime, and it is asserted in a real browser by
    //     `tests/e2e/specs/performance.spec.ts` against unchanged ceilings.
    //
    // 550 leaves about the same headroom over the measured 547 as 545 left
    // over 542. The next phase to cross it still has to make its own case.
    //
    // ## 550 → 635, for Polytos Phase 4 benefits and meetings
    //
    // This is a far bigger jump than the three above — 84 KB against five —
    // so it needs a better case than they did, and the honest one starts by
    // saying what the previous raises could not: **this phase is thirteen
    // screens, not three.**
    //
    //   - **No new dependency.** `package.json` is untouched, and the
    //     assertions that actually catch a library creeping in — the chart,
    //     date and utility list above, and the 120 KB largest-chunk ceiling —
    //     both pass unchanged. The largest chunk did not move: 72 KB before
    //     this phase, 72 KB after.
    //   - **Fifteen chunks for fifteen interactive components.** 82 chunks
    //     became 97. Every one of the new ones is a screen that cannot be a
    //     Server Component: a register whose filters live in the URL, a form
    //     driving a Server Action through `useActionState`, a panel that
    //     reveals a reason field before it submits. The other sixteen Phase 4
    //     components — every badge, every read-only panel, the whole claim
    //     facts page, the eligibility list, the assessment snapshot, both
    //     reports — ship no JavaScript at all.
    //   - **Five and a half kilobytes a chunk, which is what a form costs.**
    //     The claim forms carry a bill parser, a three-reading admission
    //     preview and a half-up rate calculation; the attendance register
    //     carries a per-member correction flow. They are built from the same
    //     `DataTable`, `Money`, `Field` and `Register*` primitives as every
    //     other screen — which is why thirteen screens cost 84 KB and not
    //     three times that.
    //   - **What a page costs did not move, and is now asserted on this
    //     section too.** `/benefits`, `/benefits/claims` and `/meetings`
    //     joined the budgeted pages in
    //     `tests/e2e/specs/performance.spec.ts`, against the same unchanged
    //     ceilings every other page is held to. That is the figure that is
    //     somebody's airtime, and raising a total without adding the new
    //     routes to the per-page budget would have been raising it on trust.
    //
    // 635 leaves about four kilobytes over the measured 631 — tighter
    // headroom than the earlier raises, deliberately, because a phase that
    // adds 84 KB should not also be handed room for the next one.
    //
    // ## 635 → 670, for Polytos Phase 4D agency banking
    //
    // Fourteen screens for 34 KB, which is the smallest per-screen cost of
    // any phase that has raised this ceiling - and the reason is worth
    // stating, because it is the thing to hold on to rather than the number.
    //
    //   - **No new dependency.** `package.json` is untouched, and the two
    //     assertions that actually catch a library creeping in both pass
    //     unchanged: the chart, date and utility list above, and the 120 KB
    //     largest-chunk ceiling. The largest chunk *fell*, 72 KB to 71 KB.
    //   - **Seven chunks for fourteen screens.** 97 chunks became 104,
    //     because seven of the fourteen routes render no client component of
    //     their own: the dashboard, the pending queue, the transaction
    //     history, the float balances, the reports, the exceptions list and
    //     the provider configuration are Server Components that read a view
    //     and render a table. The other seven take input - the recording
    //     form, the lifecycle controls and commission exception on one
    //     transaction, the float top-up, the two settlement screens and the
    //     two reconciliation screens - and only those cross into the
    //     browser.
    //
    //     (An earlier draft of this comment said nine. It was counted from
    //     memory rather than from the import graph, and the import graph
    //     says seven. Every page still carries the shell's own JavaScript,
    //     which is what makes "ships no JavaScript" the wrong phrase for
    //     any of them.)
    //   - **Just under five kilobytes a chunk.** Every one is built from the
    //     same `DataTable`, `Money`, `Field` and `Alert` primitives as the
    //     rest of the application. A register that carries a whole form
    //     inside a table cell costs about what a form costs, because it is
    //     the same form.
    //   - **What a page costs did not move, and is asserted on this section
    //     too.** Measured cold on a 390px phone against this build:
    //     `/agency` 167 KB of JavaScript, `/agency/record` 172 KB,
    //     `/agency/reconciliation/cash` 178 KB - the same band as
    //     `/payments` at 178 KB, which is the screen this application has
    //     always been measured by. `/agency`, `/agency/record`,
    //     `/agency/pending`, `/agency/reconciliation/cash` and
    //     `/agency/reports` joined the budgeted pages in
    //     `tests/e2e/specs/performance.spec.ts`, against the same unchanged
    //     ceilings every other page is held to. Raising a total without
    //     putting the new routes under the per-page budget would be raising
    //     it on trust.
    //
    // 670 leaves five kilobytes over the measured 665 - tighter again than
    // the last raise, deliberately. A phase that needs room should have to
    // make its own case here, as this one did.
    //
    // ## 670 → 676, for Polytos Phase 4E Mobile Money
    //
    // Five screens for 6 KB, measured both ways on the same machine: the
    // build with the five routes removed and nothing else changed is 104
    // chunks and 665 KB, and the build with them is 107 chunks and 671 KB.
    //
    //   - **No new dependency,** again. `package.json` is untouched, and the
    //     largest chunk did not move: 72 KB before and 72 KB after, well
    //     inside the 120 KB ceiling above.
    //   - **Three chunks for five routes.** `/agency/money` renders no
    //     client component of its own — it is a Server Component reading two
    //     views into tables — and the other four share the three new chunks
    //     between them, because the float trade form, the commission forms
    //     and the agent-line forms are built from the same `Field`, `Alert`,
    //     `Card`, `DataTable` and `Money` primitives as the Phase 4D screens
    //     and import nothing else.
    //   - **Two kilobytes a chunk.** Lower than Phase 4D's five, for the
    //     same reason: a register carrying three forms inside a table cell
    //     costs what one form costs, because it is the same form.
    //   - **The new routes are under the per-page budget.**
    //     `/agency/money/DEMO_AIRTEL` and `/agency/lines` joined the
    //     budgeted pages in `tests/e2e/specs/performance.spec.ts`, against
    //     the same unchanged ceilings every other page is held to. Raising a
    //     total without putting the new routes under a per-page budget would
    //     be raising it on trust — the rule the last three raises set, and
    //     the one that makes this number mean anything.
    //
    // 676 leaves five kilobytes over the measured 671, the same headroom the
    // last raise left. A phase that needs room makes its own case here.
    //
    // ## 676 → 687, for the Agency redesign
    //
    // Measured on the same machine: 108 chunks and 682 KB, against the 107
    // and 671 the last raise recorded. Eleven kilobytes and one chunk, for
    // five new routes and the nested navigation.
    //
    //   - **No new dependency.** `package.json` is untouched again, and the
    //     largest chunk did not move at all: 72 KB before and 72 KB after,
    //     well inside the 120 KB ceiling above — which is the assertion that
    //     actually catches a dependency sneaking in.
    //   - **One chunk for five routes, because there is one new client
    //     component.** `components/agency/cash-banking-forms.tsx` is the only
    //     `'use client'` file the redesign adds. The agent-account table, the
    //     report filter bar, the seven report sections and the shared filter
    //     chips are all Server Components, so `/agency/banking`,
    //     `/agency/banking/accounts`, `/agency/accounts/[accountId]`,
    //     `/agency/transfers` and the rebuilt `/agency/reports` ship no
    //     JavaScript of their own at all. `/agency/transfers` reuses the
    //     Phase 4E float trade form, which was already in the bundle.
    //   - **The navigation grew a level and not a chunk.** `NavGroup` and the
    //     recursive `SidebarGroup` renderer are inside `primary-nav.tsx`,
    //     which every page already loads; the data-driven branches arrive as
    //     plain strings on a prop, which is the server/client boundary rule
    //     that `tests/integration/navigation.test.tsx` asserts and also, as
    //     it happens, the cheapest way to do it.
    //   - **Eleven kilobytes for one form.** Higher than Phase 4E's two a
    //     chunk, and the reason is visible in the file: the cash banking form
    //     states the two movements it will make in shillings from what has
    //     been typed, so it carries the consequence panel and the
    //     maker-checker decision controls that the register renders inside a
    //     table cell. The alternative was a form that did not say what it was
    //     about to do, on the one operation in the module people most often
    //     get wrong.
    //   - **The new routes are under the per-page budget.**
    //     `/agency/cash-banking`, `/agency/banking` and `/agency/transfers`
    //     joined the budgeted pages in `tests/e2e/specs/performance.spec.ts`,
    //     against the same unchanged ceilings every other page is held to.
    //     Raising a total without putting the new routes under a per-page
    //     budget would be raising it on trust — the rule the last four raises
    //     set, and the one that makes this number mean anything.
    //
    // 687 leaves five kilobytes over the measured 682, the same headroom
    // every raise before it left.
    //
    // ## 687 → 693, for the Owner's decisions
    //
    // Measured on the same machine: 110 chunks and 688 KB, against the 108
    // and 682 the raise above recorded. Six kilobytes and two chunks, for
    // two new client components.
    //
    //   - **No new dependency.** `package.json`'s only change on this branch
    //     is the `test:db` script gaining four project names. And the largest
    //     chunk did not move again: 72 KB before and 72 KB after, against the
    //     120 KB ceiling above, which is the assertion that actually catches
    //     a dependency sneaking in.
    //   - **Two chunks for two components, and nothing else.**
    //     `components/agency/staffing-forms.tsx` carries the authorise and
    //     withdraw forms for the Rule 6 roster;
    //     `components/agency/float-model-form.tsx` carries the float-model
    //     correction. Both are forms with controlled fields and a
    //     consequence panel, which is the shape the 11 KB raise above was
    //     argued on — these two together cost about half of that one.
    //   - **The daily commission report added none.** It is the largest piece
    //     of work in this round by line count and it ships no JavaScript:
    //     `report-sections.tsx` grew by 249 lines of Server Component, the
    //     new view is read on the server, and the export is a route handler.
    //     Three kilobytes of the six are the two forms' shared field and
    //     select code; the report contributed nothing measurable.
    //   - **Both new client routes are under the per-page budget.**
    //     `/agency/staffing` and `/agency/providers` joined the budgeted
    //     pages in `tests/e2e/specs/performance.spec.ts`, against the same
    //     unchanged ceilings. Raising a total without that would be raising
    //     it on trust — the rule the last five raises set.
    //
    // 693 leaves five kilobytes over the measured 688, the same headroom as
    // every raise before it.
    //
    // ## 693 → 702, for Decision A's two screens
    //
    // Cash Received and Bank Deposits. Measured 697 across 112 chunks, so 702
    // keeps the five kilobytes of headroom every raise before this one left.
    //
    // This raise is the smaller half of what the test found. The first
    // measurement was 828 KB with a single 133 KB chunk — a 135 KB jump, and
    // `/finance/deposits` at 1,009 KB uncompressed first load, 245 KB more
    // than any other route in the application and 450 KB more than its own
    // sibling `/finance/receipts`. The cause was one line:
    // `import { randomUUID } from 'node:crypto'` in a client component, which
    // pulled the Node polyfill into that route. The Web Crypto API has
    // `randomUUID` in every browser the application supports and in the Node
    // that renders it, so the fallback it was written for does not exist.
    // Removing it took the route to 568 KB, in line with its siblings, and
    // the largest-chunk assertion above passes unchanged.
    //
    // What is left — nine kilobytes for two interactive screens — is what
    // they genuinely cost. Both are client components by necessity: the
    // receipt list selects rows to confirm as a batch, and the deposit
    // register carries a verify, investigate or reverse form per row. The
    // registers could not be server-rendered without taking the interaction
    // away from the control they exist to operate.
    //
    // It is not what a page costs. No page loads all of them: a measured
    // page transfers 155-165 KB of JavaScript, and that figure — the one
    // that is actually somebody's airtime — is asserted in a real browser by
    // `tests/e2e/specs/performance.spec.ts`, because only a browser knows
    // which chunks a route pulls.
    //
    // ## 702 → 718, for membership policy management
    //
    // Measured 713 across 115 chunks — three more chunks than the 112 behind
    // 702 — so 718 keeps the five kilobytes of headroom every raise before
    // this one left.
    //
    // What the sixteen kilobytes bought: the screens that let an Owner draft,
    // configure, approve and put a membership policy version in force. Before
    // them a fresh database shipped two unapproved drafts, nothing in the
    // application could approve one, and so `active_membership_policy_id()`
    // was NULL and every enrolment was refused. The business could not start
    // its own membership programme.
    //
    // The arguments the last five raises were held to:
    //
    //   - **No new dependency.** `package.json` is unchanged, and the largest
    //     chunk did not move: 71.4 KB before and after, against the 120 KB
    //     ceiling above — which is the assertion that actually catches a
    //     dependency sneaking in.
    //   - **One client component, not three.** The cost is
    //     `policy-draft-form.tsx`: thirty-odd fields, six selects, and two
    //     that appear when a choice is made. It has to be a client component —
    //     the conditional fields are the thing that keeps the yearly medical
    //     ceiling and the benefit waiting period coherent as they are typed.
    //   - **The review ships no JavaScript.** `policy-review.tsx` renders the
    //     five readiness lines and every "waiting on" reason as a Server
    //     Component, so the activity labels, the decision labels and the
    //     readiness helpers in `lib/domain/membership` stay on the server.
    //     Only the two decision forms are client code, and they take
    //     primitives so that `policy-decision-forms.tsx` imports nothing from
    //     the domain at all.
    //   - **The form's vocabularies are read on the server too.**
    //     `policy-vocabularies.ts` passes the four label maps down as props
    //     rather than letting the form import them. Those two splits together
    //     took the measurement from 717 to 713 and are why this raise is
    //     sixteen kilobytes rather than twenty.
    //   - **The new client route is under the per-page budget.**
    //     `/membership/policies/new` joined the budgeted pages in
    //     `tests/e2e/specs/performance.spec.ts`, against the same unchanged
    //     ceilings. Raising a total without that would be raising it on trust —
    //     the rule the last five raises set.
    //
    // ## 718 → 736, for a customer's own online account
    //
    // Measured 731 across 121 chunks — six more than the 115 behind 718 — so
    // 736 keeps the five kilobytes of headroom every raise before this one
    // left.
    //
    // What the eighteen kilobytes bought: the counter can give a customer an
    // online account. Before Phase 3 nothing in the application could, and
    // the client's own demonstration found it — four independent database
    // layers refused a customer login and no screen reached even the first of
    // them.
    //
    // Held to the same arguments as the last six raises:
    //
    //   - **No new dependency.** `package.json` is unchanged. The largest
    //     chunk is 71.6 KB against the 120 KB ceiling above, where the last
    //     raise recorded 71.4 KB — which is the assertion that actually
    //     catches a dependency sneaking in, and it has not moved.
    //   - **No new client route.** Every screen this phase touched already
    //     existed, so the per-page ceilings in
    //     `tests/e2e/specs/performance.spec.ts` apply unchanged and no page
    //     was added to them.
    //   - **The panel ships no JavaScript.** `online-account-panel.tsx` is a
    //     Server Component: the account's state summary and every explanation
    //     on it — which is the bulk of that section's text, on every client
    //     record — render on the server, and `formatRecordedDate` stays
    //     there. Only the three forms are client code, in
    //     `online-account-forms.tsx`, and they take primitives.
    //   - **The shared primitives moved rather than multiplied.**
    //     `MIN_PASSWORD_LENGTH` and `passwordSchema` were in
    //     `lib/validation/auth.ts`; `lib/validation/client.ts` importing them
    //     put the whole of the staff-administration schemas into the borrower
    //     register's chunk. They now live in `lib/validation/common.ts`, which
    //     those chunks already carried.
    //   - **One block, not two.** The optional "create an online account"
    //     fields at the foot of client registration and of membership
    //     enrolment are one component used twice, not a copy on each screen.
    //
    // Those three splits together took the measurement from 734 to 731. What
    // is left is what three interactive forms and a shared field block
    // genuinely cost: each form carries its own `useActionState` so that a
    // refused password reset does not clear the message from a successful
    // activation, and the temporary-password fields are held in state through
    // a refusal for the reason Phase 2 established.
    //
    // ## 736 → 744, for Membership Settings
    //
    // Measured 739 across 118 chunks — three *fewer* than the 121 behind 736 —
    // so 744 keeps the five kilobytes of headroom every raise before this one
    // left.
    //
    // What the three kilobytes bought: the screen where an Owner configures
    // the membership programme, which is also the screen that let four others
    // be deleted. Phase 8's brief says the client *"does not want complicated
    // membership policy workflows"*, and what it asked to be removed —
    // drafting a version, approving it, publishing it, putting it in force,
    // managing a transition — was five acts across three screens before an
    // enrolment could be taken. It is one Save per section now.
    //
    // Three kilobytes is a small number for that, and it is small for a
    // reason worth recording: the policy draft form went out as the five
    // settings forms came in. One thirty-field client component was replaced
    // by five smaller ones that each submit a section, which is why the
    // chunk count went *down* while the total moved at all.
    //
    // Held to the same arguments as the last seven raises:
    //
    //   - **No new dependency.** `package.json` is unchanged. The largest
    //     chunk is 71.6 KB against the 120 KB ceiling above — exactly what
    //     the last raise recorded, and that assertion is the one that
    //     actually catches a dependency sneaking in.
    //   - **The new client route is budgeted.** `/membership/settings` joined
    //     the budgeted pages in `tests/e2e/specs/performance.spec.ts`, in
    //     place of `/membership/policies/new`, which is now a redirect and so
    //     measured nothing while appearing to measure the biggest form in the
    //     application. Raising a total without that would be raising it on
    //     trust — the rule the last six raises set.
    //   - **The readiness and effects panels ship no JavaScript.**
    //     `readiness-panel.tsx` renders the five activity lines, every
    //     "waiting on" sentence and the whole effects summary as a Server
    //     Component, so the activity labels, the decision labels, the
    //     month-anchor worked examples and the readiness helpers in
    //     `lib/domain/membership` and `lib/domain/membership-settings` stay on
    //     the server. Only the five forms are client code.
    //   - **The settings vocabulary is passed down, not imported.** The forms
    //     read their labels, hints and consequence sentences from
    //     `MEMBERSHIP_SETTINGS`, which is a flat record of strings; the label
    //     maps for the enumerations are rendered on the server and the
    //     refusal text comes back from the database in the business's own
    //     words, so no form imports a domain module to describe itself.
    //   - **One hook, five forms.** `useSettingsFormValues` is shared, so the
    //     rule that valid answers survive a refused submission — §13 of the
    //     brief, and thirty controls where it matters most — is one
    //     implementation rather than five.
    // ## 736 → 742, for Phase 7 F16's category register
    //
    // Measured 737, so 742 keeps the five kilobytes of headroom every raise
    // before this one left.
    //
    // The arguments, the same five this test has held every raise to:
    //
    //   - **No new dependency.** `package.json` is unchanged, and the largest
    //     chunk did not move: 72 KB before and after, against the 120 KB
    //     ceiling above, which is the assertion that catches a dependency
    //     sneaking in.
    //   - **One client component, not three.** Registering a category,
    //     revising one and retiring one are three Server Actions over one
    //     table, and the forms differ only in which fields they carry. Three
    //     components were three copies of one twelve-field layout and cost
    //     3.9 KB; `CategoryForm` takes the field list as data and costs 3.4.
    //   - **The register and the history ship no JavaScript.** The table of
    //     categories, the audit history with what changed from what to what,
    //     and every explanation on the screen are Server Components.
    //   - **Every word is rendered on the server.** Ten field hints, two
    //     legends and the option text of six selects arrive as props, so no
    //     sentence of the screen is in the browser's bundle — the division
    //     `provider-provisioning.tsx` keeps with `provisioning-forms.tsx`.
    //   - **The new route is under a per-page budget.** `/agency/categories`
    //     joined the budgeted pages in `tests/e2e/specs/performance.spec.ts`
    //     against the same unchanged ceilings. Raising a total without that
    //     would be raising it on trust.
    //
    // What the six kilobytes bought: an Owner can add the provider category
    // the business actually uses — insurance premiums, a second wallet,
    // government collections — without a migration. Before this screen the
    // category list was a seven-value CHECK constraint, two CASE statements,
    // a `z.enum` and a literal array of seven objects, and adding one meant a
    // hand-written migration touching every copy.
    // ## 744 and 742 → 752, at integration
    //
    // Both tracks raised the same budget from 736 independently — Track A to
    // 744 for Membership Settings, Track B to 742 for the category register —
    // and the combined application carries both screens, so neither number is
    // the ceiling any more.
    //
    // This figure is **measured on the integrated build**, not added up from
    // the two: 747 KB across 123 chunks, so 752 keeps the five kilobytes of
    // headroom every raise before it left. Both tracks' five arguments above
    // still hold, and the one that actually catches a dependency sneaking in
    // holds jointly: the largest chunk is 72 KB against the 120 KB ceiling,
    // exactly where each track left it, and `package.json` gains no
    // dependency from either side.
    //
    // ## 750 → 840, for the register toolkit, the one-page application and
    // export on every register
    //
    // Measured 824 KB across 126 chunks, so 840 keeps the headroom every
    // raise before this one left. Three pieces of client code account for it:
    // the shared register toolkit, the loan application now being one screen
    // instead of five, and the export-and-print strip the redesign puts above
    // every register.
    //
    // What the fourteen kilobytes bought: the toolbars the client asked to be
    // made real. Before this, a register's search, sort, selection, rows-shown,
    // import, export and row actions were a strip of controls above a table
    // and nothing behind them. `components/ui/register-toolkit.tsx` is that
    // behaviour written once — selection, sorting, CSV read and write, the
    // rows-shown control, the dialog, the action menu and the filter writer —
    // and the client register, the loan register and the tools bar share it
    // rather than each carrying a copy.
    //
    // Held to the same arguments as every raise above:
    //
    //   - **No new dependency.** `package.json` is unchanged, and the largest
    //     chunk did not move: 71.6 KB against the 120 KB ceiling above,
    //     exactly where the last raise left it. That assertion is the one
    //     that catches a dependency sneaking in, and it has not moved.
    //   - **No new client route.** The hundred and one dedicated pages this
    //     phase added are four-line Server Components that re-export a page
    //     that already existed, so they ship no JavaScript of their own; the
    //     breadcrumb reads `usePathname()` and a generated table. The two
    //     screens carrying the toolkit — `/clients` and `/loans` — are
    //     already budgeted in `tests/e2e/specs/performance.spec.ts` against
    //     unchanged ceilings and measure 153 and 164 KB of JavaScript against
    //     220. Raising a total without that would be raising it on trust.
    //   - **One toolkit, not one per register.** Selection, sorting, CSV and
    //     the dialog are a single module. The chunk count fell because the
    //     two registers stopped carrying their own copies of the sort and
    //     filter logic they had grown.
    //   - **The import runs through the action that already existed.**
    //     `importClientsAction` calls `createClientAction` once per row, so
    //     no validation, client-number or audit code is duplicated in the
    //     browser, and the preview renders through the shared `DataTable`.
    //   - **Permissions are props, not a fetch.** The toolkit takes the
    //     capability list the server already resolved, so no register ships a
    //     session-context client.
    //
    // The one-page application is the larger half, and it is a *net* saving
    // in what a staff member downloads to take a loan. It replaced a draft
    // form followed by four screens — the application page, the guarantor
    // forms, the collateral forms and the document panel — each with its own
    // client chunk, all of which a single application loaded in turn. Those
    // screens still exist, because an application refused half-way is still
    // finished a piece at a time, so their chunks are still counted in this
    // total; what changed is that the common path now loads one of them.
    //
    //   - **No new dependency, again.** The form is the same `Field`,
    //     `SelectField`, `FormSection` and `Button` primitives every other
    //     form uses, and the arithmetic is `lib/domain/loan.ts` and
    //     `lib/domain/repayment-schedule.ts`, which the browser already
    //     carried for the old preview.
    //   - **The submission is a composition, not a second implementation.**
    //     `lib/loans/application-submission.ts` is server code; it calls the
    //     same actions the five screens called, so none of their validation
    //     or permission logic is duplicated in the browser.
    //   - **`/loans/new` is budgeted.** It joined the per-page ceilings in
    //     `tests/e2e/specs/performance.spec.ts`, which are unchanged.
    //
    // Export and print on every register is the last 33 KB, and it is 33 and
    // not 53: `components/ui/register-page-tools.tsx` first imported its CSV
    // writer from the register toolkit, which pulled the selection hook, the
    // dialog and the action menu into forty page bundles with no use for
    // them. The three functions it actually needs are now in
    // `lib/registers/csv.ts`, which the toolkit re-exports, and that split
    // measured 844 → 824.
    //
    // What is left is the strip itself, once per register route: two buttons
    // and the function that reads the rendered table. It is on every register
    // because the client asked for the toolbars to work, and a strip that
    // exports exactly the rows and columns on the page — the same ones a
    // role is permitted to see — is the one thing all forty can honestly
    // offer. The registers with typed exporters of their own hide it rather
    // than showing two export buttons.
    //
    // Raised from 840 to 850 by the POLYTOS loan-correction phases (F1-F7).
    // Measured, so the arithmetic is on the record rather than implied: the
    // merge base is 832 KB over 130 chunks, this branch is 844 over 132, and
    // the 840 line it crossed was crossed before the phase that is being
    // measured here -- the gate went red earlier in the series and was not
    // caught, because the suite ran against a `.next` older than the change.
    // Each build above was made from a clean tree and measured with this same
    // function, not inferred from the route table.
    //
    // Twelve kilobytes for six fixes, held to the same arguments as every
    // raise above:
    //
    //   - **No new dependency.** `package.json` and `package-lock.json` are
    //     byte-for-byte the merge base's, and the largest chunk has not moved:
    //     71.4 KB against the 120 KB ceiling above, the same figure the last
    //     raise recorded. That is the assertion that catches a library
    //     arriving, and it is untouched.
    //   - **Almost all of it is server code.** The restatement, the take-on,
    //     the merge and the NIN rehearsal are database functions behind Server
    //     Actions; the merged-file banner is a Server Component. None of them
    //     ship a byte to the browser. What the browser gained is the
    //     duplicate warning on `/clients/new` -- a block of text, a list and a
    //     checkbox -- the `merged` status in the shared vocabulary of
    //     `lib/domain/client.ts`, and the tolerance comparison, which is one
    //     function of two lines.
    //   - **The duplicate check costs one kilobyte.** Built with and without
    //     it, on the same tree: 844 and 845, a kilobyte apart. (Both a
    //     kilobyte above the figure above, which is a later build: the
    //     `/loans/restated` route the same round added ships nothing of its
    //     own and the chunks fell out slightly differently.) It is a warning
    //     the register needs and the cheapest
    //     possible form of it, because the matching itself is a database
    //     function and the browser only renders what came back.
    //   - **The new route is budgeted.** `/clients/new` joins the per-page
    //     ceilings in `tests/e2e/specs/performance.spec.ts`, which are
    //     unchanged. A total raised without the screen that grew measured
    //     under a per-page budget would be a total raised on trust.
    //
    // ## 850 → 880, for the four Owner-only correction workflows
    //
    // Measured the way the raise above was, on one tree, by building twice:
    // the three new route folders moved aside, then put back.
    //
    //     without `/loans/existing`, `/loans/{id}/correct`,
    //     `/clients/duplicates`   846 KB over 132 chunks
    //     with them               874 KB over 135 chunks
    //
    // Twenty-eight kilobytes for three screens, and the same arguments:
    //
    //   - **No new dependency.** `package.json` and `package-lock.json` are
    //     byte-for-byte `origin/main`'s, and the largest chunk is 71.5 KB
    //     against the 120 KB ceiling above — the same figure the previous
    //     raise recorded, to a tenth of a kilobyte. That assertion is what
    //     catches a library arriving, and it has not moved.
    //   - **One component, two routes.** `components/corrections/agreement-form.tsx`
    //     is the weight: a controlled money form, a repeating collections
    //     editor and a live schedule preview. Registering an existing
    //     agreement and correcting a misstated one are the same act with a
    //     predecessor attached, so they share it rather than carrying two
    //     copies of the same arithmetic.
    //   - **The rest of the work ships nothing.** The restatement, the
    //     take-on and the merge are database functions behind Server
    //     Actions. The withdrawal banners, the correction history, the
    //     registered-agreement list and every read path this phase changed
    //     are Server Components. The reporting fix — the larger half of the
    //     change — is a migration and adds no byte to the browser.
    //   - **The new route is budgeted.** `/loans/existing` joins the
    //     per-page ceilings in `tests/e2e/specs/performance.spec.ts`. It
    //     carries the form that is the whole of this raise, so it is where
    //     the raise is measured rather than taken on trust.
    //
    // ## 880 → 895, for direct membership registration
    //
    // Measured the same way again, on one tree, by building twice: the new
    // route folder moved aside and the panel removed from the membership
    // record, then put back.
    //
    //     without `/membership/register` and the carry-over panel
    //                             873 KB over 135 chunks
    //     with them               889 KB over 137 chunks
    //
    // Sixteen kilobytes for one screen and one panel, and the same arguments
    // as the two raises above:
    //
    //   - **No new dependency.** `package.json` is `origin/main`'s, and the
    //     largest chunk is 71.5 KB against the 120 KB ceiling above — the
    //     same figure the previous two raises recorded, to a tenth of a
    //     kilobyte. That assertion is what catches a library arriving, and it
    //     has not moved.
    //   - **The weight is one form, and it is a form.**
    //     `components/membership/direct-registration-form.tsx` asks for a
    //     whole person, an acceptance, a fee that may have been paid years
    //     ago and two different savings figures. It reuses `FormSection`,
    //     `Field`, `SelectField` and `OnlineAccountFields` rather than
    //     restating them.
    //   - **It carries no copy of the rules.** The first version of this
    //     screen validated with the Zod schema in the browser and resolved
    //     the payment-channel register there, and measured 223 KB of
    //     JavaScript on the route against the 220 KB per-page ceiling in
    //     `tests/e2e/specs/performance.spec.ts` — which is where that showed
    //     up, and the reason that per-page budget exists. Both now happen on
    //     the server: the action returns `fieldErrors` keyed by field, and
    //     the page hands the form `{ code, name, requiresReference }`. The
    //     route measures 219 KB — 208 after those two moved, and 11 KB back
    //     for `lib/domain/money`, because the one standalone figure on the
    //     screen is rendered through `Money` as
    //     `tests/integration/display-primitives.test.tsx` requires. One
    //     kilobyte of headroom, against none at all on `/clients/new`: the
    //     next screen of this shape has to make room rather than find it.
    //   - **The rest of the work ships nothing.** The three new database
    //     functions, the append-only carry-over table, the new equity
    //     account, the activation predicate and every rule about what may
    //     reach the ledger are migrations. The carry-over record on the
    //     membership page is read by a Server Component.
    //
    // ## 895 → 905, for the guarantor merge worklist
    //
    // Measured the same way again, on one tree, by building twice: the
    // `/guarantors/duplicates` route folder and its two components moved
    // aside, then put back.
    //
    //     without the duplicates route   895 KB over 138 chunks
    //     with it                        900 KB over 139 chunks
    //
    // Five kilobytes for one screen, and the same arguments as the raises
    // above:
    //
    //   - **No new dependency.** `package.json` is unchanged, and the largest
    //     chunk assertion above has not moved.
    //   - **The weight is one worklist.** `GuarantorMergeWorklist` is a pair
    //     of record cards, a choice, a confirmation and a reason field. The
    //     history beside it and the page itself are Server Components.
    //   - **The rest of the release ships nothing measurable.** The form that
    //     completes a guarantor's record on an application is inside
    //     `loan-guarantor-section.tsx`, which the browser already had, and
    //     reuses `FormSection` and `Field`: building without the duplicates
    //     route measured exactly the 895 this ceiling already allowed. The
    //     identification fix, the merge, the capability and the register are
    //     migrations, and the repayment preview is a Server Component.
    //   - **No new per-page budget.** `/guarantors/duplicates` is the shape
    //     `/clients/duplicates` already is — a Server Component register with
    //     one small client worklist on top — which is why that route was left
    //     out of `tests/e2e/specs/performance.spec.ts` when it was added, and
    //     this one is too.
    //
    // ## 905 → 925, for the loan screen's six tabs
    //
    // The loan screen was one route carrying eleven sections. It is now a
    // layout and six pages — Overview, Payments, Guarantors, Documents,
    // Security, History — and `/loans/<id>/application`, which was the second
    // half of the duplication, is a redirect.
    //
    // Measured the same way, by building twice on one tree: the five subpage
    // folders moved aside, then put back.
    //
    //     origin/main, one loan route      900 KB over 139 chunks
    //     this branch, six loan routes     914 KB over 142 chunks
    //
    // Fourteen kilobytes and three chunks, and the reasoning differs from
    // every raise above, because this one buys a *reduction* where it counts:
    //
    //   - **No new dependency.** `package.json` is `origin/main`'s, and the
    //     largest chunk is 71.5 KB against the 120 KB ceiling above — the
    //     same figure the last four raises recorded, to a tenth of a
    //     kilobyte. That assertion is what catches a library arriving.
    //   - **The total grew because the code was split, not added.** One route
    //     chunk held the collateral panel, the recovery panel, the payment
    //     register, the delinquency panel and the guarantee panel together;
    //     six route chunks hold them apart, and what they share is counted in
    //     more than one of them. The figure this ceiling guards is the sum
    //     over every chunk, which is the one measure that a split makes
    //     worse — and `tests/e2e/specs/performance.spec.ts`, which measures
    //     what a *page* actually downloads, is the one it makes better.
    //   - **Three of the new components ship nothing.** `ApprovalReadiness`,
    //     `LoanTermsCard` and the identity gallery on the Documents tab are
    //     Server Components. The two that do are `LoanTabs`, six links and a
    //     `usePathname`, and `RepaymentPreview`, a month picker over the
    //     shared `DataTable`.
    //   - **Three components were deleted.** `loan-application-actions`,
    //     `loan-application-blockers` and `loan-application-review` were the
    //     second screen's half of the duplication and are gone, which is
    //     counted in the 914 above.
    //
    // Raised, not removed. 925 is 11 KB of headroom over what this branch
    // measures, so the next careless import still fails here.
    const total = chunks.reduce((sum, path) => sum + gzippedSize(path), 0);

    expect(Math.round(total / 1024)).toBeLessThanOrEqual(925);
  });

  it('emits no source map for the browser', () => {
    // A browser source map publishes the application's own source, including
    // the shape of every Server Action and permission check, to anyone who
    // opens devtools. `next.config.ts` turns them off; this is the assertion
    // that it worked.
    const maps = globSync('**/*.js.map', { cwd: CHUNKS });
    expect(maps).toEqual([]);
  });

  it('every chunk is a file the browser can actually fetch', () => {
    // A zero-byte chunk is a build that half-failed.
    for (const path of chunks) {
      expect(statSync(path).size, path).toBeGreaterThan(0);
    }
  });
});
