// Barre latérale (portage de design/mail-views.jsx : Sidebar, NavLabels, ThemePicker, menu utilisateur).
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { FOLDERS, newTab, type Folder, type Route } from '../app/route';
import type { Theme } from '../app/theme';
import { useFocusTrap } from '../app/useFocusTrap';
import type { JmapAccount } from '../jmap/client';
import type { Mailbox } from '../jmap/mail';
import { t } from '../strings';
import { Avatar, colorFor, type Label } from './bits';
import { Icon } from './icons';
import { LabelCreate } from './LabelMenu';
import { below, Popover, Sheet, type Point } from './Popover';

const ICONS: Record<Folder, string> = { inbox: 'inbox', starred: 'star', sent: 'send', drafts: 'draft', archive: 'archive', junk: 'spam', trash: 'trash' };
const NAV_LABELS_MAX = 5;

export interface User { name: string; email: string }

// Compteurs (écart n° 3) : conversations non lues en réception et en indésirables, nombre de brouillons.
export function folderCount(f: Folder, mailboxes: Mailbox[]) {
  const m = mailboxes.find((x) => x.role === f);
  if (!m) return 0;
  if (f === 'drafts') return m.totalEmails;
  return f === 'inbox' || f === 'junk' ? m.unreadThreads : 0;
}

interface MenuActions {
  user: User;
  others: JmapAccount[];
  theme: Theme;
  onTheme: (v: Theme) => void;
  onSwitch: (a: JmapAccount) => void;
  onSettings: () => void;
  onHelp: () => void;
  onLogout: () => void;
}

// Contenu commun au menu du bureau et à la feuille du téléphone.
function UserMenuItems({ others, theme, onTheme, onSwitch, onSettings, onHelp, onLogout }: Omit<MenuActions, 'user'>) {
  return (
    <>
      {others.map((a) => (
        <button key={a.id} type="button" className="um-secondary" aria-label={t.accounts.switchTo(a.name)} onClick={() => onSwitch(a)}>
          <Avatar name={a.name.split('@')[0]} color={colorFor(a.name)} size="sm" />
          <div className="meta">
            <b>{a.name.split('@')[0]}</b>
            <span>{a.isPersonal ? a.name : `${a.name} · ${t.accounts.shared}`}</span>
          </div>
        </button>
      ))}
      <div className="um-sep" />
      <div className="theme-pick">
        <div className="tp-label">{t.nav.theme}</div>
        <div className="tp-options">
          {(['light', 'dark'] as const).map((o) => (
            <button key={o} type="button" className={'tp-opt' + (theme === o ? ' on' : '')} aria-pressed={theme === o} onClick={() => onTheme(o)}>
              <span className="tp-swatch" data-theme={o}>
                <span className="tp-bar" />
                <span className="tp-dot" />
                <Icon name={o === 'light' ? 'sun' : 'moon'} size={15} className="tp-ico" />
              </span>
              <span className="tp-name">{t.nav[o]}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="um-sep" />
      <button type="button" className="pop-item" onClick={onSettings}>
        <Icon name="settings" size={16} className="ico" /> {t.nav.settings}
      </button>
      <button type="button" className="pop-item" onClick={onHelp}>
        <Icon name="help" size={16} className="ico" /> {t.nav.help}
      </button>
      <div className="um-sep" />
      <button type="button" className="pop-item danger" onClick={onLogout}>
        <Icon name="logout" size={16} className="ico" /> {t.nav.logout}
      </button>
    </>
  );
}

function UserMenu({ onClose, ...p }: MenuActions & { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  return (
    <>
      <div className="menu-scrim" onClick={onClose} />
      <div ref={ref} tabIndex={-1} className="user-menu fade-in" role="dialog" aria-label={t.nav.accountMenu}>
        <div className="um-acct">
          <Avatar name={p.user.name} color={colorFor(p.user.email)} />
          <div className="meta">
            <b>{p.user.name}</b>
            <span>{p.user.email}</span>
          </div>
        </div>
        <UserMenuItems {...p} />
      </div>
    </>
  );
}

// Clic droit (appui long au doigt) sur une étiquette : menu avec la suppression, confirmée ensuite par MailApp.
// Clic : navigation ; Ctrl/Cmd+clic ou clic molette : nouvel onglet (sans le défilement automatique du clic molette).
const noAutoscroll = (e: MouseEvent) => {
  if (e.button === 1) e.preventDefault();
};
const navProps = (r: Route, go: (r: Route) => void) => ({
  onClick: (e: MouseEvent) => {
    if (!newTab(e, r)) go(r);
  },
  onAuxClick: (e: MouseEvent) => void newTab(e, r),
  onMouseDown: noAutoscroll,
});

function NavLabels({ labels, active, onPick, onMenu }: { labels: Label[]; active: string | null; onPick: (id: string) => void; onMenu: (label: Label, at: Point) => void }) {
  const [expanded, setExpanded] = useState(false);
  const press = useRef<{ timer?: ReturnType<typeof setTimeout>; x: number; y: number; fired: boolean }>({ x: 0, y: 0, fired: false });
  useEffect(() => () => clearTimeout(press.current.timer), []);
  // Le clic qui suit l'appui long part juste après pointerup ; sans clic (doigt glissé, annulé), fired ne doit pas survivre.
  const release = () => {
    const p = press.current;
    clearTimeout(p.timer);
    if (p.fired) setTimeout(() => (p.fired = false));
  };
  const touchHandlers = (l: Label) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType !== 'touch') return;
      const p = press.current;
      Object.assign(p, { x: e.clientX, y: e.clientY, fired: false });
      p.timer = setTimeout(() => {
        p.fired = true;
        onMenu(l, { x: p.x, y: p.y });
      }, 460);
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      const p = press.current;
      if (Math.abs(e.clientX - p.x) > 9 || Math.abs(e.clientY - p.y) > 9) clearTimeout(p.timer);
    },
    onPointerUp: release,
    onPointerCancel: release,
  });
  const overflow = labels.length > NAV_LABELS_MAX;
  let shown = expanded || !overflow ? labels : labels.slice(0, NAV_LABELS_MAX);
  if (!expanded && active && !shown.some((l) => l.id === active)) {
    const a = labels.find((l) => l.id === active);
    if (a) shown = [...shown, a]; // l'étiquette ouverte reste visible
  }
  const hidden = labels.length - shown.length;
  return (
    <>
      {shown.map((l) => (
        <button
          key={l.id}
          type="button"
          className={'nav-item' + (active === l.id ? ' active' : '')}
          aria-current={active === l.id ? 'page' : undefined}
          onClick={(e) => {
            if (press.current.fired) press.current.fired = false; // le clic qui suit l'appui long n'ouvre pas l'étiquette
            else if (!newTab(e, { name: 'label', id: l.id })) onPick(l.id);
          }}
          onAuxClick={(e) => void newTab(e, { name: 'label', id: l.id })}
          onMouseDown={noAutoscroll}
          onContextMenu={(e) => {
            e.preventDefault();
            if (!press.current.fired) onMenu(l, { x: e.clientX, y: e.clientY });
          }}
          {...touchHandlers(l)}
        >
          <span className="dot" style={{ background: l.color }} />
          <span className="txt">{l.name}</span>
        </button>
      ))}
      {overflow && (expanded || hidden > 0) && (
        <button type="button" className="nav-item nav-more" aria-expanded={expanded} onClick={() => setExpanded((e) => !e)}>
          <Icon name={expanded ? 'chevUp' : 'chevDown'} size={15} className="ico" />
          <span className="txt">{expanded ? t.nav.less : t.nav.more(hidden)}</span>
        </button>
      )}
    </>
  );
}

