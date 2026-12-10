import { describe, expect, it } from 'vitest';

import { mapDatabaseError } from '@/lib/db-errors';
import {
  AppError,
  AuthenticationError,
  AuthorizationError,
  BusinessRuleError,
  ConfigurationError,
  ConflictError,
  DatabaseError,
  ERROR_CODES,
  NotFoundError,
  SeparationOfDutiesError,
  UnexpectedError,
  ValidationError,
  isAppError,
  normalizeError,
  toPublicError,
} from '@/lib/errors';

describe('error taxonomy', () => {
  it('maps each error class to its code and HTTP status', () => {
    const cases = [
      [new ValidationError(), 'VALIDATION_FAILED', 422],
      [new AuthenticationError(), 'NOT_AUTHENTICATED', 401],
      [new AuthorizationError(), 'NOT_AUTHORIZED', 403],
      [new NotFoundError(), 'NOT_FOUND', 404],
      [new ConflictError(), 'CONFLICT', 409],
      [new SeparationOfDutiesError(), 'SEPARATION_OF_DUTIES', 403],
      [new BusinessRuleError('Below minimum.'), 'BUSINESS_RULE_VIOLATION', 422],
      [new DatabaseError(), 'DATABASE_ERROR', 500],
      [new ConfigurationError('missing'), 'CONFIGURATION_ERROR', 500],
      [new UnexpectedError(), 'UNEXPECTED_ERROR', 500],
    ] as const;

    for (const [error, code, status] of cases) {
      expect(error.code).toBe(code);
      expect(error.httpStatus).toBe(status);
      expect(ERROR_CODES).toContain(error.code);
      expect(error).toBeInstanceOf(AppError);
      expect(error).toBeInstanceOf(Error);
      expect(error.name).toBe(error.constructor.name);
    }
  });

  it('marks anticipated failures operational and bugs not', () => {
    // Monitoring should page on the second group, not the first.
    expect(new ValidationError().isOperational).toBe(true);
    expect(new AuthorizationError().isOperational).toBe(true);
    expect(new BusinessRuleError('x').isOperational).toBe(true);

    expect(new DatabaseError().isOperational).toBe(false);
    expect(new ConfigurationError('x').isOperational).toBe(false);
    expect(new UnexpectedError().isOperational).toBe(false);
  });

  it('retains the cause for logging', () => {
    const cause = new Error('root cause');
    expect(new DatabaseError('failed', { cause }).cause).toBe(cause);
  });
});

describe('user-facing messages', () => {
  it('never leaks the developer message for internal failures', () => {
    const error = new DatabaseError(
      'insert into "profiles" violated constraint "profiles_phone_key"',
    );

    expect(error.toPublic().message).toBe(
      'Something went wrong saving your data. Please try again.',
    );
    expect(error.toPublic().message).not.toContain('profiles');
    expect(error.toPublic().message).not.toContain('constraint');
  });

  it('never leaks a configuration message naming environment variables', () => {
    const error = new ConfigurationError('SUPABASE_SECRET_KEY is not configured.');

    expect(error.toPublic().message).not.toContain('SUPABASE');
    expect(error.toPublic().message).toContain('not configured correctly');
  });

  it('shows business-rule messages verbatim, because they are written for staff', () => {
    const message = 'Loan amount is below the minimum of UGX 100,000.';
    expect(new BusinessRuleError(message).toPublic().message).toBe(message);
  });

  it('omits the cause and the stack from the public projection', () => {
    const error = new DatabaseError('internal', { cause: new Error('secret detail') });
    const serialised = JSON.stringify(error.toPublic());

    expect(serialised).not.toContain('secret detail');
    expect(serialised).not.toContain('stack');
    expect(Object.keys(error.toPublic()).sort()).toEqual(['code', 'message']);
  });
});

describe('ValidationError field errors', () => {
  it('carries field-keyed messages through to the public projection', () => {
    const error = new ValidationError('Invalid.', {
      phone: ['Enter a valid Ugandan phone number.'],
      amount: ['Amount must be a whole number of shillings.'],
    });

    expect(error.toPublic().fieldErrors?.phone).toEqual([
      'Enter a valid Ugandan phone number.',
    ]);
    expect(error.toPublic().code).toBe('VALIDATION_FAILED');
  });
});

