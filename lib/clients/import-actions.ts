'use server';

/**
 * Registering several clients from a CSV file.
 *
 * The Lovable design offers an "Import Clients" control on the client
 * register: choose a file, see every row checked against the required columns
 * and against the phone numbers already on the page, then confirm. In the
 * Lovable build the confirm button is permanently disabled, with a sentence
 * saying a bulk import service does not exist.
 *
 * It does not need one. `createClientAction` is the registration this
 * application already performs, and it is the only thing this calls — once per
 * row, in order. So every imported client goes through the same capability
 * check, the same validation, the same client-number allocation and the same
 * audit trail as one typed into the New Client form. There is no second path
 * into the clients table and no bulk insert to review.
 *
 * ## Why each row stands alone
 *
 * A row that fails does not stop the ones after it and does not undo the ones
 * before it. A spreadsheet of two hundred clients will have a bad phone number
 * in it, and the useful answer to that is "a hundred and ninety-nine
 * registered, row 143 refused because the phone number is not a Ugandan
 * mobile" — not "nothing happened, find the mistake". Each row is its own
 * registration in the business sense too: a client number is spent, and
 * rolling that back is not something this system does.
 *
 * The caller shows the per-row outcome, so a partial import is visible rather
 * than implied.
 */
import { requirePermission } from '@/lib/auth/context';
import { toPublicError } from '@/lib/errors';
import { createClientAction } from '@/lib/clients/actions';
import {
  CLIENT_IMPORT_MAX_ROWS,
  type ClientImportResult,
  type ClientImportRowOutcome,
} from '@/lib/clients/import-columns';

const FIELD_OF: Readonly<Record<string, string>> = {
  full_name: 'fullName',
  phone: 'phone',
  sex: 'sex',
  date_of_birth: 'dateOfBirth',
  village_area: 'villageArea',
  district: 'district',
  occupation: 'occupation',
  alternative_phone: 'alternativePhone',
  business_type: 'businessType',
  notes: 'notes',
};

export async function importClientsAction(
  rows: readonly Readonly<Record<string, string>>[],
): Promise<ClientImportResult> {
  // Checked here as well as inside each registration, so a reader without the
  // capability is told before any row is attempted rather than after the first
  // one is refused.
  try {
    await requirePermission('clients:create');
  } catch (error) {
    return {
      ok: false,
      message: toPublicError(error).message,
      created: 0,
      refused: 0,
      rows: [],
    };
  }

  if (rows.length === 0) {
    return {
      ok: false,
      message: 'There was nothing to import.',
      created: 0,
      refused: 0,
      rows: [],
    };
  }

  if (rows.length > CLIENT_IMPORT_MAX_ROWS) {
    return {
      ok: false,
      message: `An import carries at most ${String(CLIENT_IMPORT_MAX_ROWS)} records. Split the file and import it in parts.`,
      created: 0,
      refused: 0,
      rows: [],
    };
  }

  const outcomes: ClientImportRowOutcome[] = [];

  for (const [index, row] of rows.entries()) {
    const form = new FormData();

    for (const [column, value] of Object.entries(row)) {
      const field = FIELD_OF[column];
      if (field === undefined) continue;
      const text = value.trim();
      if (text !== '') form.set(field, text);
    }

    // No imported client gets a login account. Creating one issues a temporary
    // password that has to reach that person, and a spreadsheet column is not
    // a way to deliver one; the officer creates it from the client's own page.
    form.delete('createLogin');

    const name = (row.full_name ?? '').trim();
    const result = await createClientAction(undefined, form);

    outcomes.push({
      line: index + 2,
      name: name === '' ? `Row ${String(index + 2)}` : name,
      ok: result.ok,
      ...(result.ok ? {} : { message: result.message ?? 'The record was refused.' }),
    });
  }

  const created = outcomes.filter((outcome) => outcome.ok).length;
  const refused = outcomes.length - created;

  return {
    ok: created > 0,
    message:
      refused === 0
        ? `${String(created)} ${created === 1 ? 'client' : 'clients'} registered.`
        : `${String(created)} registered, ${String(refused)} refused. The refused rows are listed below; correct them and import those rows again.`,
    created,
    refused,
    rows: outcomes,
  };
}
