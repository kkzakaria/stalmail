import { useCallback, useEffect, useState } from 'react';
import { call } from '../api';
import { dnsRows, zoneFile, type DnsRecord, type DnsRow } from '../steps';
import { Alert, Frame, RecordFields, useAction, type ScreenProps } from '../ui';

// Un enregistrement : à faire → ouvert, champ par champ ; fait → grisé, replié (dépliable).
// L'état ouvert n'est fixé qu'au premier affichage : « Vérifier à nouveau » ne replie pas une ligne devenue faite.
function Row({ r, n, at }: { r: DnsRow; n?: number; at?: boolean }) {
  const [open] = useState(!r.ok);
  return (
    <li>
      <details className={r.ok ? 'rec-row ok' : 'rec-row'} open={open}>
        <summary>
          <span className="rec-ic" aria-hidden="true">
            {r.ok ? '✓' : ''}
          </span>
          <span className="rec-t">
            {n !== undefined && `${n}. `}
            {r.label}
          </span>
          <span className="rec-st">{r.ok ? 'fait' : 'à faire'}</span>
        </summary>
        <RecordFields record={r.label} fields={r.fields} />
        {at && <p className="hint">« @ » veut dire le domaine lui-même ({r.name.replace(/\.$/, '')}).</p>}
      </details>
    </li>
  );
}

export function Dns({ state, refresh, onError }: ScreenProps) {
  const [recs, setRecs] = useState<DnsRecord[] | null>(null);
  const [readable, setReadable] = useState(true);
  const { busy, err, run } = useAction(onError);
  const load = (path: string, method: 'GET' | 'POST') =>
    run(async () => {
      const r = await call<{ records: DnsRecord[]; readable: boolean }>(method, path);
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

  const domain = state.answers.domain ?? '';
  const download = () => {
    const url = URL.createObjectURL(new Blob([zoneFile(domain, recs ?? [])], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${domain}.zone.txt`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const rows = recs ? dnsRows(recs, domain) : [];
  const essentials = rows.filter((r) => r.essential);
  const recommended = rows.filter((r) => !r.essential);
  // L'explication de « @ » une seule fois, sous le premier enregistrement à faire qui l'utilise.
  const atRow = essentials.find((r) => !r.ok && r.fields.some((f) => f.label === 'Nom' && f.value === '@'));
  const todo = recommended.filter((r) => !r.ok).length;

  return (
    <Frame
      step="dns"
      title="Les réglages chez votre fournisseur de domaine"
      intro="Chez votre fournisseur (Cloudflare, OVH…), ajoutez ces enregistrements un par un. Recopiez chaque champ tel quel."
      actions={
        <>
          <button type="button" className="btn-ghost" onClick={() => load('/dns/refresh', 'POST')} disabled={busy}>
            Vérifier à nouveau
          </button>
          <button type="button" className="btn-primary" onClick={finish} disabled={busy}>
            Terminer
          </button>
        </>
      }
    >
      {!readable && <p className="muted">Nous n’arrivons pas à lire votre domaine pour le moment : la liste ne peut pas être vérifiée.</p>}
      {!recs && !err && <p aria-live="polite">Chargement…</p>}
      {recs && recs.length > 0 && (
        <div className="import">
          <button type="button" className="btn-secondary" onClick={download}>
            Télécharger le fichier à importer
          </button>
          <small>
            Certains fournisseurs, comme Cloudflare, OVH ou GoDaddy, savent importer ce fichier : cherchez « Importer » dans la page DNS. Sinon,
            recopiez les champs ci-dessous.
          </small>
        </div>
      )}
      {essentials.length > 0 && (
        <section aria-labelledby="dns-ess">
          <h2 id="dns-ess" className="group">
            Indispensables
          </h2>
          <ol className="recs">
            {essentials.map((r, i) => (
              <Row key={`${r.type} ${r.name} ${r.value}`} r={r} n={i + 1} at={r === atRow} />
            ))}
          </ol>
        </section>
      )}
      {recommended.length > 0 && (
        <details className="group-more">
          <summary>
            <h2 className="group">Recommandés</h2>
            <span className="muted">
              Vous pouvez les faire plus tard{todo ? ` · ${todo} à faire` : ''}
            </span>
          </summary>
          <ul className="recs">
            {recommended.map((r) => (
              <Row key={`${r.type} ${r.name} ${r.value}`} r={r} />
            ))}
          </ul>
        </details>
      )}
      {recs && <p className="note">ⓘ Chez Cloudflare : laissez le nuage gris (« DNS uniquement »).</p>}
      <Alert>{err}</Alert>
    </Frame>
  );
}
