import { useEffect, useRef, useState } from 'react';
import { ApiError, call } from '../api';
import { SWITCH_COUNTDOWN, SWITCH_SLOW_MS, pollGaveUp, resumeUrl, switchStatus } from '../steps';
import { Alert, Frame, Waiting, useAction, type ScreenProps, type State } from '../ui';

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

  // Bascule : sonde toutes les 3 s ; dès que le nouveau nom répond, compte à rebours puis redirection.
  const [ready, setReady] = useState(false);
  const [left, setLeft] = useState(SWITCH_COUNTDOWN);
  const [slow, setSlow] = useState(false);
  const target = resumeUrl(host);
  useEffect(() => {
    if (!switching || ready) return;
    const t = setInterval(async () => {
      if (await probe(host)) setReady(true);
    }, 3000);
    const s = setTimeout(() => setSlow(true), SWITCH_SLOW_MS);
    return () => {
      clearInterval(t);
      clearTimeout(s);
    };
  }, [switching, ready, host]);
  useEffect(() => {
    if (!ready) return;
    if (left <= 0) return location.assign(target);
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [ready, left, target]);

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
      <Frame
        step="install"
        title="Presque fini : changement d’adresse"
        intro={
          <>
            L’assistant passe sur <strong>https://{host}/setup/</strong>. Sur la nouvelle adresse, il faudra saisir de nouveau le code d’accès.
          </>
        }
      >
        <Waiting>{switchStatus(ready, Math.max(left, 1))}</Waiting>
        {ready && (
          <p>
            <a href={target}>Y aller maintenant</a>
          </p>
        )}
        {slow && !ready && <p className="muted">Toujours rien ? Si rien ne change d’ici 5 minutes, relancez la ligne dans le terminal.</p>}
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
