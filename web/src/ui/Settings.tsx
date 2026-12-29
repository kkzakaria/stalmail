// Réglages (spec §7.4 ; portage de design/mail-settings.jsx) : catégories à gauche, panneau à droite,
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { canNotify, unlockAudio } from '../app/notify';
import { useReminders } from '../app/reminders';
import { ACCENTS, DENSITIES, FONTS, LIST_WIDTH, setPrefs, usePrefs, type Font } from '../app/prefs';
import type { Theme } from '../app/theme';
import type { ToastAction } from '../app/useToast';
import { sendDelay, setSendDelay } from '../app/useSend';
import { htmlToText, parseRecipients } from '../jmap/compose';
import type { FiltersApi, GlobalForward, RuleForm, Vacation } from '../jmap/filters';
import type { Mailbox } from '../jmap/mail';
import { fromOf, type Identity, type IdentityPatch } from '../jmap/send';
import { t } from '../strings';
import { isHelpCause, type HelpCause } from './agenda/PushHelp';
import { Avatar, colorFor, PALETTE, type Label } from './bits';
import { Icon } from './icons';
import { FiltersPanel } from './Filters';
import { sanitizeEmailHtml } from './sanitize';

export const SECTIONS = [
  { id: 'profile', icon: 'user', group: 'account' },
  { id: 'compose', icon: 'signature', group: 'account' },
  { id: 'labels', icon: 'tag', group: 'account' },
  { id: 'filters', icon: 'filter', group: 'account' },
  { id: 'privacy', icon: 'lock', group: 'account' },
  { id: 'appearance', icon: 'sun', group: 'device' },
  { id: 'notifications', icon: 'bell', group: 'device' },
] as const;
export type Section = (typeof SECTIONS)[number]['id'];
export const sectionOf = (s: string): Section => SECTIONS.find((x) => x.id === s)?.id ?? SECTIONS[0].id;

export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return (
    <button type="button" className={'switch' + (on ? ' on' : '')} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}>
      <span className="switch-knob" />
    </button>
  );
}

