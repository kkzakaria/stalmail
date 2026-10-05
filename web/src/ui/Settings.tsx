// Réglages (spec §7.4 ; portage de design/mail-settings.jsx) : catégories à gauche, panneau à droite,
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { ACCENTS, DENSITIES, LIST_WIDTH, setPrefs, usePrefs } from '../app/prefs';
import type { Theme } from '../app/theme';
import { sendDelay, setSendDelay } from '../app/useSend';
import { htmlToText, parseRecipients } from '../jmap/compose';
import { fromOf, type Identity, type IdentityPatch } from '../jmap/send';
import { t } from '../strings';
import { Avatar, colorFor } from './bits';
import { Icon } from './icons';
import { sanitizeEmailHtml } from './sanitize';

export const SECTIONS = [
  { id: 'profile', icon: 'user', group: 'account' },
  { id: 'compose', icon: 'signature', group: 'account' },
  { id: 'privacy', icon: 'lock', group: 'account' },
  { id: 'appearance', icon: 'sun', group: 'device' },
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

export function Seg<T extends string | number>({ value, options, label, onChange }: { value: T; options: { value: T; label: string }[]; label: string; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={'seg-opt' + (value === o.value ? ' on' : '')} onClick={() => onChange(o.value)}>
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
            <button key={c} type="button" className={'set-accent' + (p.accent === c ? ' on' : '')} style={{ background: c }} aria-label={t.settings.accentName(c)} aria-pressed={p.accent === c} onClick={() => setPrefs({ accent: c })}>
              {p.accent === c && <Icon name="check" size={16} />}
            </button>
          ))}
        </div>
      </Card>
      <Card title={t.settings.list} last>
        <Row title={t.settings.density} desc={t.settings.densityDesc}>
          <Seg label={t.settings.density} value={p.density} options={DENSITIES.map((d) => ({ value: d, label: t.settings.densities[d] }))} onChange={(density) => setPrefs({ density })} />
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

function Profile({ identity, onSave, onToast }: { identity: Identity; onSave: Save; onToast: (msg: string) => void }) {
  const current = { name: fromOf(identity).name ?? '', replyTo: identity.replyTo?.[0]?.email ?? '' };
  const [name, setName] = useState(current.name);
  const [replyTo, setReplyTo] = useState(current.replyTo);
  const [error, setError] = useState<string | null>(null);
  const commitName = () => {
    const n = name.trim();
    if (n !== current.name) void onSave({ name: n || identity.email }); // vide : nom par défaut de Stalwart (l'adresse)
  };
  const commitReplyTo = () => {
    const v = replyTo.trim();
    if (v === current.replyTo) return setError(null);
    const r = parseRecipients(v);
    if (v && (r.valid.length !== 1 || r.invalid.length)) return setError(t.settings.replyToInvalid);
    setError(null);
    void onSave({ replyTo: v ? [{ email: r.valid[0].email }] : null });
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
        <Row title={t.settings.name} desc={t.settings.nameDesc}>
          <input className="set-input" aria-label={t.settings.name} value={name} placeholder={t.settings.namePlaceholder} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={enter} />
        </Row>
        <Row title={t.settings.address} desc={t.settings.addressDesc}>
          <div className="set-copy">
            <span>{identity.email}</span>
            <button type="button" className="icon-btn sm" aria-label={t.settings.copy} onClick={() => void navigator.clipboard?.writeText(identity.email).then(() => onToast(t.settings.copied), () => undefined)}>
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
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = clean(identity.htmlSignature);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const commit = () => {
    const raw = ref.current?.innerHTML ?? '';
    const html = htmlToText(raw).trim() || ref.current?.querySelector('img') ? clean(raw) : ''; // vide : pas de signature
    if (html === saved.current) return;
    saved.current = html;
    void onSave({ htmlSignature: html, textSignature: htmlToText(html).trim() });
  };
  const exec = (cmd: string, value?: string) => {
    ref.current?.focus();
    document.execCommand(cmd, false, value);
  };
  const keep = (e: { preventDefault: () => void }) => e.preventDefault(); // le clic sur la barre garde la sélection
  const addLink = () => {
    const url = window.prompt(t.compose.linkPrompt, 'https://');
    if (url && /^(https?:|mailto:)/i.test(url.trim()) && url.trim() !== 'https://') exec('createLink', url.trim());
  };
  const addImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > SIG_IMAGE_MAX) return onToast(t.settings.sigImageTooBig);
    exec('insertImage', await readDataUrl(f).catch(() => ''));
    commit();
  };
  return (
    <div className="sig-editor">
      <div className="sig-toolbar">
        <button type="button" className="tb-btn" aria-label={t.compose.bold} onMouseDown={keep} onClick={() => exec('bold')}><Icon name="bold" size={16} /></button>
        <button type="button" className="tb-btn" aria-label={t.compose.italic} onMouseDown={keep} onClick={() => exec('italic')}><Icon name="italic" size={16} /></button>
        <button type="button" className="tb-btn" aria-label={t.compose.underline} onMouseDown={keep} onClick={() => exec('underline')}><Icon name="underline" size={16} /></button>
        <span className="tb-sep" />
        <button type="button" className="tb-btn" aria-label={t.compose.link} onMouseDown={keep} onClick={addLink}><Icon name="link" size={16} /></button>
        <button type="button" className="tb-btn" aria-label={t.compose.image} onMouseDown={keep} onClick={() => fileRef.current?.click()}><Icon name="image" size={16} /></button>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => void addImage(e)} />
      </div>
      <div ref={ref} className="rte sig-rte" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={t.settings.signature} data-placeholder={t.settings.sigPlaceholder} onBlur={commit} />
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
  onToast: (msg: string) => void;
  theme: Theme;
  onTheme: (v: Theme) => void;
  onSection: (s: Section) => void;
  onClose: () => void;
  onOpenNav: () => void;
}

