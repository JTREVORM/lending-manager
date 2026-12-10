import { isRegisterPageSource } from './register-layout';

/** Navigation and approved register presentation; the authoritative ZIP stays untouched. */
export function polytosPageArchitecture() {
  return {
    name: 'polytos-independent-pages',
    enforce: 'pre' as const,
    transform(code: string, id: string) {
      const file = id.split('?')[0] ?? id;
      if (isRegisterPageSource(file, code)) {
        if (/return\s*\(\s*<>/.test(code)) {
          code = code.replace(/return\s*\(\s*<>([\s\S]*)<\/>(\s*\);)/, 'return (<div data-register-page="" className="min-w-0">$1</div>$2');
        } else code = code.replace(/(return\s*\(\s*)<div className="/g, '$1<div data-register-page="" className="');
        return { code, map: null };
      }
      if (file.endsWith('/src/components/ui/page-header.tsx')) {
        code = code.replace('className="page-banner p-5 sm:p-6"', 'className="page-banner p-5 sm:p-6" data-page-banner=""');
        code = code.replace('className="mb-2 inline-flex', 'data-page-eyebrow="" className="mb-2 inline-flex');
        code = code.replace('<div className="flex flex-wrap items-center gap-x-3 gap-y-1">', '<div data-page-title="" className="flex flex-wrap items-center gap-x-3 gap-y-1">');
        return { code: code + "\nObject.defineProperty(PageHeader, '__polytosName', {value: 'PageHeader'});", map: null };
      }
      if (file.includes('/src/components/') && /action=\{(?:formAction|action)\}/.test(code)) code = code.replace(/\s+encType="multipart\/form-data"/g, '');
      if (file.endsWith('/src/components/layout/nav-items.ts')) {
        code = `import { canonicalDestination } from '@/architecture/navigation';\nimport { agencyModuleSections } from '@/lib/agency/modules';\n` + code;
        code = code.replace(/^(\s*)href:\s*((?:ROUTES\.|`|entry\.href)[^\n]*),$/gm, '$1href: canonicalDestination($2),');
        code = code.replace('if (current === null) return null;', "if (current === null) return pathname.startsWith('/agency') ? (modules.find((module) => module.id === 'agency')?.id ?? null) : null;");
        for (const module of ['banking', 'mobile_money']) {
          code = code.replace(`agencyModuleEntries('${module}').map(moduleNavItem)`, `agencyModuleSections('${module}').map((entry) => moduleNavItem(entry))`);
        }
        return { code, map: null };
      }
      if (file.includes('/src/app/(app)/agency/money/[providerCode]/') && /\/(commission|statements)\/page\.tsx$/.test(file)) {
        code = `import { getAgencyProviders } from '@/lib/data/agency';\nimport { providerRouteIsValid } from '@/architecture/provider-route';\nimport { NotFoundSignal } from '@/rsc/request-context';\n` + code;
        code = code.replace("const context = await guardPermission(ROUTES.agencyMoney, 'agency:reports');", "const context = await guardPermission(ROUTES.agencyMoney, 'agency:reports');\n  if (!providerRouteIsValid(await getAgencyProviders(), providerCode)) throw new NotFoundSignal();");
        return { code, map: null };
      }
      if (file.endsWith('/src/app/(app)/loans/new/page.tsx')) {
        code = `import { getCurrentConsentTerms } from '@/lib/data/loan-application';\n` + code;
        code = code.replace('await guardPermission(`${ROUTES.loans}/new`,', 'const actor = await guardPermission(`${ROUTES.loans}/new`,');
        code = code.replace('const data = await loadLoanFormData();', 'const [data, consentTerms] = await Promise.all([loadLoanFormData(), getCurrentConsentTerms()]);');
        code = code.replace('<LoanForm', '<LoanForm roles={actor.roles} consentTerms={consentTerms}');
        code = code.replace('Choose the product first: it decides the amounts, the periods, the rate and what else the application asks for. A loan number is issued when the draft is saved.', 'Enter the loan details, review the live calculation, add guarantors and collateral, then submit. Existing lending and approval rules still apply.');
        return { code, map: null };
      }
      if (file.endsWith('/src/lib/auth/guard.ts')) {
        code = code.replace("import { redirect } from 'next/navigation';", "import { RedirectSignal } from '@/rsc/request-context';\nconst redirect = (href: string): never => { throw new RedirectSignal(href, true); };");
        return { code, map: null };
      }
      if (file.endsWith('/src/lib/auth/routing.ts')) {
        code = `import { originalPath } from '@/architecture/navigation';\n` + code;
        // Only canonicalise the path at the shared permission lookup, never change capabilities.
        code = code.replace(/(export function permissionForPath\(pathname: string\)[^{]*\{)/, '$1\n  pathname = originalPath(pathname);');
        return { code, map: null };
      }
      if (file.endsWith('/src/components/layout/primary-nav.tsx')) {
        code = code.replace('export interface PrimaryNavProps', 'let rememberedModule: NavModuleId | null = null;\n\nexport interface PrimaryNavProps');
        code = code.replace('chosen === undefined ? currentModule : chosen', 'chosen === undefined ? (currentModule ?? rememberedModule) : chosen');
        code = code.replace('setOpened({ module: openModule === id ? null : id, path: pathname });', 'rememberedModule = openModule === id ? null : id;\n    setOpened({ module: rememberedModule, path: pathname });');
        return { code, map: null };
      }
      if (file.endsWith('/src/components/ui/register.tsx')) {
        code = code.replace('<Card className="min-w-0 space-y-4 print:hidden">', '<Card data-register-filters="" className="min-w-0 space-y-4 print:hidden">');
        code = code.replace('<div aria-live="polite"', '<div data-register-count="" aria-live="polite"');
        code = code.replace(/(['"]use client['"];)/, "$1\nimport { submoduleForPath } from '@/architecture/navigation';");
        code = code.replace('const { apply, isPending } = useQueryFilters();', 'const fixed = submoduleForPath(usePathname())?.fixed ?? {};\n  const { apply, isPending } = useQueryFilters();');
        code = code.replace('selects.map((select)', 'selects.filter((select) => !(select.param in fixed)).map((select)');
        return { code, map: null };
      }
      if (file.endsWith('/src/components/reports/report-filters.tsx')) {
        code = code.replace(/(['"]use client['"];)/, "$1\nimport { submoduleForPath } from '@/architecture/navigation';");
        code = code.replace('const formId = useId();', 'const formId = useId();\n  const fixed = submoduleForPath(pathname)?.fixed ?? {};\n  filters = filters.filter((filter) => filter.kind === \"period\" ? !(\"period\" in fixed) : !(filter.name in fixed));');
        return { code, map: null };
      }
      if (file.endsWith('/src/components/agency/report-filters.tsx')) {
        code = code.replace(/<FilterChips\s+label=\"Report\"[\s\S]*?\n        \/>/, '');
        return { code, map: null };
      }
      if (file.includes('/src/components/') && file.endsWith('.tsx')) {
        const names = [...code.matchAll(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Z]\w*)/gm)].map((match) => match[1]);
        if (names.length) return { code: code + '\n' + names.map((name) => `Object.defineProperty(${name}, '__polytosName', {value: '${name}'});`).join('\n'), map: null };
      }
      return null;
    },
  };
}
