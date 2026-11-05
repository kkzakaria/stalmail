import { describe, expect, it } from 'vitest';
import { t } from '../strings';
import { loginErrorText } from './loginError';

describe('loginErrorText', () => {
  it.each(['network', 'error', 'HTTP 503', 'HTTP 408'])('%s : réseau', (m) => expect(loginErrorText(m)).toBe(t.login.errNetwork));
  it('password-expired : mot de passe expiré', () => expect(loginErrorText('password-expired')).toBe(t.login.errPasswordExpired));
  it('expired : tentative expirée', () => expect(loginErrorText('expired')).toBe(t.login.errExpired));
  it.each(['invalid_scope', 'consentRequired', 'location', 'HTTP 400', 'denied'])('%s : configuration', (m) =>
    expect(loginErrorText(m)).toBe(t.login.errConfig));
});
