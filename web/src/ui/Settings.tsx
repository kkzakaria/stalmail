// Réglages (spec §7.4 ; portage de design/mail-settings.jsx) : catégories à gauche, panneau à droite,
// sur mobile liste puis panneau (« drill »). Compte : stocké sur le serveur ; appareil : localStorage.
import { useEffect, useState, type ReactNode } from 'react';
import { ACCENTS, DENSITIES, LIST_WIDTH, setPrefs, usePrefs } from '../app/prefs';
import type { Theme } from '../app/theme';
import { sendDelay, setSendDelay } from '../app/useSend';
import { t } from '../strings';
import { Icon } from './icons';

export const SECTIONS = [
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

function Compose() {
  const [delay, setDelay] = useState(sendDelay);
  return (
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

export interface SettingsProps {
  section: string;
  email: string;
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
    switch (cat) {
      case 'compose':
        return <Compose />;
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
