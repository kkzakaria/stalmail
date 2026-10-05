// Corps d'un message (spec §7.2) : HTML assaini dans une iframe sans scripts, ou texte avec liens ; pièces jointes.
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatSize } from '../app/format';
import type { FullEmail } from '../jmap/mail';
import { t } from '../strings';
import { Icon } from './icons';
import { linkify, sanitizeEmailHtml } from './sanitize';

export type Download = (blobId: string, name: string, type: string) => Promise<Blob>;

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function bodyOf(e: FullEmail) {
  const html = e.htmlBody.some((p) => p.type === 'text/html');
  const parts = html ? e.htmlBody : e.textBody;
  const value = (id: string | null) => (id ? (e.bodyValues[id]?.value ?? '') : '');
  return {
    html,
    parts,
    text: parts.map((p) => value(p.partId)).join(html ? '' : '\n'),
    truncated: parts.some((p) => !!p.partId && !!e.bodyValues[p.partId]?.isTruncated),
  };
}

// Iframe : sandbox sans allow-scripts ; allow-same-origin pour mesurer la hauteur du contenu (écart n° 4).
function EmailFrame({ html }: { html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#fff;color:#1f2937;font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}</style></head><body>${html}</body></html>`;
  useEffect(() => {
    const f = ref.current;
    if (!f) return;
    let ro: ResizeObserver | undefined;
    const fit = () => {
      const d = f.contentDocument;
      if (d?.documentElement) f.style.height = `${d.documentElement.scrollHeight}px`;
    };
    const onLoad = () => {
      fit();
      const body = f.contentDocument?.body;
      if (body) {
        ro = new ResizeObserver(fit);
        ro.observe(body);
      }
    };
    f.addEventListener('load', onLoad);
    return () => {
      f.removeEventListener('load', onLoad);
      ro?.disconnect();
    };
  }, [doc]);
  return <iframe ref={ref} className="msg-frame" title={t.reader.frame} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" srcDoc={doc} />;
}

export function MessageBody({ email, download, allowRemote, onAllowRemote }: { email: FullEmail; download: Download; allowRemote: boolean; onAllowRemote: () => void }) {
  const body = useMemo(() => bodyOf(email), [email]);
  const [full, setFull] = useState<string | null>(null);
  const [cids, setCids] = useState<Record<string, string>>({});
  const inline = useMemo(() => email.attachments.filter((a) => a.cid && a.blobId), [email]);
  const files = useMemo(() => email.attachments.filter((a) => a.blobId && a.disposition !== 'inline'), [email]);

  // Images cid: (spec §7.2) : blobs téléchargés avec le Bearer, révoqués au démontage.
  useEffect(() => {
    if (!body.html || !inline.length) return;
    let alive = true;
    const urls: string[] = [];
    void Promise.all(
      inline.map(async (a) => {
        const u = URL.createObjectURL(await download(a.blobId!, a.name ?? 'image', a.type));
        urls.push(u);
        return [a.cid!.replace(/^<|>$/g, ''), u] as const;
      }),
    )
      .then((pairs) => alive && setCids(Object.fromEntries(pairs)))
      .catch(() => undefined);
    return () => {
      alive = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [email.id, body.html, inline, download]);

  const source = full ?? body.text;
  const clean = useMemo(() => (body.html ? sanitizeEmailHtml(source, { allowRemote, cid: (id) => cids[id] }) : null), [body.html, source, allowRemote, cids]);

  const showAll = async () => {
    const texts = await Promise.all(body.parts.map(async (p) => (p.blobId ? (await download(p.blobId, 'message', p.type)).text() : '')));
    setFull(texts.join(body.html ? '' : '\n'));
  };

  return (
    <>
      {clean ? (
        <EmailFrame html={clean.html} />
      ) : (
        <div className="msg-text">{linkify(source).map((c, i) => ('href' in c ? <a key={i} href={c.href} target="_blank" rel="noopener noreferrer">{c.href}</a> : c.text))}</div>
      )}
      {(clean?.blocked ?? 0) > 0 && !allowRemote && (
        <button type="button" className="chip msg-more" onClick={onAllowRemote}>
          <Icon name="image" size={14} /> {t.reader.showImages}
        </button>
      )}
      {body.truncated && full === null && (
        <button type="button" className="chip msg-more" onClick={() => void showAll()}>
          {t.reader.showAll}
        </button>
      )}
      {files.length > 0 && (
        <div className="attach-row" aria-label={t.reader.attachments}>
          {files.map((a) => {
            const name = a.name ?? 'piece-jointe';
            const ext = (name.split('.').pop() ?? '').slice(0, 4).toUpperCase();
            return (
              <div className="attach" key={a.blobId}>
                <div className="fi">{ext || 'FIC'}</div>
                <div className="attach-tx">
                  <div className="fn">{name}</div>
                  <div className="fs">{formatSize(a.size)}</div>
                </div>
                <button type="button" className="icon-btn sm attach-dl" aria-label={t.reader.download(name)} onClick={() => void download(a.blobId!, name, a.type).then((b) => saveBlob(b, name))}>
                  <Icon name="download" size={16} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
