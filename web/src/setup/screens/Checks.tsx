import { useEffect, useState } from 'react';
import { ApiError, call } from '../api';
import { ptrOk } from '../steps';
import { Alert, Field, Frame, useAction, type ScreenProps } from '../ui';

interface Result {
  port25: string;
  ptr: string;
  a: string;
  diskOk: boolean;
}

// Hetzner bloque les ports 25 et 465 par défaut ; l'hébergeur de l'utilisateur peut être un autre.
const HELP = 'https://docs.hetzner.com/cloud/servers/faq/';

export function Checks({ state, refresh, onError, onBack }: ScreenProps) {
  const [res, setRes] = useState<Result | null>(null);
  const [relay, setRelay] = useState({ host: '', port: '587', user: '', pass: '' });
  const [relayOk, setRelayOk] = useState(false);
  const [skip, setSkip] = useState(false);
  const [relayFormOpen, setRelayFormOpen] = useState(false);
  const check = useAction(onError);
  const act = useAction(onError);

  const verify = () =>
    check.run(async () => {
      setRes(null);
      try {
        setRes(await call<Result>('POST', '/checks'));
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && e.body.diskOk === false) setRes(e.body as unknown as Result);
        else throw e;
      }
    });
  useEffect(() => {
    void verify();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const closed = !!res && res.port25 !== 'ok';
  const canGo = !!res && res.diskOk && (!closed || relayOk || skip);

  const saveRelay = (ev: React.FormEvent) => {
    ev.preventDefault();
    return act.run(async () => {
      await call('POST', '/relay', relay);
      setRelayOk(true);
    });
  };
  const install = () =>
    act.run(async () => {
      await call('POST', '/install');
      await refresh();
    });

  return (
    <Frame
      step="checks"
      title="Vérification du serveur"
      intro="Nous regardons si votre serveur est prêt à envoyer et recevoir du courrier."
      actions={
        <>
          {onBack && (
            <button type="button" className="btn-ghost back" onClick={onBack} disabled={act.busy || check.busy}>
              Retour
            </button>
          )}
          <button type="button" className="btn-ghost" onClick={verify} disabled={check.busy}>
            Vérifier à nouveau
          </button>
          <button type="button" className="btn-primary" onClick={install} disabled={!canGo || act.busy}>
            Installer
          </button>
        </>
      }
    >
      <Alert>{state.error}</Alert>
      {!res && !check.err && <p aria-live="polite">Vérification en cours…</p>}
      <Alert>{check.err}</Alert>
      {res && (
        <ul className="checks" aria-live="polite">
          <li className={res.diskOk ? 'ok' : 'ko'}>{res.diskOk ? 'Espace disque suffisant.' : 'Il faut au moins 2 Go d’espace libre : libérez de la place, puis revérifiez.'}</li>
          <li className={res.port25 === 'ok' ? 'ok' : 'ko'}>
            {res.port25 === 'ok' ? 'Les autres serveurs peuvent vous envoyer du courrier.' : 'La porte du courrier (port 25) est fermée.'}
          </li>
          <li className={ptrOk(res.ptr, state.hostname) ? 'ok' : 'warn'}>
            {ptrOk(res.ptr, state.hostname)
              ? 'L’adresse inverse de votre serveur est correcte.'
              : 'L’adresse inverse (PTR) de votre serveur n’est pas réglée : certains destinataires, comme Gmail, risquent de refuser vos mails. Cela se règle chez votre hébergeur, vous pourrez le faire après.'}
          </li>
        </ul>
      )}
      {closed && res.diskOk && (
        <div className="box">
          <p>
            Beaucoup d’hébergeurs bloquent cette porte au départ. Deux solutions : demandez à votre hébergeur d’ouvrir le port 25 sortant (puis revérifiez ; chez Hetzner : <a href={HELP} target="_blank" rel="noreferrer">comment faire débloquer le port 25</a>), ou faites passer vos mails sortants par un service de relais.
          </p>
          <button type="button" className="btn-secondary" onClick={() => setRelayFormOpen(!relayFormOpen)} aria-expanded={relayFormOpen}>
            Utiliser un relais
          </button>
          {relayFormOpen && (
            <form onSubmit={saveRelay}>
              <Field label="Serveur du relais" value={relay.host} onChange={(e) => setRelay({ ...relay, host: e.target.value })} required />
              <Field label="Port" value={relay.port} onChange={(e) => setRelay({ ...relay, port: e.target.value })} inputMode="numeric" required />
              <Field label="Identifiant" value={relay.user} onChange={(e) => setRelay({ ...relay, user: e.target.value })} autoComplete="off" />
              <Field label="Mot de passe" type="password" value={relay.pass} onChange={(e) => setRelay({ ...relay, pass: e.target.value })} autoComplete="off" />
              <button type="submit" className="btn-primary" disabled={act.busy || !relay.host}>
                Enregistrer le relais
              </button>
              {relayOk && <p className="okline">Relais enregistré.</p>}
            </form>
          )}
          <label className="check">
            <input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} /> Continuer sans relais
          </label>
          {skip && <p className="muted">Attention : sans relais, vos mails sortants seront probablement refusés tant que la porte reste fermée.</p>}
        </div>
      )}
      <Alert>{act.err}</Alert>
    </Frame>
  );
}
