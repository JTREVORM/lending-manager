import type { SVGProps } from 'react';
import { ChartNoAxesCombined, CreditCard, ShieldCheck } from 'lucide-react';

import { SignInForm } from '@/components/auth/sign-in-form';
import { CompanyLogo } from '@/components/brand/company-logo';
import { Alert } from '@/components/ui/alert';
import { COMPANY_DEFAULTS } from '@/config/defaults';
import { safeNextPath } from '@/lib/auth/routing';

export const metadata = { title: 'Sign in' };
export const dynamic = 'force-dynamic';

const REASONS = {
  no_active_profile: 'Your account is not active. Please contact your administrator.',
  no_roles:
    'Your account has not been given a role yet. Please contact your administrator.',
};

function StackedCoins(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" {...props}>
      <ellipse cx="21" cy="7" rx="9" ry="4" />
      <ellipse cx="10" cy="17" rx="8" ry="4" />
      <path d="M12 7v6 M30 7v17c0 3-7 5-13 3 M30 12c0 3-7 5-13 3 M30 18c0 2-6 4-12 4" />
      <path d="M2 17v8a8 4 0 0 0 16 0v-8 M2 21a8 4 0 0 0 16 0" />
    </svg>
  );
}

const SERVICES = [
  { title: 'Flexible lending solutions', icon: StackedCoins },
  { title: 'Convenient financial services', icon: CreditCard },
  { title: 'Supporting business growth', icon: ChartNoAxesCombined },
];

function BrandRibbon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 450 162"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-0 -bottom-px h-16 w-full md:h-40"
    >
      <defs>
        <linearGradient id="gold">
          <stop stopColor="#a76311" />
          <stop offset=".5" stopColor="#dca137" />
          <stop offset=".86" stopColor="#ffe595" />
          <stop offset="1" stopColor="#edb442" />
        </linearGradient>
      </defs>
      <g className="hidden md:block">
        <path fill="#073f79" d="M0 128 Q180 90 340 90 Q152 104 0 137Z" />
        <path fill="#05386c" d="M0 131 Q123 102 269 109 L103 162 H0Z" />
        <path fill="#094581" d="M48 162 Q323 100 450 0 V75 L164 162Z" />
        <path fill="url(#gold)" d="M49 162 Q291 146 450 48 V98 Q238 166 49 162Z" />
      </g>
      <g className="md:hidden">
        <path fill="url(#gold)" d="M180 133 Q315 132 450 15 V162 H180Z" />
        <path fill="white" d="M0 162 V155 C22 57 144 128 221 126 S365 89 450 79 V162Z" />
      </g>
    </svg>
  );
}

function BrandPanel() {
  // Anonymous visitors cannot read company_settings. Use the official local defaults.
  const { companyName, logoPath, tagline } = COMPANY_DEFAULTS;
  return (
    <header className="relative bg-[#032e5b] px-5 pt-[clamp(1.5rem,5svh,4rem)] pb-11 text-center text-white md:pt-12 md:pr-5 md:pb-28 md:pl-[clamp(2rem,5vw,3.25rem)] md:text-left max-md:[@media(max-height:740px)]:pt-5 md:[@media(max-height:755px)]:pt-9 md:[@media(max-height:755px)]:pb-24">
      <BrandRibbon />
      <div className="relative flex flex-col items-center gap-2 md:flex-row md:gap-4">
        <CompanyLogo companyName={companyName} logoPath={logoPath} size="mark" />
        <div>
          <p className="mx-auto max-w-[13em] text-xl leading-[1.14] font-extrabold tracking-tight uppercase md:mx-0 md:text-[clamp(1.2rem,2.45vw,1.5rem)]">
            {companyName}
          </p>
          <p className="mt-1 text-sm tracking-tight lg:text-base">{tagline}</p>
        </div>
      </div>
      <div className="mx-auto mt-5 h-1 w-14 rounded-full bg-[#ffcb65] md:mx-0 md:mt-9 md:h-1.5 md:w-[4.5rem]" />
      <div className="relative mt-7 hidden md:block">
        <p className="text-[clamp(2rem,4.2vw,2.75rem)] leading-[1.08] font-bold tracking-[-0.035em]">
          Your growth. <span className="block text-[#ffcb65]">Our commitment.</span>
        </p>
        <p className="mt-5 max-w-[21em] text-base leading-[1.4] tracking-tight lg:text-lg">
          Providing financial solutions that support individuals, entrepreneurs and
          growing businesses.
        </p>
        <ul className="mt-8 space-y-3">
          {SERVICES.map(({ title, icon: Icon }) => (
            <li
              key={title}
              className="flex items-center gap-4 font-medium tracking-tight lg:text-lg"
            >
              <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#104476] text-[#ffce66] lg:size-[3.25rem]">
                <Icon aria-hidden="true" className="size-7 lg:size-8" strokeWidth={1.7} />
              </span>
              {title}
            </li>
          ))}
        </ul>
      </div>
    </header>
  );
}

