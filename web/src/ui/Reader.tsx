// Lecteur de conversation (portage de design/mail-views.jsx : Reader, MessageItem, OriginalModal, ReaderSkeleton).
import { useEffect, useRef, useState } from 'react';
import type { ViewActions } from '../app/actions';
import { fullDate, headDate } from '../app/format';
import { useFocusTrap } from '../app/useFocusTrap';
import { forwardInit, replyAllAdds, replyDraft, replyInit, replyRecipients, type ComposeInit, type Draft } from '../jmap/compose';
import type { Action, Address, FullEmail } from '../jmap/mail';
import { fromOf, type Identity } from '../jmap/send';
import type { ThreadState } from '../jmap/store';
import { getPrefs } from '../app/prefs';
import { t } from '../strings';
import { Avatar, Tag, colorFor, nameOf, type Label } from './bits';
import { Icon } from './icons';
import { LabelMenu } from './LabelMenu';
import { MessageBody, saveBlob, type Download } from './MessageBody';
import { InviteCard } from './InviteCard';
import type { CalendarStore } from '../jmap/calendarStore';
import { Popover, Sheet, below, type Point } from './Popover';
import { blockTarget, canBlock } from '../app/block';

export interface ReaderProps {
  thread: ThreadState | null;
  labels: Label[];
  touch: boolean;
  acts: ViewActions;
  download: Download;
  onAct: (a: Action, threadIds: string[]) => void;
  onCreateLabel: (name: string, color: string, threadIds: string[]) => void;
  onBack: () => void;
  me: string;
  identity: Identity | null;
  onQuickSend: (d: Draft) => Promise<boolean>;
  onCompose: (init: ComposeInit) => boolean;
  calendar: CalendarStore;
  shared: boolean; // boîte partagée active : l'encart d'invitation n'agit pas
  junkId?: string; // boîte Indésirables : aucune action proposée sur une invitation qui s'y trouve
  folder: string | null; // dossier courant (route), null hors dossier
  mine: string[]; // adresses de l'utilisateur, en minuscules
  onBlock: (target: string, threadId: string) => void;
  onAccept: (target: string, threadId: string) => void;
  onFilter: (target: string) => void;
}

const fileName = (subject: string | null) =>
  `${(subject || 'message').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'message'}.eml`;
const addrs = (list: Address[] | null) => (list ?? []).map((a) => (a.name ? `${a.name} <${a.email}>` : a.email)).join(', ');

function ReaderSkeleton() {
  return (
    <div className="sk-reader" role="status" aria-label={t.reader.loading}>
      <div className="msg sk-msg">
        <div className="sk-msg-head">
          <span className="sk sk-av" />
          <div className="sk-msg-who">
            <span className="sk" style={{ width: '38%', height: 11 }} />
            <span className="sk sk-soft" style={{ width: '24%', height: 9 }} />
          </div>
          <span className="sk" style={{ width: 40, height: 9 }} />
        </div>
        <div className="sk-msg-body">
          {[96, 88, 92, 54].map((w, i) => <span key={i} className="sk" style={{ width: `${w}%` }} />)}
        </div>
      </div>
    </div>
  );
}

function Recipients({ k, list }: { k: string; list: Address[] | null }) {
  if (!list?.length) return null;
  return (
    <div className="recip-row">
      <span className="rk">{k}</span>
      <span className="rv">
        {list.map((r, i) => (
          <span key={i} className="recip-chip">
            {nameOf(r)}
            {r.name ? <span className="rem">{r.email}</span> : null}
          </span>
        ))}
      </span>
    </div>
  );
}