export function Settings(p: SettingsProps) {
  const cat = sectionOf(p.section);
  const [drill, setDrill] = useState(false); // mobile : panneau ouvert
  const meta = t.settings.sections[cat];
  const group = SECTIONS.find((s) => s.id === cat)!.group;
  const panel = () => {
    const id = p.identity;
    switch (cat) {
      case 'profile':
        return id ? <Profile key={id.id} identity={id} onSave={p.onSaveIdentity} onToast={p.onToast} /> : <Loading />;
      case 'compose':
        return id ? <Compose key={id.id} identity={id} onSave={p.onSaveIdentity} onToast={p.onToast} /> : <Loading />;
      case 'privacy':
        return <Privacy />;
      case 'appearance':
        return <Appearance theme={p.theme} onTheme={p.onTheme} />;
    }
  };
  return (
    <section className="settings" aria-label={t.settings.title}>
      <div className="set-top">
        <button type="button" className="icon-btn nav-toggle" aria-label={t.nav.menu} onClick={p.onOpenNav}>
          <Icon name="menu" size={20} />
        </button>
        {drill && (
          <button type="button" className="icon-btn sm set-back" aria-label={t.settings.back} onClick={() => setDrill(false)}>
            <Icon name="chevLeft" size={18} />
          </button>
        )}
        <h2>{t.settings.title}</h2>
        <span className="set-top-sp" />
        <button type="button" className="icon-btn sm" aria-label={t.settings.close} onClick={p.onClose}>
          <Icon name="x" size={18} />
        </button>
      </div>
      <div className="set-body" data-drill={drill ? 'true' : 'false'}>
        <nav className="set-nav scroll" aria-label={t.settings.title}>
          {SECTIONS.map((s, i) => (
            <div key={s.id} style={{ display: 'contents' }}>
              {(i === 0 || SECTIONS[i - 1].group !== s.group) && (
                <div className={'set-nav-group' + (i === 0 ? ' first' : '')}>{s.group === 'account' ? t.settings.groupAccount : t.settings.groupDevice}</div>
              )}
              <button
                type="button"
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
              <div className="set-pane-title" role="heading" aria-level={3}>{meta.name}</div>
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