describe('normalizeError', () => {
  it('passes an AppError through unchanged', () => {
    const error = new NotFoundError();
    expect(normalizeError(error)).toBe(error);
  });

  it('wraps a plain Error, keeping it as the cause', () => {
    const original = new Error('boom');
    const normalised = normalizeError(original);

    expect(normalised).toBeInstanceOf(UnexpectedError);
    expect(normalised.message).toBe('boom');
    expect(normalised.cause).toBe(original);
  });

  it('wraps a non-error throwable', () => {
    for (const thrown of ['a string', 42, null, undefined, { weird: true }]) {
      const normalised = normalizeError(thrown);
      expect(normalised).toBeInstanceOf(UnexpectedError);
      expect(normalised.message).toBe('Non-error value thrown.');
    }
  });
});

describe('toPublicError', () => {
  it('sanitises anything, including a raw thrown string', () => {
    expect(toPublicError('sb_secret_leak').code).toBe('UNEXPECTED_ERROR');
    expect(toPublicError('sb_secret_leak').message).toBe(
      'Something went wrong. Please try again.',
    );
  });
});

describe('isAppError', () => {
  it('discriminates', () => {
    expect(isAppError(new ValidationError())).toBe(true);
    expect(isAppError(new Error('plain'))).toBe(false);
    expect(isAppError('string')).toBe(false);
  });
});