export default async function LoginPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { reason, next } = await searchParams;
  const reasonMessage =
    typeof reason === 'string' && Object.hasOwn(REASONS, reason)
      ? REASONS[reason as keyof typeof REASONS]
      : undefined;
  const destination = safeNextPath(typeof next === 'string' ? next : undefined);

  return (
    <main className="grid min-h-dvh place-items-center bg-[#f3f6fb] text-[#0a2344] min-[34rem]:p-4">
      <div className="grid min-h-dvh w-full max-w-full grid-rows-[auto_1fr] overflow-hidden bg-white min-[34rem]:min-h-0 min-[34rem]:max-w-lg min-[34rem]:rounded-2xl min-[34rem]:shadow-[0_10px_34px_#16345718] min-[34rem]:ring-1 min-[34rem]:ring-slate-200 md:max-w-[58.5rem] md:grid-cols-[51.3%_48.7%] md:grid-rows-1">
        <BrandPanel />
        <section className="flex min-w-0 flex-col justify-center px-[6.5%] pt-1 pb-7 sm:px-9 md:px-[8%] md:pt-14 md:[@media(max-height:755px)]:pt-10">
          <div className="my-auto">
            <div className="mb-7 text-center md:mb-10 md:pl-2 md:text-left max-md:[@media(max-height:740px)]:mb-5">
              <h1 className="text-[1.875rem] leading-tight font-bold tracking-[-0.035em] lg:text-[2.5rem]">
                Welcome back
              </h1>
              <p className="mt-1 text-base tracking-tight text-slate-700 lg:text-xl">
                Sign in to access your account.
              </p>
            </div>
            {reasonMessage && (
              <Alert tone="warning" className="mb-4">
                {reasonMessage}
              </Alert>
            )}
            <SignInForm next={destination ?? undefined} />
            <p className="mt-5 text-center text-[0.9375rem] leading-snug tracking-tight text-balance text-slate-700 md:text-left md:text-wrap lg:text-base">
              Forgot your password? Contact your administrator for assistance.
            </p>
          </div>
          <footer className="mt-5 text-center text-slate-700 md:mt-8 md:[@media(max-height:755px)]:mt-5">
            <p className="flex items-center justify-center gap-3 border-y border-slate-200 py-4 text-sm tracking-tight md:border-b-0 md:py-6 lg:text-[0.9375rem]">
              <ShieldCheck
                aria-hidden="true"
                className="size-6 shrink-0 text-[#0a2344] md:size-7"
                strokeWidth={1.7}
              />
              Secure access to your financial account.
            </p>
            <p className="mt-3 text-[0.8125rem] leading-snug tracking-tight md:mt-5">
              © {new Date().getFullYear()} {COMPANY_DEFAULTS.companyName}.{' '}
              <span className="block lg:inline">All rights reserved.</span>
            </p>
          </footer>
        </section>
      </div>
    </main>
  );
}
