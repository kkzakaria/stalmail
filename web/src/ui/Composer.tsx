// Éditeur de message (portage de design/mail-views.jsx : Composer) : destinataires, mise en forme, pièces jointes,
// images intégrées, signature ; brouillon enregistré automatiquement ; envoi par le bouton ou Ctrl+Entrée.
// Retirés (écart n° 8) : IA, « Options d'envoi ». Tout HTML inséré est assaini (citation, signature, brouillon, collage).
import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from 'react';
import { formatSize } from '../app/format';
import { htmlToText, keepInline, parseRecipients, type Attachment, type ComposeInit, type Draft, type Inline } from '../jmap/compose';
import type { UploadOptions, UploadResult } from '../jmap/client';
import { fromOf, type Identity } from '../jmap/send';
import type { Suggestion } from '../jmap/suggest';
import { t } from '../strings';
import { Icon } from './icons';
import type { Download } from './MessageBody';
import { RecipientField } from './RecipientField';
import { sanitizeEmailHtml } from './sanitize';

const EMOJIS = ['😊', '😄', '😉', '🙏', '👍', '👌', '🔥', '✨', '🎉', '✅', '❤️', '🙌', '📎', '📅', '📧', '🚀', '🙃', '😅', '👀', '💡'];
const FONTS: Record<string, string> = { 'Sans Serif': 'Arial, Helvetica, sans-serif', Serif: 'Georgia, serif', 'Largeur fixe': 'ui-monospace, monospace' };
const SIZES = ['1', '3', '5', '7'];
const COLORS = ['#1f2937', '#d6493b', '#d97706', '#1f8a5b', '#2a6fdb', '#7c3aed', '#be185d', '#6b7280'];
const ALIGNS = [
  { cmd: 'justifyLeft', icon: 'alignLeft', label: t.compose.alignLeft },
  { cmd: 'justifyCenter', icon: 'alignCenter', label: t.compose.alignCenter },
  { cmd: 'justifyRight', icon: 'alignRight', label: t.compose.alignRight },
];
const clean = (html: string) => sanitizeEmailHtml(html, { allowRemote: false, cid: () => undefined, editor: true }).html;
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const badge = (name: string) => (name.split('.').pop() ?? '').slice(0, 4).toUpperCase() || 'FIC';

// Pièce jointe en cours d'envoi : en file, en cours (octets envoyés) ou en échec (Réessayer).
interface Job { id: number; file: File; state: 'queued' | 'active' | 'failed'; loaded: number }

const readDataUrl = (f: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });

export interface ComposerProps {
  init: ComposeInit;
  identity: Identity | null;
  ensureIdentity: () => Promise<Identity | null>;
  maxUpload: number;
  download: Download;
  upload: (b: Blob, opts?: UploadOptions) => Promise<UploadResult>;
  inline: (html: string) => Promise<{ html: string; inline: Inline[] }>;
  saveDraft: (d: Draft, previousId?: string) => Promise<string>;
  deleteDraft: (id: string) => Promise<void>;
  onSend: (d: Draft, draftId?: string, keep?: (draftId: string) => void) => Promise<boolean>;
  onClose: (saved: boolean, lost?: number) => void; // lost : pièces jointes pas encore ajoutées, perdues à la fermeture
  onError: (msg: string) => void;
  suggest: (q: string, exclude: string[]) => Suggestion[];
}

