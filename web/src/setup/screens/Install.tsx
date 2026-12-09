import { useEffect, useRef, useState } from 'react';
import { ApiError, call } from '../api';
import { pollGaveUp } from '../steps';
import { Alert, Frame, useAction, type ScreenProps, type State } from '../ui';

// Sonde par image : connect-src 'self' interdit fetch ; img-src https: permet de savoir si le nom répond déjà.
const probe = (host: string) =>
  new Promise<boolean>((ok) => {
    const img = new Image();
    img.onload = () => ok(true);
    img.onerror = () => ok(false);
    img.src = `https://${host}/setup/probe.svg?${Date.now()}`;
  });

export function Install({ state, refresh, onError }: ScreenProps) {
  const [live, setLive] = useState<State>(state);
  const [switching, setSwitching] = useState(state.switching);
  const logEnd = useRef<HTMLPreElement>(null);
  const { busy, err, run } = useAction(onError);
  const [lost, setLost] = useState(false);
  const failingSince = useRef<number | null>(null);
  const host = state.hostname;

  // Interrogation toutes les 2 s, seulement ici. Une coupure après `switching` est attendue (le Caddy temporaire s'arrête).
  useEffect(() => {
    const t = setInterval(async () => {
      try {
        const s = await call<State>('GET', '/state');
        failingSince.current = null;
        setLost(false);
        setLive(s);
        if (s.switching) setSwitching(true);
        if (s.step !== 'install') await refresh();
      } catch (e) {
        // stalmail-web est recréé pendant l'installation : seul 401 renvoie au code, le reste se retente.
        if (e instanceof ApiError && e.status === 401) return onError(e);
        if (switching) return;
        failingSince.current ??= Date.now();
        if (pollGaveUp(failingSince.current, Date.now())) return onError(e);
        setLost(true);
      }
    }, 2000);
    return () => clearInterval(t);
  }, [switching]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!switching) return;
    const t = setInterval(async () => {
      if (await probe(host)) location.assign(`https://${host}/setup/`);
    }, 3000);
    return () => clearInterval(t);
  }, [switching, host]);

  useEffect(() => {
    const el = logEnd.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [live.log.length]);

  const retry = () => run(async () => {
    await call('POST', '/install');
    setLive({ ...live, error: null, running: true });
  });

  const failed = !!live.error && !live.running;
  if (switching) {
    return (
      <Frame step="install" title="Presque fini : changement d’adresse">
        <p aria-live="polite">
          Passage sur <strong>https://{host}/setup/</strong>. Si rien ne change dans 5 minutes, relancez la ligne dans le terminal.
        </p>
        <p className="muted">Sur la nouvelle adresse, il faudra saisir de nouveau le code d’accès.</p>
      </Frame>
    );
  }
  return (
    <Frame
      step="install"
      title="Installation en cours"
      intro="Cela prend quelques minutes. Gardez cette page ouverte."
      actions={
        failed && (
          <button type="button" className="btn-primary" onClick={retry} disabled={busy}>
            Réessayer
          </button>
        )
      }
    >
      {lost && <p className="muted" role="status">Connexion perdue, nouvelle tentative…</p>}
      <pre className="log" ref={logEnd} tabIndex={0} aria-label="Journal de l’installation" role="log">
        {live.log.join('\n')}
      </pre>
      {failed && (
        <>
          <Alert>L’installation s’est arrêtée.</Alert>
          <p className="muted">
            Détail technique : <code>{live.error}</code>
          </p>
          <Alert>{err}</Alert>
        </>
      )}
    </Frame>
  );
}