describe('mapDatabaseError', () => {
  it('maps each SQLSTATE to the right application error', () => {
    const cases = [
      ['23505', ConflictError, 'CONFLICT'],
      ['23503', ValidationError, 'VALIDATION_FAILED'],
      // PostgreSQL 18 reports an `ON DELETE RESTRICT` refusal under its own
      // code rather than as a foreign-key violation. Same thing to a user, so
      // the same error.
      ['23001', ValidationError, 'VALIDATION_FAILED'],
      ['23502', ValidationError, 'VALIDATION_FAILED'],
      ['23514', BusinessRuleError, 'BUSINESS_RULE_VIOLATION'],
      ['23P01', BusinessRuleError, 'BUSINESS_RULE_VIOLATION'],
      ['42501', AuthorizationError, 'NOT_AUTHORIZED'],
      // L7. This schema's own code, raised only by the fourteen
      // maker-checker guards. Deliberately not 42501: the caller holds the
      // capability, so "you do not have permission" would name the wrong
      // cause.
      ['SD001', SeparationOfDutiesError, 'SEPARATION_OF_DUTIES'],
      ['40001', DatabaseError, 'DATABASE_ERROR'],
      ['40P01', DatabaseError, 'DATABASE_ERROR'],
      ['P0001', BusinessRuleError, 'BUSINESS_RULE_VIOLATION'],
      ['P0002', NotFoundError, 'NOT_FOUND'],
      ['PGRST116', NotFoundError, 'NOT_FOUND'],
    ] as const;

    for (const [code, constructor, expectedCode] of cases) {
      const mapped = mapDatabaseError({ code, message: 'raw detail' }, 'client');
      expect(mapped, `SQLSTATE ${code}`).toBeInstanceOf(constructor);
      expect(mapped.code).toBe(expectedCode);
    }
  });

  it('treats a Row Level Security write denial as an authorization failure', () => {
    // 42501 is what an RLS denial on a write looks like from PostgREST.
    expect(mapDatabaseError({ code: '42501' }).code).toBe('NOT_AUTHORIZED');
  });

  describe('a deliberate refusal a call site chose to surface', () => {
    // The 9 December 2026 incident, as a test.
    //
    // An Airtel repayment was refused by `post_payment`'s duplicate-reference
    // rule — the counter had typed the date as the transaction reference, and
    // that reference was already on a payment recorded three minutes earlier.
    // The rule is right. What was wrong is that the Owner was told "That
    // action is not permitted on this record", which names nothing they could
    // change, so the same reference was submitted five more times.
    const duplicateReference = {
      code: 'P0001',
      message:
        'A airtel_money payment with reference 09122026 has already been recorded.',
    };

    it('tells the counter what to change when the call site opts in', () => {
      const mapped = mapDatabaseError(duplicateReference, 'payment', {
        surfaceRefusal: true,
      });

      expect(mapped).toBeInstanceOf(BusinessRuleError);
      expect(mapped.userMessage).toBe(duplicateReference.message);
      expect(mapped.toPublic().message).toContain('09122026');
    });

    it('still says nothing where a call site has not opted in', () => {
      // Every other handler in the application is unchanged, which is what
      // makes this a narrow change rather than a schema-wide disclosure.
      expect(mapDatabaseError(duplicateReference, 'payment').userMessage).toBe(
        'That action is not permitted on this payment.',
      );
      expect(
        mapDatabaseError(duplicateReference, 'payment', { surfaceRefusal: false })
          .userMessage,
      ).toBe('That action is not permitted on this payment.');
    });

    it('falls back to the generic sentence for text not written for a screen', () => {
      const cases = [
        { code: 'P0001' },
        { code: 'P0001', message: '' },
        { code: 'P0001', message: '   ' },
        { code: 'P0001', message: 'x'.repeat(401) },
      ];

      for (const raised of cases) {
        expect(
          mapDatabaseError(raised, 'payment', { surfaceRefusal: true }).userMessage,
          JSON.stringify(raised).slice(0, 40),
        ).toBe('That action is not permitted on this payment.');
      }
    });

    it('collapses whitespace rather than putting a multi-line message on screen', () => {
      const mapped = mapDatabaseError(
        { code: 'P0001', message: '  Loan LN260046 owes\n  nothing further.  ' },
        'payment',
        { surfaceRefusal: true },
      );

      expect(mapped.userMessage).toBe('Loan LN260046 owes nothing further.');
    });

    it('surfaces nothing but the raised sentence — never details or hint', () => {
      const publicShape = JSON.stringify(
        mapDatabaseError(
          {
            ...duplicateReference,
            details: 'Key (payment_method, external_reference)=(airtel_money, 09122026)',
            hint: 'see loan_payments_reference_unique',
          },
          'payment',
          { surfaceRefusal: true },
        ).toPublic(),
      );

      expect(publicShape).not.toContain('external_reference');
      expect(publicShape).not.toContain('loan_payments_reference_unique');
    });

    it('opts in only the refusal, leaving every other SQLSTATE as it was', () => {
      // A privilege denial, a conflict or a transient failure says what it
      // always said: those messages were never written for a screen, and the
      // option does not reach them.
      for (const code of ['42501', '23505', '40001', 'P0002']) {
        const withOption = mapDatabaseError({ code, message: 'raw detail' }, 'payment', {
          surfaceRefusal: true,
        });
        const without = mapDatabaseError({ code, message: 'raw detail' }, 'payment');

        expect(withOption.userMessage, `SQLSTATE ${code}`).toBe(without.userMessage);
        expect(withOption.userMessage).not.toContain('raw detail');
      }
    });
  });

  describe('a separation-of-duties refusal (L7)', () => {
    // `verify_bank_deposit` raises this sentence. It is well written and it
    // still must not be shown: `verify_member_beneficiary` interpolates a
    // beneficiary number into its own, and the rule here is about the class
    // of message, not about whichever one happens to be safe today.
    const raised = {
      code: 'SD001',
      message:
        'You recorded this deposit, so you cannot verify its clearance. ' +
        'A different Manager or Owner must.',
      details: 'deposit_number=BD2601-0004, recorded_by=8f1c…',
      hint: 'see bank_deposits_verifier_not_recorder',
    };

    it('tells staff that a different officer must do it', () => {
      expect(mapDatabaseError(raised, 'deposit').toPublic().message).toBe(
        'A different authorized officer must complete this action. ' +
          'You cannot approve or verify your own work.',
      );
    });

    it('is the message the error class holds, not one assembled here', () => {
      expect(mapDatabaseError(raised, 'deposit').userMessage).toBe(
        SeparationOfDutiesError.USER_MESSAGE,
      );
    });

    it('says the same thing in `message`, because that is what reaches the screen', () => {
      // The assertion that was missing, and the reason the first version of
      // this fix shipped a wrong sentence to a real browser while every unit
      // test here passed.
      //
      // `lib/finance/actions.ts` returns `mapDatabaseError(error).message`,
      // not `userMessage`, from about a dozen handlers. So `message` is the
      // user-facing field on these paths whatever this file's doc comment
      // says, and the L5 journey read "Separation of duties refused this
      // action on record." off the screen — the developer sentence, label and
      // all. It is also why the original defect looked the way it did:
      // `AuthorizationError`'s `message` is "Privilege denied on record."
      const mapped = mapDatabaseError(raised, 'deposit');

      expect(mapped.message).toBe(SeparationOfDutiesError.USER_MESSAGE);
      expect(mapped.message).toBe(mapped.userMessage);
      // And no resource label leaks into it, which "on record" did.
      expect(mapped.message).not.toContain('deposit');
      expect(mapped.message).not.toContain('record');
    });

    it('keeps the resource label for the log instead', () => {
      expect(mapDatabaseError(raised, 'deposit').context?.resource).toBe('deposit');
    });

    it('cannot have its message overridden by a caller', () => {
      // The class sets `userMessage` after the options spread precisely so
      // that a future caller cannot pass database text through. Every other
      // subclass lets a caller override; this one must not.
      const forced = new SeparationOfDutiesError('internal detail', {
        userMessage: 'constraint bank_deposits_verifier_not_recorder violated',
      });

      expect(forced.userMessage).toBe(SeparationOfDutiesError.USER_MESSAGE);
      expect(forced.toPublic().message).not.toContain('constraint');
    });

    it('leaks no schema detail, row value or SQL text', () => {
      const publicShape = JSON.stringify(mapDatabaseError(raised, 'deposit').toPublic());

      expect(publicShape).not.toContain('bank_deposits_verifier_not_recorder');
      expect(publicShape).not.toContain('BD2601-0004');
      expect(publicShape).not.toContain('recorded_by');
      expect(publicShape).not.toContain('8f1c');
      // Nor the database's own sentence, however good it is.
      expect(publicShape).not.toContain('its clearance');
      expect(publicShape).not.toContain('SD001');
    });

    it('keeps the raised sentence for the log, as the cause', () => {
      const mapped = mapDatabaseError(raised, 'deposit');

      expect(mapped.context?.sqlstate).toBe('SD001');
      expect(mapped.cause).toBe(raised);
      expect(JSON.stringify(mapped.context)).not.toContain('BD2601-0004');
    });

    it('is a 403, and not the same error as a privilege denial', () => {
      const duties = mapDatabaseError({ code: 'SD001' }, 'deposit');
      const privilege = mapDatabaseError({ code: '42501' }, 'deposit');

      expect(duties.httpStatus).toBe(403);
      expect(privilege.httpStatus).toBe(403);

      // Same status, different meaning — which is the whole point. A client
      // that needs to tell them apart reads the code, and staff read two
      // different sentences.
      expect(duties.code).not.toBe(privilege.code);
      expect(duties.toPublic().message).not.toBe(privilege.toPublic().message);
      expect(privilege.toPublic().message).toBe('You do not have permission to do this.');
    });
  });

  it('falls back to a generic database error for an unknown code', () => {
    expect(mapDatabaseError({ code: 'XX999' }).code).toBe('DATABASE_ERROR');
    expect(mapDatabaseError({}).code).toBe('DATABASE_ERROR');
    expect(mapDatabaseError(null).code).toBe('DATABASE_ERROR');
    expect(mapDatabaseError('not an object').code).toBe('DATABASE_ERROR');
  });

  it('uses the resource label in the user-facing message', () => {
    expect(mapDatabaseError({ code: '23505' }, 'client').toPublic().message).toBe(
      'That client already exists.',
    );
  });

  it('never exposes the raw message, details or hint', () => {
    const raw = {
      code: '23505',
      message: 'duplicate key value violates unique constraint "profiles_phone_key"',
      details: 'Key (phone)=(+256772123456) already exists.',
      hint: 'check the profiles table',
    };

    const publicShape = JSON.stringify(mapDatabaseError(raw, 'client').toPublic());

    // The row value in `details` is personal data; the constraint name in
    // `message` describes the schema. Neither may reach a browser.
    expect(publicShape).not.toContain('profiles_phone_key');
    expect(publicShape).not.toContain('+256772123456');
    expect(publicShape).not.toContain('unique constraint');
  });

  it('keeps the SQLSTATE in context for logs but not in the user message', () => {
    const mapped = mapDatabaseError({ code: '23505' }, 'client');

    expect(mapped.context?.sqlstate).toBe('23505');
    expect(mapped.toPublic().message).not.toContain('23505');
  });

  it('excludes the raw message from the logged context too', () => {
    // The context is logged. `details` can embed a row value, so it must not
    // be copied in even for diagnostics — the cause carries it instead.
    const mapped = mapDatabaseError(
      { code: '23505', details: 'Key (phone)=(+256772123456) already exists.' },
      'client',
    );

    expect(JSON.stringify(mapped.context)).not.toContain('+256772123456');
  });
});