// Groupe de boutons radio (motif ARIA) : un seul arrêt de tabulation, les flèches choisissent l'option voisine.
export function Seg<T extends string | number>({ value, options, label, onChange }: { value: T; options: { value: T; label: string }[]; label: string; onChange: (v: T) => void }) {
  const current = Math.max(0, options.findIndex((o) => o.value === value));
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (current + step + options.length) % options.length;
    onChange(options[next].value);
    (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className="seg" role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {options.map((o, i) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} tabIndex={i === current ? 0 : -1} className={'seg-opt' + (value === o.value ? ' on' : '')} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Card({ title, last, children }: { title?: string; last?: boolean; children: ReactNode }) {
  return (
    <div className={'set-card' + (last ? ' last' : '')}>
      {title && <div className="set-card-h">{title}</div>}
      <div className="set-card-body">{children}</div>
    </div>
  );
}

export function Row({ title, desc, stacked, children }: { title: string; desc?: string; stacked?: boolean; children?: ReactNode }) {
  return (
    <div className={'set-row' + (stacked ? ' stacked' : '')}>
      <div className="set-row-k">
        <div className="set-row-title">{title}</div>
        {desc && <div className="set-row-desc">{desc}</div>}
      </div>
      {children != null && <div className="set-row-ctrl">{children}</div>}
    </div>
  );
}

function Appearance({ theme, onTheme }: { theme: Theme; onTheme: (v: Theme) => void }) {
  const p = usePrefs();
  return (
    <>
      <Card title={t.settings.theme}>
        <div className="set-theme-grid">
          {(['light', 'dark'] as const).map((o) => (
            <button key={o} type="button" className={'set-theme-card' + (theme === o ? ' on' : '')} aria-pressed={theme === o} onClick={() => onTheme(o)}>
              <span className="stc-prev" data-theme={o}>
                <span className="stc-side" />
                <span className="stc-main">
                  <span className="stc-bar" />
                  <span className="stc-line" />
                  <span className="stc-line sh" />
                </span>
              </span>
              <span className="stc-name">
                <Icon name={o === 'light' ? 'sun' : 'moon'} size={15} /> {t.settings[o]}
                {theme === o && <Icon name="check" size={16} className="stc-check" />}
              </span>
            </button>
          ))}
        </div>
      </Card>
      <Card title={t.settings.accent}>
        <div className="set-accent-row">
          {ACCENTS.map((c) => (
            <button key={c} type="button" className={'set-accent' + (p.accent === c ? ' on' : '')} style={{ background: c }} aria-label={t.settings.accentName(c)} title={t.settings.accentName(c)} aria-pressed={p.accent === c} onClick={() => setPrefs({ accent: c })}>
              {p.accent === c && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
      </Card>
      <Card title={t.settings.list} last>
        <Row title={t.settings.density} desc={t.settings.densityDesc}>
          <Seg label={t.settings.density} value={p.density} options={DENSITIES.map((d) => ({ value: d, label: t.settings.densities[d] }))} onChange={(density) => setPrefs({ density })} />
        </Row>
        <Row title={t.settings.font}>
          <select className="set-select" aria-label={t.settings.font} value={p.font} onChange={(e) => setPrefs({ font: e.target.value as Font })}>
            {(Object.keys(FONTS) as Font[]).map((f) => (
              <option key={f} value={f}>
                {t.settings.fonts[f]}
              </option>
            ))}
          </select>
        </Row>
        <Row title={t.settings.listWidth} desc={t.settings.px(p.listWidth)}>
          <input type="range" className="set-range" aria-label={t.settings.listWidth} min={LIST_WIDTH.min} max={LIST_WIDTH.max} step={LIST_WIDTH.step} value={p.listWidth} onChange={(e) => setPrefs({ listWidth: Number(e.target.value) })} />
        </Row>
      </Card>
    </>
  );
}

type Save = (patch: IdentityPatch) => Promise<boolean>;
const clean = (html: string) => sanitizeEmailHtml(html, { allowRemote: false, cid: () => undefined, editor: true }).html;
const SIG_IMAGE_MAX = 100_000; // la signature est stockée dans l'identité, recopiée dans chaque message
const SIG_MAX = 200_000; // signature complète (texte et images en data:), au-delà l'identité devient trop lourde
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']; // comme l'éditeur de messages

function Profile({ identity, onSave, onToast }: { identity: Identity; onSave: Save; onToast: (msg: string) => void }) {
  const current = { name: fromOf(identity).name ?? '', replyTo: identity.replyTo?.[0]?.email ?? '' };
  const [name, setName] = useState(current.name);
  const [replyTo, setReplyTo] = useState(current.replyTo);
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  // Valeurs courantes lues aussi à la fermeture des réglages (sans blur, la saisie serait perdue).
  const typed = useRef({ name, replyTo });
  typed.current = { name, replyTo };
  const save = useRef(onSave);
  save.current = onSave;
  // Dernière valeur connue du serveur (relue à chaque rendu) et dernière valeur envoyée : l'enregistrement à la fermeture
  // ne doit ni se comparer à l'état du premier rendu, ni renvoyer ce que le blur vient d'envoyer.
  const known = useRef(current);
  known.current = current;
  const sent = useRef<{ name?: string; replyTo?: string }>({});
  const toast = useRef(onToast);
  toast.current = onToast;
  const namePatch = (n: string) => {
    const v = n.trim();
    return v === known.current.name || v === sent.current.name ? null : { name: v || identity.email }; // vide : nom par défaut de Stalwart
  };
  const replyPatch = (raw: string): IdentityPatch | null | 'invalid' => {
    const v = raw.trim();
    if (v === known.current.replyTo || v === sent.current.replyTo) return null;
    const r = parseRecipients(v);
    if (v && (r.valid.length !== 1 || r.invalid.length)) return 'invalid';
    return { replyTo: v ? [{ email: r.valid[0].email }] : null };
  };
  const send = (patch: IdentityPatch, key: 'name' | 'replyTo', value: string) => {
    sent.current[key] = value.trim();
    return save.current(patch).then((ok) => {
      if (!ok) delete sent.current[key]; // échec : le prochain blur ou la fermeture réessaie
      return ok;
    });
  };
  useEffect(
    () => () => {
      const n = namePatch(typed.current.name);
      const r = replyPatch(typed.current.replyTo);
      if (r === 'invalid') toast.current(t.settings.replyToInvalid); // le message du champ n'est plus visible
      if (n) void send(n, 'name', typed.current.name);
      if (r && r !== 'invalid') void send(r, 'replyTo', typed.current.replyTo);
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const commitName = () => {
    const n = namePatch(name);
    if (n) void send(n, 'name', name).then((ok) => setNameError(ok ? null : t.settings.saveFailed));
  };
  const commitReplyTo = () => {
    const r = replyPatch(replyTo);
    if (r === 'invalid') return setError(t.settings.replyToInvalid);
    setError(null);
    if (r) void send(r, 'replyTo', replyTo).then((ok) => setError(ok ? null : t.settings.saveFailed));
  };
  const enter = (e: { key: string; currentTarget: HTMLInputElement }) => e.key === 'Enter' && e.currentTarget.blur();
  return (
    <>
      <div className="set-id">
        <Avatar name={current.name || identity.email} color={colorFor(identity.email)} size="lg" />
        <div className="set-id-meta">
          <div className="set-id-name">
            <span>{current.name || identity.email.split('@')[0]}</span>
          </div>
          <div className="set-id-mail">{identity.email}</div>
        </div>
      </div>
      <Card title={t.settings.identity} last>
        <Row title={t.settings.name} desc={nameError ?? t.settings.nameDesc}>
          <input className="set-input" aria-label={t.settings.name} aria-invalid={!!nameError} value={name} placeholder={t.settings.namePlaceholder} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={enter} />
        </Row>
        <Row title={t.settings.address} desc={t.settings.addressDesc}>
          <div className="set-copy">
            <span>{identity.email}</span>
            <button type="button" className="icon-btn sm" aria-label={t.settings.copy} title={t.settings.copy} onClick={() => void navigator.clipboard?.writeText(identity.email).then(() => onToast(t.settings.copied), () => undefined)}>
              <Icon name="copy" size={15} />
            </button>
          </div>
        </Row>
        <Row title={t.settings.replyTo} desc={error ?? t.settings.replyToDesc}>
          <input className="set-input" type="email" aria-label={t.settings.replyTo} aria-invalid={!!error} value={replyTo} placeholder={identity.email} onChange={(e) => setReplyTo(e.target.value)} onBlur={commitReplyTo} onKeyDown={enter} />
        </Row>
      </Card>
    </>
  );
}

const readDataUrl = (f: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });

// Signature riche (portage de SigEditor) : enregistrée dans l'identité en quittant l'éditeur, HTML assaini.
function SigEditor({ identity, onSave, onToast }: { identity: Identity; onSave: Save; onToast: (msg: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const saved = useRef(identity.htmlSignature);
  const save = useRef(onSave);
  save.current = onSave;
  const commitFrom = (el: HTMLElement | null) => {
    const raw = el?.innerHTML ?? '';
    const html = (htmlToText(raw).trim() || el?.querySelector('img')) ? clean(raw) : ''; // vide : pas de signature
    if (html === saved.current) return;
    if (html.length > SIG_MAX) return onToast(t.settings.sigTooBig);
    void save.current({ htmlSignature: html, textSignature: htmlToText(html).trim() }).then((ok) => {
      if (ok) saved.current = html; // en cas d'échec, le prochain blur réessaie
    });
  };
  const commit = () => commitFrom(ref.current);
  useEffect(() => {
    const el = ref.current;
    if (el) el.innerHTML = clean(identity.htmlSignature);
    return () => commitFrom(el); // quitter les réglages sans blur : le nœud détaché garde son contenu
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const exec = (cmd: string, value?: string) => {
    ref.current?.focus();
    document.execCommand(cmd, false, value);
  };
  const keep = (e: { preventDefault: () => void }) => e.preventDefault(); // le clic sur la barre garde la sélection
  // Collage assaini dès l'insertion (pas seulement à l'enregistrement) : ce qui s'affiche est ce qui sera gardé.
  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const html = e.clipboardData.getData('text/html');
    const text = e.clipboardData.getData('text/plain');
    const img = [...e.clipboardData.files].find((f) => IMAGE_TYPES.includes(f.type));
    e.preventDefault();
    if (html) exec('insertHTML', clean(html));
    else if (text) exec('insertText', text);
    else if (img) void insertImage(img); // capture d'écran : mêmes règles que le bouton Image
  };
  const addLink = () => {
    const url = window.prompt(t.compose.linkPrompt, 'https://');
    if (url && /^(https?:|mailto:)/i.test(url.trim()) && url.trim() !== 'https://') exec('createLink', url.trim());
  };
  const addImage = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) void insertImage(f);
  };
  const insertImage = async (f: File) => {
    if (f.size > SIG_IMAGE_MAX) return onToast(t.settings.sigImageTooBig);
    const url = await readDataUrl(f).catch(() => null);
    if (!url) return onToast(t.compose.imageUnreadable);
    exec('insertImage', url);
    commit();
  };
  return (
    <div className="sig-editor">
      <div className="sig-toolbar">
        <button type="button" className="tb-btn" aria-label={t.compose.bold} title={t.compose.bold} onMouseDown={keep} onClick={() => exec('bold')}><Icon name="bold" size={16} /></button>
        <button type="button" className="tb-btn" aria-label={t.compose.italic} title={t.compose.italic} onMouseDown={keep} onClick={() => exec('italic')}><Icon name="italic" size={16} /></button>
        <button type="button" className="tb-btn" aria-label={t.compose.underline} title={t.compose.underline} onMouseDown={keep} onClick={() => exec('underline')}><Icon name="underline" size={16} /></button>
        <span className="tb-sep" />
        <button type="button" className="tb-btn" aria-label={t.compose.link} title={t.compose.link} onMouseDown={keep} onClick={addLink}><Icon name="link" size={16} /></button>
        <button type="button" className="tb-btn" aria-label={t.compose.image} title={t.compose.image} onMouseDown={keep} onClick={() => fileRef.current?.click()}><Icon name="image" size={16} /></button>
        <input ref={fileRef} type="file" accept={IMAGE_TYPES.join(',')} hidden onChange={addImage} />
      </div>
      <div ref={ref} className="rte sig-rte" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={t.settings.signature} data-placeholder={t.settings.sigPlaceholder} onBlur={commit} onPaste={onPaste} />
    </div>
  );
}

function Compose({ identity, onSave, onToast }: { identity: Identity; onSave: Save; onToast: (msg: string) => void }) {
  const [delay, setDelay] = useState(sendDelay);
  return (
    <>
      <Card title={t.settings.signature}>
        <Row stacked title={t.settings.signature} desc={t.settings.signatureDesc}>
          <SigEditor identity={identity} onSave={onSave} onToast={onToast} />
        </Row>
      </Card>
      <Card title={t.settings.send} last>
        <Row title={t.settings.sendDelay} desc={t.settings.sendDelayDesc}>
          <Seg
            label={t.settings.sendDelay}
            value={delay}
            options={[0, 10, 30].map((v) => ({ value: v, label: t.settings.delays[v] }))}
            onChange={(v) => {
              setSendDelay(v);
              setDelay(v);
            }}
          />
        </Row>
      </Card>
    </>
  );
}

export interface LabelOps {
  onCreate: (name: string, color: string) => void;
  onRename: (id: string, name: string) => Promise<boolean>;
  onRecolor: (id: string, color: string) => void;
  onDelete: (label: Label) => void;
}

function Swatches({ value, label, onPick }: { value: string; label: (c: string) => string; onPick: (c: string) => void }) {
  return (
    <div className="swatches">
      {PALETTE.map((c) => (
        <button key={c} type="button" className={'sw' + (value === c ? ' on' : '')} style={{ background: c }} aria-label={label(c)} title={label(c)} aria-pressed={value === c} onClick={() => onPick(c)} />
      ))}
    </div>
  );
}

// Ligne d'étiquette (portage de SetLabelRow) : couleur, nom renommé en quittant le champ, suppression confirmée.
function LabelRow({ label, ops }: { label: Label; ops: LabelOps }) {
  const [name, setName] = useState(label.name);
  const [colors, setColors] = useState(false);
  useEffect(() => setName(label.name), [label.name]);
  const commit = async () => {
    const n = name.trim();
    if (!n || n === label.name || !(await ops.onRename(label.id, n))) setName(label.name);
  };
  return (
    <div className="set-label-row">
      <div className="set-label-color">
        <button type="button" className="set-label-dot" style={{ background: label.color }} aria-label={t.settings.labelColor(label.name)} title={t.settings.labelColor(label.name)} aria-expanded={colors} onClick={() => setColors((o) => !o)} />
        {colors && (
          <>
            <div className="menu-scrim" onClick={() => setColors(false)} />
            <div className="popover" style={{ top: '100%', left: 0, marginTop: 6, minWidth: 0, zIndex: 60, padding: 6 }}>
              <Swatches
                value={label.color}
                label={t.labels.color}
                onPick={(c) => {
                  ops.onRecolor(label.id, c);
                  setColors(false);
                }}
              />
            </div>
          </>
        )}
      </div>
      <input
        className="set-label-name"
        aria-label={t.settings.labelRename(label.name)}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            e.stopPropagation();
            setName(label.name);
            e.currentTarget.blur();
          }
        }}
      />
      <button type="button" className="icon-btn sm set-label-del" aria-label={t.settings.labelDelete(label.name)} title={t.settings.labelDelete(label.name)} onClick={() => ops.onDelete(label)}>
        <Icon name="trash2" size={16} />
      </button>
    </div>
  );
}

function Labels({ labels, ops }: { labels: Label[]; ops: LabelOps }) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState(PALETTE[0]);
  const close = () => {
    setCreating(false);
    setName('');
  };
  const submit = () => {
    if (!name.trim()) return;
    ops.onCreate(name.trim(), color);
    close();
  };
  return (
    <Card title={t.settings.labelsCount(labels.length)} last>
      <div className="set-labels">
        {!labels.length && <div className="set-empty">{t.settings.labelsEmpty}</div>}
        {labels.map((l) => (
          <LabelRow key={l.id} label={l} ops={ops} />
        ))}
      </div>
      {creating ? (
        <div className="set-label-create">
          <span className="set-label-dot" style={{ background: color }} />
          <input
            autoFocus
            className="set-label-name"
            aria-label={t.settings.labelName}
            placeholder={t.settings.labelName}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
              if (e.key === 'Escape') {
                e.stopPropagation();
                close();
              }
            }}
          />
          <div className="set-label-palette">
            <Swatches value={color} label={t.labels.color} onPick={setColor} />
          </div>
          <button type="button" className="btn-primary" style={{ height: 32, fontSize: 12.5 }} disabled={!name.trim()} onClick={submit}>
            {t.settings.labelCreate}
          </button>
          <button type="button" className="icon-btn sm" aria-label={t.settings.labelCancel} title={t.settings.labelCancel} onClick={close}>
            <Icon name="x" size={16} />
          </button>
        </div>
      ) : (
        <button type="button" className="set-add" onClick={() => setCreating(true)}>
          <Icon name="plus" size={16} /> {t.settings.labelNew}
        </button>
      )}
    </Card>
  );
}

// L'autorisation du navigateur est demandée au moment d'activer (geste de l'utilisateur, exigé par Safari).
function Notifications({ onToast, onEnableReminders, onPushHelp, calendarOff, onRelogin }: {
  onToast: (msg: string) => void; onEnableReminders?: () => void; onPushHelp?: (cause: HelpCause) => void; calendarOff?: boolean; onRelogin?: () => void;
}) {
  const p = usePrefs();
  const r = useReminders();
  const until = r.until ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' }).format(new Date(r.until)) : '';
  const off = r.status === 'off' || r.status === 'error';
  // Abonnement créé, pas encore vérifié par le serveur (RFC 8620 §7.2.2) : ni actif ni inactif.
  const remindersDesc = calendarOff ? t.calendar.remindersRelogin
    : r.status === 'active' ? t.calendar.remindersUntil(until) : r.status === 'pending' ? t.calendar.remindersWaiting : t.calendar.remindersOff;
  const supported = canNotify();
  const toggle = async (on: boolean) => {
    if (!on) return setPrefs({ notify: false });
    const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    if (perm === 'granted') setPrefs({ notify: true });
    else onToast(t.settings.notifyDenied);
  };
  return (
    <>
      <Card title={t.settings.device} last>
        <Row title={t.settings.notifySystem} desc={supported ? t.settings.notifySystemDesc : t.settings.notifyUnsupported}>
          {supported && <Switch label={t.settings.notifySystem} on={p.notify && Notification.permission === 'granted'} onChange={(v) => void toggle(v)} />}
        </Row>
        <Row title={t.settings.sound}>
          <Switch label={t.settings.sound} on={p.sound} onChange={(sound) => {
            if (sound) unlockAudio();
            setPrefs({ sound });
          }} />
        </Row>
        <Row title={t.calendar.remindersRow} desc={remindersDesc}>
          {calendarOff ? (
            onRelogin && <button type="button" className="btn-soft" onClick={onRelogin}>{t.calendar.reloginAction}</button>
          ) : isHelpCause(r.status) ? (
            onPushHelp && <button type="button" className="btn-soft" onClick={() => onPushHelp(r.status as HelpCause)}>{t.calendar.remindersHow}</button>
          ) : (
            off && onEnableReminders && <button type="button" className="btn-soft" onClick={onEnableReminders}>{t.calendar.remindersEnable}</button>
          )}
        </Row>
      </Card>
      <div className="set-note">
        <Icon name="bell" size={16} />
        <span>{t.settings.iosNote}</span>
      </div>
      <div className="set-note">
        <Icon name="bell" size={16} />
        <span>{t.calendar.weekNote}</span>
      </div>
    </>
  );
}

// Espace compte de Stalwart (mot de passe, validation en deux étapes) : adresse fournie par le frontal (/config.json).
function useAccountUrl() {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    fetch('/config.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((c: { accountUrl?: unknown } | null) => {
        if (!off && typeof c?.accountUrl === 'string' && /^https:\/\//.test(c.accountUrl)) setUrl(c.accountUrl);
      })
      .catch(() => undefined); // pas de configuration (développement) : pas de lien
    return () => {
      off = true;
    };
  }, []);
  return url;
}

function Privacy() {
  const p = usePrefs();
  const accountUrl = useAccountUrl();
  return (
    <>
      <Card title={t.settings.privacy} last={!accountUrl}>
        <Row title={t.settings.blockImages} desc={t.settings.blockImagesDesc}>
          <Switch label={t.settings.blockImages} on={p.blockImages} onChange={(blockImages) => setPrefs({ blockImages })} />
        </Row>
      </Card>
      {accountUrl && (
        <Card title={t.settings.security} last>
          <a className="set-account-row" href={accountUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}>
            <span className="set-account-ic">
              <Icon name="lock" size={17} />
            </span>
            <span className="set-account-meta">
              <b>{t.settings.account}</b>
              <span>{t.settings.accountDesc}</span>
            </span>
            <Icon name="chevRight" size={17} className="set-account-caret" />
          </a>
        </Card>
      )}
    </>
  );
}

const Loading = () => (
  <Card last>
    <Row title={t.settings.loading} />
  </Card>
);

export interface SettingsProps {
  section: string;
  email: string;
  identity: Identity | null;
  onSaveIdentity: Save;
  labels: Label[];
  labelOps: LabelOps;
  filters: FiltersApi | null; // null : compte partagé actif, rubrique masquée
  mailboxes: Mailbox[];
  onVacationChange: (v: Vacation) => void;
  mine: string[]; // adresses de l'utilisateur (identités), vide tant qu'elles ne sont pas chargées
  onForwardChange: (f: GlobalForward | null) => void;
  vacationRev: number;
  rulesRev: number;
  editRule: RuleForm | null;
  onEditRuleDone: () => void;
  ensureArchive: () => Promise<string>;
  onToast: (msg: string, action?: ToastAction) => void;
  theme: Theme;
  onTheme: (v: Theme) => void;
  onSection: (s: Section) => void;
  onClose: () => void;
  onOpenNav: () => void;
  onEnableReminders?: () => void;
  onPushHelp?: (cause: HelpCause) => void;
  calendarOff?: boolean; // jeton sans le scope calendars
  onRelogin?: () => void;
}

export function Settings(p: SettingsProps) {
  const sections = SECTIONS.filter((s) => s.id !== 'filters' || p.filters);
  const cat = sections.find((s) => s.id === p.section)?.id ?? SECTIONS[0].id;
  const [drill, setDrill] = useState(false); // mobile : panneau ouvert
  // Focus amené sur le titre de la section affichée (ouverture, changement de section, passage liste → panneau),
  // et rendu à la catégorie au retour à la liste sur mobile (spec §7.5).
  const heading = useRef<HTMLHeadingElement>(null);
  const navItem = useRef<HTMLButtonElement>(null);
  const backToList = useRef(false);
  useEffect(() => {
    if (backToList.current) {
      backToList.current = false;
      return navItem.current?.focus();
    }
    // Téléphone, liste affichée : le panneau est display:none, le focus va à la catégorie courante.
    if (!heading.current?.getClientRects().length) return navItem.current?.focus();
    heading.current.focus({ preventScroll: true });
  }, [cat, drill]);
  const meta = t.settings.sections[cat];
  const group = SECTIONS.find((s) => s.id === cat)!.group;
  const panel = () => {
    const id = p.identity;
    switch (cat) {
      case 'profile':
        return id ? <Profile key={id.id} identity={id} onSave={p.onSaveIdentity} onToast={p.onToast} /> : <Loading />;
      case 'compose':
        return id ? <Compose key={id.id} identity={id} onSave={p.onSaveIdentity} onToast={p.onToast} /> : <Loading />;
      case 'labels':
        return <Labels labels={p.labels} ops={p.labelOps} />;
      case 'filters':
        return p.filters ? <FiltersPanel api={p.filters} mailboxes={p.mailboxes} labels={p.labels} onToast={p.onToast} onVacationChange={p.onVacationChange} mine={p.mine} onForwardChange={p.onForwardChange} editRule={p.editRule} onEditRuleDone={p.onEditRuleDone} ensureArchive={p.ensureArchive} vacationRev={p.vacationRev} rulesRev={p.rulesRev} /> : <Loading />;
      case 'privacy':
        return <Privacy />;
      case 'appearance':
        return <Appearance theme={p.theme} onTheme={p.onTheme} />;
      case 'notifications':
        return <Notifications onToast={p.onToast} onEnableReminders={p.onEnableReminders} onPushHelp={p.onPushHelp} calendarOff={p.calendarOff} onRelogin={p.onRelogin} />;
    }
  };
  return (
    <section className="settings" aria-label={t.settings.title}>
      <div className="set-top">
        <button type="button" className="icon-btn nav-toggle" aria-label={t.nav.menu} title={t.nav.menu} onClick={p.onOpenNav}>
          <Icon name="menu" size={20} />
        </button>
        {drill && (
          <button
            type="button"
            className="icon-btn sm set-back"
            aria-label={t.settings.back} title={t.settings.back}
            onClick={() => {
              backToList.current = true;
              setDrill(false);
            }}
          >
            <Icon name="chevLeft" size={18} />
          </button>
        )}
        <h2>{t.settings.title}</h2>
        <span className="set-top-sp" />
        <button type="button" className="icon-btn sm" aria-label={t.settings.close} title={t.settings.close} onClick={p.onClose}>
          <Icon name="x" size={18} />
        </button>
      </div>
      <div className="set-body" data-drill={drill ? 'true' : 'false'}>
        <nav className="set-nav scroll" aria-label={t.settings.title}>
          {sections.map((s, i) => (
            <div key={s.id} style={{ display: 'contents' }}>
              {(i === 0 || sections[i - 1].group !== s.group) && (
                <div className={'set-nav-group' + (i === 0 ? ' first' : '')}>{s.group === 'account' ? t.settings.groupAccount : t.settings.groupDevice}</div>
              )}
              <button
                type="button"
                ref={cat === s.id ? navItem : undefined}
                className={'set-nav-item' + (cat === s.id ? ' on' : '')}
                aria-current={cat === s.id ? 'page' : undefined}
                onClick={() => {
                  p.onSection(s.id);
                  setDrill(true);
                }}
              >
                <span className="set-nav-ic">
                  <Icon name={s.icon} size={18} />
                </span>
                <span className="set-nav-tx">
                  <b>{t.settings.sections[s.id].name}</b>
                  <span>{t.settings.sections[s.id].desc}</span>
                </span>
                <Icon name="chevRight" size={17} className="set-nav-caret" />
              </button>
            </div>
          ))}
        </nav>
        <div className="set-pane scroll">
          <div className="set-pane-inner fade-in" key={cat}>
            <div className="set-pane-head">
              <h3 ref={heading} tabIndex={-1} className="set-pane-title">{meta.name}</h3>
              <div className="set-pane-desc">{meta.desc}</div>
              <div className={'set-scope' + (group === 'device' ? ' is-app' : '')}>
                <Icon name={group === 'device' ? 'settings' : 'user'} size={14} />
                <span>{group === 'device' ? t.settings.scopeDevice : t.settings.scopeAccount(p.email)}</span>
              </div>
            </div>
            {panel()}
          </div>
        </div>
      </div>
    </section>
  );
}
