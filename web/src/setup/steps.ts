// Étapes de l'assistant (mêmes noms que setup/wizard.py) et petits utilitaires d'affichage.
export const STEPS = ['welcome', 'domain', 'account', 'checks', 'install', 'dns', 'done'] as const;
export type Step = (typeof STEPS)[number];

export const progress = (step: Step): number => Math.round((STEPS.indexOf(step) / (STEPS.length - 1)) * 100);

const NEXT: Record<Step, string> = {
  welcome: 'Continuer',
  domain: 'Continuer',
  account: 'Continuer',
  checks: 'Installer',
  install: 'Continuer',
  dns: 'Terminer',
  done: 'Fermer l’assistant',
};
export const nextLabel = (step: Step): string => NEXT[step];

// Code d'accès XXXXX-XXXXX : majuscules, sans espace, tiret après 5 caractères, au plus 10.
export function codeInput(raw: string): string {
  const c = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10);
  return c.length > 5 ? `${c.slice(0, 5)}-${c.slice(5)}` : c;
}

// Le PTR est correct s'il vaut le nom du serveur (point final et casse ignorés).
export const ptrOk = (ptr: string | undefined, host: string): boolean =>
  !!ptr && !!host && ptr.replace(/\.$/, '').toLowerCase() === host.toLowerCase();

// Nom du serveur proposé tant que l'utilisateur n'a pas modifié le champ.
export const suggestHostname = (domain: string): string => (domain.trim() ? `mail.${domain.trim()}` : '');

// Pendant l'installation, les coupures sont normales : fatal seulement après 5 minutes d'échecs consécutifs.
export const POLL_GIVE_UP_MS = 5 * 60 * 1000;
export const pollGaveUp = (failingSince: number | null, now: number): boolean =>
  failingSince !== null && now - failingSince >= POLL_GIVE_UP_MS;

// Début d'adresse (avant @) : même règle qu'install.sh ; message en clair, '' si correct ou vide.
export const localPartError = (local: string): string =>
  !local || (/^[A-Za-z0-9._%+-]+$/.test(local) && !local.startsWith('.') && !local.endsWith('.'))
    ? ''
    : 'Avant le @, seuls les lettres sans accent, les chiffres et . _ % + - sont permis (pas de point au début ni à la fin).';

// Mot de passe et confirmation, mêmes règles que le serveur : message en clair, '' si tout va bien.
// Longueur : signalée dès que la confirmation est commencée ; apostrophe et excès : aussitôt.
export function passwordError(pw: string, confirm: string): string {
  if (pw.includes("'")) return 'L’apostrophe droite (\') n’est pas autorisée dans le mot de passe.';
  if (pw.length > 128) return 'Le mot de passe doit faire 128 caractères au plus.';
  if (!confirm) return '';
  if (pw.length < 12) return 'Le mot de passe doit faire 12 caractères au moins.';
  if (confirm && pw !== confirm) return 'Les deux mots de passe ne sont pas identiques.';
  return '';
}
