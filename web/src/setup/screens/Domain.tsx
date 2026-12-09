import { useState } from 'react';
import { ApiError, call } from '../api';
import { suggestHostname } from '../steps';
import { Alert, CopyButton, Field, Frame, useAction, type ScreenProps } from '../ui';

export function Domain({ state, refresh, onError }: ScreenProps) {
  const [domain, setDomain] = useState(state.answers.domain ?? '');
  const [hostname, setHostname] = useState(state.answers.hostname ?? '');
  const [edited, setEdited] = useState(!!state.answers.hostname);
  const [missing, setMissing] = useState<{ ip: string } | null>(null);
  const { busy, err, run } = useAction(onError);

  const go = (ev: React.FormEvent) => {
    ev.preventDefault();
    return run(async () => {
      setMissing(null);
      try {
        await call('POST', '/domain', { domain: domain.trim(), hostname: hostname.trim() });
        await refresh();
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && e.body.ip) setMissing({ ip: String(e.body.ip) });
        else throw e;
      }
    });
  };
  const record = `${hostname.trim()} A ${missing?.ip}`;

  return (
    <Frame step="domain" title="Votre nom de domaine">
      <Alert>{state.error}</Alert>
      <form onSubmit={go}>
        <p>Quel est le nom de domaine de vos adresses mail ? Par exemple : exemple.fr pour des adresses en @exemple.fr.</p>
        <Field label="Nom de domaine" value={domain} onChange={(e) => {
            setDomain(e.target.value);
            if (!edited) setHostname(suggestHostname(e.target.value));
          }} placeholder="exemple.fr" autoFocus required />
        <Field
          label="Nom de ce serveur"
          hint={`Souvent « mail. » suivi de votre domaine, par exemple mail.${domain.trim() || 'exemple.fr'}. Il doit mener à cette machine.`}
          value={hostname}
          onChange={(e) => {
            setEdited(true);
            setHostname(e.target.value);
          }}
          placeholder="mail.exemple.fr"
          required
        />
        {missing && (
          <div className="box" role="alert">
            <p>
              Ce nom ne mène pas encore à votre serveur. Chez votre fournisseur de domaine, créez cet enregistrement, puis cliquez sur
              « Vérifier à nouveau » (cela peut prendre quelques minutes) :
            </p>
            <p className="record">
              <code>{record}</code> <CopyButton text={record} />
            </p>
          </div>
        )}
        <Alert>{err}</Alert>
        <button type="submit" disabled={busy || !domain.trim() || !hostname.trim()}>
          {missing ? 'Vérifier à nouveau' : 'Continuer'}
        </button>
      </form>
    </Frame>
  );
}
