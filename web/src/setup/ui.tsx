import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError } from './api';
import { progress, type Step } from './steps';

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
}

export const message = (e: unknown) => (e instanceof ApiError ? e.error : 'Le serveur ne répond pas. Réessayez dans un instant.');

// Un titre, une barre de progression ; le focus va sur le titre à chaque écran (lecteurs d'écran, clavier).
export function Frame({ step, title, children }: { step: Step; title: string; children: ReactNode }) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => h.current?.focus(), [title]);
  return (
    <main className="card">
      <progress value={progress(step)} max={100} aria-label="Avancement de l’installation" />
      <h1 ref={h} tabIndex={-1}>
        {title}
      </h1>
      {children}
    </main>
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
      <span>{label}</span>
      <input {...input} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function CopyButton({ text, label = 'Copier' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const copy = () =>
    navigator.clipboard?.writeText(text).then(() => {
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    });
  return (
    <button type="button" className="ghost" onClick={copy} aria-live="polite">
      {done ? 'Copié' : label}
    </button>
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
