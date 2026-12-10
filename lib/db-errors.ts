/**
 * Translate PostgreSQL / PostgREST failures into the application error
 * taxonomy, without ever letting the raw database message reach a user.
 *
 * Supabase returns `PostgrestError` objects whose `message`, `details` and
 * `hint` routinely contain table names, column names, constraint names and
 * fragments of SQL. Those are useful in a log and dangerous in a browser, so
 * everything goes through here: the original is attached as `cause` (logged)
 * and the user gets a sentence written for them.
 *
 * SQLSTATE reference: https://www.postgresql.org/docs/current/errcodes-appendix.html
 */

import {
  AuthorizationError,
  BusinessRuleError,
  ConflictError,
  DatabaseError,
  NotFoundError,
  SeparationOfDutiesError,
  ValidationError,
  type AppError,
} from './errors';

/** The error shape `@supabase/supabase-js` returns from PostgREST calls. */
export interface PostgresErrorLike {
  readonly code?: string | null;
  readonly message?: string | null;
  readonly details?: string | null;
  readonly hint?: string | null;
}

const SQLSTATE = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  /**
   * `ON DELETE RESTRICT` / `ON UPDATE RESTRICT`, which PostgreSQL 18 reports
   * under its own code where 17 and earlier reported `23503`. Both mean the
   * same thing to a user — a linked record is still in use — so both map to
   * the same message. Listed separately rather than merged because the server
   * version decides which one arrives, and a reader needs to know why there
   * are two.
   */
  RESTRICT_VIOLATION: '23001',
  NOT_NULL_VIOLATION: '23502',
  CHECK_VIOLATION: '23514',
  EXCLUSION_VIOLATION: '23P01',
  INSUFFICIENT_PRIVILEGE: '42501',
  /**
   * This schema's own code for a separation-of-duties refusal: the caller
   * holds the capability, and is refused because they are the one who
   * recorded the work. Raised by the fourteen maker-checker guards, and by
   * nothing else. Migration `20261121000100` explains why it is `SD001` and
   * not `42501`, `P0001`, or anything in PostgREST's reserved `PT` class.
   */
  SEPARATION_OF_DUTIES: 'SD001',
  SERIALIZATION_FAILURE: '40001',
  DEADLOCK_DETECTED: '40P01',
  RAISE_EXCEPTION: 'P0001',
  NO_DATA_FOUND: 'P0002',
} as const;

/** PostgREST's own codes, which are not SQLSTATEs. */
const POSTGREST = {
  /** `.single()` matched zero rows. */
  NO_ROWS: 'PGRST116',
} as const;

function isPostgresErrorLike(value: unknown): value is PostgresErrorLike {
  return typeof value === 'object' && value !== null;
}

/**
 * Options for a single call.
 *
 * `surfaceRefusal` opts one call site into showing the database's own
 * sentence for a deliberate `P0001` refusal. See the `RAISE_EXCEPTION` branch
 * below for when that is the right thing to do and when it is not.
 */
export interface MapDatabaseErrorOptions {
  readonly surfaceRefusal?: boolean;
}

/**
 * The longest database refusal this module will repeat to a user.
 *
 * A sentence written for staff is short. Anything longer is a sign the text
 * was not written for a screen, so it falls back to the generic sentence
 * rather than filling a counter clerk's screen with prose.
 */
const MAX_SURFACED_REFUSAL = 400;

/**
 * Strip a refusal down to what can safely go on a screen.
 *
 * Whitespace is collapsed, because a multi-line message is a developer's
 * message. Returns `null` when there is nothing fit to show, and the caller
 * falls back to the generic sentence.
 */
function surfacedRefusal(message: string | null | undefined): string | null {
  if (typeof message !== 'string') return null;

  const collapsed = message.replace(/\s+/g, ' ').trim();

  if (collapsed === '' || collapsed.length > MAX_SURFACED_REFUSAL) return null;

  return collapsed;
}

/**
 * Map a database failure to an `AppError`.
 *
 * `resourceLabel` is a human phrase used in the user-facing message, e.g.
 * `'client'` produces "That client already exists." Keep it a plain noun — it
 * is shown to staff, so never pass a table name.
 */
