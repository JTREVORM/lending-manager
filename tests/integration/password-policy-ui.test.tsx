import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ChangePasswordForm } from '@/components/auth/change-password-form';
import { CreateStaffForm } from '@/components/users/create-staff-form';

/**
 * The live password validation, as the Lovable design specifies it.
 *
 * Three requirements under the field, each ticking green the moment it is
 * satisfied and reverting when it stops; a matching indicator on the
 * confirmation box; and a submit button that stays disabled until there is
 * nothing left to refuse.
 *
 * The Server Action modules are stubbed: they are `'use server'` modules
 * reaching the privileged Supabase client, which carries `import
 * 'server-only'` and correctly refuses to load in a client-component graph.
 * What is under test here is the markup the form produces as it is typed into.
 */
vi.mock('next/navigation', () => ({
  usePathname: () => '/account/password',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock('@/lib/auth/actions', () => ({ changePasswordAction: vi.fn() }));

vi.mock('@/lib/auth/admin-actions', () => ({
  createStaffUserAction: vi.fn(),
  resetUserPasswordAction: vi.fn(),
  assignRoleAction: vi.fn(),
  revokeRoleAction: vi.fn(),
  setUserStatusAction: vi.fn(),
}));

/** The three lines, read off the list by their accessible names. */
function requirements() {
  const list = screen.getByRole('list', { name: 'Password requirements' });
  return Object.fromEntries(
    within(list)
      .getAllByRole('listitem')
      .map((item) => [
        item.textContent?.replace(/^(Met: |Not yet met: )/, '') ?? '',
        item.textContent?.startsWith('Met: ') ?? false,
      ]),
  );
}

describe('the requirements list on the change-password form', () => {
  it('shows the three approved requirements and nothing else', () => {
    render(<ChangePasswordForm />);

    expect(Object.keys(requirements())).toEqual([
      'At least 6 characters',
      'At least 1 number',
      'At least 1 special character',
    ]);
  });

  it('starts with every requirement unmet', () => {
    render(<ChangePasswordForm />);

    expect(Object.values(requirements())).toEqual([false, false, false]);
  });

  it('ticks each requirement as soon as it is satisfied, and only that one', async () => {
    const user = userEvent.setup();
    render(<ChangePasswordForm />);
    const field = screen.getByLabelText(/New password/);

    await user.type(field, 'abcdef');
    expect(requirements()).toEqual({
      'At least 6 characters': true,
      'At least 1 number': false,
      'At least 1 special character': false,
    });

    await user.type(field, '1');
    expect(requirements()['At least 1 number']).toBe(true);
    expect(requirements()['At least 1 special character']).toBe(false);

    await user.type(field, '!');
    expect(Object.values(requirements())).toEqual([true, true, true]);
  });

  it('reverts a requirement when what satisfied it is deleted', async () => {
    const user = userEvent.setup();
    render(<ChangePasswordForm />);
    const field = screen.getByLabelText(/New password/);

    await user.type(field, 'abcde1!');
    expect(Object.values(requirements())).toEqual([true, true, true]);

    await user.type(field, '{Backspace}');
    expect(requirements()['At least 1 special character']).toBe(false);

    await user.type(field, '{Backspace}');
    expect(requirements()['At least 1 number']).toBe(false);

    await user.clear(field);
    await user.type(field, 'abc1!');
    expect(requirements()['At least 6 characters']).toBe(false);
  });

  it('asks for no uppercase or lowercase letter', async () => {
    const user = userEvent.setup();
    render(<ChangePasswordForm />);

    await user.type(screen.getByLabelText(/New password/), 'abcd1!');
    expect(Object.values(requirements())).toEqual([true, true, true]);
  });
});

describe('the confirmation indicator', () => {
  it('says nothing until the confirmation box has something in it', async () => {
    const user = userEvent.setup();
    render(<ChangePasswordForm />);

    await user.type(screen.getByLabelText(/New password/), 'abcd1!');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('reports a mismatch while typing and a match once the two are equal', async () => {
    const user = userEvent.setup();
    render(<ChangePasswordForm />);

    await user.type(screen.getByLabelText(/New password/), 'abcd1!');
    const confirm = screen.getByLabelText(/Confirm new password/);

    await user.type(confirm, 'abcd1');
    expect(screen.getByRole('status')).toHaveTextContent(
      'The two passwords do not match',
    );

    await user.type(confirm, '!');
    expect(screen.getByRole('status')).toHaveTextContent('The two passwords match');
  });
});

describe('submission stays disabled until the policy is met', () => {
  it('disables the change-password button until every rule, the confirmation and the current password are in place', async () => {
    const user = userEvent.setup();
    render(<ChangePasswordForm />);

    const submit = screen.getByRole('button', { name: 'Change password' });
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText(/New password/), 'abcd1!');
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText(/Confirm new password/), 'abcd1!');
    // Still nothing in the current-password box.
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText(/Current password/), 'Old1!!');
    expect(submit).toBeEnabled();
  });

  it('disables it again when the new password repeats the current one', async () => {
    const user = userEvent.setup();
    render(<ChangePasswordForm />);

    await user.type(screen.getByLabelText(/Current password/), 'abcd1!');
    await user.type(screen.getByLabelText(/New password/), 'abcd1!');
    await user.type(screen.getByLabelText(/Confirm new password/), 'abcd1!');

    expect(screen.getByRole('button', { name: 'Change password' })).toBeDisabled();
    expect(screen.getByText('Different from your current password')).toBeInTheDocument();
  });
});

describe('a temporary password is held to the same policy, live', () => {
  it('shows the same three requirements on staff registration and gates the button on them', async () => {
    const user = userEvent.setup();
    render(<CreateStaffForm assignableRoles={['manager']} />);

    const submit = screen.getByRole('button', { name: 'Create staff account' });
    expect(submit).toBeDisabled();
    expect(Object.keys(requirements())).toEqual([
      'At least 6 characters',
      'At least 1 number',
      'At least 1 special character',
    ]);

    await user.type(screen.getByLabelText(/Temporary password/), 'abcdef');
    expect(submit).toBeDisabled();

    await user.type(screen.getByLabelText(/Temporary password/), '1!');
    expect(Object.values(requirements())).toEqual([true, true, true]);
    expect(submit).toBeEnabled();
  });
});
