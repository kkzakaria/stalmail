import { useEffect, useRef, useState, type ReactNode } from 'react';
import { applyTheme, getTheme, type Theme } from '../app/theme';
import { Icon } from '../ui/icons';
import { ApiError } from './api';
import { STEPS, progress, type DnsField, type Step } from './steps';

export interface State {
  step: Step;
  answers: Record<string, string>;
  log: string[];
  error: string | null;
  running: boolean;
  switching: boolean;
  ip: string;
  hostname: string;
}

export interface ScreenProps {
  state: State;
  refresh: () => Promise<void>;
  /** Erreur d'API inattendue : 401 renvoie à l'écran du code. */
  onError: (e: unknown) => void;
  /** Écran précédent, sans appel : l'étape du serveur reste l'autorité (écrans 3 et 4 seulement). */
  onBack?: () => void;
}

export const message = (e: unknown) => (e instanceof ApiError ? e.error : 'Le serveur ne répond pas. Réessayez dans un instant.');

// Carte centrée : en-tête fixe (avancement, titre, intro), corps qui défile seul, pied fixe (boutons).
// Le focus va sur le titre à chaque écran (lecteurs d'écran, clavier).
export function Frame(props: { step?: Step; title: string; intro?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  const { step, title, intro, actions, children } = props;
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => h.current?.focus(), [title]);
  const n = step ? STEPS.indexOf(step) : -1;
  return (
    <main className="card" aria-labelledby="setup-title">
      <header className="card-head">
        <div className="head-top">
          {step ? (
            <div className="steps" role="progressbar" aria-label="Avancement de l’installation" aria-valuenow={progress(step)} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`Étape ${n + 1} sur ${STEPS.length}`}>
              {STEPS.map((s, i) => (
                <span key={s} className={i <= n ? 'on' : ''} />
              ))}
              <small aria-hidden="true">
                Étape {n + 1} sur {STEPS.length}
              </small>
            </div>
          ) : (
            <span />
          )}
          <ThemePicker />
        </div>
        <h1 ref={h} id="setup-title" tabIndex={-1}>
          {title}
        </h1>
        {intro && <p className="intro">{intro}</p>}
      </header>
      {/* Un champ qui prend le focus (clavier, clavier virtuel) reste visible dans le corps. */}
      <div className="card-body scroll" onFocus={(e) => e.target !== e.currentTarget && e.target.scrollIntoView({ block: 'nearest' })}>
        {children}
      </div>
      {actions && <footer className="card-foot">{actions}</footer>}
    </main>
  );
}

// Une image se charge-t-elle ? (connect-src 'self' interdit fetch vers un autre nom ; img-src le permet.) Anti-cache.
export const probeImage = (url: string) =>
  new Promise<boolean>((ok) => {
    const img = new Image();
    img.onload = () => ok(true);
    img.onerror = () => ok(false);
    img.src = `${url}?${Date.now()}`;
  });

// Compte à rebours d'une seconde par pas, puis `done` ; inactif tant que `on` est faux.
export function useCountdown(on: boolean, from: number, done: () => void): number {
  const [left, setLeft] = useState(from);
  useEffect(() => {
    if (!on) return;
    if (left <= 0) return done();
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [on, left]); // eslint-disable-line react-hooks/exhaustive-deps
  return Math.max(left, 1);
}

// Attente : anneau qui tourne (fixe si mouvements réduits) et une ligne d'état.
// Sélecteur de thème du webmail (Sidebar.tsx : mêmes options, libellés, aperçus), en petit dans l'en-tête.
// Même clé localStorage : le choix suit dans le webmail servi sur le même nom.
function ThemePicker() {
  const [theme, setTheme] = useState<Theme>(getTheme);
  return (
    <div className="theme-mini" role="group" aria-label="Thème">
      {(['light', 'dark'] as const).map((o) => (
        <button key={o} type="button" className={'tp-opt' + (theme === o ? ' on' : '')} aria-pressed={theme === o} title={o === 'light' ? 'Clair' : 'Sombre'} onClick={() => (applyTheme(o, true), setTheme(o))}>
          <span className="tp-swatch" data-theme={o}>
            <span className="tp-bar" />
            <span className="tp-dot" />
            <Icon name={o === 'light' ? 'sun' : 'moon'} size={13} className="tp-ico" />
          </span>
          <span className="tp-name">{o === 'light' ? 'Clair' : 'Sombre'}</span>
        </button>
      ))}
    </div>
  );
}

export function Waiting({ children }: { children: ReactNode }) {
  return (
    <p className="wait" role="status">
      <span className="spin" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return children ? (
    <p className="alert" role="alert">
      {children}
    </p>
  ) : null;
}

export function Field(props: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const { label, hint, ...input } = props;
  return (
    <label className="field">
      <span className="lbl">{label}</span>
      <input {...input} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

// Presse-papiers refusé (page en http, permission) : ancienne méthode, sinon message.
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    t.setAttribute('readonly', '');
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
}

/** `name` : nom accessible, par exemple « Copier le nom de “Recevoir votre courrier” ». */
export function CopyButton({ text, name }: { text: string; name: string }) {
  const [state, setState] = useState<'' | 'ok' | 'ko'>('');
  const copy = async () => {
    setState((await copyText(text)) ? 'ok' : 'ko');
    setTimeout(() => setState(''), 2500);
  };
  return (
    <span className="copy">
      <button type="button" className="btn-copy" onClick={copy} aria-label={name} title={name}>
        {state === 'ok' ? 'Copié' : 'Copier'}
      </button>
      <span className="sr" aria-live="polite">
        {state === 'ok' ? 'Copié' : ''}
      </span>
      {state === 'ko' && (
        <small className="copy-ko" role="status">
          Copie impossible : sélectionnez le texte et copiez-le à la main.
        </small>
      )}
    </span>
  );
}

const THE: Record<string, string> = { Nom: 'le nom', Serveur: 'le serveur', Cible: 'la cible', Contenu: 'le contenu', Valeur: 'la valeur', 'Adresse IP': 'l’adresse IP' };

// Un enregistrement DNS, champ par champ (écran DNS et nom du serveur manquant).
export function RecordFields({ fields, record }: { fields: DnsField[]; record: string }) {
  return (
    <dl className="rec">
      {fields.map((f) => (
        <div key={f.label} className="rec-f">
          <dt>{f.label}</dt>
          <dd>
            <span className="rec-v">
              <code title={f.shown !== f.value ? f.value : undefined}>{f.shown}</code>
              {f.shown !== f.value && <small className="muted">Abrégé, texte long : utilisez le bouton Copier.</small>}
            </span>
            {f.copy && <CopyButton text={f.value} name={`Copier ${THE[f.label] ?? f.label} de « ${record} »`} />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

// Enchaîne un appel : bouton désactivé pendant l'attente, message d'erreur en clair.
export function useAction(onError: (e: unknown) => void) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onError(e);
      else setErr(message(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, err, setErr, run };
}