export function mapDatabaseError(
  error: unknown,
  resourceLabel = 'record',
  options: MapDatabaseErrorOptions = {},
): AppError {
  if (!isPostgresErrorLike(error)) {
    return new DatabaseError('Unrecognised database failure.', { cause: error });
  }

  const code = typeof error.code === 'string' ? error.code : '';

  // Context is logged, never returned. Deliberately excludes `message`,
  // `details` and `hint`, which can embed row values and therefore PII.
  const context = { sqlstate: code, resource: resourceLabel } as const;

  switch (code) {
    case SQLSTATE.UNIQUE_VIOLATION:
      return new ConflictError(`Unique constraint violated on ${resourceLabel}.`, {
        userMessage: `That ${resourceLabel} already exists.`,
        cause: error,
        context,
      });

    case SQLSTATE.FOREIGN_KEY_VIOLATION:
    case SQLSTATE.RESTRICT_VIOLATION:
      return new ValidationError(
        `Foreign key violated on ${resourceLabel}.`,
        {},
        {
          userMessage:
            'A linked record is missing or still in use. Please check your selection.',
          cause: error,
          context,
        },
      );

    case SQLSTATE.NOT_NULL_VIOLATION:
      return new ValidationError(
        `Required column missing on ${resourceLabel}.`,
        {},
        {
          userMessage: 'A required field is missing. Please complete the form.',
          cause: error,
          context,
        },
      );

    case SQLSTATE.CHECK_VIOLATION:
    case SQLSTATE.EXCLUSION_VIOLATION:
      return new BusinessRuleError(
        `The ${resourceLabel} does not satisfy the rules configured for it.`,
        { cause: error, context },
      );

    case SQLSTATE.SEPARATION_OF_DUTIES:
      // The caller holds the capability. They are refused because they
      // recorded the thing they are trying to check, and somebody else has
      // to check it. Distinct from the case below, which is a capability or
      // RLS denial and reads "you do not have permission".
      //
      // The database's own sentence is better written than most, but it can
      // carry a record number — `verify_member_beneficiary` interpolates a
      // beneficiary number into it — so it is kept as `cause`, for the log,
      // and never shown. `SeparationOfDutiesError` holds the sentence a
      // person reads and does not let it be overridden.
      //
      // Deliberately no resource label in the message, unlike every other
      // branch here. These handlers return `.message` to the screen, so a
      // label would be read by an officer as part of the sentence — "on
      // record" was half of what made the old one confusing. `context`
      // carries the label for the log, which is where it is useful.
      return new SeparationOfDutiesError(undefined, { cause: error, context });

    case SQLSTATE.INSUFFICIENT_PRIVILEGE:
      // Also what a Row Level Security denial on a write looks like.
      //
      // Still means what it has always meant, and still says so. Before L7
      // the maker-checker guards arrived here too, which is how a Manager who
      // held `deposits:verify` came to be told they lacked privilege; they
      // now raise `SD001` and are handled above. What reaches this branch is
      // a genuine privilege or RLS denial.
      return new AuthorizationError(`Privilege denied on ${resourceLabel}.`, {
        cause: error,
        context,
      });

    case SQLSTATE.SERIALIZATION_FAILURE:
    case SQLSTATE.DEADLOCK_DETECTED:
      return new DatabaseError(`Transaction conflict on ${resourceLabel}.`, {
        userMessage: 'The system was busy. Please try that again.',
        cause: error,
        context,
      });

    case SQLSTATE.RAISE_EXCEPTION: {
      // A deliberate `RAISE EXCEPTION` from one of our own triggers or
      // functions. The text is ours — PostgreSQL never raises `P0001` by
      // itself — but across the whole schema it ranges from a sentence
      // written for a counter clerk to a note written for whoever next reads
      // the migration, so it is not repeated to a user by default.
      //
      // `surfaceRefusal` is how a call site says "on this path it is". The
      // money paths qualify: `post_payment` refuses with sentences aimed at
      // the person holding the borrower's money — which channel needs a
      // reference, that a reference has already been used, what the balance
      // actually is — and every figure in them is already on the screen the
      // refusal lands on.
      //
      // Withholding them is not a safe default, it is an expensive one. On
      // 9 December 2026 a duplicate Airtel reference was reported as
      // "That action is not permitted on this record", and the counter
      // retried the same reference five times over seven minutes because
      // nothing on the screen said what to change. The generic sentence
      // remains the fallback for every call site that has not opted in, and
      // for a refusal too long to have been written for a screen.
      const refusal =
        options.surfaceRefusal === true ? surfacedRefusal(error.message) : null;

      return new BusinessRuleError(
        refusal ?? `That action is not permitted on this ${resourceLabel}.`,
        { cause: error, context },
      );
    }

    case SQLSTATE.NO_DATA_FOUND:
    case POSTGREST.NO_ROWS:
      return new NotFoundError(`No ${resourceLabel} matched.`, {
        userMessage: `That ${resourceLabel} could not be found.`,
        cause: error,
        context,
      });

    default:
      return new DatabaseError(`Database error on ${resourceLabel}.`, {
        cause: error,
        context,
      });
  }
}