function MessageItem({ email, defaultOpen, download, remote, onRemote, calendar, shared, junkId }: { email: FullEmail; defaultOpen: boolean; download: Download; remote: boolean; onRemote: () => void; calendar: CalendarStore; shared: boolean; junkId?: string }) {
  const [open, setOpen] = useState(defaultOpen);
  const [details, setDetails] = useState(false);
  const from = email.from?.[0];
  const recips = [...(email.to ?? []), ...(email.cc ?? [])];
  const summary = recips.slice(0, 2).map(nameOf).join(', ') + (recips.length > 2 ? ` +${recips.length - 2}` : '');
  const toggle = () => setOpen((o) => !o);
  return (
    <article className={'msg' + (open ? '' : ' collapsed')} aria-label={nameOf(from)}>
      <div
        className="msg-head"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggle();
          }
        }}
      >
        <Avatar name={nameOf(from)} color={colorFor(from?.email ?? '')} />
        <div className="who">
          <div className="nm">
            {nameOf(from)} <span>{open && from?.name ? from.email : ''}</span>
          </div>
          {open ? (
            <div className="to-wrap">
              <button type="button" className="to to-toggle" aria-expanded={details} onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setDetails((d) => !d); }}>
                {t.reader.to} {summary}
                <Icon name="chevDown" size={13} className={'recip-caret' + (details ? ' up' : '')} />
              </button>
              {details && (
                <div className="recip-detail" onClick={(e) => e.stopPropagation()}>
                  <Recipients k={t.reader.from} list={email.from} />
                  <Recipients k={t.reader.toFull} list={email.to} />
                  <Recipients k={t.reader.cc} list={email.cc} />
                </div>
              )}
            </div>
          ) : (
            <div className="preview">{email.preview}</div>
          )}
        </div>
        <time className="when" dateTime={email.receivedAt} title={fullDate(email.receivedAt)}>
          <span className="when-full">{fullDate(email.receivedAt)}</span>
          <span className="when-short">{headDate(email.receivedAt)}</span>
        </time>
      </div>
      {open && (
        <div className="msg-body">
          <InviteCard email={email} calendar={calendar} shared={shared} junk={!!junkId && !!email.mailboxIds[junkId]} />
          <MessageBody email={email} download={download} allowRemote={remote} onAllowRemote={onRemote} />
        </div>
      )}
    </article>
  );
}

