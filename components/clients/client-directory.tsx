'use client';

import { Eye, Pencil, SearchX, UserCog, UserPlus } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';

import { ClientStatusBadge } from './client-status-badge';
import {
  DataTable,
  TableCell,
  TableHead,
  TableLead,
  TableRow,
} from '@/components/ui/data-table';
import { DateValue, PhoneValue } from '@/components/ui/data-value';
import {
  RegisterCount,
  RegisterFilters,
  RegisterPagination,
} from '@/components/ui/register';
import {
  ActionMenu,
  IconAction,
  RowsPerPage,
  SortButton,
  downloadCsv,
  nextSort,
  sortRows,
  toCsv,
  useSelection,
  type SortState,
} from '@/components/ui/register-toolkit';
import { RegisterToolsBar } from '@/components/ui/register-tools-bar';
import { RowLink } from '@/components/ui/row-link';
import { EmptyState } from '@/components/ui/states';
import type { ClientPage, ClientSummary } from '@/lib/data/clients';
import {
  CLIENT_IMPORT_COLUMNS,
  CLIENT_IMPORT_OPTIONAL_COLUMNS,
  type ClientImportResult,
} from '@/lib/clients/import-columns';
import {
  CLIENT_STATUSES,
  CLIENT_STATUS_LABELS,
  formatClientLocation,
} from '@/lib/domain/client';
import { clientActions, clientLoginAction } from '@/lib/registers/row-actions';

/**
 * The client directory.
 *
 * Filters live in the URL, not in component state, for three reasons that all
 * matter at a counter: a filtered view can be reloaded or shared, the back
 * button behaves, and the filtering happens server-side — so Row Level
 * Security applies to the filtered query rather than to a full list trimmed in
 * the browser.
 *
 * Cards on a phone, a table from `md` up. A table at 320px either scrolls
 * sideways or crushes its columns, and neither is usable one-handed.
 *
 * Note what the rows do not contain: no National Identification Number. That
 * is not a display decision — the column is in a different table behind a
 * different policy, so this component could not show one if it tried.
 *
 * ## The register controls
 *
 * Selection, column sorting, how many rows are shown and the extra filters all
 * act on the page the server returned, and the row count still comes from the
 * server. The per-row actions are links to the pages that perform them, so
 * every capability check stays where it was. `permissions` is the reader's
 * own, resolved by the page from the request's session; nothing here asks the
 * database who the reader is.
 */
/**
 * The row marker for a profile a new loan cannot yet be issued against.
 *
 * Short, because it sits under a name in a narrow column, and it says the
 * consequence rather than the state: "incomplete" alone reads as a tidiness
 * problem, and this is the reason a borrower standing at the counter is turned
 * away. What exactly is missing is on the client's own page; the register only
 * has to tell the officer which record to open.
 */
const INCOMPLETE_MARKER = 'Profile incomplete — no new loan';

type ClientSortKey = 'number' | 'name' | 'phone' | 'registered' | 'status';

function sortValue(client: ClientSummary, key: ClientSortKey): string {
  switch (key) {
    case 'number':
      return client.clientNumber;
    case 'name':
      return client.fullName;
    case 'phone':
      // A client with no number sorts last under either direction rather than
      // interleaving with the numbered ones.
      return client.phone ?? '';
    case 'registered':
      return client.registeredAt;
    case 'status':
      return client.status;
  }
}

