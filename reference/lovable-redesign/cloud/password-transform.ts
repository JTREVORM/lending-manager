/** Keep the authoritative ZIP untouched while sharing the approved policy across all original forms. */
export function polytosPasswordPolicy() {
  return {
    name: 'polytos-password-policy',
    enforce: 'pre' as const,
    transform(code: string, id: string) {
      const file = id.split('?')[0] ?? id;
      if (file.includes('/src/components/') && code.includes('At least ${String(MIN_PASSWORD_LENGTH)} characters.')) {
        return { code: code.replaceAll('At least ${String(MIN_PASSWORD_LENGTH)} characters.', 'At least ${String(MIN_PASSWORD_LENGTH)} characters, including one number and one special character.'), map: null };
      }
      if (!file.endsWith('/src/lib/validation/common.ts')) return null;
      return {
        code: code.replace(/export const MIN_PASSWORD_LENGTH = 12;[\s\S]*?\.max\(72, 'Passwords cannot be longer than 72 characters\.'\);/,
          "export { MIN_PASSWORD_LENGTH, passwordSchema } from '@/cloud/password-policy';"),
        map: null,
      };
    },
  };
}
