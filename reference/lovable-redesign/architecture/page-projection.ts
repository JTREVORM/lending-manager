import { cloneElement, type ReactElement } from 'react';
import type { SubmoduleDefinition } from './navigation';

/** Extract original operational UI before it renders, retaining forms and checks. */
export function pageProjection(definition: SubmoduleDefinition) {
  return (element: ReactElement<Record<string, unknown>>): ReactElement<Record<string, unknown>> | null => {
    const type = element.type;
    const name = typeof type === 'function' ? ((type as { __polytosName?: string }).__polytosName ?? type.name) : '';
    const props = element.props;
    if (['SectionTabs', 'RecoveryTabs'].includes(name)) return null;
    if (type === 'nav' && props['aria-label'] === 'Report groups') return null;
    if (name === 'PageHeader') return cloneElement(element, { title: definition.label, eyebrow: definition.module });
    if (name === 'RegisterFilters' && Array.isArray(props['selects'])) {
      return cloneElement(element, { selects: props['selects'].filter((select: { param: string }) => !(select.param in definition.fixed)) });
    }
    if (definition.base === '/settings' && type === 'section') {
      const headings: Record<string, string> = { branches: 'branches-heading', lending: 'rules-heading', guarantors: 'guarantors-heading', finance: 'finance-heading', references: 'references-heading', company: 'company-heading' };
      if (props['aria-labelledby'] !== headings[definition.fixed['section'] ?? 'company']) return null;
    }
    if (definition.base === '/finance' && type === 'section' && props['aria-labelledby'] !== 'cash-position-heading') return null;
    if (name === 'AgencyModuleNav') return null;
    if (definition.base === '/payments/summary') {
      const section = definition.fixed['section'];
      if (!section && name === 'SliceTable') return null;
      if (section && name === 'SliceTable' && props['id'] !== `by-${section}`) return null;
    }
    return element;
  };
}
