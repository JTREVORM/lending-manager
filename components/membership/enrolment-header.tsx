import { BadgeCheck, UserRoundPlus } from 'lucide-react';

export function EnrolmentHeader({ selecting = false }: { readonly selecting?: boolean }) {
  return (
    <header className="relative isolate overflow-hidden rounded-xl bg-[linear-gradient(115deg,#082650,#0b4394_56%,#086bd1)] px-4 py-3.5 text-white shadow-sm sm:px-6">
      {selecting ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
        >
          <div className="absolute -right-28 -bottom-24 h-48 w-[55%] -rotate-12 rounded-[100%] border-t-[18px] border-blue-400/60 bg-[#0963c3]" />
          <div className="absolute -right-28 -bottom-32 h-44 w-[47%] -rotate-12 rounded-[100%] bg-[linear-gradient(140deg,#1684dc_44%,#ffbf29_60%)]" />
        </div>
      ) : (
        <UserRoundPlus
          aria-hidden="true"
          className="absolute top-1/2 right-6 -z-10 hidden size-24 -translate-y-1/2 text-white/12 sm:block"
        />
      )}
      <div className="flex min-w-0 items-center gap-5 sm:gap-7">
        {selecting ? (
          <div
            aria-hidden="true"
            className="hidden shrink-0 border-r border-white/40 pr-7 sm:block"
          >
            <div className="flex size-13 items-center justify-center rounded-xl border border-white/35 bg-gradient-to-br from-white/35 to-white/10">
              <UserRoundPlus className="size-8" />
            </div>
          </div>
        ) : null}
        <div className="min-w-0">
          <span className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-[#17447b] px-2.5 py-0.5 text-xs font-medium">
            <BadgeCheck aria-hidden="true" className="size-3.5 text-amber-300" />
            Member Register
          </span>
          <h1 className="text-2xl leading-tight font-bold tracking-tight sm:text-[28px]">
            Enrol a Member
          </h1>
          <p className="mt-1 text-[13px] leading-snug text-white">
            {selecting
              ? 'Select a client to register them as a POLYTOS member.'
              : 'Record the signatory, witness, payment and initial savings details.'}
          </p>
        </div>
      </div>
    </header>
  );
}