export function Composer(p: ComposerProps) {
  const [to, setTo] = useState(p.init.to);
  const [cc, setCc] = useState(p.init.cc);
  const [bcc, setBcc] = useState(p.init.bcc);
  const [subject, setSubject] = useState(p.init.subject);
  const [showCc, setShowCc] = useState(!!p.init.cc);
  const [showBcc, setShowBcc] = useState(!!p.init.bcc);
  const [mode, setMode] = useState<'normal' | 'min' | 'max'>('normal');
  const [showFormat, setShowFormat] = useState(false);
  const [menu, setMenu] = useState<'size' | 'color' | 'align' | 'emoji' | null>(null);
  const [font, setFont] = useState('Sans Serif');
  const [attachments, setAttachments] = useState<Attachment[]>(p.init.attachments);
  // jobsNow : file courante lue par les fonctions asynchrones (pump, close) ; jobs : sa copie pour le rendu.
  const [jobs, setJobsState] = useState<Job[]>([]);
  const jobsNow = useRef<Job[]>([]);
  const active = useRef<{ id: number; ctrl: AbortController } | null>(null);
  const nextJob = useRef(0);
  const uploading = jobs.filter((j) => j.state !== 'failed').length;
  const failed = jobs.length - uploading;
  const [origin] = useState(() => document.activeElement as HTMLElement | null); // avant tout autoFocus de l'éditeur
  const saving = useRef(0); // enregistrements en cours (dirty est déjà levé à leur début)
  const [errors, setErrors] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [loadingImages, setLoadingImages] = useState(p.init.inline.length > 0);
  const body = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const savedRange = useRef<Range | null>(null);
  const draftId = useRef(p.init.draftId);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closed = useRef(false);
  const dirty = useRef(false);
  const loading = useRef(false); // images intégrées en cours de chargement : ni enregistrement ni envoi
  const failedSave = useRef(false); // une seule alerte par série d'échecs d'enregistrement
  // Les enregistrements différés lisent toujours l'état et les props courants (pas ceux du rendu qui les a programmés).
  const latest = useRef({ to, cc, bcc, subject, attachments });
  latest.current = { to, cc, bcc, subject, attachments };
  const props = useRef(p);
  props.current = p;

  useEffect(() => {
    const set = (html: string) => {
      if (body.current) body.current.innerHTML = html;
      if (p.init.to) body.current?.focus();
      if (p.init.unsaved) touch();
    };
    // Images intégrées d'un brouillon rouvert : corps verrouillé pendant le téléchargement, rempli une seule fois ensuite.
    // Échec : les images restent référencées en cid: et sont reprises telles quelles à l'enregistrement (keepInline).
    let off = false;
    if (!p.init.inline.length) set(clean(p.init.html));
    else {
      loading.current = true;
      void Promise.all(p.init.inline.map(async (i) => [i.cid, await readDataUrl(await p.download(i.blobId, 'image', i.type))] as const)).then(
        (list) => new Map<string, string>(list),
        () => {
          p.onError(t.compose.imagesFailed);
          return null;
        },
      ).then((map) => {
        if (off) return;
        set(sanitizeEmailHtml(p.init.html, { allowRemote: false, editor: true, cid: (id) => map?.get(id) ?? (map ? undefined : `cid:${id}`) }).html);
        loading.current = false;
        setLoadingImages(false);
      });
    }
    // Focus rendu à la fermeture (bouton « Nouveau message », ligne de la liste…) ; spec §7.5.
    // Onglet fermé avec une saisie pas encore enregistrée : enregistrement lancé et confirmation du navigateur (issue #12).
    const onUnload = (e: BeforeUnloadEvent) => {
      if (closed.current || (!dirty.current && !saving.current) || isEmpty()) return;
      clearTimeout(timer.current);
      void save();
      // Confirmation annulée (l'utilisateur reste) : l'enregistrement automatique reste programmé.
      timer.current = setTimeout(() => void save(), 1500);
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      off = true;
      jobsNow.current = []; // éditeur fermé : file vidée, envoi en cours abandonné
      active.current?.ctrl.abort();
      clearTimeout(timer.current);
      window.removeEventListener('beforeunload', onUnload);
      if (origin && origin !== document.body && origin.isConnected) origin.focus();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const recipients = () => {
    const l = latest.current;
    return { to: parseRecipients(l.to), cc: parseRecipients(l.cc), bcc: parseRecipients(l.bcc) };
  };

  const isEmpty = () => {
    const l = latest.current;
    const text = body.current?.innerText.trim() ?? '';
    return !l.to.trim() && !l.cc.trim() && !l.bcc.trim() && !l.subject.trim() && !text && !body.current?.querySelector('img') && !l.attachments.length;
  };

  async function draft(): Promise<Draft | null> {
    const { init } = props.current;
    // Identité pas encore chargée (éditeur ouvert juste après la connexion) : on l'attend.
    const identity = props.current.identity ?? (await props.current.ensureIdentity());
    if (!identity || !body.current) return null;
    const r = recipients();
    const up = await props.current.inline(body.current.innerHTML);
    const { html } = up;
    const inline = keepInline(html, up.inline, props.current.init.inline);
    return {
      from: fromOf(identity),
      replyTo: identity.replyTo,
      to: r.to.valid,
      cc: r.cc.valid,
      bcc: r.bcc.valid,
      subject: latest.current.subject.trim(),
      html,
      text: htmlToText(html),
      attachments: latest.current.attachments,
      inline,
      inReplyTo: init.inReplyTo,
      references: init.references,
    };
  }

  // Un seul enregistrement à la fois : le suivant attend le précédent (pas de brouillon orphelin).
  function save(): Promise<void> {
    queue.current = queue.current.then(async () => {
      if (closed.current || loading.current || !dirty.current || isEmpty()) return;
      dirty.current = false;
      saving.current++;
      try {
        const d = await draft();
        if (d) {
          draftId.current = await props.current.saveDraft(d, draftId.current);
          failedSave.current = false;
        }
        else dirty.current = true; // identité introuvable : nouvel essai à la prochaine modification
      } catch {
        dirty.current = true;
        if (!failedSave.current) props.current.onError(t.compose.draftFailed);
        failedSave.current = true;
      } finally {
        saving.current--;
      }
    });
    return queue.current;
  }

  const touch = () => {
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 1500);
  };

  // Pendant un envoi (closed déjà levé), ni fermeture ni abandon : un envoi refusé doit retrouver l'éditeur.
  async function close() {
    if (closed.current) return;
    clearTimeout(timer.current);
    if (dirty.current) await save();
    await queue.current;
    // Fermer avec une modification non enregistrée : l'éditeur reste ouvert, l'erreur est signalée.
    if (dirty.current && !isEmpty()) return;
    closed.current = true;
    // Brouillon rouvert puis vidé : il n'y a plus rien à garder (issue #12).
    // Sauf pendant le chargement des images d'un brouillon rouvert : le corps vide n'est pas définitif.
    // Pièces jointes en cours ou en échec : abandonnées à la fermeture (démontage), et signalées.
    const lost = jobsNow.current.length;
    if (isEmpty() && draftId.current && !loading.current) {
      await props.current.deleteDraft(draftId.current).catch(() => props.current.onError(t.compose.draftDeleteFailed));
      return props.current.onClose(false, lost);
    }
    props.current.onClose(!!draftId.current, lost);
  }

  async function discard() {
    if (closed.current) return;
    clearTimeout(timer.current);
    closed.current = true;
    await queue.current;
    if (draftId.current) await props.current.deleteDraft(draftId.current).catch(() => props.current.onError(t.compose.draftDeleteFailed));
    props.current.onClose(false);
  }

  async function send() {
    if (sending || jobs.length || loading.current) return;
    const r = recipients();
    const bad = [...r.to.invalid, ...r.cc.invalid, ...r.bcc.invalid];
    if (bad.length) return setErrors(t.compose.invalid(bad.join(', ')));
    if (!r.to.valid.length && !r.cc.valid.length && !r.bcc.valid.length) return setErrors(t.compose.noRecipient);
    setErrors(null);
    setSending(true);
    clearTimeout(timer.current);
    closed.current = true; // plus d'enregistrement automatique pendant l'envoi
    let ok = false;
    try {
      await queue.current;
      const d = await draft();
      if (d) ok = await props.current.onSend(d, draftId.current, (id) => (draftId.current = id));
      else props.current.onError(t.compose.noIdentity); // pas d'identité d'envoi (boîte partagée, identité introuvable)
    } catch {
      props.current.onError(t.compose.sendFailed);
    }
    if (ok) return props.current.onClose(false);
    // Échec : l'éditeur reste ouvert et réenregistre (Cci comprises) par-dessus le brouillon courant — celui repris d'un envoi refusé le cas échéant.
    closed.current = false;
    setSending(false);
    touch();
  }

  // Sélection de l'éditeur mémorisée avant d'ouvrir un menu ou un champ.
  function saveSel() {
    const s = window.getSelection();
    if (s?.rangeCount && body.current?.contains(s.anchorNode)) savedRange.current = s.getRangeAt(0).cloneRange();
  }
  function restoreSel() {
    body.current?.focus();
    const r = savedRange.current;
    const s = window.getSelection();
    if (r && s) {
      s.removeAllRanges();
      s.addRange(r);
    }
  }
  function exec(cmd: string, value?: string) {
    restoreSel();
    document.execCommand(cmd, false, value);
    saveSel();
    touch();
  }
  const openMenu = (m: NonNullable<typeof menu>) => {
    saveSel();
    setMenu((cur) => (cur === m ? null : m));
  };

  function insertLink() {
    saveSel();
    const url = window.prompt(t.compose.linkPrompt, 'https://');
    if (url && /^(https?:|mailto:)/i.test(url)) exec('createLink', url);
  }

  // Fichier illisible (supprimé, droits) : message plutôt qu'une promesse rejetée sans suite (issue #12).
  async function insertImage(f: Blob) {
    try {
      exec('insertImage', await readDataUrl(f));
    } catch {
      p.onError(t.compose.imageUnreadable);
    }
  }

  async function onPickImage(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) await insertImage(f);
  }

  function toggleSignature() {
    const root = body.current;
    if (!root || !p.identity) return;
    const existing = root.querySelector('.cmp-sig');
    if (existing) {
      existing.remove();
      return touch();
    }
    const sig = document.createElement('div');
    sig.className = 'cmp-sig';
    sig.setAttribute('contenteditable', 'false');
    const i = p.identity;
    sig.innerHTML = i.htmlSignature ? clean(i.htmlSignature) : `—<br><b>${escapeHtml(fromOf(i).name ?? i.email)}</b><br><span>${escapeHtml(i.email)}</span>`;
    root.appendChild(sig);
    touch();
  }

  const setJobs = (f: (l: Job[]) => Job[]) => {
    jobsNow.current = f(jobsNow.current);
    setJobsState(jobsNow.current);
  };
  const patchJob = (id: number, v: Partial<Job>) => setJobs((l) => l.map((j) => (j.id === id ? { ...j, ...v } : j)));

  function addFiles(files: FileList | null) {
    for (const f of Array.from(files ?? [])) {
      if (f.size > p.maxUpload) p.onError(t.compose.tooBig(f.name));
      else setJobs((l) => [...l, { id: nextJob.current++, file: f, state: 'queued', loaded: 0 }]);
    }
    void pump();
  }

  // Un fichier à la fois : la bande passante est partagée de toute façon, et le premier fichier est prêt plus tôt.
  async function pump() {
    const job = active.current ? undefined : jobsNow.current.find((j) => j.state === 'queued');
    if (!job) return;
    const ctrl = new AbortController();
    active.current = { id: job.id, ctrl };
    patchJob(job.id, { state: 'active', loaded: 0 });
    try {
      const b = await props.current.upload(job.file, { signal: ctrl.signal, onProgress: (loaded) => patchJob(job.id, { loaded }) });
      // Annulé (✕, fermeture) alors que l'envoi venait d'aboutir : le fichier n'est pas joint.
      if (!ctrl.signal.aborted) {
        setJobs((l) => l.filter((j) => j.id !== job.id));
        setAttachments((list) => [...list, { blobId: b.blobId, name: job.file.name, type: b.type || job.file.type || 'application/octet-stream', size: b.size }]);
        touch();
      }
    } catch {
      if (!ctrl.signal.aborted) {
        patchJob(job.id, { state: 'failed' });
        props.current.onError(t.compose.uploadFailed(job.file.name));
      }
    } finally {
      active.current = null;
    }
    void pump();
  }

  function dropJob(id: number) {
    if (active.current?.id === id) active.current.ctrl.abort();
    setJobs((l) => l.filter((j) => j.id !== id));
  }

  function retryJob(id: number) {
    patchJob(id, { state: 'queued', loaded: 0 });
    void pump();
  }

  // Collage : HTML assaini (jamais inséré brut) ; images collées → data: (téléversées à l'enregistrement).
  async function onPaste(e: ClipboardEvent<HTMLDivElement>) {
    const image = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'));
    const html = e.clipboardData.getData('text/html');
    if (!image && !html) return; // texte brut : comportement natif
    e.preventDefault();
    if (image) await insertImage(image);
    else exec('insertHTML', clean(html));
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void send();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      if (menu) setMenu(null);
      else void close();
    }
  };

  const field = (value: string, set: (v: string) => void) => ({
    value,
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      set(e.target.value);
      touch();
    },
  });
  const recipient = (set: (v: string) => void) => (v: string) => {
    set(v);
    touch();
  };
  const tb = (e: { preventDefault: () => void }) => e.preventDefault(); // garde la sélection de l'éditeur
  const minimized = mode === 'min';

  return (
    <div className={'composer composer--' + mode} role="dialog" aria-label={t.compose.dialog} onKeyDown={onKey}>
      <div className="composer-head" onClick={() => minimized && setMode('normal')}>
        <b>{minimized ? subject.trim() || t.compose.new : t.compose.new}</b>
        <button type="button" className="icon-btn sm composer-mode-btn cmp-first" aria-label={minimized ? t.compose.expand : t.compose.minimize} title={minimized ? t.compose.expand : t.compose.minimize} onClick={(e) => { e.stopPropagation(); setMode(minimized ? 'normal' : 'min'); }}>
          <Icon name={minimized ? 'chevUp' : 'minimize'} size={16} />
        </button>
        <button type="button" className="icon-btn sm composer-mode-btn" aria-label={mode === 'max' ? t.compose.shrink : t.compose.fullscreen} title={mode === 'max' ? t.compose.shrink : t.compose.fullscreen} onClick={(e) => { e.stopPropagation(); setMode(mode === 'max' ? 'normal' : 'max'); }}>
          <Icon name={mode === 'max' ? 'shrink' : 'expand'} size={15} />
        </button>
        <button type="button" className="icon-btn sm" aria-label={t.compose.close} title={t.compose.close} onClick={(e) => { e.stopPropagation(); void close(); }}>
          <Icon name="x" size={16} />
        </button>
      </div>
      <div className="composer-body-wrap">
        <div className="composer-field">
          <RecipientField id="cmp-to" label={t.compose.to} value={to} onChange={recipient(setTo)} suggest={p.suggest} autoFocus={!p.init.to} />
          <div className="cmp-toggles">
            {!showCc && <button type="button" tabIndex={-1} className="icon-btn sm" aria-label={t.compose.addCc} title={t.compose.addCc} onClick={() => setShowCc(true)}>{t.compose.cc}</button>}
            {!showBcc && <button type="button" tabIndex={-1} className="icon-btn sm" aria-label={t.compose.addBcc} title={t.compose.addBcc} onClick={() => setShowBcc(true)}>{t.compose.bcc}</button>}
          </div>
        </div>
        {showCc && (
          <div className="composer-field">
            <RecipientField id="cmp-cc" label={t.compose.cc} value={cc} onChange={recipient(setCc)} suggest={p.suggest} />
            <button type="button" className="icon-btn sm" aria-label={t.compose.removeCc} title={t.compose.removeCc} onClick={() => { setShowCc(false); setCc(''); touch(); }}><Icon name="x" size={14} /></button>
          </div>
        )}
        {showBcc && (
          <div className="composer-field">
            <RecipientField id="cmp-bcc" label={t.compose.bcc} value={bcc} onChange={recipient(setBcc)} suggest={p.suggest} />
            <button type="button" className="icon-btn sm" aria-label={t.compose.removeBcc} title={t.compose.removeBcc} onClick={() => { setShowBcc(false); setBcc(''); touch(); }}><Icon name="x" size={14} /></button>
          </div>
        )}
        <div className="composer-field">
          <label htmlFor="cmp-subject">{t.compose.subject}</label>
          <input id="cmp-subject" autoComplete="off" {...field(subject, setSubject)} />
        </div>
        {errors && <p className="msg-error" role="alert">{errors}</p>}
        <div className="composer-body">
          <div
            ref={body}
            className="rte"
            contentEditable={!loadingImages}
            aria-busy={loadingImages}
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={t.compose.body}
            data-placeholder={t.compose.placeholder}
            onInput={touch}
            onKeyUp={saveSel}
            onMouseUp={saveSel}
            onPaste={(e) => void onPaste(e)}
          />
        </div>
        {(attachments.length > 0 || jobs.length > 0) && (
          <div className="composer-attach">
            {attachments.map((a) => (
              <div className="attach" key={a.blobId}>
                <div className="fi">{badge(a.name)}</div>
                <div className="attach-tx">
                  <div className="fn" title={a.name}>{a.name}</div>
                  <div className="fs">{formatSize(a.size)}</div>
                </div>
                <button type="button" className="icon-btn sm attach-dl" aria-label={t.compose.removeAttachment(a.name)} title={t.compose.removeAttachment(a.name)} onClick={() => { setAttachments((l) => l.filter((x) => x.blobId !== a.blobId)); touch(); }}>
                  <Icon name="x" size={14} />
                </button>
              </div>
            ))}
            {jobs.map((j) => {
              const name = j.file.name;
              const pct = j.file.size ? Math.min(100, Math.round((j.loaded / j.file.size) * 100)) : 0;
              const drop = j.state === 'failed' ? t.compose.removeAttachment(name) : t.compose.cancelUpload(name);
              return (
                <div className={'attach attach--' + j.state} key={'job' + j.id}>
                  <div className="fi">{badge(name)}</div>
                  <div className="attach-tx">
                    <div className="fn" title={name}>{name}</div>
                    {j.state === 'active' && (
                      <div className="attach-bar" role="progressbar" aria-label={t.compose.uploadProgress(name)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={`${pct} % — ${t.compose.uploadOf(formatSize(j.loaded), formatSize(j.file.size))}`}>
                        <span style={{ width: pct + '%' }} />
                      </div>
                    )}
                    <div className="fs">
                      {j.state === 'active' && t.compose.uploadOf(formatSize(j.loaded), formatSize(j.file.size))}
                      {j.state === 'queued' && t.compose.uploadQueued}
                      {j.state === 'failed' && (
                        <>
                          {t.compose.uploadError} · <button type="button" className="attach-retry" onClick={() => retryJob(j.id)}>{t.compose.uploadRetry}</button>
                        </>
                      )}
                    </div>
                  </div>
                  <button type="button" className="icon-btn sm attach-dl" aria-label={drop} title={drop} onClick={() => dropJob(j.id)}>
                    <Icon name="x" size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <span className="sr" role="status">{uploading > 0 ? t.compose.uploading(uploading) : ''}</span>
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        <input ref={imageRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => void onPickImage(e)} />
        {showFormat && (
          <div className="composer-toolbar">
            <button type="button" className="tb-btn" aria-label={t.compose.undo} title={t.compose.undo} onMouseDown={tb} onClick={() => exec('undo')}><Icon name="undo" size={16} /></button>
            <button type="button" className="tb-btn" aria-label={t.compose.redo} title={t.compose.redo} onMouseDown={tb} onClick={() => exec('redo')}><Icon name="redo" size={16} /></button>
            <span className="tb-sep" />
            <select className="tb-font" value={font} aria-label={t.compose.font} onMouseDown={saveSel} onChange={(e) => { setFont(e.target.value); exec('fontName', FONTS[e.target.value]); }}>
              {Object.keys(FONTS).map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
            <div className="tb-menu-wrap">
              <button type="button" className={'tb-btn tb-size' + (menu === 'size' ? ' on' : '')} aria-label={t.compose.size} title={t.compose.size} onMouseDown={tb} onClick={() => openMenu('size')}>
                <b>T</b><b className="sm">T</b><Icon name="chevDown" size={11} />
              </button>
              {menu === 'size' && (
                <>
                  <div className="menu-scrim2" onClick={() => setMenu(null)} />
                  <div className="tb-pop list">
                    {SIZES.map((v, i) => <button type="button" key={v} className="tb-pop-item" onMouseDown={tb} onClick={() => { exec('fontSize', v); setMenu(null); }}>{t.compose.sizes[i]}</button>)}
                  </div>
                </>
              )}
            </div>
            <span className="tb-sep" />
            <button type="button" className="tb-btn" aria-label={t.compose.bold} title={t.compose.bold} onMouseDown={tb} onClick={() => exec('bold')}><Icon name="bold" size={16} /></button>
            <button type="button" className="tb-btn" aria-label={t.compose.italic} title={t.compose.italic} onMouseDown={tb} onClick={() => exec('italic')}><Icon name="italic" size={16} /></button>
            <button type="button" className="tb-btn" aria-label={t.compose.underline} title={t.compose.underline} onMouseDown={tb} onClick={() => exec('underline')}><Icon name="underline" size={16} /></button>
            <div className="tb-menu-wrap">
              <button type="button" className={'tb-btn' + (menu === 'color' ? ' on' : '')} aria-label={t.compose.color} title={t.compose.color} onMouseDown={tb} onClick={() => openMenu('color')}><Icon name="textColor" size={16} /></button>
              {menu === 'color' && (
                <>
                  <div className="menu-scrim2" onClick={() => setMenu(null)} />
                  <div className="tb-pop swatches">
                    {COLORS.map((c) => <button type="button" key={c} className="swatch" style={{ background: c }} aria-label={c} title={c} onMouseDown={tb} onClick={() => { exec('foreColor', c); setMenu(null); }} />)}
                  </div>
                </>
              )}
            </div>
            <span className="tb-sep" />
            <div className="tb-menu-wrap">
              <button type="button" className={'tb-btn' + (menu === 'align' ? ' on' : '')} aria-label={t.compose.align} title={t.compose.align} onMouseDown={tb} onClick={() => openMenu('align')}><Icon name="alignLeft" size={16} /><Icon name="chevDown" size={11} /></button>
              {menu === 'align' && (
                <>
                  <div className="menu-scrim2" onClick={() => setMenu(null)} />
                  <div className="tb-pop row">
                    {ALIGNS.map((a) => <button type="button" key={a.cmd} className="tb-btn" aria-label={a.label} title={a.label} onMouseDown={tb} onClick={() => { exec(a.cmd); setMenu(null); }}><Icon name={a.icon} size={16} /></button>)}
                  </div>
                </>
              )}
            </div>
            <button type="button" className="tb-btn" aria-label={t.compose.listNumber} title={t.compose.listNumber} onMouseDown={tb} onClick={() => exec('insertOrderedList')}><Icon name="listNumber" size={16} /></button>
            <button type="button" className="tb-btn" aria-label={t.compose.listBullet} title={t.compose.listBullet} onMouseDown={tb} onClick={() => exec('insertUnorderedList')}><Icon name="listBullet" size={16} /></button>
            <button type="button" className="tb-btn" aria-label={t.compose.outdent} title={t.compose.outdent} onMouseDown={tb} onClick={() => exec('outdent')}><Icon name="outdent" size={16} /></button>
            <button type="button" className="tb-btn" aria-label={t.compose.indent} title={t.compose.indent} onMouseDown={tb} onClick={() => exec('indent')}><Icon name="indent" size={16} /></button>
          </div>
        )}
        <div className="composer-foot">
          <div className="send-split">
            <button type="button" className="btn-primary send-main" disabled={sending || jobs.length > 0 || loadingImages} title={uploading ? t.compose.uploadsRunning : failed ? t.compose.uploadsFailed : undefined} onClick={() => void send()}>
              <Icon name="send" size={16} /> {t.compose.send}
            </button>
          </div>
          <button type="button" className={'icon-btn' + (showFormat ? ' on' : '')} aria-label={t.compose.format} title={t.compose.format} aria-pressed={showFormat} onClick={() => setShowFormat((v) => !v)}><span className="aa-glyph">Aa</span></button>
          <button type="button" className="icon-btn" aria-label={t.compose.attach} title={t.compose.attach} onClick={() => fileRef.current?.click()}><Icon name="paperclip" size={17} /></button>
          <button type="button" className="icon-btn" aria-label={t.compose.link} title={t.compose.link} onClick={insertLink}><Icon name="link" size={17} /></button>
          <div className="tb-emoji-wrap">
            <button type="button" className={'icon-btn' + (menu === 'emoji' ? ' on' : '')} aria-label={t.compose.emoji} title={t.compose.emoji} onClick={() => openMenu('emoji')}><Icon name="smile" size={17} /></button>
            {menu === 'emoji' && (
              <>
                <div className="emoji-scrim" onClick={() => setMenu(null)} />
                <div className="emoji-pop">
                  {EMOJIS.map((e) => <button type="button" key={e} className="emoji-cell" onClick={() => { setMenu(null); exec('insertText', e); }}>{e}</button>)}
                </div>
              </>
            )}
          </div>
          <button type="button" className="icon-btn" aria-label={t.compose.image} title={t.compose.image} onClick={() => imageRef.current?.click()}><Icon name="image" size={17} /></button>
          <button type="button" className="icon-btn" aria-label={t.compose.signature} title={t.compose.signature} onClick={toggleSignature}><Icon name="signature" size={17} /></button>
          <button type="button" className="icon-btn cmp-discard" aria-label={t.compose.discard} title={t.compose.discard} onClick={() => void discard()}><Icon name="trash2" size={17} /></button>
        </div>
      </div>
    </div>
  );
}
