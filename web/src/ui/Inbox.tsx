// Vue provisoire (écart validé n° 5) : remplacée au plan 4 par le portage du design.
import { useEffect, useRef } from 'react';
import type { Client } from '../jmap/client';
import type { ListParams } from '../jmap/mail';
import { startPush } from '../jmap/push';
import { useStore, type Store } from '../jmap/store';
import { t } from '../strings';

const INBOX: ListParams = { view: { kind: 'folder', folder: 'inbox' }, chip: 'all', date: { id: 'all' }, sort: 'desc' };

export function Inbox({ store, client, onLogout }: { store: Store; client: Client; onLogout: () => void }) {
  const s = useStore(store);
  const loadRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    let push: { stop: () => void } | undefined;
    let cancelled = false;
    // Push seulement une fois la session chargée (sinon l'URL est vide) ; « Réessayer » relance aussi le push.
    loadRef.current = () =>
      store.load().then(async () => { if (store.getState().status === 'ready') await store.showList(INBOX);
        if (push || cancelled || !client.session()) return;
        push = startPush({ url: () => client.session()?.eventSourceUrl ?? '', authed: client.authed, onChange: () => void store.sync() });
      });
    void loadRef.current();
    return () => {
      cancelled = true;
      push?.stop();
    };
  }, [store, client]);
  const unread = s.mailboxes.find((m) => m.role === 'inbox')?.unreadThreads ?? 0;
  return (
    <main style={{ padding: 24, maxWidth: 760, margin: '0 auto' }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <h1 style={{ flex: 1 }}>{t.inbox.title}</h1>
        <button type="button" className="btn-soft" onClick={onLogout}>{t.inbox.logout}</button>
      </header>
      <p aria-live="polite">{s.status === 'ready' ? t.inbox.unread(unread) : s.status === 'error' ? t.inbox.error : t.inbox.loading}</p>
      {s.status === 'error' && <button type="button" className="btn-soft" onClick={() => void loadRef.current()}>{t.inbox.retry}</button>}
      {s.status === 'ready' && (s.list?.items ?? []).length === 0 && <p>{t.inbox.empty}</p>}
      <ul aria-label={t.inbox.list}>
        {(s.list?.items ?? []).map((e) => (
          <li key={e.id} style={{ fontWeight: e.keywords?.$seen ? 400 : 600 }}>
            {e.subject || t.inbox.noSubject} — {e.from?.[0]?.name ?? e.from?.[0]?.email ?? ''}
          </li>
        ))}
      </ul>
    </main>
  );
}
