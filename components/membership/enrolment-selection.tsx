import {
  ArrowDownUp,
  ArrowRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Eye,
  FileText,
  Filter,
  MapPin,
  Phone,
  Search,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DataTable, TableCell, TableHead, TableRow } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { RowLink } from '@/components/ui/row-link';
import { ROUTES } from '@/config/app';
import {
  ENROLMENT_PAGE_SIZES,
  ENROLMENT_SORTS,
  ENROLMENT_STATUSES,
  type EnrolmentCandidate,
  type EnrolmentFilter,
} from '@/lib/data/enrolment';
import { formatClientLocation } from '@/lib/domain/client';
import { EnrolmentAvatar, EnrolmentPageSize } from './enrolment-inputs';

const NUMBER = new Intl.NumberFormat('en-UG');

export function enrolmentSelectionHref(filter: EnrolmentFilter, clientId?: string) {
  const params = new URLSearchParams();
  if (clientId !== undefined) params.set('clientId', clientId);
  if (filter.query !== '') params.set('query', filter.query);
  if (filter.status !== 'eligible') params.set('status', filter.status);
  if (filter.branch !== '') params.set('branch', filter.branch);
  if (filter.sort !== 'name') params.set('sort', filter.sort);
  if (filter.size !== 10) params.set('size', String(filter.size));
  if (filter.page !== 1) params.set('page', String(filter.page));
  return params.size === 0 ? ROUTES.enrolMember : `${ROUTES.enrolMember}?${params}`;
}

const statusClasses = {
  eligible: 'bg-success-surface text-success',
  pending: 'bg-warning-surface text-warning',
  enrolled: 'bg-info-surface text-info',
  ineligible: 'bg-surface-sunken text-text-muted',
};

const statusHeadings = {
  eligible: 'Eligible Clients',
  pending: 'Pending Applications',
  enrolled: 'Enrolled Clients',
  ineligible: 'Ineligible Clients',
  all: 'Clients',
};

