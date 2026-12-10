import { useEffect, useRef, useState } from 'react';
import { call } from '../api';
import { FINISH_PROBE_DELAY_MS, nextProbe, ptrOk, webAfterDetach } from '../steps';
import { Alert, Frame, Waiting, probeImage, useAction, useCountdown, type ScreenProps } from '../ui';

interface Summary {
  webmail: string;
  /** Administration de Stalwart (https://<nom>:<ADMIN_PORT>/admin). */
  admin?: string;
  email: string;
  checks: { port25?: string; ptr?: string };
  dnsMissing: { name: string; type: string }[];
}

export function Done({ state, onError }: ScreenProps) {
  const [s, setS] = useState<Summary | null>(null);
  const [closed, setClosed] = useState(false);
  const [restarted, setRestarted] = useState(false);
  const lastOk = useRef<number | null>(null);
  const { busy, err, run } = useAction(onError);
  const load = () => run(async () => setS(await call<Summary>('GET', '/summary')));
  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Une coupure n'est pas un succès : l'assistant ne s'est peut-être pas arrêté. Erreur affichée, bouton réessayable.
  const finish = () =>
    run(async () => {
      await call('POST', '/finish');
      setClosed(true);
    });

  // Après /finish, stalmail-web est recréé sans l'assistant (wizard detach) : on attend qu'il serve le webmail.
  useEffect(() => {
    if (!closed || !s || restarted) return;
    let t: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      t = setInterval(async () => {
        const [icon, setup] = await Promise.all([probeImage(`${s.webmail}icons/icon.svg`), probeImage(`${s.webmail}setup/probe.svg`)]);
        const n = nextProbe(lastOk.current, webAfterDetach(icon, setup), Date.now());
        lastOk.current = n.lastOk;
        if (n.ready) setRestarted(true);
      }, 3000);
    }, FINISH_PROBE_DELAY_MS);
    return () => {
      clearTimeout(start);
      clearInterval(t);
    };
  }, [closed, s, restarted]);
  const left = useCountdown(restarted, 3, () => s && location.assign(s.webmail));
  if (closed && s) {
    return (
      <Frame
        step="done"
        title="C’est terminé"
        actions={
          <>
            {s.admin && (
              <a className="btn-ghost" href={s.admin}>
                Administration du serveur
              </a>
            )}
            <a className="btn-primary" href={s.webmail}>
              Ouvrir ma messagerie
            </a>
          </>
        }
      >
        <Waiting>{restarted ? `Redirection vers votre messagerie dans ${left}…` : 'Redémarrage du service de messagerie…'}</Waiting>
      </Frame>
    );
  }
  return (
    <Frame
      step="done"
      title="Votre messagerie est prête"
      actions={
        s ? (
          <button type="button" className="btn-primary" onClick={finish} disabled={busy}>
            {err ? 'Réessayer' : 'Fermer l’assistant'}
          </button>
        ) : (
          err && (
            <button type="button" className="btn-primary" onClick={load} disabled={busy}>
              Réessayer
            </button>
          )
        )
      }
    >
      <Alert>{err}</Alert>
      {!s && !err && <Waiting>Finalisation…</Waiting>}
      {s && busy && <Waiting>Fermeture de l’assistant…</Waiting>}
      {s && (
        <>
          <p>
            Webmail : <a href={s.webmail}>{s.webmail}</a>
          </p>
          <p>
            Adresse : <strong>{s.email}</strong>
          </p>
          <p>Votre mot de passe : celui que vous avez choisi.</p>
          {(s.dnsMissing.length > 0 || !ptrOk(s.checks.ptr, state.hostname) || s.checks.port25 !== 'ok') && (
            <div className="box">
              <p>Il reste à faire :</p>
              <ul>
                {s.dnsMissing.length > 0 && <li>créer {s.dnsMissing.length} enregistrement(s) chez votre fournisseur de domaine ;</li>}
                {s.checks.port25 !== 'ok' && <li>faire ouvrir le port 25 par votre hébergeur (ou utiliser un relais) ;</li>}
                {!ptrOk(s.checks.ptr, state.hostname) && <li>régler l’adresse inverse (PTR) chez votre hébergeur.</li>}
              </ul>
            </div>
          )}
        </>
      )}
    </Frame>
  );
}
