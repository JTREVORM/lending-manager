/**
 * What a client import file looks like.
 *
 * Separate from the action because the dialog that reads the file needs these
 * in the browser, and a `'use server'` module may only export async functions.
 */

/** The columns a row must carry, in the header's own spelling. */
export const CLIENT_IMPORT_COLUMNS = [
  'full_name',
  'phone',
  'sex',
  'date_of_birth',
  'village_area',
  'district',
  'occupation',
] as const;

/**
 * The columns written when present.
 *
 * `nin` is deliberately absent. Writing a national identification number
 * requires `clients:view_nin`, which the officers who register clients do not
 * all hold, and a spreadsheet passing through several hands is the wrong place
 * for one. It is added on the client's own page, by someone who may see it.
 */
export const CLIENT_IMPORT_OPTIONAL_COLUMNS = [
  'alternative_phone',
  'business_type',
  'notes',
] as const;

/**
 * How many rows one import may carry.
 *
 * Each row is its own registration inside one request, so this is what keeps
 * the request within its time budget rather than a view about how many clients
 * a business may register. A larger file is imported in parts, and the second
 * part's repeats are caught by the phone-number check.
 */
export const CLIENT_IMPORT_MAX_ROWS = 200;

export interface ClientImportRowOutcome {
  /** The row's line in the file, counting the header as line 1. */
  readonly line: number;
  readonly name: string;
  readonly ok: boolean;
  readonly message?: string;
}

export interface ClientImportResult {
  readonly ok: boolean;
  readonly message: string;
  readonly created: number;
  readonly refused: number;
  readonly rows: readonly ClientImportRowOutcome[];
}