export function ClientDirectory({
  page,
  filter,
  permissions,
  onImport,
}: {
  readonly page: ClientPage;
  readonly filter: {
    readonly query: string;
    readonly status: string;
    /** `'incomplete'` narrows to profiles a new loan cannot be issued against. */
    readonly profile: string;
  };
  /** The reader's capabilities, resolved on the server. */
  readonly permissions: readonly string[];
  /** Registers the checked rows of an import file. Omitted when not permitted. */
  readonly onImport?: (
    rows: readonly Readonly<Record<string, string>>[],
  ) => Promise<ClientImportResult>;
}) {
  const searched = filter.query !== '' || filter.status !== '' || filter.profile !== '';
  const held = useMemo(() => new Set(permissions), [permissions]);

  const [sort, setSort] = useState<SortState<ClientSortKey>>(null);
  const [rowsShown, setRowsShown] = useState(20);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [login, setLogin] = useState<'' | 'yes' | 'no'>('');

  const predicate = useCallback(
    (client: ClientSummary) => {
      const day = client.registeredAt.slice(0, 10);
      if (from !== '' && day < from) return false;
      if (to !== '' && day > to) return false;
      if (login === 'yes' && !client.hasPortalLogin) return false;
      if (login === 'no' && client.hasPortalLogin) return false;
      return true;
    },
    [from, to, login],
  );

  const visible = useMemo(
    () => sortRows(page.clients.filter(predicate), sort, sortValue).slice(0, rowsShown),
    [page.clients, predicate, sort, rowsShown],
  );

  const selection = useSelection(visible.map((client) => client.id));
  const extraFilters = [from, to, login].filter((value) => value !== '').length;
  const empty = visible.length === 0;

  const onSort = (key: ClientSortKey): void => {
    setSort((current) => nextSort(current, key));
  };

  function exportClients(): void {
    // The ticked rows if any are ticked, otherwise the rows on screen. Never
    // the whole register: these are the records this reader has in front of
    // them and has filtered to.
    const rows = selection.someSelected
      ? visible.filter((client) => selection.selected.has(client.id))
      : visible;

    downloadCsv(
      `clients-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        [
          'Client number',
          'Name',
          'Phone',
          'Village/area',
          'District',
          'Status',
          'Registered',
          'Login account',
        ],
        rows.map((client) => [
          client.clientNumber,
          client.fullName,
          client.phone ?? '',
          client.villageArea ?? '',
          client.district ?? '',
          CLIENT_STATUS_LABELS[client.status],
          client.registeredAt.slice(0, 10),
          client.hasPortalLogin ? 'Yes' : 'No',
        ]),
      ),
    );
  }

  const checkbox = (client: ClientSummary) => (
    <input
      type="checkbox"
      className="register-check"
      checked={selection.selected.has(client.id)}
      onChange={() => {
        selection.toggle(client.id);
      }}
      aria-label={`Select ${client.fullName}`}
    />
  );

  const rowActions = (client: ClientSummary) => {
    const loginAction = clientLoginAction(client, held);

    return (
      <div className="register-row-actions">
        <IconAction href={`/clients/${client.id}`} title={`View ${client.fullName}`}>
          <Eye aria-hidden="true" className="size-4" />
        </IconAction>

        <IconAction
          href={`/clients/${client.id}/edit`}
          title={`Edit ${client.fullName}`}
          {...(held.has('clients:update') && client.status !== 'archived'
            ? {}
            : {
                disabledReason:
                  client.status === 'archived'
                    ? 'An archived client cannot be edited'
                    : 'You do not have permission to edit a client',
              })}
        >
          <Pencil aria-hidden="true" className="size-4" />
        </IconAction>

        {loginAction === null ? null : (
          <IconAction
            href={loginAction.href}
            title={`${loginAction.label} for ${client.fullName}`}
          >
            {client.hasPortalLogin ? (
              <UserCog aria-hidden="true" className="size-4" />
            ) : (
              <UserPlus aria-hidden="true" className="size-4" />
            )}
          </IconAction>
        )}

        <ActionMenu label={client.fullName} actions={clientActions(client, held)} />
      </div>
    );
  };

  return (
    <div className="min-w-0 space-y-4">
      <RegisterToolsBar
        {...(onImport === undefined
          ? {}
          : {
              importSpec: {
                title: 'Import clients',
                required: [...CLIENT_IMPORT_COLUMNS],
                optional: [...CLIENT_IMPORT_OPTIONAL_COLUMNS],
                duplicateColumn: 'phone',
                // Checked against the phone numbers on this page, which is as
                // far as the browser can see. A number already registered but
                // not on this page is still refused, by the registration
                // itself, and shown in the per-row result.
                existing: new Set(
                  page.clients
                    .map((client) => (client.phone ?? '').replace(/\s+/g, ''))
                    .filter((phone) => phone !== ''),
                ),
                save: onImport,
              },
            })}
        onExport={exportClients}
        exportLabel="Export the ticked clients, or the clients shown, as CSV"
        print
        refresh
        activeFilters={extraFilters}
        filters={
          <div className="register-more-filters">
            <label>
              Registered from
              <input
                type="date"
                value={from}
                onChange={(event) => {
                  setFrom(event.target.value);
                }}
              />
            </label>
            <label>
              Registered to
              <input
                type="date"
                value={to}
                onChange={(event) => {
                  setTo(event.target.value);
                }}
              />
            </label>
            <label>
              Login account
              <select
                value={login}
                onChange={(event) => {
                  setLogin(event.target.value as '' | 'yes' | 'no');
                }}
              >
                <option value="">Any</option>
                <option value="yes">Has a login account</option>
                <option value="no">No login account</option>
              </select>
            </label>
            <p className="register-dialog-note">
              These narrow the records on this page. Branch is not held on the client
              record, so it cannot be filtered; profile completion is, and its filter is
              beside the search box because it narrows the whole register rather than one
              page of it.
            </p>
            {extraFilters > 0 ? (
              <button
                type="button"
                className="register-tool"
                onClick={() => {
                  setFrom('');
                  setTo('');
                  setLogin('');
                }}
              >
                Clear these filters
              </button>
            ) : null}
          </div>
        }
      />

      <RegisterFilters
        search={{
          id: 'client-search',
          label: 'Search',
          param: 'q',
          value: filter.query,
          placeholder: 'Name, client number or phone',
        }}
        selects={[
          {
            id: 'client-status',
            label: 'Status',
            param: 'status',
            value: filter.status,
            options: [
              { value: '', label: 'Active and inactive' },
              ...CLIENT_STATUSES.map((status) => ({
                value: status,
                label: CLIENT_STATUS_LABELS[status],
              })),
            ],
          },
          {
            /* The question the register could not answer. A new loan is
               refused while any of six details is missing, and until this
               filter existed the only way to find out which borrowers were
               affected was to raise a loan for each of them and read the
               refusal. */
            id: 'client-profile',
            label: 'Profile',
            param: 'profile',
            value: filter.profile,
            options: [
              { value: '', label: 'Any' },
              { value: 'incomplete', label: 'Incomplete — cannot take a new loan' },
            ],
          },
        ]}
        summary={
          <RegisterCount
            shown={page.clients.length}
            page={page.page}
            hasMore={page.hasMore}
            noun="client"
          />
        }
      />

      {empty ? (
        <EmptyState
          icon={searched || extraFilters > 0 ? SearchX : UserPlus}
          title={
            searched || extraFilters > 0
              ? 'No clients match this search'
              : 'No clients registered yet'
          }
          description={
            searched || extraFilters > 0
              ? 'Try a shorter search, or clear the filters.'
              : 'Register the first client to get started.'
          }
          {...(searched || extraFilters > 0
            ? {}
            : { action: { href: '/clients/new', label: 'Register a client' } })}
        />
      ) : (
        <>
          {/* Phone: cards. */}
          <ul className="space-y-3 md:hidden">
            {visible.map((client) => (
              <li key={client.id} className="record-surface rounded-lg p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    {checkbox(client)}
                    <RowLink
                      href={`/clients/${client.id}`}
                      className="focus-visible:outline-accent min-w-0 focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      <p className="text-text font-medium break-words">
                        {client.fullName}
                      </p>
                      <p className="text-text-muted font-mono text-sm">
                        {client.clientNumber}
                      </p>
                      {client.profileIncomplete ? (
                        <p className="text-warning mt-0.5 text-xs">{INCOMPLETE_MARKER}</p>
                      ) : null}
                    </RowLink>
                  </div>
                  <ClientStatusBadge status={client.status} />
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  <div className="min-w-0">
                    <dt className="text-text-muted">Phone</dt>
                    <dd className="text-text">
                      <PhoneValue value={client.phone} />
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-text-muted">Location</dt>
                    <dd className="text-text break-words">
                      {formatClientLocation(client.villageArea, client.district) ?? (
                        <span className="text-text-muted">—</span>
                      )}
                    </dd>
                  </div>
                </dl>

                <div className="mt-3 flex justify-end">{rowActions(client)}</div>
              </li>
            ))}
          </ul>

          {/* Tablet and up: a table. */}
          <div className="hidden min-w-0 md:block">
            <DataTable caption="Client directory, newest registration first">
              <thead>
                <tr>
                  <th scope="col" className="register-check-cell">
                    <input
                      type="checkbox"
                      className="register-check"
                      checked={selection.allSelected}
                      ref={(element) => {
                        if (element) {
                          element.indeterminate =
                            selection.someSelected && !selection.allSelected;
                        }
                      }}
                      onChange={() => {
                        selection.toggleAll();
                      }}
                      aria-label="Select all clients shown"
                    />
                  </th>
                  <TableHead width="ref">
                    <SortButton
                      label="Client number"
                      column="number"
                      sort={sort}
                      onSort={onSort}
                    />
                  </TableHead>
                  <TableHead width="name-wide">
                    <SortButton label="Name" column="name" sort={sort} onSort={onSort} />
                  </TableHead>
                  <TableHead width="phone">
                    <SortButton
                      label="Phone"
                      column="phone"
                      sort={sort}
                      onSort={onSort}
                    />
                  </TableHead>
                  <TableHead width="place" hideBelow="lg">
                    Location
                  </TableHead>
                  <TableHead width="date" hideBelow="lg">
                    <SortButton
                      label="Registered"
                      column="registered"
                      sort={sort}
                      onSort={onSort}
                    />
                  </TableHead>
                  <TableHead width="status">
                    <SortButton
                      label="Status"
                      column="status"
                      sort={sort}
                      onSort={onSort}
                    />
                  </TableHead>
                  <th scope="col" className="register-actions-head">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((client) => (
                  <TableRow key={client.id}>
                    <td className="register-check-cell">{checkbox(client)}</td>
                    <TableCell width="ref" className="font-mono">
                      <RowLink
                        href={`/clients/${client.id}`}
                        className="text-accent focus-visible:outline-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        {client.clientNumber}
                      </RowLink>
                    </TableCell>
                    <TableCell width="name-wide" wrap="wrap">
                      <TableLead
                        primary={client.fullName}
                        secondary={
                          client.profileIncomplete ? INCOMPLETE_MARKER : undefined
                        }
                      />
                    </TableCell>
                    <TableCell width="phone" className="text-text-muted">
                      <PhoneValue value={client.phone} />
                    </TableCell>
                    <TableCell
                      width="place"
                      wrap="clamp"
                      hideBelow="lg"
                      title={
                        formatClientLocation(client.villageArea, client.district) ?? ''
                      }
                      className="text-text-muted"
                    >
                      {formatClientLocation(client.villageArea, client.district) ?? '—'}
                    </TableCell>
                    <TableCell width="date" hideBelow="lg" className="text-text-muted">
                      <DateValue value={client.registeredAt} />
                    </TableCell>
                    <TableCell width="status">
                      <ClientStatusBadge status={client.status} />
                    </TableCell>
                    <td className="register-actions-cell">{rowActions(client)}</td>
                  </TableRow>
                ))}
              </tbody>
            </DataTable>
          </div>
        </>
      )}

      <div className="register-footer">
        {selection.someSelected ? (
          <span className="register-dialog-note">{selection.selected.size} selected</span>
        ) : null}
        <RowsPerPage value={rowsShown} onChange={setRowsShown} />
        <RegisterPagination page={page.page} hasMore={page.hasMore} />
      </div>
    </div>
  );
}
