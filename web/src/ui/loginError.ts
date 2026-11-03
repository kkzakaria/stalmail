import { t } from '../strings';

// Réseau, délais et erreurs serveur 5xx sont transitoires (réessayer peut aider) ; le reste est un refus de configuration.
export function loginErrorText(message: string): string {
  if (message === 'password-expired') return t.login.errPasswordExpired;
  if (message === 'expired') return t.login.errExpired;
  if (message === 'network' || message === 'error' || message === 'stale' || /^HTTP (5\d\d|408)$/.test(message)) return t.login.errNetwork;
  return t.login.errConfig;
}
