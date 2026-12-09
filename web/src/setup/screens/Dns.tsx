import { useCallback, useEffect, useState } from 'react';
import { call } from '../api';
import { Alert, CopyButton, Frame, useAction, type ScreenProps } from '../ui';

interface Rec {
  name: string;
  type: string;
  value: string;
  ok: boolean;
}

export function Dns({ refresh, onError }: ScreenProps) {
  const [recs, setRecs] = useState<Rec[] | null>(null);
  const [readable, setReadable] = useState(true);
  const { busy, err, run } = useAction(onError);
  const load = (path: string, method: 'GET' | 'POST') =>
    run(async () => {
      const r = await call<{ records: Rec[]; readable: boolean }>(method, path);
      setRecs(r.records);
      setReadable(r.readable);
    });
  const first = useCallback(() => load('/dns', 'GET'), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void first();
  }, [first]);

  const finish = () =>
    run(async () => {
      await call('POST', '/done');
      await refresh();
    });

  return (
    <Frame step="dns" title="Les réglages chez votre fournisseur de domaine">
      <p>
        Pour que vos mails arrivent bien, créez ces enregistrements chez votre fournisseur de domaine. Vous pouvez le faire maintenant ou plus
        tard.
      </p>
      {!readable && <p className="muted">Nous n’arrivons pas à lire votre domaine pour le moment : la liste ne peut pas être vérifiée.</p>}
      {!recs && !err && <p aria-live="polite">Chargement…</p>}
      <ul className="dns">
        {recs?.map((r) => {
          const line = `${r.name} ${r.type} ${r.value}`;
          return (
            <li key={line} className={r.ok ? 'ok' : 'todo'}>
              <span className="state">{r.ok ? '✓ fait' : 'à faire'}</span>
              <code>{line}</code>
              <CopyButton text={r.value} label="Copier la valeur" />
            </li>
          );
        })}
      </ul>
      <Alert>{err}</Alert>
      <div className="row">
        <button type="button" className="ghost" onClick={() => load('/dns/refresh', 'POST')} disabled={busy}>
          Rafraîchir
        </button>
        <button type="button" onClick={finish} disabled={busy}>
          Terminer
        </button>
      </div>
    </Frame>
  );
}