export function Sidebar({ user, accounts, accountId, onSwitchAccount, mailboxes, labels, route, open, loading, theme, onTheme, onNavigate, onClose, onLogout, onCompose, onCreateLabel, onDeleteLabel, sheet, onCloseSheet }: {
  user: User;
  accounts: JmapAccount[];
  accountId: string;
  onSwitchAccount: (a: JmapAccount) => void;
  mailboxes: Mailbox[];
  labels: Label[];
  route: Route;
  open: boolean;
  loading: boolean;
  theme: Theme;
  onTheme: (v: Theme) => void;
  onNavigate: (r: Route) => void;
  onClose: () => void;
  onLogout: () => void;
  onCompose: () => void;
  onCreateLabel: (name: string, color: string) => void;
  onDeleteLabel: (label: Label) => void;
  sheet: boolean; // téléphone : menu du compte en feuille, ouvert par l'avatar de la liste
  onCloseSheet: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const [createAt, setCreateAt] = useState<Point | null>(null);
  const [labelMenu, setLabelMenu] = useState<{ label: Label; at: Point } | null>(null);
  const close = () => {
    setMenu(false);
    onCloseSheet();
  };
  const actions = {
    user,
    others: accounts.filter((a) => a.id !== accountId),
    theme,
    onTheme,
    onSwitch: (a: JmapAccount) => {
      close();
      onSwitchAccount(a);
    },
    onSettings: () => {
      close();
      onNavigate({ name: 'settings', section: 'profile' });
    },
    onHelp: () => {
      close();
      onNavigate({ name: 'help' });
    },
    onLogout: () => {
      close();
      onClose();
      onLogout();
    },
  };
  // Transition du tiroir activée après le premier rendu (sinon glissement parasite au chargement).
  const [anim, setAnim] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setAnim(true), 80);
    return () => clearTimeout(id);
  }, []);
  const folder = route.name === 'folder' ? route.folder : null;
  const label = route.name === 'label' ? route.id : null;
  return (
    <>
      <div className={'nav-scrim' + (open ? ' show' : '')} onClick={onClose} />
      <aside className={'nav' + (open ? ' open' : '') + (anim ? ' nav-anim' : '')} aria-label={t.nav.label}>
        <div className="account-wrap">
          <button type="button" className={'account' + (menu ? ' open' : '')} aria-label={t.nav.accountMenu} title={t.nav.accountMenu} aria-haspopup="dialog" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            <Avatar name={user.name} color={colorFor(user.email)} />
            <div className="meta">
              <b>{user.name}</b>
              <span>{user.email}</span>
            </div>
            <Icon name="chevDown" size={15} className={'acct-caret' + (menu ? ' up' : '')} />
          </button>
          {menu && <UserMenu {...actions} onClose={() => setMenu(false)} />}
        </div>
        <button type="button" className="compose-btn" onClick={onCompose}>
          <Icon name="compose" size={17} /> {t.compose.new}
        </button>
        <div className="nav-scroll scroll">
          <nav className="nav-section" aria-label={t.nav.folders}>
            {FOLDERS.map((f) => {
              const n = folderCount(f, mailboxes);
              return (
                <button key={f} type="button" className={'nav-item' + (folder === f ? ' active' : '')} aria-current={folder === f ? 'page' : undefined} {...navProps({ name: 'folder', folder: f }, onNavigate)}>
                  <Icon name={ICONS[f]} size={17} className="ico" />
                  <span className="txt">{t.folders[f]}</span>
                  {n > 0 && (loading ? <span className="sk sk-count" /> : <span className="count">{n}</span>)}
                </button>
              );
            })}
          </nav>
          <nav className="nav-section" aria-label={t.nav.labels}>
            <div className="label">
              {t.nav.labels}
              <button type="button" className="add" aria-label={t.labels.create} title={t.labels.create} aria-haspopup="dialog" aria-expanded={!!createAt} onClick={(e) => setCreateAt(createAt ? null : below(e.currentTarget, 234, 'right'))}>
                <Icon name="plus" size={14} />
              </button>
            </div>
            <NavLabels labels={labels} active={label} onPick={(id) => onNavigate({ name: 'label', id })} onMenu={(l, at) => setLabelMenu({ label: l, at })} />
          </nav>
          <nav className="nav-section" aria-label={t.nav.spaces}>
            <div className="label">{t.nav.spaces}</div>
            <button type="button" className={'nav-item' + (route.name === 'agenda' ? ' active' : '')} aria-current={route.name === 'agenda' ? 'page' : undefined} {...navProps({ name: 'agenda' }, onNavigate)}>
              <Icon name="calendar" size={17} className="ico" />
              <span className="txt">{t.nav.agenda}</span>
            </button>
            <button type="button" className={'nav-item' + (route.name === 'contacts' ? ' active' : '')} aria-current={route.name === 'contacts' ? 'page' : undefined} {...navProps({ name: 'contacts', tab: 'contacts' }, onNavigate)}>
              <Icon name="users" size={17} className="ico" />
              <span className="txt">{t.nav.contacts}</span>
            </button>
          </nav>
          {labelMenu && (
            <Popover at={labelMenu.at} title={labelMenu.label.name} width={220} onClose={() => setLabelMenu(null)}>
              <button
                type="button"
                className="pop-item danger"
                onClick={() => {
                  setLabelMenu(null);
                  onDeleteLabel(labelMenu.label);
                }}
              >
                <Icon name="trash2" size={16} className="ico" /> {t.settings.labelDelete(labelMenu.label.name)}
              </button>
            </Popover>
          )}
          {createAt && (
            <Popover at={createAt} title={t.labels.create} width={234} onClose={() => setCreateAt(null)}>
              <LabelCreate
                onCreate={(n, c) => {
                  setCreateAt(null);
                  onCreateLabel(n, c);
                }}
                onCancel={() => setCreateAt(null)}
              />
            </Popover>
          )}
        </div>
      </aside>
      {sheet && (
        <Sheet className="user-sheet" title={user.name} sub={user.email} label={t.nav.accountMenu} head={<Avatar name={user.name} color={colorFor(user.email)} />} onClose={onCloseSheet}>
          <UserMenuItems {...actions} />
        </Sheet>
      )}
    </>
  );
}