function OriginalModal({ email, download, onClose }: { email: FullEmail; download: Download; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  const [raw, setRaw] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const file = fileName(email.subject);
  useEffect(() => {
    let alive = true;
    download(email.blobId, file, 'message/rfc822')
      .then((b) => b.text())
      .then((s) => alive && setRaw(s), () => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [email.blobId, file, download]);
  return (
    <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="modal orig-modal" role="dialog" aria-modal="true" aria-label={t.reader.originalTitle}>
        <div className="orig-head">
          <div className="orig-t">
            <Icon name="code" size={18} />
            <b>{t.reader.originalTitle}</b>
          </div>
          <button type="button" className="icon-btn" aria-label={t.reader.close} title={t.reader.close} onClick={onClose}>
            <Icon name="x" size={18} />
          </button>
        </div>
        <div className="orig-body scroll">
          <dl className="orig-meta">
            <dt>{t.reader.msgId}</dt>
            <dd className="mono">{email.messageId?.[0] ?? ''}</dd>
            <dt>{t.reader.date}</dt>
            <dd>{fullDate(email.sentAt ?? email.receivedAt)}</dd>
            <dt>{t.reader.from}</dt>
            <dd>{addrs(email.from)}</dd>
            <dt>{t.reader.toFull}</dt>
            <dd>{addrs(email.to)}</dd>
            <dt>{t.reader.subject}</dt>
            <dd>{email.subject}</dd>
          </dl>
          {failed ? <p className="msg-error" role="alert">{t.reader.downloadFailed}</p> : <pre className="orig-raw">{raw ?? t.reader.loading}</pre>}
        </div>
        <div className="modal-actions orig-actions">
          <button type="button" className="btn-soft" disabled={!raw} onClick={() => void navigator.clipboard?.writeText(raw ?? '')}>
            <Icon name="copy" size={15} /> {t.reader.copy}
          </button>
          <button type="button" className="btn-soft" disabled={!raw} onClick={() => saveBlob(new Blob([raw ?? ''], { type: 'message/rfc822' }), file)}>
            <Icon name="download" size={15} /> {t.reader.downloadEml}
          </button>
          <span className="set-top-sp" />
          <button type="button" className="btn-primary" onClick={onClose}>{t.reader.close}</button>
        </div>
      </div>
    </div>
  );
}

export function Reader({ thread, labels, touch, acts, download, onAct, onCreateLabel, onBack, me, identity, onQuickSend, onCompose, calendar, shared, junkId, folder, mine, onBlock, onAccept, onFilter }: ReaderProps) {
  const [menu, setMenu] = useState<Point | null>(null);
  const [labelAt, setLabelAt] = useState<Point | null>(null);
  const [orig, setOrig] = useState(false);
  const [failed, setFailed] = useState(false);
  // « Afficher les images » vaut pour le fil ouvert ; d'emblée si le blocage est désactivé dans les réglages.
  const [remote, setRemote] = useState(() => !getPrefs().blockImages);
  const [replyMode, setReplyMode] = useState<'reply' | 'replyAll' | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const threadId = useRef<string | undefined>(thread?.id); // fil affiché, lisible après un await
  const inFlight = useRef(false);
  const drafts = useRef(new Map<string, { mode: 'reply' | 'replyAll'; text: string }>()); // réponses en cours par fil, mémoire de session
  const cur = useRef({ mode: replyMode, text: replyText });
  cur.current = { mode: replyMode, text: replyText };
  useEffect(() => {
    if (replyMode) replyRef.current?.focus();
  }, [replyMode]);
  const moreBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setMenu(null);
    setLabelAt(null);
    setOrig(false);
    setRemote(!getPrefs().blockImages);
    setFailed(false);
    const prev = threadId.current;
    if (prev && prev !== thread?.id && cur.current.mode) drafts.current.set(prev, { mode: cur.current.mode, text: cur.current.text });
    threadId.current = thread?.id;
    const saved = thread?.id ? drafts.current.get(thread.id) : undefined;
    setReplyMode(saved?.mode ?? null);
    setReplyText(saved?.text ?? '');
  }, [thread?.id]);

  if (!thread) {
    return (
      <section className="reader">
        <div className="empty">
          <div>
            <div className="glyph"><Icon name="mailOpen" size={28} /></div>
            <h3>{t.reader.empty}</h3>
            <p>{t.reader.emptyHint}</p>
          </div>
        </div>
      </section>
    );
  }

  const emails = thread.emails;
  // Réponse et transfert visent le dernier message reçu ou envoyé, jamais un brouillon du fil (issue #12).
  const last: FullEmail | undefined = emails.filter((e) => !e.keywords.$draft).at(-1) ?? emails[emails.length - 1];
  const ids = [thread.id];
  const flagged = emails.some((e) => e.keywords.$flagged);
  const pinned = emails.some((e) => e.keywords.$pinned);
  const tags = labels.filter((l) => emails.some((e) => e.mailboxIds[l.id]));
  const spam = acts.spam;
  const quoteDate = last ? fullDate(last.sentAt ?? last.receivedAt) : '';
  // « Répondre à tous » seulement s'il ajoute quelqu'un à « Répondre » (soi et doublons exclus).
  const replyAllUseful = !!last && replyAllAdds(last, me);
  const closeReply = () => {
    if (thread) drafts.current.delete(thread.id);
    setReplyMode(null);
    setReplyText('');
  };
  const sendReply = async () => {
    if (!last || !replyMode || !identity || !replyText.trim() || inFlight.current) return;
    inFlight.current = true;
    setReplying(true);
    const id = thread.id;
    const ok = await onQuickSend({ ...replyDraft(last, replyMode, replyText.trim(), fromOf(identity), me, quoteDate), replyTo: identity.replyTo });
    inFlight.current = false;
    setReplying(false);
    if (!ok) return;
    if (threadId.current === id) closeReply();
    else drafts.current.delete(id);
  };
  const close = () => setMenu(null);
  const target = blockTarget(emails, mine);
  const mayBlock = mine.length > 0 && canBlock(folder, target, shared); // `mine` vide : identités pas encore chargées
  const items = last && (
    <>
      <button type="button" className="pop-item" onClick={() => { close(); onAct({ type: 'seen', on: false }, ids); onBack(); }}>
        <Icon name="mail" size={16} className="ico" /> {t.act.unread}
      </button>
      {mayBlock && (
        <>
          <div className="um-sep" />
          {folder === 'junk' ? (
            <button type="button" className="pop-item" onClick={() => { close(); onAccept(target!, thread.id); }}>
              <Icon name="check" size={16} className="ico" /> {t.block.accept}
            </button>
          ) : (
            <button type="button" className="pop-item" onClick={() => { close(); onBlock(target!, thread.id); }}>
              <Icon name="ban" size={16} className="ico" /> {t.block.block}
            </button>
          )}
          <button type="button" className="pop-item" onClick={() => { close(); onFilter(target!); }}>
            <Icon name="filter" size={16} className="ico" /> {t.block.similar}
          </button>
        </>
      )}
      <div className="um-sep" />
      <button type="button" className="pop-item" onClick={() => { close(); const f = fileName(last.subject); void download(last.blobId, f, 'message/rfc822').then((b) => { saveBlob(b, f); setFailed(false); }, () => setFailed(true)); }}>
        <Icon name="download" size={16} className="ico" /> {t.reader.downloadEml}
      </button>
      <button type="button" className="pop-item" onClick={() => { close(); setOrig(true); }}>
        <Icon name="code" size={16} className="ico" /> {t.reader.original}
      </button>
    </>
  );

  return (
    <section className="reader" aria-label={last?.subject || t.reader.loading}>
      <div className="reader-bar">
        <button type="button" className="icon-btn sm" aria-label={t.reader.back} title={t.reader.back} onClick={onBack}>
          <Icon name="chevLeft" size={18} />
        </button>
        {acts.primary && (
          <button type="button" className="icon-btn sm act-pos" aria-label={acts.primary.label} title={acts.primary.label} onClick={() => onAct(acts.primary!.a, ids)}>
            <Icon name={acts.primary.icon} size={17} />
          </button>
        )}
        <button type="button" className="icon-btn sm act-danger" aria-label={acts.del.label} title={acts.del.label} onClick={() => onAct(acts.del.a, ids)}>
          <Icon name="trash2" size={17} />
        </button>
        {spam && (
          <button type="button" className="icon-btn sm act-danger" aria-label={spam.label} title={spam.label} onClick={() => onAct(spam.a, ids)}>
            <Icon name="spam" size={17} />
          </button>
        )}
        <span className="sp" />
        {acts.organize && <>
        <button type="button" className={'icon-btn sm act-pin' + (pinned ? ' on' : '')} aria-label={pinned ? t.act.unpin : t.act.pin} title={pinned ? t.act.unpin : t.act.pin} aria-pressed={pinned} onClick={() => onAct({ type: 'pin', on: !pinned }, ids)}>
          <Icon name={pinned ? 'pinOff' : 'pin'} size={17} />
        </button>
        <button type="button" className={'icon-btn sm act-star' + (flagged ? ' on' : '')} aria-label={flagged ? t.act.unstar : t.act.star} title={flagged ? t.act.unstar : t.act.star} aria-pressed={flagged} onClick={() => onAct({ type: 'flag', on: !flagged }, ids)}>
          <Icon name={flagged ? 'star-fill' : 'star'} size={17} />
        </button>
        </>}
        <button ref={moreBtn} type="button" className={'icon-btn sm' + (menu ? ' on-soft' : '')} aria-label={t.reader.more} title={t.reader.more} aria-haspopup="dialog" aria-expanded={!!menu} onClick={() => setMenu(menu ? null : below(moreBtn.current!, 240, 'right'))}>
          <Icon name="moreV" size={17} />
        </button>
      </div>

      {failed && <p className="msg-error" role="alert">{t.reader.downloadFailed}</p>}

      <div className="reader-scroll scroll">
        <div className="reader-inner">
          {thread.status === 'loading' ? (
            <ReaderSkeleton />
          ) : thread.status === 'error' || !last ? (
            <div className="empty">
              <div>
                <h3>{t.reader.notFound}</h3>
              </div>
            </div>
          ) : (
            <>
              <div className="thread-head">
                <h1 className="thread-subject">{last.subject || t.list.noSubject}</h1>
                <div className="thread-meta">
                  {tags.map((l) => <Tag key={l.id} label={l} onRemove={acts.organize ? (id) => onAct({ type: 'label', id, on: false }, ids) : undefined} />)}
                  {acts.organize && (
                    <button type="button" className="add-label" aria-haspopup="dialog" aria-expanded={!!labelAt} onClick={(e) => setLabelAt(labelAt ? null : below(e.currentTarget, 234))}>
                      <Icon name="tag" size={13} /> {tags.length ? t.reader.label : t.reader.addLabel}
                    </button>
                  )}
                  <span className="thread-n">{t.reader.count(emails.length)}</span>
                </div>
              </div>
              <div className="rows-in">
                {emails.map((e, i) => (
                  <MessageItem key={e.id} email={e} defaultOpen={i === emails.length - 1 || !e.keywords.$seen} download={download} remote={remote} onRemote={() => setRemote(true)} calendar={calendar} shared={shared} junkId={junkId} />
                ))}
              </div>
              {replyMode ? (
                <div className="quick-reply fade-in">
                  <div className="qr-head">
                    <Icon name={replyMode === 'replyAll' ? 'replyAll' : 'reply'} size={15} />
                    {replyMode === 'replyAll' ? t.compose.replyAllTitle : t.compose.replyTitle}
                    {replyMode === 'reply' && <b className="qr-who"> {nameOf(replyRecipients(last, 'reply', me).to[0])}</b>}
                    <button type="button" className="icon-btn sm qr-expand" aria-label={t.compose.openEditor} title={t.compose.openEditor} onClick={() => { if (onCompose(replyInit(last, replyMode, replyText, me, quoteDate))) closeReply(); }}>
                      <Icon name="expand" size={15} />
                    </button>
                    <button type="button" className="icon-btn sm" aria-label={t.compose.cancelReply} title={t.compose.cancelReply} onClick={closeReply}>
                      <Icon name="x" size={16} />
                    </button>
                  </div>
                  <textarea
                    ref={replyRef}
                    value={replyText}
                    aria-label={t.compose.yourReply}
                    placeholder={t.compose.placeholder}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        void sendReply();
                      } else if (e.key === 'Escape' && !replyText) {
                        e.stopPropagation();
                        closeReply();
                      }
                    }}
                  />
                  <div className="qr-foot">
                    <button type="button" className="btn-primary" disabled={!replyText.trim() || replying || !identity} onClick={() => void sendReply()}>
                      <Icon name="send" size={16} /> {t.compose.send}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="reply-bar">
                  <button type="button" className="reply-bar-main" onClick={() => setReplyMode('reply')}>
                    <Icon name="reply" size={16} />
                    <span className="rb-text">{t.compose.reply(nameOf(replyRecipients(last, 'reply', me).to[0]))}</span>
                  </button>
                  {replyAllUseful && (
                    <button type="button" className="reply-bar-alt" onClick={() => setReplyMode('replyAll')}>
                      <Icon name="replyAll" size={17} />
                      <span>{t.compose.replyAll}</span>
                    </button>
                  )}
                  <button type="button" className="reply-bar-alt" onClick={() => onCompose(forwardInit(last, quoteDate))}>
                    <Icon name="forward" size={17} />
                    <span>{t.compose.forward}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {menu && items && (touch ? (
        <Sheet title={t.reader.more} onClose={close}>{items}</Sheet>
      ) : (
        <Popover at={menu} width={240} onClose={close}>{items}</Popover>
      ))}
      {labelAt && (() => {
        const lm = <LabelMenu labels={labels} active={tags.map((l) => l.id)} onToggle={(id, on) => onAct({ type: 'label', id, on }, ids)} onCreate={(n, c) => onCreateLabel(n, c, ids)} />;
        return touch ? (
          <Sheet title={t.reader.label} sub={last?.subject ?? ''} onClose={() => setLabelAt(null)}>{lm}</Sheet>
        ) : (
          <Popover at={labelAt} title={t.labels.apply} width={234} onClose={() => setLabelAt(null)}>{lm}</Popover>
        );
      })()}
      {orig && last && <OriginalModal email={last} download={download} onClose={() => setOrig(false)} />}
    </section>
  );
}
