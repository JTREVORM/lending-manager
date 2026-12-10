'use client';

/**
 * Cloud replacement for the client directory (aliased in vite/tsconfig).
 * Same data, filters and pagination as the original, plus the approved
 * register controls: selection, sorting, rows shown, export, import preview,
 * more filters and per-row actions linked to existing pages.
 */
import { RowLink } from '@/components/ui/row-link';
import { Eye, Pencil, SearchX, UserCog, UserPlus } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';

import { DataTable, TableCell, TableHead, TableLead, TableRow } from '@/components/ui/data-table';
import { RegisterCount, RegisterFilters, RegisterPagination } from '@/components/ui/register';
import { EmptyState } from '@/components/ui/states';
import { ClientStatusBadge } from '@/components/clients/client-status-badge';
import { CLIENT_STATUSES, CLIENT_STATUS_LABELS } from '@/lib/domain/client';
import type { ClientPage, ClientSummary } from '@/lib/data/clients';
import { DateValue, PhoneValue } from '@/components/ui/data-value';

import { clientActions, clientLoginAction } from './register-actions';
import {
  ActionMenu,
  IconAction,
  RowsPerPage,
  SortButton,
  downloadCsv,
  nextSort,
  sortRows,
  toCsv,
  useRegisterPermissions,
  useSelection,
  type SortState,
} from './register-toolkit';
import { RegisterToolsBar } from './register-tools-bar';

type ClientSortKey = 'number' | 'name' | 'phone' | 'registered' | 'status';

function sortValue(c: ClientSummary, key: ClientSortKey): string {
  switch (key) {
    case 'number':
      return c.clientNumber;
    case 'name':
      return c.fullName;
    case 'phone':
      return c.phone;
    case 'registered':
      return c.registeredAt;
    case 'status':
      return c.status;
  }
}

