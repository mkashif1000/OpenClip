import type { CSSProperties, InputHTMLAttributes } from 'react';

/**
 * Props for an API-key field that browsers and password managers leave alone.
 * A password-type field gets the user's saved login password filled in (the
 * yellow fields), so where the browser can draw dots on a text field we use
 * that; elsewhere (Firefox) it stays a password field marked "new password".
 */
const canMask = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('-webkit-text-security', 'disc');

export function secretFieldProps(revealed: boolean): InputHTMLAttributes<HTMLInputElement> & Record<string, unknown> {
  const style: CSSProperties & { WebkitTextSecurity?: string } = { WebkitTextSecurity: !revealed && canMask ? 'disc' : 'none' };
  return {
    type: revealed || canMask ? 'text' : 'password',
    autoComplete: canMask ? 'off' : 'new-password',
    autoCorrect: 'off',
    autoCapitalize: 'none',
    spellCheck: false,
    style,
    'data-1p-ignore': 'true',
    'data-lpignore': 'true',
    'data-bwignore': 'true',
    'data-form-type': 'other',
  };
}
