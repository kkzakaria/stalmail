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