export function ClientDirectory({
  page,
  filter,
}: {
  readonly page: ClientPage;
  readonly filter: { readonly query: string; readonly status: string };
}) {
  const filtered = filter.query !== '' || filter.status !== '';
  const permissions = useRegisterPermissions() ?? new Set<string>();
  const [sort, setSort] = useState<SortState<ClientSortKey>>(null);
  const [rowsShown, setRowsShown] = useState(20);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [login, setLogin] = useState<'' | 'yes' | 'no'>('');

  const predicate = useCallback(
    (c: ClientSummary) => {
      const day = c.registeredAt.slice(0, 10);
      if (from !== '' && day < from) return false;
      if (to !== '' && day > to) return false;
      if (login === 'yes' && !c.hasPortalLogin) return false;
      if (login === 'no' && c.hasPortalLogin) return false;
      return true;
    },
    [from, to, login],
  );
  const visible = useMemo(
    () => sortRows(page.clients.filter(predicate), sort, sortValue).slice(0, rowsShown),
    [page.clients, predicate, sort, rowsShown],
  );
  const selection = useSelection(visible.map((c) => c.id));
  const activeFilters = [from, to, login].filter((v) => v !== '').length;
  const onSort = (key: ClientSortKey) => setSort((s) => nextSort(s, key));

  function exportClients() {
    const rows = selection.someSelected
      ? visible.filter((c) => selection.selected.has(c.id))
      : visible;
    downloadCsv(
      `clients-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        ['Client number', 'Name', 'Phone', 'Village/area', 'District', 'Status', 'Registered', 'Login account'],
        rows.map((c) => [
          c.clientNumber,
          c.fullName,
          c.phone,
          c.villageArea,
          c.district,
          CLIENT_STATUS_LABELS[c.status],
          c.registeredAt.slice(0, 10),
          c.hasPortalLogin ? 'Yes' : 'No',
        ]),
      ),
    );
  }

  const rowActions = (client: ClientSummary) => {
    const loginAction = clientLoginAction(client, permissions);
    return (
      <div className="register-row-actions">
        <IconAction href={`/clients/${client.id}`} title={`View ${client.fullName}`}>
          <Eye aria-hidden="true" className="size-4" />
        </IconAction>
        <IconAction
          href={`/clients/${client.id}/edit`}
          title={`Edit ${client.fullName}`}
          {...(permissions.has('clients:update') && client.status !== 'archived'
            ? {}
            : { disabledReason: 'You cannot edit this client' })}
        >
          <Pencil aria-hidden="true" className="size-4" />
        </IconAction>
        {loginAction !== null ? (
          <IconAction href={loginAction.href} title={`${loginAction.label} for ${client.fullName}`}>
            {client.hasPortalLogin ? (
              <UserCog aria-hidden="true" className="size-4" />
            ) : (
              <UserPlus aria-hidden="true" className="size-4" />
            )}
          </IconAction>
        ) : null}
        <ActionMenu label={client.fullName} actions={clientActions(client, permissions)} />
      </div>
    );
  };

  const checkbox = (client: ClientSummary) => (
    <input
      type="checkbox"
      className="register-check"
      checked={selection.selected.has(client.id)}
      onChange={() => selection.toggle(client.id)}
      aria-label={`Select ${client.fullName}`}
    />
  );

  return (
    <div className="min-w-0 space-y-4">
      <RegisterToolsBar
        importSpec={{
          title: 'Import Clients',
          required: ['full_name', 'phone', 'sex', 'date_of_birth', 'village_area', 'district', 'occupation'],
          duplicateColumn: 'phone',
          existing: new Set(page.clients.map((c) => c.phone.replace(/\s+/g, ''))),
          unavailable:
            'Saving imported clients needs a bulk client import service, which this system does not have yet. Register each client on the New Client page.',
        }}
        onExport={exportClients}
        exportLabel="Export selected clients, or the clients shown, as CSV"
        activeFilters={activeFilters}
        filters={
          <div className="register-more-filters">
            <label>
              Registered from
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              Registered to
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <label>
              Login account
              <select value={login} onChange={(e) => setLogin(e.target.value as '' | 'yes' | 'no')}>
                <option value="">Any</option>
                <option value="yes">Has login account</option>
                <option value="no">No login account</option>
              </select>
            </label>
            <p className="register-dialog-note">
              These filters narrow the records on this page. Branch and profile completion
              are not recorded on client records, so they cannot be filtered.
            </p>
            {activeFilters > 0 ? (
              <button
                type="button"
                className="register-tool"
                onClick={() => {
                  setFrom('');
                  setTo('');
                  setLogin('');
                }}
              >
                Clear filters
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
              ...CLIENT_STATUSES.map((status) => ({ value: status, label: CLIENT_STATUS_LABELS[status] })),
            ],
          },
        ]}
        summary={
          <RegisterCount shown={page.clients.length} page={page.page} hasMore={page.hasMore} noun="client" />
        }
      />

      {visible.length === 0 ? (
        <EmptyState
          icon={filtered || activeFilters > 0 ? SearchX : UserPlus}
          title={filtered || activeFilters > 0 ? 'No clients match this search' : 'No clients registered yet'}
          description={
            filtered || activeFilters > 0
              ? 'Try a shorter search, or clear the filters.'
              : 'Register the first client to get started.'
          }
          {...(filtered || activeFilters > 0 ? {} : { action: { href: '/clients/new', label: 'Register a client' } })}
        />
      ) : (
        <>
          <ul className="space-y-3 md:hidden">
            {visible.map((client) => (
              <li key={client.id} className="record-surface rounded-lg p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    {checkbox(client)}
                    <RowLink href={`/clients/${client.id}`} className="min-w-0">
                      <p className="text-text font-medium break-words">{client.fullName}</p>
                      <p className="text-text-muted font-mono text-sm">{client.clientNumber}</p>
                    </RowLink>
                  </div>
                  <ClientStatusBadge status={client.status} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  <div className="min-w-0">
                    <dt className="text-text-muted">Phone</dt>
                    <dd className="text-text"><PhoneValue value={client.phone} /></dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-text-muted">Location</dt>
                    <dd className="text-text break-words">{client.villageArea}, {client.district}</dd>
                  </div>
                </dl>
                <div className="mt-3 flex justify-end">{rowActions(client)}</div>
              </li>
            ))}
          </ul>

          <div className="hidden min-w-0 md:block">
            <DataTable caption="Client directory, newest registration first">
              <thead>
                <tr>
                  <th scope="col" className="register-check-cell">
                    <input
                      type="checkbox"
                      className="register-check"
                      checked={selection.allSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = selection.someSelected && !selection.allSelected;
                      }}
                      onChange={selection.toggleAll}
                      aria-label="Select all clients on this page"
                    />
                  </th>
                  <TableHead width="ref"><SortButton label="Client number" column="number" sort={sort} onSort={onSort} /></TableHead>
                  <TableHead width="name-wide"><SortButton label="Name" column="name" sort={sort} onSort={onSort} /></TableHead>
                  <TableHead width="phone"><SortButton label="Phone" column="phone" sort={sort} onSort={onSort} /></TableHead>
                  <TableHead width="place" hideBelow="lg">Location</TableHead>
                  <TableHead width="date" hideBelow="lg"><SortButton label="Registered" column="registered" sort={sort} onSort={onSort} /></TableHead>
                  <TableHead width="status"><SortButton label="Status" column="status" sort={sort} onSort={onSort} /></TableHead>
                  <th scope="col" className="register-actions-head">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((client) => (
                  <TableRow key={client.id}>
                    <td className="register-check-cell">{checkbox(client)}</td>
                    <TableCell width="ref" className="font-mono">
                      <RowLink href={`/clients/${client.id}`} className="text-accent underline-offset-2 hover:underline">
                        {client.clientNumber}
                      </RowLink>
                    </TableCell>
                    <TableCell width="name-wide" wrap="wrap"><TableLead primary={client.fullName} /></TableCell>
                    <TableCell width="phone" className="text-text-muted"><PhoneValue value={client.phone} /></TableCell>
                    <TableCell width="place" wrap="clamp" hideBelow="lg" title={`${client.villageArea}, ${client.district}`} className="text-text-muted">
                      {client.villageArea}, {client.district}
                    </TableCell>
                    <TableCell width="date" hideBelow="lg" className="text-text-muted"><DateValue value={client.registeredAt} /></TableCell>
                    <TableCell width="status"><ClientStatusBadge status={client.status} /></TableCell>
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
