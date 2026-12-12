'use client';

import { Lock, Phone } from 'lucide-react';
import { useActionState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { PasswordInput } from '@/components/ui/password-input';
import { signInAction, type ActionResult } from '@/lib/auth/actions';

// Keep the touch-friendly sizes on desktop as well as mobile.
const control = {
  required: true,
  hideRequiredIndicator: true,
  labelClassName:
    'text-inherit leading-5 font-bold tracking-tight md:text-base md:text-inherit md:font-bold',
  className:
    'min-h-12 rounded-[10px] md:pl-14 md:pr-12 py-2.5 placeholder:text-slate-600 md:min-h-[3.375rem] md:rounded-[10px] md:text-[1.0625rem]',
};

export function SignInForm({ next }: { readonly next?: string }) {
  const [state, formAction, pending] = useActionState<ActionResult | undefined, FormData>(
    signInAction,
    undefined,
  );

  return (
    <form
      action={formAction}
      className="space-y-5 md:space-y-6 [&_button_svg]:size-5 [&_button_svg]:text-[#0a2344] max-md:[@media(max-height:740px)]:space-y-4"
      noValidate
    >
      {/* The server action checks this destination again before redirecting. */}
      {next !== undefined ? <input type="hidden" name="next" value={next} /> : null}
      {!pending && state?.ok === false && state.message !== undefined ? (
        <Alert tone="danger">{state.message}</Alert>
      ) : null}

      <Field
        {...control}
        label="Phone number"
        name="identifier"
        type="tel"
        inputMode="tel"
        autoComplete="username"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder="0772 123 456"
        leadingIcon={<Phone className="size-5" />}
        error={state?.fieldErrors?.identifier?.[0]}
        disabled={pending}
      />

      <PasswordInput
        {...control}
        label="Password"
        name="password"
        autoComplete="current-password"
        placeholder="Enter your password"
        leadingIcon={<Lock className="size-5" />}
        error={state?.fieldErrors?.password?.[0]}
        disabled={pending}
      />

      <Button
        type="submit"
        size="lg"
        loading={pending}
        className="min-h-12 w-full rounded-[10px] bg-[#00386e] text-lg font-bold hover:bg-[#032e5b] md:min-h-[3.25rem] md:text-xl"
      >
        {pending ? 'Signing in…' : 'Sign In'}
      </Button>
    </form>
  );
}