export function EnrolmentSelection({
  filter,
  branches,
  candidates,
  total,
  eligible,
  pending,
  recent,
  enrolmentOpen,
}: {
  readonly filter: EnrolmentFilter;
  readonly branches: readonly { readonly id: string; readonly name: string }[];
  readonly candidates: readonly EnrolmentCandidate[];
  readonly total: number;
  readonly eligible: number;
  readonly pending: number;
  readonly recent: number;
  readonly enrolmentOpen: boolean;
}) {
  const first = (filter.page - 1) * filter.size + 1;
  const pageCount = Math.max(1, Math.ceil(total / filter.size));
  const firstPageLink = Math.max(1, Math.min(filter.page - 2, pageCount - 4));
  const pages = Array.from(
    { length: Math.min(5, pageCount) },
    (_, index) => firstPageLink + index,
  );

  function clientActions(client: EnrolmentCandidate) {
    return (
      <div className="flex flex-wrap items-center gap-2 @min-[760px]:flex-nowrap">
        <RowLink
          href={`${ROUTES.clients}/${client.id}`}
          aria-label={`View ${client.name}`}
          className="border-border-strong bg-surface hover:bg-surface-hover inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold whitespace-nowrap @min-[760px]:min-h-7 @min-[760px]:px-2"
        >
          <Eye aria-hidden="true" className="size-3.5 shrink-0" /> View
        </RowLink>
        {client.status !== 'eligible' || !enrolmentOpen ? null : (
          <RowLink
            href={enrolmentSelectionHref(filter, client.id)}
            aria-label={`Start Enrolment for ${client.name}`}
            className="bg-accent text-accent-contrast hover:bg-accent-hover inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap @min-[760px]:min-h-7 @min-[760px]:px-2"
          >
            Start Enrolment{' '}
            <ArrowRight aria-hidden="true" className="size-3.5 shrink-0" />
          </RowLink>
        )}
      </div>
    );
  }

  return (
    <div className="@container min-w-0 space-y-3">
      <div className="grid gap-2 @min-[450px]:grid-cols-3 @min-[450px]:gap-3">
        <CountCard
          icon={UsersRound}
          label="Eligible Clients"
          count={eligible}
          tone="blue"
        />
        <CountCard
          icon={FileText}
          label="Pending Applications"
          count={pending}
          tone="amber"
        />
        <CountCard
          icon={CircleCheck}
          label="Recently Enrolled"
          detail="Last 7 days"
          count={recent}
          tone="green"
        />
      </div>

      <form
        key={enrolmentSelectionHref({ ...filter, page: 1 })}
        action={ROUTES.enrolMember}
        method="get"
        className="border-border bg-surface/85 grid min-w-0 grid-cols-2 gap-2 rounded-lg border p-2 shadow-xs @min-[760px]:grid-cols-[minmax(12rem,2.2fr)_repeat(3,minmax(0,1fr))_auto]"
      >
        <input type="hidden" name="size" value={filter.size} />
        <div className="relative col-span-2 min-w-0 @min-[760px]:col-span-1">
          <label htmlFor="enrolment-search" className="sr-only">
            Search by name, phone number or client number
          </label>
          <Search
            aria-hidden="true"
            className="text-text-muted pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
          />
          <Input
            id="enrolment-search"
            name="query"
            type="search"
            maxLength={120}
            defaultValue={filter.query}
            placeholder="Name, phone or client number"
            className="pl-8 md:rounded-md md:pl-8"
          />
        </div>
        <FilterSelect name="status" label="Status" icon={Filter} value={filter.status}>
          {Object.entries(ENROLMENT_STATUSES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect name="branch" label="Branch" icon={Building2} value={filter.branch}>
          <option value="">All Branches</option>
          {branches.map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect name="sort" label="Sort" icon={ArrowDownUp} value={filter.sort}>
          {Object.entries(ENROLMENT_SORTS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </FilterSelect>
        <Button type="submit">Search</Button>
      </form>

      <section aria-labelledby="enrolment-results" className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-1">
          <h2 id="enrolment-results" className="text-base font-bold">
            {statusHeadings[filter.status]} ({NUMBER.format(total)})
          </h2>
          {total === 0 ? null : (
            <p className="text-text-muted text-xs">
              Showing {NUMBER.format(first)}–
              {NUMBER.format(first + candidates.length - 1)} of {NUMBER.format(total)}
            </p>
          )}
        </div>
        {candidates.length === 0 ? (
          <div className="border-border bg-surface rounded-lg border px-4 py-6 text-sm">
            <p>No clients match these filters.</p>
            <RowLink
              href={ROUTES.enrolMember}
              className="text-accent mt-2 inline-block underline underline-offset-2"
            >
              Reset filters
            </RowLink>
          </div>
        ) : (
          <>
            <DataTable
              caption={statusHeadings[filter.status]}
              density="compact"
              className="table-fixed"
              containerClassName="hidden @min-[760px]:block"
            >
              <colgroup>
                <col className="w-8" />
                <col className="w-[24%]" />
                <col />
                <col className="w-[11%]" />
                <col className="w-[13%]" />
                <col className="w-[14rem]" />
              </colgroup>
              <thead>
                <tr>
                  {[
                    '#',
                    'Client Name',
                    'Contact / Location',
                    'Client No.',
                    'Status',
                    'Actions',
                  ].map((label) => (
                    <TableHead
                      key={label}
                      className="bg-[#e2ebf7] px-2.5 py-2 text-xs font-bold text-[#102849]"
                    >
                      {label}
                    </TableHead>
                  ))}
                </tr>
              </thead>
              <tbody>
                {candidates.map((client, index) => (
                  <TableRow key={client.id}>
                    <TableCell className="text-text-muted px-2.5 py-1 text-xs tabular-nums">
                      {first + index}
                    </TableCell>
                    <TableCell header wrap="wrap" className="px-2.5 py-1">
                      <span className="flex items-center gap-2">
                        <EnrolmentAvatar name={client.name} photoUrl={client.photoUrl} />
                        <span className="min-w-0 wrap-anywhere">{client.name}</span>
                      </span>
                    </TableCell>
                    <TableCell wrap="wrap" className="px-2.5 py-1">
                      <ClientContact client={client} />
                    </TableCell>
                    <TableCell
                      wrap="wrap"
                      className="px-2.5 py-1 text-xs font-semibold wrap-anywhere"
                    >
                      {client.number}
                    </TableCell>
                    <TableCell wrap="wrap" className="px-2.5 py-1">
                      <ClientStatus status={client.status} />
                    </TableCell>
                    <TableCell className="px-2.5 py-1">{clientActions(client)}</TableCell>
                  </TableRow>
                ))}
              </tbody>
            </DataTable>

            <ul className="grid gap-2 @min-[540px]:grid-cols-2 @min-[760px]:hidden">
              {candidates.map((client) => (
                <li
                  key={client.id}
                  className="border-border bg-surface min-w-0 space-y-3 rounded-lg border p-3 shadow-xs"
                >
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      <EnrolmentAvatar name={client.name} photoUrl={client.photoUrl} />
                      <div className="min-w-0 wrap-anywhere">
                        <p className="font-semibold">{client.name}</p>
                        <p className="text-text-muted text-xs">{client.number}</p>
                      </div>
                    </div>
                    <ClientStatus status={client.status} />
                  </div>
                  <ClientContact client={client} />
                  {clientActions(client)}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <EnrolmentPageSize
          size={filter.size}
          sizes={ENROLMENT_PAGE_SIZES}
          key={filter.size}
        >
          <input type="hidden" name="query" value={filter.query} />
          <input type="hidden" name="status" value={filter.status} />
          <input type="hidden" name="branch" value={filter.branch} />
          <input type="hidden" name="sort" value={filter.sort} />
        </EnrolmentPageSize>
        {pageCount === 1 ? null : (
          <nav aria-label="Client pages" className="flex flex-wrap items-center gap-1">
            {filter.page === 1 ? null : (
              <PageLink filter={filter} page={filter.page - 1} label="Previous page">
                <ChevronLeft aria-hidden="true" className="size-4" />
              </PageLink>
            )}
            {pages.map((page) => (
              <PageLink
                key={page}
                filter={filter}
                page={page}
                label={`Page ${page}`}
                current={page === filter.page}
              >
                {page}
              </PageLink>
            ))}
            {filter.page === pageCount ? null : (
              <PageLink filter={filter} page={filter.page + 1} label="Next page">
                <ChevronRight aria-hidden="true" className="size-4" />
              </PageLink>
            )}
          </nav>
        )}
      </div>
    </div>
  );
}

const countTones = {
  blue: ['border-blue-100 bg-[#e6f1ff]', 'bg-[#d3e6fd] text-[#104884]'],
  amber: ['border-amber-100 bg-[#fff6db]', 'bg-[#fcebc0] text-[#6b4a0b]'],
  green: ['border-emerald-100 bg-[#e7f5ef]', 'bg-[#d4eee0] text-[#1b5c3c]'],
};

function CountCard({
  icon: Icon,
  label,
  detail,
  count,
  tone,
}: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly detail?: string;
  readonly count: number;
  readonly tone: keyof typeof countTones;
}) {
  const [card, icon] = countTones[tone];
  return (
    <div
      className={`flex min-w-0 items-center gap-3 rounded-lg border px-3 py-2 shadow-xs sm:gap-4 ${card}`}
    >
      <span
        className={`flex size-10 shrink-0 items-center justify-center rounded-lg sm:size-11 ${icon}`}
      >
        <Icon aria-hidden="true" className="size-6" />
      </span>
      <dl className="flex min-w-0 flex-1 items-center justify-between gap-2 @min-[450px]:block">
        <dt className="text-xs leading-tight font-semibold text-[#112746]">
          {label}
          {detail === undefined ? null : (
            <span className="block font-normal">{detail}</span>
          )}
        </dt>
        <dd className="text-xl leading-tight font-bold text-[#102744] tabular-nums">
          {NUMBER.format(count)}
        </dd>
      </dl>
    </div>
  );
}

function FilterSelect({
  name,
  label,
  icon: Icon,
  value,
  children,
}: {
  readonly name: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly value: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="relative min-w-0">
      <label htmlFor={`enrolment-${name}`} className="sr-only">
        {label}
      </label>
      <Icon
        aria-hidden="true"
        className="text-text-muted pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2"
      />
      <select
        id={`enrolment-${name}`}
        name={name}
        defaultValue={value}
        className="border-border-strong bg-surface min-h-11 w-full truncate rounded-md border py-1.5 pr-1 pl-7 text-base md:min-h-9 md:text-[13px]"
      >
        {children}
      </select>
    </div>
  );
}

function ClientContact({ client }: { readonly client: EnrolmentCandidate }) {
  const location = formatClientLocation(client.village, client.district);
  return (
    <div className="text-text-muted flex min-w-0 flex-wrap gap-x-2 gap-y-1 text-xs @min-[760px]:text-[11px]">
      <span className="inline-flex min-w-0 items-center gap-1.5 wrap-anywhere">
        <Phone aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="sr-only">Phone </span>
        {client.phone ?? '—'}
      </span>
      <span className="inline-flex min-w-0 items-center gap-1.5 wrap-anywhere">
        <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="sr-only">Location </span>
        {location ?? '—'}
      </span>
    </div>
  );
}

function ClientStatus({ status }: { readonly status: EnrolmentCandidate['status'] }) {
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${statusClasses[status]}`}
    >
      {ENROLMENT_STATUSES[status]}
    </span>
  );
}

function PageLink({
  filter,
  page,
  label,
  current = false,
  children,
}: {
  readonly filter: EnrolmentFilter;
  readonly page: number;
  readonly label: string;
  readonly current?: boolean;
  readonly children: React.ReactNode;
}) {
  const geometry =
    'inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-2 text-xs font-semibold md:min-h-8 md:min-w-8';
  return current ? (
    <span
      aria-current="page"
      aria-label={label}
      className={`bg-accent text-accent-contrast ${geometry}`}
    >
      {children}
    </span>
  ) : (
    <RowLink
      href={enrolmentSelectionHref({ ...filter, page })}
      aria-label={label}
      className={`border-border bg-surface hover:bg-surface-hover border ${geometry}`}
    >
      {children}
    </RowLink>
  );
}
