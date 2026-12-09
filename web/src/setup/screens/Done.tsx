import { useEffect, useState } from 'react';
import { ApiError, call } from '../api';
import { ptrOk } from '../steps';
import { Alert, Frame, Waiting, useAction, type ScreenProps } from '../ui';

interface Summary {
  webmail: string;
  email: string;
  checks: { port25?: string; ptr?: string };
  dnsMissing: { name: string; type: string }[];
}

export function Done({ state, onError }: ScreenProps) {
  const [s, setS] = useState<Summary | null>(null);
  const [closed, setClosed] = useState(false);
  const { busy, err, run } = useAction(onError);
  useEffect(() => {
    void run(async () => setS(await call<Summary>('GET', '/summary')));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const finish = () =>
    run(async () => {
      try {
        await call('POST', '/finish');
      } catch (e) {
        // Le serveur s'arrête juste après sa réponse : une coupure est un succès.
        if (e instanceof ApiError) throw e;
      }
      setClosed(true);
    });

  if (closed) {
    return (
      <Frame step="done" title="C’est terminé" intro="L’assistant est fermé. Vous pouvez fermer cet onglet et le terminal." />
    );
  }
  return (
    <Frame
      step="done"
      title="Votre messagerie est prête"
      actions={
        <button type="button" className="btn-primary" onClick={finish} disabled={busy || !s}>
          Fermer l’assistant
        </button>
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
