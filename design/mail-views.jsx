/* ============================================================
   Vues — webmail (Sidebar, MailList, Reader, Composer, Calendar)
   Dépend de: Icon, Avatar, Tag, initialsOf (window)
   Exporté sur window: Sidebar, MailList, Reader, Composer, CalendarView
   ============================================================ */
const { useState, useRef, useEffect, useCallback, useMemo } = React;

/* ---------------- Thèmes (sélection in-app) ---------------- */
const THEME_OPTIONS = [
  { id: 'light', name: 'Clair épuré', short: 'Clair', icon: 'sun' },
  { id: 'dark', name: 'Sombre focus', short: 'Sombre', icon: 'moon' },
];

function ThemePicker({ theme, onTheme }) {
  return (
    <div className="theme-pick" onClick={(e) => e.stopPropagation()}>
      <div className="tp-label">Thème</div>
      <div className="tp-options">
        {THEME_OPTIONS.map((o) => (
          <button
            key={o.id}
            className={'tp-opt' + (theme === o.id ? ' on' : '')}
            onClick={() => onTheme(o.id)}
            title={o.name}
            aria-pressed={theme === o.id}
          >
            <span className="tp-swatch" data-theme={o.id}>
              <span className="tp-bar"></span>
              <span className="tp-dot"></span>
              <Icon name={o.icon} size={15} className="tp-ico" />
            </span>
            <span className="tp-name">{o.short}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------------- Menu utilisateur (items partagés popover / feuille mobile) ---------------- */
function UserMenuItems({ act, theme, onTheme, onSettings, onHelp, onLogout, accounts, activeId, onSwitchAccount, onAddAccount }) {
  const others = (accounts || []).filter((a) => a.id !== activeId);
  return (
    <React.Fragment>
      {others.map((a) => (
        <button key={a.id} className="um-secondary" onClick={() => (onSwitchAccount ? onSwitchAccount(a.id) : act('Compte sélectionné'))}>
          <Avatar name={a.name} color={a.color} size="sm" square={a.square} />
          <div className="meta">
            <b>{a.name}</b>
            <span>{a.email}</span>
          </div>
        </button>
      ))}
      <button className="um-add" onClick={() => (onAddAccount ? onAddAccount() : act('Ajouter un compte'))}>
        <Icon name="plus" size={15} /> Ajouter un compte
      </button>
      <div className="um-sep"></div>
      <ThemePicker theme={theme} onTheme={onTheme} />
      <div className="um-sep"></div>
      <button className="pop-item" onClick={() => (onSettings ? onSettings() : act('Réglages'))}>
        <Icon name="settings" size={16} className="ico" /> Réglages
      </button>
      <button className="pop-item" onClick={() => (onHelp ? onHelp() : act('Aide & raccourcis'))}>
        <Icon name="help" size={16} className="ico" /> Aide & raccourcis
      </button>
      <div className="um-sep"></div>
      <button className="pop-item danger" onClick={() => (onLogout ? onLogout() : act('Déconnexion'))}>
        <Icon name="logout" size={16} className="ico" /> Se déconnecter
      </button>
    </React.Fragment>
  );
}

/* ---------------- Sidebar ---------------- */
function Sidebar({ data, account, labels, folder, onFolder, counts, onCompose, activeLabel, onLabel, view, onView, onToast, theme, onTheme, navOpen, onCloseNav, onSettings, onHelp, onLogout, accounts, onSwitchAccount, onAddAccount, loading }) {
  const { FOLDERS } = data;
  const ACCOUNT = account || data.ACCOUNT;
  const LABELS = labels;
  const [menu, setMenu] = useState(false);
  // active la transition du tiroir seulement APRÈS le 1er rendu, pour éviter
  // un glissement parasite au chargement (les container-queries se résolvent
  // une passe de layout plus tard).
  const [anim, setAnim] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setAnim(true), 80);
    return () => clearTimeout(id);
  }, []);
  const act = (label) => { setMenu(false); onToast && onToast(label); };
  return (
    <React.Fragment>
      <div className={'nav-scrim' + (navOpen ? ' show' : '')} onClick={onCloseNav}></div>
      <aside className={'nav' + (navOpen ? ' open' : '') + (anim ? ' nav-anim' : '')}>
      <div className="account-wrap">
        <button className={'account' + (menu ? ' open' : '')} onClick={() => setMenu((m) => !m)}>
          <Avatar name={ACCOUNT.name} color={ACCOUNT.color} size="md" square={ACCOUNT.square} />
          <div className="meta">
            <b>{ACCOUNT.name}</b>
            <span>{ACCOUNT.email}</span>
          </div>
          <Icon name="chevDown" size={15} style={{ color: 'var(--muted)', transform: menu ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
        </button>

        {menu && (
          <React.Fragment>
            <div className="menu-scrim" onClick={() => setMenu(false)}></div>
            <div className="user-menu fade-in">
              <div className="um-acct">
                <Avatar name={ACCOUNT.name} color={ACCOUNT.color} size="md" square={ACCOUNT.square} />
                <div className="meta">
                  <b>{ACCOUNT.name}</b>
                  <span>{ACCOUNT.email}</span>
                </div>
              </div>
              <UserMenuItems act={act} theme={theme} onTheme={onTheme} onSettings={() => { setMenu(false); onCloseNav && onCloseNav(); onSettings && onSettings(); }} onHelp={() => { setMenu(false); onCloseNav && onCloseNav(); onHelp && onHelp(); }} onLogout={onLogout && (() => { setMenu(false); onCloseNav && onCloseNav(); onLogout(); })} accounts={accounts} activeId={ACCOUNT.id} onSwitchAccount={onSwitchAccount && ((id) => { setMenu(false); onCloseNav && onCloseNav(); onSwitchAccount(id); })} onAddAccount={onAddAccount && (() => { setMenu(false); onCloseNav && onCloseNav(); onAddAccount(); })} />
            </div>
          </React.Fragment>
        )}
      </div>

      <button className="compose-btn" onClick={onCompose}>
        <Icon name="compose" size={17} /> Nouveau message
      </button>

      <div className="nav-scroll scroll">
        <div className="nav-section">
          {FOLDERS.map((f) => (
            <button
              key={f.id}
              className={'nav-item' + (view === 'mail' && folder === f.id ? ' active' : '')}
              onClick={() => { onView('mail'); onFolder(f.id); }}
            >
              <Icon name={f.icon} size={17} className="ico" />
              <span className="txt">{f.name}</span>
              {counts[f.id] ? (loading ? <span className="sk sk-count"></span> : <span className="count">{counts[f.id]}</span>) : null}
            </button>
          ))}
        </div>

        <div className="nav-section">
          <div className="label">Étiquettes <Icon name="plus" size={14} className="add" /></div>
          <NavLabels labels={LABELS} activeId={view === 'mail' ? activeLabel : null} onPick={(id) => { onView('mail'); onLabel(id); }} />
        </div>

        <div className="nav-section">
          <div className="label">Espaces</div>
          <button className={'nav-item' + (view === 'calendar' ? ' active' : '')} onClick={() => onView('calendar')}>
            <Icon name="calendar" size={17} className="ico" />
            <span className="txt">Calendrier</span>
          </button>
          <button className={'nav-item' + (view === 'contacts' ? ' active' : '')} onClick={() => onView('contacts')}>
            <Icon name="users" size={17} className="ico" />
            <span className="txt">Contacts</span>
          </button>
          <span className="unread-dot"></span>
        </div>
      </div>
    </aside>
    </React.Fragment>
  );
}

/* ---------------- Gestes tactiles (glisser-pour-agir + appui long) ----------------
   Sur écran tactile, le survol n'existe pas et le clic droit non plus.
   On remplace donc les actions « au survol » par un glissement horizontal,
   et le menu contextuel « clic droit » par un appui long. */
const SWIPE_TRIGGER = 84; // px à dépasser pour déclencher l'action
function useSwipe({ enabled, onArchive, onTrash, onLongPress }) {
  const [dx, setDx] = useState(0);
  const [snap, setSnap] = useState(false);
  const st = useRef({ id: null, x0: 0, y0: 0, dir: null });
  const dxRef = useRef(0);
  const lp = useRef(null);
  const consumedRef = useRef(false);

  const clearLP = () => { if (lp.current) { clearTimeout(lp.current); lp.current = null; } };
  const set = (v) => { dxRef.current = v; setDx(v); };

  const onPointerDown = (e) => {
    if (!enabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const s = st.current;
    s.id = e.pointerId; s.x0 = e.clientX; s.y0 = e.clientY; s.dir = null;
    consumedRef.current = false;
    setSnap(false);
    clearLP();
    lp.current = setTimeout(() => {
      if (s.dir === null) {
        s.dir = 'lp';
        consumedRef.current = true;
        if (navigator.vibrate) { try { navigator.vibrate(12); } catch (_) {} }
        onLongPress && onLongPress({ clientX: s.x0, clientY: s.y0 });
      }
    }, 460);
  };

  const onPointerMove = (e) => {
    if (!enabled) return;
    const s = st.current;
    if (s.id == null || e.pointerId !== s.id || s.dir === 'lp' || s.dir === 'v') return;
    const ax = e.clientX - s.x0, ay = e.clientY - s.y0;
    if (s.dir === null) {
      if (Math.abs(ax) > 9 && Math.abs(ax) > Math.abs(ay)) {
        s.dir = 'h'; clearLP();
        try { e.currentTarget.setPointerCapture(s.id); } catch (_) {}
      } else if (Math.abs(ay) > 9) { s.dir = 'v'; clearLP(); return; }
      else return;
    }
    if (s.dir === 'h') {
      const max = 150;
      let v = ax;
      if (Math.abs(v) > max) v = (v > 0 ? 1 : -1) * (max + (Math.abs(v) - max) * 0.22);
      set(v);
    }
  };

  const end = () => {
    if (!enabled) return;
    const s = st.current;
    if (s.id == null) return;
    clearLP();
    const wasH = s.dir === 'h';
    s.id = null; s.dir = null;
    if (!wasH) return;
    const v = dxRef.current;
    consumedRef.current = true;
    setSnap(true);
    if (v > SWIPE_TRIGGER) { set(480); setTimeout(() => onArchive && onArchive(), 190); }
    else if (v < -SWIPE_TRIGGER) { set(-480); setTimeout(() => onTrash && onTrash(), 190); }
    else { set(0); }
  };

  useEffect(() => () => clearLP(), []);
  return { dx, snap, consumedRef, onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end };
}

/* ---------------- Une ligne de la liste ---------------- */
function Row({ thread, labelsById, selected, checked, density, flash, touch, selecting, onOpen, onStar, onPin, onArchive, onSnooze, onTrash, onMenu, onToggleSelect }) {
  const last = thread.messages[thread.messages.length - 1];
  const lead = thread.folder === 'sent' || thread.folder === 'drafts'
    ? thread.people[0]
    : { name: thread.messages[0].from, color: thread.messages[0].color };
  const tags = (thread.labels || []).map((id) => labelsById[id]).filter(Boolean);

  const sw = useSwipe({
    enabled: touch,
    onArchive: () => onArchive(thread.id),
    onTrash: () => onTrash(thread.id),
    onLongPress: (pt) => onMenu(thread.id, { clientX: pt.clientX, clientY: pt.clientY, preventDefault() {}, stopPropagation() {} }),
  });

  const handleClick = (e) => {
    if (sw.consumedRef.current) { sw.consumedRef.current = false; return; }
    if (selecting) { onToggleSelect(thread.id, e); return; }
    if (e.shiftKey) { e.preventDefault(); onToggleSelect(thread.id, e); return; }
    onOpen(thread.id);
  };

  return (
    <div
      className={'row' + (thread.unread ? ' unread' : '') + (selected ? ' sel' : '') + (checked ? ' checked' : '') + (density === 'comfy' ? ' comfy' : '') + (flash ? ' arriving' : '')}
      onClick={handleClick}
      onContextMenu={touch ? (e) => e.preventDefault() : (e) => onMenu(thread.id, e)}
      onPointerDown={sw.onPointerDown}
      onPointerMove={sw.onPointerMove}
      onPointerUp={sw.onPointerUp}
      onPointerCancel={sw.onPointerCancel}
    >
      {touch && (
        <React.Fragment>
          <div className={'row-swipe-bg arch' + (sw.dx > 0 ? ' live' : '') + (sw.dx > SWIPE_TRIGGER ? ' armed' : '')}>
            <Icon name="archive" size={19} /><span>Archiver</span>
          </div>
          <div className={'row-swipe-bg del' + (sw.dx < 0 ? ' live' : '') + (sw.dx < -SWIPE_TRIGGER ? ' armed' : '')}>
            <span>Supprimer</span><Icon name="trash2" size={19} />
          </div>
        </React.Fragment>
      )}
      <div
        className="row-fg"
        style={touch ? { transform: 'translateX(' + sw.dx + 'px)', transition: sw.snap ? 'transform .22s cubic-bezier(.2,.8,.2,1)' : 'none' } : null}
      >
      <div className="row-rail">
        <div className="rail-top">
          <button
            className={'row-cb' + (checked ? ' on' : '')}
            onClick={(e) => { e.stopPropagation(); onToggleSelect(thread.id, e); }}
            title={checked ? 'Désélectionner' : 'Sélectionner'}
            aria-pressed={checked}
          >
            <Icon name="check" size={12} />
          </button>
          <span className="unread-dot"></span>
        </div>
      </div>

      <div className="row-main">
        <div className="row-line1">
          <span className="from-name">
            {lead.name}
            {thread.messages.length > 1 && <span className="thread-count"> · {thread.messages.length}</span>}
          </span>
        </div>
        <div className="subj">{thread.subject}</div>
        <div className="snippet">{thread.preview}</div>
        {(tags.length > 0 || thread.attachments || thread.snoozedUntil) && (
          <div className="row-line3">
            {thread.snoozedUntil && (
              <span className="tag" style={{ '--tag-fg': 'var(--accent)', '--tag-bg': 'var(--accent-softer)' }}>
                <Icon name="clock" size={11} /> {thread.snoozedUntil}
              </span>
            )}
            {tags.slice(0, 2).map((t) => <Tag key={t.id} label={t} />)}
            {tags.length > 2 && (
              <span className="tag tag-more" title={tags.slice(2).map((t) => t.name).join(', ')}>+{tags.length - 2}</span>
            )}
          </div>
        )}
      </div>

      <div className="row-right">
        <button
          className={'star-btn' + (thread.starred ? ' on' : '')}
          onClick={(e) => { e.stopPropagation(); onStar(thread.id); }}
          title={thread.starred ? 'Retirer des favoris' : 'Mettre en favori'}
        >
          <Icon name={thread.starred ? 'star-fill' : 'star'} size={17} />
        </button>
        {thread.pinned && <Icon name="pin" size={16} className="row-pin" title="Épinglé" />}
        {thread.attachments && <Icon name="paperclip" size={16} className="row-clip" title="Pièce jointe" />}
        <span className="row-time">{last.time}</span>
      </div>

      <div className="row-actions" onClick={(e) => e.stopPropagation()}>
        <button className={'mini-btn' + (thread.pinned ? ' on' : '')} title={thread.pinned ? 'Désépingler' : 'Épingler'} onClick={() => onPin(thread.id)}><Icon name={thread.pinned ? 'pinOff' : 'pin'} size={15} /></button>
        <button className="mini-btn" title="Archiver" onClick={() => onArchive(thread.id)}><Icon name="archive" size={15} /></button>
        <button className="mini-btn" title="Étiqueter" onClick={(e) => onMenu(thread.id, e)}><Icon name="tag" size={15} /></button>
        <button className="mini-btn" title="Supprimer" onClick={() => onTrash(thread.id)}><Icon name="trash2" size={15} /></button>
      </div>
      </div>
    </div>
  );
}

/* ---------------- Squelettes de chargement ---------------- */
const SK_WIDTHS = [[34, 70, 88], [46, 58, 74], [28, 76, 62], [40, 52, 84], [52, 66, 70], [30, 80, 58], [44, 60, 90], [36, 72, 66], [48, 56, 78]];
function SkeletonRows({ n = 9 }) {
  return (
    <div className="sk-rows" role="status" aria-label="Chargement des conversations">
      {Array.from({ length: n }).map((_, i) => {
        const w = SK_WIDTHS[i % SK_WIDTHS.length];
        return (
          <div className="sk-row" key={i} style={{ '--sk-d': (i * 70) + 'ms' }}>
            <span className="sk sk-dot"></span>
            <div className="sk-row-main">
              <span className="sk" style={{ width: w[0] + '%', height: 11 }}></span>
              <span className="sk" style={{ width: w[1] + '%' }}></span>
              <span className="sk sk-soft" style={{ width: w[2] + '%' }}></span>
            </div>
            <span className="sk" style={{ width: 34, height: 9 }}></span>
          </div>
        );
      })}
    </div>
  );
}

function ReaderSkeleton() {
  return (
    <div className="sk-reader" role="status" aria-label="Chargement du message">
      <div className="msg sk-msg">
        <div className="sk-msg-head">
          <span className="sk sk-av"></span>
          <div className="sk-msg-who">
            <span className="sk" style={{ width: '38%', height: 11 }}></span>
            <span className="sk sk-soft" style={{ width: '24%', height: 9 }}></span>
          </div>
          <span className="sk" style={{ width: 40, height: 9 }}></span>
        </div>
        <div className="sk-msg-body">
          {[96, 88, 92, 54].map((w, i) => <span key={'a' + i} className="sk" style={{ width: w + '%' }}></span>)}
          <span className="sk-gap"></span>
          {[90, 72].map((w, i) => <span key={'b' + i} className="sk" style={{ width: w + '%' }}></span>)}
          <span className="sk-gap"></span>
          <span className="sk sk-soft" style={{ width: '30%' }}></span>
        </div>
      </div>
      <div className="sk-reply"><span className="sk" style={{ height: 38, borderRadius: 11 }}></span></div>
    </div>
  );
}

/* ---------------- Filtre par date (menu déroulant) ---------------- */
const DATE_OPTIONS = [
  { id: 'all', label: 'Toutes les dates', short: 'Date', hint: '', icon: 'calendar' },
  { id: 'today', label: 'Aujourd’hui', short: 'Aujourd’hui', hint: '8 juin', icon: 'sun' },
  { id: 'yesterday', label: 'Hier', short: 'Hier', hint: '7 juin', icon: 'clock' },
  { id: '7d', label: '7 derniers jours', short: '7 jours', hint: 'depuis le 1 juin', icon: 'calendar' },
  { id: '30d', label: '30 derniers jours', short: '30 jours', hint: 'depuis le 9 mai', icon: 'history' },
];

const FR_MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
function frDate(iso) {
  if (!iso) return '';
  const [, m, d] = iso.split('-').map(Number);
  return d + ' ' + FR_MONTHS[m - 1];
}
function customLabel(c) {
  if (!c || (!c.from && !c.to)) return 'Personnalisé';
  if (c.from && c.to) return frDate(c.from) + ' – ' + frDate(c.to);
  if (c.from) return 'Depuis ' + frDate(c.from);
  return 'Jusqu’au ' + frDate(c.to);
}

function DateFilter({ value, custom, onChange, onCustom, touch }) {
  const [pos, setPos] = useState(null); // { x, y } quand ouvert
  const btnRef = useRef(null);
  const [cFrom, setCFrom] = useState('');
  const [cTo, setCTo] = useState('');
  const cur = DATE_OPTIONS.find((o) => o.id === value) || DATE_OPTIONS[0];
  const isCustom = value === 'custom';
  const active = value !== 'all';
  const open = !!pos;

  useEffect(() => {
    setCFrom((custom && custom.from) || '');
    setCTo((custom && custom.to) || '');
  }, [custom, open]);

  const toggle = () => {
    if (open) { setPos(null); return; }
    const r = btnRef.current.getBoundingClientRect();
    const x = Math.min(r.left, window.innerWidth - 268);
    setPos({ x: Math.max(8, x), y: r.bottom + 6 });
  };

  const applyCustom = () => {
    if (!cFrom && !cTo) return;
    onCustom({ from: cFrom || null, to: cTo || null });
    setPos(null);
  };

  const optionItems = (
    <React.Fragment>
      {DATE_OPTIONS.map((o) => (
        <button key={o.id} className="pop-item" onClick={() => { onChange(o.id); setPos(null); }}>
          <Icon name={o.icon} size={16} className="ico" />
          {o.label}
          {o.id === value
            ? <Icon name="check" size={16} style={{ marginLeft: 'auto', color: 'var(--accent)' }} />
            : (o.hint ? <span className="when">{o.hint}</span> : null)}
        </button>
      ))}
      <div className="um-sep"></div>
      <div className="date-custom" onClick={(e) => e.stopPropagation()}>
        <div className="ph" style={{ display: 'flex', alignItems: 'center' }}>
          Personnalisée
          {isCustom && <span className="dc-summary">{customLabel(custom)}</span>}
        </div>
        <label className="dc-field">
          <span>Du</span>
          <input type="date" value={cFrom} max={cTo || '2026-06-08'} onChange={(e) => setCFrom(e.target.value)} />
        </label>
        <label className="dc-field">
          <span>Au</span>
          <input type="date" value={cTo} min={cFrom || undefined} max="2026-06-08" onChange={(e) => setCTo(e.target.value)} />
        </label>
        <button className="btn-primary dc-apply" disabled={!cFrom && !cTo} onClick={applyCustom}>
          <Icon name="check" size={15} /> Appliquer
        </button>
      </div>
    </React.Fragment>
  );

  const portalTarget = (typeof document !== 'undefined')
    ? (document.querySelector('.app-frame') || document.body) : null;

  return (
    <div className="date-filter">
      <button
        ref={btnRef}
        className={'chip date-chip' + (active ? ' on' : '') + (open ? ' open' : '')}
        onClick={toggle}
        title={isCustom ? 'Période : ' + customLabel(custom) : 'Filtrer par date'}
      >
        <Icon name={isCustom ? 'calendar' : cur.icon} size={14} className="ico" />
        {isCustom ? 'Date' : cur.short}
        {isCustom && <span className="date-dot"></span>}
        <Icon name="chevDown" size={13} className={'date-caret' + (open ? ' up' : '')} />
      </button>

      {open && !touch && (
        <React.Fragment>
          <div style={{ position: 'fixed', inset: 0, zIndex: 55 }} onClick={() => setPos(null)}></div>
          <div className="popover date-pop" style={{ position: 'fixed', left: pos.x, top: pos.y, minWidth: 252, zIndex: 60 }}>
            <div className="ph">Période</div>
            {optionItems}
          </div>
        </React.Fragment>
      )}

      {open && touch && portalTarget && ReactDOM.createPortal(
        <React.Fragment>
          <div className="sheet-scrim" onClick={() => setPos(null)}></div>
          <div className="sheet" role="dialog" aria-modal="true">
            <div className="sheet-grab"></div>
            <div className="sheet-head">
              <div className="sheet-meta">
                <b>Filtrer par date</b>
                <span>Période d’affichage des messages</span>
              </div>
              <button className="icon-btn sm" onClick={() => setPos(null)} title="Fermer"><Icon name="x" size={17} /></button>
            </div>
            <div className="sheet-body scroll">{optionItems}</div>
          </div>
        </React.Fragment>,
        portalTarget
      )}
    </div>
  );
}

/* ---------------- Liste ---------------- */
function MailList({ data, account, labels, threads, folderName, selectedId, density, touch, onOpenNav, onOpenUserMenu, query, onQuery, filter, onFilter, loading, searching,
                    dateFilter, onDateFilter, customRange, onCustomRange, sortDir, onToggleSort,
                    onOpen, onStar, onPin, onArchive, onSnooze, onTrash, onRefresh, refreshing, onMenu, flashId,
                    selSet, selCount, selMeta, onToggleSelect, onToggleAll, onClearSel,
                    onBulkArchive, onBulkTrash, onBulkToggleRead, onBulkToggleStar, onBulkToggleLabel, onBulkCreateLabel }) {
  const labelsById = Object.fromEntries(labels.map((l) => [l.id, l]));
  const unreadCount = threads.filter((t) => t.unread).length;
  const filtersRef = useRef(null);
  const [bulkLabelOpen, setBulkLabelOpen] = useState(false);

  const selecting = selCount > 0;
  const [hint, setHint] = useState(false);
  useEffect(() => {
    if (!touch) { setHint(false); return; }
    let dismissed = false;
    try { dismissed = !!localStorage.getItem('mail.swipeHint'); } catch (_) {}
    setHint(!dismissed);
  }, [touch]);
  const dismissHint = () => { setHint(false); try { localStorage.setItem('mail.swipeHint', '1'); } catch (_) {} };
  const allSel = threads.length > 0 && threads.every((t) => selSet.has(t.id));
  const someSel = selCount > 0 && !allSel;
  useEffect(() => { if (!selecting) setBulkLabelOpen(false); }, [selecting]);

  /* ----- scroll infini ----- */
  const PAGE = 16;
  const rowsRef = useRef(null);
  const [count, setCount] = useState(PAGE);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadTimer = useRef(null);
  // signature de navigation : on remet la fenêtre à zéro quand l'utilisateur
  // change de dossier / filtre / recherche / tri (pas sur un simple star/lecture)
  const navSig = folderName + '|' + filter + '|' + query + '|' + dateFilter + '|' + sortDir;
  useEffect(() => {
    setCount(PAGE);
    setLoadingMore(false);
    if (loadTimer.current) { clearTimeout(loadTimer.current); loadTimer.current = null; }
    if (rowsRef.current) rowsRef.current.scrollTop = 0;
  }, [navSig]);

  const hasMore = count < threads.length;
  const loadMore = useCallback(() => {
    if (loadTimer.current) return;
    setLoadingMore(true);
    loadTimer.current = setTimeout(() => {
      setCount((c) => c + PAGE);
      setLoadingMore(false);
      loadTimer.current = null;
    }, 600);
  }, []);

  const onScroll = useCallback((e) => {
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 420) loadMore();
  }, [loadMore]);

  useEffect(() => () => { if (loadTimer.current) clearTimeout(loadTimer.current); }, []);

  const shown = threads.slice(0, count);
  // relance l'animation d'apparition des lignes à la fin de chaque chargement
  const loadGen = useRef(0);
  const wasLoading = useRef(loading);
  if (wasLoading.current && !loading) loadGen.current += 1;
  wasLoading.current = loading;

  // molette verticale -> défilement horizontal des filtres
  useEffect(() => {
    const el = filtersRef.current;
    if (!el) return;
    const onWheel = (e) => {
      if (el.scrollWidth <= el.clientWidth) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  return (
    <section className="list">
      <div className="list-top">
        <button className="icon-btn nav-toggle" onClick={onOpenNav} title="Menu"><Icon name="menu" size={20} /></button>
        <div className="search">
          {searching
            ? <span className="ring-spin" role="status" aria-label="Recherche en cours"></span>
            : <Icon name="search" size={17} style={{ color: 'var(--muted)' }} />}
          <input
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Rechercher dans les messages…"
          />
          {query
            ? <button className="icon-btn sm" style={{ minWidth: 24, height: 24 }} onClick={() => onQuery('')}><Icon name="x" size={14} /></button>
            : <span className="kbd">/</span>}
        </div>
        <button className="top-avatar" onClick={onOpenUserMenu} title={(account || data.ACCOUNT).name + ' — compte'} aria-label="Compte">
          <Avatar name={(account || data.ACCOUNT).name} color={(account || data.ACCOUNT).color} size="sm" />
        </button>
      </div>

      <div className="list-toolbar">
        <div className="lt-title-row">
          <div className="title">{folderName}{unreadCount > 0 && <small>{unreadCount} non lus</small>}</div>
        </div>
        {selecting ? (
          <div className="sel-bar">
            <button
              className={'sel-check' + (allSel ? ' on' : someSel ? ' ind' : '')}
              onClick={onToggleAll}
              title={allSel ? 'Tout désélectionner' : 'Tout sélectionner'}
              aria-checked={allSel ? 'true' : someSel ? 'mixed' : 'false'}
            >
              {allSel ? <Icon name="check" size={14} /> : <span className="dash"></span>}
            </button>
            <span className="sel-count">{selCount} sélectionné{selCount > 1 ? 's' : ''}</span>
            <div className="sel-actions">
              <button className="icon-btn sm" title="Archiver" onClick={onBulkArchive}><Icon name="archive" size={17} /></button>
              <button className="icon-btn sm" title="Supprimer" onClick={onBulkTrash}><Icon name="trash2" size={17} /></button>
              <button className="icon-btn sm" title={selMeta.allRead ? 'Marquer comme non lu' : 'Marquer comme lu'} onClick={onBulkToggleRead}><Icon name={selMeta.allRead ? 'mail' : 'mailOpen'} size={17} /></button>
              <button className={'icon-btn sm' + (selMeta.allStar ? ' act-star on' : '')} style={selMeta.allStar ? { color: '#e8b23a' } : null} title={selMeta.allStar ? 'Retirer des favoris' : 'Mettre en favori'} onClick={onBulkToggleStar}><Icon name={selMeta.allStar ? 'star-fill' : 'star'} size={17} /></button>
              <div className="label-anchor">
                <button className={'icon-btn sm' + (bulkLabelOpen ? ' on-soft' : '')} title="Étiqueter" onClick={() => setBulkLabelOpen((o) => !o)}><Icon name="tag" size={17} /></button>
                {bulkLabelOpen && (
                  <React.Fragment>
                    <div className="menu-scrim" onClick={() => setBulkLabelOpen(false)}></div>
                    <div className="popover" style={{ right: 0, top: '100%', marginTop: 6, minWidth: 234 }}>
                      <LabelMenu
                        labels={labels} active={selMeta.commonLabels || []}
                        onToggle={(lid) => onBulkToggleLabel(lid)}
                        onCreate={(n, c) => { onBulkCreateLabel(n, c); }}
                        title={'Étiqueter ' + selCount + ' conversation' + (selCount > 1 ? 's' : '')}
                      />
                    </div>
                  </React.Fragment>
                )}
              </div>
              <div className="sel-sep"></div>
              <button className="icon-btn sm" title="Annuler la sélection" onClick={onClearSel}><Icon name="x" size={17} /></button>
            </div>
          </div>
        ) : (
        <div className="lt-actions">
          <div className="lt-filters" ref={filtersRef}>
            {['Tous', 'Non lus', 'Favoris'].map((f) => (
              <button key={f} className={'chip' + (filter === f ? ' on' : '')} onClick={() => onFilter(f)}>{f}</button>
            ))}
            <DateFilter value={dateFilter} custom={customRange} onChange={onDateFilter} onCustom={onCustomRange} touch={touch} />
          </div>
          <div className="lt-tools">
            <button
              className="icon-btn sm"
              title={sortDir === 'desc' ? 'Plus récents en premier' : 'Plus anciens en premier'}
              onClick={onToggleSort}
            >
              <Icon name={sortDir === 'desc' ? 'sortDesc' : 'sortAsc'} size={17} />
            </button>
            <button className="icon-btn sm lt-refresh" title="Actualiser" onClick={onRefresh}>
              <Icon name="refresh" size={16} className={refreshing ? 'spin' : ''} />
            </button>
          </div>
        </div>
        )}
        {refreshing && <div className="list-progress" role="status" aria-label="Actualisation"><span></span></div>}
      </div>

      {hint && !selecting && (
        <div className="swipe-hint">
          <span className="sh-seg"><Icon name="archive" size={14} /> Glisser <b>→</b> archiver</span>
          <span className="sh-seg">Glisser <b>←</b> supprimer <Icon name="trash2" size={14} /></span>
          <span className="sh-seg sh-lp">Appui long : options</span>
          <button className="sh-x" onClick={dismissHint} title="Masquer"><Icon name="x" size={14} /></button>
        </div>
      )}
      <div className={'list-rows scroll' + (selecting ? ' selecting' : '')} ref={rowsRef} onScroll={onScroll}>
        {loading ? <SkeletonRows /> : threads.length === 0 ? (
          <div className="empty fade-in" style={{ minHeight: 240 }}>
            <div>
              <div className="glyph"><Icon name="search" size={26} /></div>
              <h3>Aucun message</h3>
              <p>{query ? 'Essayez d’autres mots-clés.' : dateFilter !== 'all' ? 'Aucun message sur cette période.' : 'Ce dossier est vide.'}</p>
            </div>
          </div>
        ) : <div className="rows-in" key={loadGen.current}>{shown.map((t, i) => (
          <React.Fragment key={t.id}>
          {shown.some((x) => x.pinned) && (i === 0 ? <div className="list-group">{t.pinned ? 'Épinglés' : 'Autres'}</div>
            : (shown[i - 1].pinned && !t.pinned) ? <div className="list-group">Autres</div> : null)}
          <Row
            thread={t} labelsById={labelsById}
            selected={t.id === selectedId} checked={selSet.has(t.id)} density={density} flash={t.id === flashId}
            touch={touch} selecting={selecting}
            onOpen={onOpen} onStar={onStar} onPin={onPin} onArchive={onArchive} onSnooze={onSnooze} onTrash={onTrash} onMenu={onMenu}
            onToggleSelect={onToggleSelect}
          />
          </React.Fragment>
        ))}</div>}
        {!loading && threads.length > 0 && hasMore && (
          <div className="list-loader" role="status" aria-label="Chargement">
            <span className="ldot"></span><span className="ldot"></span><span className="ldot"></span>
            <span className="ltxt">Chargement des messages…</span>
          </div>
        )}
        {!loading && threads.length > 0 && !hasMore && threads.length > PAGE && (
          <div className="list-end">{threads.length} conversations · fin de la liste</div>
        )}
      </div>
    </section>
  );
}

/* ---------------- Un message dans le thread ---------------- */
function MessageItem({ msg, people, defaultOpen, onReply, onForward }) {
  const [open, setOpen] = useState(defaultOpen);
  const [showRecipients, setShowRecipients] = useState(false);

  // Annuaire nom -> email à partir des participants du fil
  const dir = {};
  (people || []).forEach((p) => { if (p.name) dir[p.name.toLowerCase()] = p.email; });

  // Accepte « Nom », « Nom <email> », ou un tableau de l'un ou l'autre
  const parseOne = (entry) => {
    if (entry && typeof entry === 'object') return { name: entry.name, email: entry.email || dir[(entry.name || '').toLowerCase()] || null };
    const s = String(entry).trim();
    const m = s.match(/^(.*?)\s*<(.+?)>$/);
    if (m) return { name: m[1].trim(), email: m[2].trim() };
    return { name: s, email: dir[s.toLowerCase()] || null };
  };
  const parseList = (v) => (Array.isArray(v) ? v : (v ? String(v).split(',') : []))
    .map((s) => (typeof s === 'string' ? s.trim() : s)).filter(Boolean).map(parseOne);

  const toList = parseList(msg.to);
  const ccList = parseList(msg.cc);
  const names = (list) => list.map((r) => r.name).join(', ');

  const summaryNames = () => {
    const all = [...toList, ...ccList];
    const shown = all.slice(0, 2).map((r) => r.name).join(', ');
    const rest = all.length - 2;
    return rest > 0 ? `${shown} +${rest}` : shown;
  };

  const Recip = ({ r }) => (
    <span className="recip-chip">{r.name}{r.email ? <span className="rem">{r.email}</span> : null}</span>
  );

  return (
    <div className={'msg' + (open ? '' : ' collapsed')}>
      <div className="msg-head" onClick={() => setOpen((o) => !o)}>
        <Avatar name={msg.from} color={msg.color} size="md" />
        <div className="who">
          <div className="nm">{msg.from} <span>{open ? msg.email : ''}</span></div>
          {open
            ? (
              <div className="to-wrap">
                <button
                  className="to to-toggle"
                  onClick={(e) => { e.stopPropagation(); setShowRecipients((s) => !s); }}
                  title={showRecipients ? 'Masquer le détail' : 'Voir les adresses'}
                >
                  à {summaryNames()}
                  <Icon name="chevDown" size={13} className={'recip-caret' + (showRecipients ? ' up' : '')} />
                </button>
                {showRecipients && (
                  <div className="recip-detail" onClick={(e) => e.stopPropagation()}>
                    <div className="recip-row"><span className="rk">De</span><span className="rv"><span className="recip-chip">{msg.from}{msg.email ? <span className="rem">{msg.email}</span> : null}</span></span></div>
                    {toList.length > 0 && <div className="recip-row"><span className="rk">À</span><span className="rv">{toList.map((r, i) => <Recip key={i} r={r} />)}</span></div>}
                    {ccList.length > 0 && <div className="recip-row"><span className="rk">Cc</span><span className="rv">{ccList.map((r, i) => <Recip key={i} r={r} />)}</span></div>}
                  </div>
                )}
              </div>
            )
            : <div className="preview">{msg.body[0]}</div>}
        </div>
        <div className="when">{msg.time}</div>
        {open && <button className="icon-btn sm" title="Répondre" onClick={(e) => { e.stopPropagation(); onReply && onReply(); }}><Icon name="reply" size={16} /></button>}
      </div>
      <div className="msg-body">
        {msg.body.map((para, i) => <p key={i}>{para}</p>)}
        {msg.signature && <p className="sign" style={{ whiteSpace: 'pre-line', color: 'var(--ink-2)' }}>{msg.signature}</p>}
      </div>
      {msg.attachments && (
        <div className="attach-row">
          {msg.attachments.map((a, i) => (
            <div className="attach" key={i}>
              <div className="fi" style={{ background: a.color }}>{a.kind}</div>
              <div style={{ minWidth: 0 }}>
                <div className="fn">{a.name}</div>
                <div className="fs">{a.size}</div>
              </div>
              <button className="icon-btn sm" style={{ marginLeft: 'auto', flex: 'none' }}><Icon name="download" size={16} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- IA résumé ---------------- */
function AISummary({ ai }) {
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    setLoading(true);
    const t = setTimeout(() => setLoading(false), 850);
    return () => clearTimeout(t);
  }, [ai]);
  if (!ai) return null;
  return (
    <div className="ai-card fade-in">
      <div className="ai-head">
        <Icon name="sparkle" size={17} className="spark" />
        <b>Résumé intelligent</b>
        <span className="badge">{loading ? 'analyse…' : 'IA'}</span>
      </div>
      {loading ? (
        <div className="ai-body" style={{ paddingBottom: 16 }}>
          <span className="sk" style={{ marginBottom: 8, width: '92%' }}></span>
          <span className="sk" style={{ marginBottom: 8, width: '78%' }}></span>
          <span className="sk" style={{ width: '60%' }}></span>
        </div>
      ) : (
        <React.Fragment>
          <div className="ai-body">
            {ai.summary}
            {open && (
              <ul>
                {ai.points.map((pt, i) => <li key={i}>{pt}</li>)}
              </ul>
            )}
          </div>
          <div className="ai-actions">
            <button className="chip" onClick={() => setOpen((o) => !o)}>
              <Icon name={open ? 'chevDown' : 'chevRight'} size={14} /> {open ? 'Masquer les points' : 'Voir les points clés'}
            </button>
            <button className="chip"><Icon name="check" size={14} /> Créer une tâche</button>
          </div>
        </React.Fragment>
      )}
    </div>
  );
}

/* ---------------- Étiquettes de la barre latérale (repliables) ---------------- */
const NAV_LABELS_MAX = 5;
function NavLabels({ labels, activeId, onPick }) {
  const [expanded, setExpanded] = useState(false);
  const overflow = labels.length > NAV_LABELS_MAX;
  let shown = expanded || !overflow ? labels : labels.slice(0, NAV_LABELS_MAX);
  // l'étiquette active reste visible même si elle est au-delà de la limite
  if (!expanded && activeId && !shown.some((l) => l.id === activeId)) {
    const act = labels.find((l) => l.id === activeId);
    if (act) shown = [...shown, act];
  }
  const hidden = labels.length - shown.length;
  return (
    <React.Fragment>
      {shown.map((l) => (
        <button key={l.id} className={'nav-item' + (activeId === l.id ? ' active' : '')} onClick={() => onPick(l.id)}>
          <span className="dot" style={{ background: l.color }}></span>
          <span className="txt">{l.name}</span>
        </button>
      ))}
      {overflow && (expanded || hidden > 0) && (
        <button className="nav-item nav-more" onClick={() => setExpanded((e) => !e)}>
          <Icon name={expanded ? 'chevUp' : 'chevDown'} size={15} className="ico" />
          <span className="txt">{expanded ? 'Afficher moins' : `${hidden} de plus`}</span>
        </button>
      )}
    </React.Fragment>
  );
}

/* ---------------- Menu d'étiquettes (réutilisable) ---------------- */
function LabelMenu({ labels, active, onToggle, onCreate, title = 'Appliquer une étiquette' }) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#2a6fdb');
  const inputRef = useRef(null);
  const palette = ['#2a6fdb', '#7a5ae0', '#1f8a5b', '#d6932b', '#c2417a', '#0a9396', '#d6493b'];
  useEffect(() => { if (creating) setTimeout(() => inputRef.current && inputRef.current.focus(), 40); }, [creating]);
  const submit = () => { const n = name.trim(); if (!n) return; onCreate(n, color); setName(''); setCreating(false); };
  return (
    <div className="label-menu" onClick={(e) => e.stopPropagation()}>
      <div className="ph">{title}</div>
      <div className="label-list scroll">
        {labels.map((l) => {
          const on = active.includes(l.id);
          return (
            <button key={l.id} className="pop-item" onClick={() => onToggle(l.id)}>
              <span className="dot" style={{ background: l.color, width: 10, height: 10 }}></span>
              {l.name}
              {on && <Icon name="check" size={16} style={{ marginLeft: 'auto', color: 'var(--accent)' }} />}
            </button>
          );
        })}
      </div>
      <div className="um-sep"></div>
      {creating ? (
        <div className="label-create">
          <input
            ref={inputRef} value={name} onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') setCreating(false); }}
            placeholder="Nom de l’étiquette"
          />
          <div className="swatches">
            {palette.map((c) => (
              <button key={c} className={'sw' + (color === c ? ' on' : '')} style={{ background: c }} onClick={() => setColor(c)} title={c} />
            ))}
          </div>
          <div className="lc-foot">
            <button className="btn-primary" style={{ height: 30, fontSize: 12.5 }} onClick={submit} disabled={!name.trim()}>Créer</button>
            <button className="icon-btn sm" onClick={() => { setCreating(false); setName(''); }}>Annuler</button>
          </div>
        </div>
      ) : (
        <button className="pop-item create" onClick={() => setCreating(true)}>
          <Icon name="plus" size={16} className="ico" /> Nouvelle étiquette
        </button>
      )}
    </div>
  );
}


/* ---------------- Message original ---------------- */
const ORIG_DAYS = { 'Aujourd’hui': 0, 'Hier': 1, 'Lundi': 2, 'Mardi': 3, 'Lun.': 2 };
function origAddr(list, people) {
  return String(list || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    if (/<.+>/.test(x)) return x;
    const p = (people || []).find((q) => q.name === x);
    return p ? '"' + x + '" <' + p.email + '>' : x;
  }).join(',\r\n  ');
}
function origB64(str) { try { return btoa(unescape(encodeURIComponent(str))); } catch (_) { return ''; } }
function origHash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).padStart(8, '0'); }
function buildOriginal(thread, m, idx) {
  const dom = (m.email || 'mail.local').split('@')[1] || 'mail.local';
  const seed = origHash(thread.id + ':' + idx + m.from);
  const d = new Date(); d.setDate(d.getDate() - (ORIG_DAYS[m.date] != null ? ORIG_DAYS[m.date] : (thread.dayOffset || 0)));
  const tm = String(m.time || '').match(/(\d{1,2}):(\d{2})/); if (tm) d.setHours(+tm[1], +tm[2], 7, 0);
  const date = d.toUTCString().replace('GMT', '+0000');
  const msgId = '<' + seed + '.' + d.getTime().toString(36) + '@' + dom + '>';
  const boundary = '----=_Part_' + seed + '_' + idx;
  const text = (m.body || []).join('\r\n\r\n') + (m.signature ? '\r\n\r\n-- \r\n' + m.signature : '');
  const html = '<div dir="ltr">' + (m.body || []).map((t) => '<p>' + t.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</p>').join('') + '</div>';
  const b64 = (t) => (origB64(t).match(/.{1,76}/g) || []).join('\r\n');
  const subj = (idx > 0 && !/^Re:/i.test(thread.subject) ? 'Re: ' : '') + thread.subject;
  const headers = [
    ['Delivered-To', 'marie.lefebvre@studio-arène.fr'],
    ['Received', 'from mx.' + dom + ' (mx.' + dom + ' [185.' + (parseInt(seed.slice(0, 2), 16)) + '.' + (parseInt(seed.slice(2, 4), 16)) + '.' + (parseInt(seed.slice(4, 6), 16)) + '])\r\n  by mx1.studio-arene.fr with ESMTPS id ' + seed.toUpperCase() + '\r\n  for <marie.lefebvre@studio-arène.fr>; ' + date],
    ['Authentication-Results', 'mx1.studio-arene.fr;\r\n  dkim=pass header.d=' + dom + ' header.s=s1;\r\n  spf=pass smtp.mailfrom=' + m.email + ';\r\n  dmarc=pass (p=QUARANTINE) header.from=' + dom],
    ['DKIM-Signature', 'v=1; a=rsa-sha256; c=relaxed/relaxed; d=' + dom + '; s=s1;\r\n  h=from:to:subject:date:message-id; bh=' + origB64(seed + seed).slice(0, 43) + '=;\r\n  b=' + origB64(seed.repeat(6)).slice(0, 64)],
    ['MIME-Version', '1.0'],
    ['Date', date],
    ['Message-ID', msgId],
    ['Subject', subj],
    ['From', '"' + m.from + '" <' + m.email + '>'],
    ['To', origAddr(m.to, thread.people)],
  ];
  if (m.cc) headers.push(['Cc', origAddr(m.cc, thread.people)]);
  headers.push(['Content-Type', 'multipart/alternative; boundary="' + boundary + '"']);
  const raw = headers.map(([k, v]) => k + ': ' + v).join('\r\n') + '\r\n\r\n--' + boundary + '\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n' + b64(text) + '\r\n\r\n--' + boundary + '\r\nContent-Type: text/html; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n' + b64(html) + '\r\n\r\n--' + boundary + '--\r\n';
  const created = d.toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' });
  return { raw: raw.replace(/\r\n/g, '\n'), msgId, created, from: m.from + ' <' + m.email + '>', to: String(m.to || ''), subj, dom, file: (subj.replace(/[^\w\u00C0-\u017F]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'message') + '.eml' };
}
function OriginalModal({ thread, onClose, onToast }) {
  const msgs = thread.messages || [];
  const [idx, setIdx] = useState(Math.max(0, msgs.length - 1));
  const o = useMemo(() => buildOriginal(thread, msgs[idx] || {}, idx), [thread, idx]);
  useEffect(() => { const k = (e) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const copy = () => { try { navigator.clipboard.writeText(o.raw); } catch (_) {} onToast && onToast('Source copiée dans le presse-papiers'); };
  const dl = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([o.raw], { type: 'message/rfc822' })); a.download = o.file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); onToast && onToast('Message téléchargé (.eml)'); };
  const rows = [['ID du message', o.msgId, true], ['Créé le', o.created], ['De', o.from], ['À', o.to], ['Objet', o.subj]];
  return (
    <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal orig-modal" role="dialog" aria-modal="true" aria-label="Message original">
        <div className="orig-head">
          <div className="orig-t"><Icon name="code" size={18} /><b>Message original</b></div>
          <button className="icon-btn" onClick={onClose} title="Fermer"><Icon name="x" size={18} /></button>
        </div>
        {msgs.length > 1 && (
          <div className="orig-msgs">
            {msgs.map((m, i) => <button key={i} className={'orig-chip' + (i === idx ? ' on' : '')} onClick={() => setIdx(i)}><Avatar name={m.from} color={m.color} size="sm" /><span>{m.from.split(' ')[0]}</span><small>{m.time}</small></button>)}
          </div>
        )}
        <div className="orig-body scroll">
          <dl className="orig-meta">
            {rows.map(([k, v, mono]) => <React.Fragment key={k}><dt>{k}</dt><dd className={mono ? 'mono' : ''}>{v}</dd></React.Fragment>)}
            <dt>Authentification</dt>
            <dd className="orig-auth">{['SPF', 'DKIM', 'DMARC'].map((a) => <span key={a} className="orig-pass"><Icon name="check" size={12} />{a} : PASS</span>)}<span className="orig-dom">{o.dom}</span></dd>
          </dl>
          <pre className="orig-raw">{o.raw}</pre>
        </div>
        <div className="modal-actions orig-actions">
          <button className="btn-soft" onClick={copy}><Icon name="copy" size={15} /> Copier</button>
          <button className="btn-soft" onClick={dl}><Icon name="download" size={15} /> Télécharger (.eml)</button>
          <span className="set-top-sp"></span>
          <button className="btn-primary" onClick={onClose}>Fermer</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Lecteur ---------------- */
function Reader({ data, labels, thread, touch, loading, onArchive, onTrash, onStar, onPin, onSnooze, onReply, onBack, onToggleLabel, onCreateLabel, onSpam, onNotSpam, onToast }) {
  const taRef = useRef(null);
  const [reply, setReply] = useState('');
  const [replyOpen, setReplyOpen] = useState(false);
  const [mode, setMode] = useState('reply'); // reply | replyAll | forward
  const [labelMenu, setLabelMenu] = useState(false);
  const [moreMenu, setMoreMenu] = useState(false);
  const [showOrig, setShowOrig] = useState(false);
  const labelsById = Object.fromEntries(labels.map((l) => [l.id, l]));
  useEffect(() => { setReply(''); setReplyOpen(false); setLabelMenu(false); setMoreMenu(false); setShowOrig(false); }, [thread && thread.id]);
  const moreAct = (msg) => { setMoreMenu(false); onToast && onToast(msg); };
  const [mutedIds, setMutedIds] = useState(() => new Set(window.__mutedThreads || []));
  const isMuted = thread && mutedIds.has(thread.id);
  const setMute = (id, on) => setMutedIds((p) => { const n = new Set(p); on ? n.add(id) : n.delete(id); window.__mutedThreads = [...n]; return n; });
  const toggleMute = () => { const id = thread.id; const on = !mutedIds.has(id); setMoreMenu(false); setMute(id, on); onToast && onToast(on ? 'Conversation ignorée — les nouvelles réponses seront archivées' : 'La conversation n’est plus ignorée', { action: { label: 'Annuler', onClick: () => setMute(id, !on) } }); };

  const openReply = (m = 'reply') => {
    setMode(m);
    setReplyOpen(true);
    setTimeout(() => taRef.current && taRef.current.focus(), 60);
  };
  const closeReply = () => { setReplyOpen(false); setReply(''); };

  if (!thread) {
    return (
      <section className="reader">
        <div className="empty">
          <div>
            <div className="glyph"><Icon name="mailOpen" size={28} /></div>
            <h3>Aucune conversation sélectionnée</h3>
            <p>Choisissez un message dans la liste pour le lire ici.</p>
          </div>
        </div>
      </section>
    );
  }

  const tags = (thread.labels || []).map((id) => labelsById[id]).filter(Boolean);
  const suggestions = thread.ai
    ? ['C’est noté, je m’en occupe pour jeudi.', 'Merci, on cale un créneau ?', 'Parfait pour moi.']
    : ['Merci !', 'Je reviens vers vous rapidement.', 'Bien reçu.'];

  return (
    <section className="reader">
      <div className="reader-bar">
        <button className="icon-btn sm" onClick={onBack} title="Retour"><Icon name="chevLeft" size={18} /></button>
        <button className="icon-btn sm act-pos" title="Archiver" onClick={() => onArchive(thread.id)}><Icon name="archive" size={17} /></button>
        <button className="icon-btn sm act-danger" title="Supprimer" onClick={() => onTrash(thread.id)}><Icon name="trash2" size={17} /></button>
        <button className="icon-btn sm act-warn" title="Reporter" onClick={(e) => onSnooze(thread.id, e)}><Icon name="clock" size={17} /></button>
        {thread.folder === 'spam'
          ? <button className="icon-btn sm act-pos" title="Retirer des indésirables" onClick={() => onNotSpam(thread.id)}><Icon name="mailOpen" size={17} /></button>
          : <button className="icon-btn sm act-danger" title="Signaler comme spam" onClick={() => onSpam(thread.id)}><Icon name="spam" size={17} /></button>}
        <span className="sp"></span>
        <button className={'icon-btn sm act-pin' + (thread.pinned ? ' on' : '')} onClick={() => onPin(thread.id)} title={thread.pinned ? 'Désépingler' : 'Épingler'}><Icon name={thread.pinned ? 'pinOff' : 'pin'} size={17} /></button>
        <button className={'icon-btn sm act-star' + (thread.starred ? ' on' : '')} style={thread.starred ? { color: '#e8b23a' } : null} onClick={() => onStar(thread.id)} title="Favori">
          <Icon name={thread.starred ? 'star-fill' : 'star'} size={17} />
        </button>
        <div className="label-anchor">
          <button className={'icon-btn sm' + (moreMenu ? ' on-soft' : '')} title="Plus" onClick={() => setMoreMenu((m) => !m)}><Icon name="moreV" size={17} /></button>
          {moreMenu && !touch && (
            <React.Fragment>
              <div className="menu-scrim" onClick={() => setMoreMenu(false)}></div>
              <div className="popover" style={{ right: 0, top: '100%', marginTop: 6, minWidth: 226 }}>
                <button className="pop-item" onClick={() => moreAct('Marqué comme non lu')}><Icon name="mailOpen" size={16} className="ico" /> Marquer comme non lu</button>
                <button className="pop-item" onClick={() => { setMoreMenu(false); onStar(thread.id); }}><Icon name={thread.starred ? 'star-fill' : 'star'} size={16} className="ico" /> {thread.starred ? 'Retirer des favoris' : 'Ajouter aux favoris'}</button>
                <div className="um-sep"></div>
                <button className="pop-item" onClick={toggleMute}><Icon name={isMuted ? 'bell' : 'bellOff'} size={16} className="ico" /> {isMuted ? 'Ne plus ignorer la conversation' : 'Ignorer la conversation'}</button>
                <button className="pop-item" onClick={() => moreAct('Filtre créé à partir de ce message')}><Icon name="filter" size={16} className="ico" /> Filtrer les messages similaires</button>
                <div className="um-sep"></div>
                <button className="pop-item" onClick={() => { setMoreMenu(false); window.print(); }}><Icon name="print" size={16} className="ico" /> Imprimer</button>
                <button className="pop-item" onClick={() => { setMoreMenu(false); const i = (thread.messages || []).length - 1; const o = buildOriginal(thread, thread.messages[i] || {}, i); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([o.raw], { type: 'message/rfc822' })); a.download = o.file; a.click(); onToast && onToast('Message téléchargé (.eml)'); }}><Icon name="download" size={16} className="ico" /> Télécharger le message</button>
                <button className="pop-item" onClick={() => { setMoreMenu(false); setShowOrig(true); }}><Icon name="code" size={16} className="ico" /> Afficher l’original</button>
                <div className="um-sep"></div>
                <button className="pop-item" onClick={() => moreAct('Hameçonnage signalé')}><Icon name="spam" size={16} className="ico" /> Signaler un hameçonnage</button>
                <button className="pop-item danger" onClick={() => moreAct('Expéditeur bloqué')}><Icon name="ban" size={16} className="ico" /> Bloquer l’expéditeur</button>
              </div>
            </React.Fragment>
          )}
        </div>
      </div>

      <div className="reader-scroll scroll">
        <div className="reader-inner">
          {loading ? (
            <div className="thread-head sk-head" aria-hidden="true">
              <span className="sk" style={{ width: '72%', height: 22, borderRadius: 8 }}></span>
              <span className="sk sk-soft" style={{ width: '44%', height: 22, borderRadius: 8 }}></span>
              <div className="sk-head-meta">
                <span className="sk" style={{ width: 66, height: 20, borderRadius: 999 }}></span>
                <span className="sk" style={{ width: 54, height: 20, borderRadius: 999 }}></span>
                <span className="sk sk-soft" style={{ width: 62, height: 9, marginLeft: 'auto' }}></span>
              </div>
            </div>
          ) : (
          <div className="thread-head">
            <div className="thread-subject">{thread.subject}</div>
            <div className="thread-meta">
              {tags.map((t) => <Tag key={t.id} label={t} onRemove={(lid) => onToggleLabel(thread.id, lid)} />)}
              <div className="label-anchor">
                <button className="add-label" onClick={() => setLabelMenu((m) => !m)}>
                  <Icon name="tag" size={13} /> {tags.length ? 'Étiqueter' : 'Ajouter une étiquette'}
                </button>
                {labelMenu && !touch && (
                  <React.Fragment>
                    <div className="menu-scrim" onClick={() => setLabelMenu(false)}></div>
                    <div className="popover" style={{ left: 0, top: '100%', marginTop: 6, minWidth: 234 }}>
                      <LabelMenu
                        labels={labels} active={thread.labels || []}
                        onToggle={(lid) => onToggleLabel(thread.id, lid)}
                        onCreate={(n, c) => onCreateLabel(n, c, thread.id)}
                      />
                    </div>
                  </React.Fragment>
                )}
              </div>
              <span className="row-time" style={{ color: 'var(--muted)', marginLeft: 'auto' }}>{thread.messages.length} message{thread.messages.length > 1 ? 's' : ''}</span>
            </div>
          </div>
          )}

          {loading ? <ReaderSkeleton /> : (
          <div className="rows-in">
          <AISummary ai={thread.ai} key={thread.id} />

          {thread.messages.map((m, i) => (
            <MessageItem
              key={i} msg={m} people={thread.people} defaultOpen={i === thread.messages.length - 1}
              onReply={() => openReply('reply')} onForward={() => openReply('forward')}
            />
          ))}

          {!replyOpen ? (
            <div className="reply-bar">
              <button className="reply-bar-main" onClick={() => openReply('reply')}>
                <Icon name="reply" size={16} />
                <span className="rb-text">Répondre à <b>{thread.messages[thread.messages.length - 1].from}</b>…</span>
              </button>
              {(() => {
                const lastMsg = thread.messages[thread.messages.length - 1];
                const nRecip = String(lastMsg.to || '').split(',').filter((s) => s.trim()).length
                  + String(lastMsg.cc || '').split(',').filter((s) => s.trim()).length;
                return nRecip > 1 ? (
                  <button className="reply-bar-alt" title="Répondre à tous" onClick={() => openReply('replyAll')}><Icon name="replyAll" size={17} /><span>Répondre à tous</span></button>
                ) : null;
              })()}
              <button className="reply-bar-alt" title="Transférer" onClick={() => openReply('forward')}><Icon name="forward" size={17} /><span>Transférer</span></button>
            </div>
          ) : (
            <div className="quick-reply fade-in">
              <div className="qr-head">
                <Icon name={mode === 'forward' ? 'forward' : mode === 'replyAll' ? 'replyAll' : 'reply'} size={15} />
                {mode === 'forward' ? 'Transférer' : mode === 'replyAll' ? 'Répondre à tous' : 'Répondre à'}
                {mode !== 'forward' && <b style={{ color: 'var(--ink)', fontWeight: 600 }}> {thread.messages[thread.messages.length - 1].from}</b>}
                <button className="icon-btn sm" style={{ marginLeft: 'auto' }} title="Fermer" onClick={closeReply}><Icon name="x" size={16} /></button>
              </div>
              <textarea
                ref={taRef}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape' && !reply) closeReply(); }}
                placeholder="Écrivez votre réponse…"
              />
              {!reply && mode !== 'forward' && (
                <div className="ai-suggest">
                  {suggestions.map((s, i) => (
                    <button key={i} className="suggest-pill" onClick={() => { setReply(s); taRef.current && taRef.current.focus(); }}>
                      <Icon name="sparkle" size={13} /> {s}
                    </button>
                  ))}
                </div>
              )}
              <div className="qr-foot">
                <button className="btn-primary" disabled={!reply.trim()} onClick={() => { onReply(); closeReply(); }}>
                  <Icon name="send" size={16} /> Envoyer
                </button>
                <button className="icon-btn"><Icon name="paperclip" size={17} /></button>
                <button className="icon-btn" style={{ marginLeft: 'auto' }}><Icon name="sparkle" size={16} style={{ color: 'var(--accent)' }} /> Améliorer</button>
              </div>
            </div>
          )}
          </div>
          )}
        </div>
      </div>

      {touch && moreMenu && (
        <React.Fragment>
          <div className="sheet-scrim" onClick={() => setMoreMenu(false)}></div>
          <div className="sheet" role="dialog" aria-modal="true">
            <div className="sheet-grab"></div>
            <div className="sheet-body scroll">
              <button className="pop-item" onClick={() => moreAct('Marqué comme non lu')}><Icon name="mailOpen" size={17} className="ico" /> Marquer comme non lu</button>
              <button className="pop-item" onClick={() => { setMoreMenu(false); onStar(thread.id); }}><Icon name={thread.starred ? 'star-fill' : 'star'} size={17} className="ico" style={thread.starred ? { color: '#e8b23a' } : null} /> {thread.starred ? 'Retirer des favoris' : 'Ajouter aux favoris'}</button>
              <button className="pop-item" onClick={() => { setMoreMenu(false); onPin(thread.id); }}><Icon name={thread.pinned ? 'pinOff' : 'pin'} size={17} className="ico" /> {thread.pinned ? 'Désépingler' : 'Épingler'}</button>
              <div className="um-sep"></div>
              <button className="pop-item" onClick={toggleMute}><Icon name={isMuted ? 'bell' : 'bellOff'} size={17} className="ico" /> {isMuted ? 'Ne plus ignorer la conversation' : 'Ignorer la conversation'}</button>
              <button className="pop-item" onClick={() => moreAct('Filtre créé à partir de ce message')}><Icon name="filter" size={17} className="ico" /> Filtrer les messages similaires</button>
              <div className="um-sep"></div>
              <button className="pop-item" onClick={() => { setMoreMenu(false); window.print(); }}><Icon name="print" size={17} className="ico" /> Imprimer</button>
              <button className="pop-item" onClick={() => { setMoreMenu(false); const i = (thread.messages || []).length - 1; const o = buildOriginal(thread, thread.messages[i] || {}, i); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([o.raw], { type: 'message/rfc822' })); a.download = o.file; a.click(); onToast && onToast('Message téléchargé (.eml)'); }}><Icon name="download" size={17} className="ico" /> Télécharger le message</button>
              <button className="pop-item" onClick={() => { setMoreMenu(false); setShowOrig(true); }}><Icon name="code" size={17} className="ico" /> Afficher l’original</button>
              <div className="um-sep"></div>
              <button className="pop-item" onClick={() => moreAct('Hameçonnage signalé')}><Icon name="spam" size={17} className="ico" /> Signaler un hameçonnage</button>
              <button className="pop-item danger" onClick={() => moreAct('Expéditeur bloqué')}><Icon name="ban" size={17} className="ico" /> Bloquer l’expéditeur</button>
            </div>
          </div>
        </React.Fragment>
      )}

      {touch && labelMenu && (
        <React.Fragment>
          <div className="sheet-scrim" onClick={() => setLabelMenu(false)}></div>
          <div className="sheet row-sheet" role="dialog" aria-modal="true">
            <div className="sheet-grab"></div>
            <div className="sheet-head">
              <div className="sheet-meta">
                <b>Étiqueter</b>
                <span>{thread.subject}</span>
              </div>
              <button className="icon-btn sm" onClick={() => setLabelMenu(false)} title="Fermer"><Icon name="x" size={17} /></button>
            </div>
            <div className="sheet-body scroll">
              <LabelMenu
                labels={labels} active={thread.labels || []}
                onToggle={(lid) => onToggleLabel(thread.id, lid)}
                onCreate={(n, c) => onCreateLabel(n, c, thread.id)}
                title=""
              />
            </div>
          </div>
        </React.Fragment>
      )}
      {showOrig && <OriginalModal thread={thread} onClose={() => setShowOrig(false)} onToast={onToast} />}
    </section>
  );
}

/* ---------------- Composer ---------------- */
const EMOJIS = ['😊', '😄', '😉', '🙏', '👍', '👌', '🔥', '✨', '🎉', '✅', '❤️', '🙌', '📎', '📅', '📧', '🚀', '🙃', '😅', '👀', '💡'];
const FONTS = { 'Sans Serif': 'Arial, Helvetica, sans-serif', 'Serif': 'Georgia, serif', 'Largeur fixe': 'ui-monospace, monospace' };
const SIZES = [{ label: 'Petit', v: '1' }, { label: 'Normal', v: '3' }, { label: 'Grand', v: '5' }, { label: 'Très grand', v: '7' }];
const COLORS = ['#1f2937', '#d6493b', '#d97706', '#1f8a5b', '#2a6fdb', '#7c3aed', '#be185d', '#6b7280'];
const ALIGNS = [{ cmd: 'justifyLeft', icon: 'alignLeft', title: 'Aligner à gauche' }, { cmd: 'justifyCenter', icon: 'alignCenter', title: 'Centrer' }, { cmd: 'justifyRight', icon: 'alignRight', title: 'Aligner à droite' }];

function Composer({ account, onClose, onSend, initialTo }) {
  const [to, setTo] = useState(initialTo || '');
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [subject, setSubject] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [mode, setMode] = useState('normal'); // 'normal' | 'min' | 'max'
  const [showFormat, setShowFormat] = useState(false); // barre de mise en forme (toggle « Aa »)
  const [menu, setMenu] = useState(null); // 'size' | 'color' | 'align' | 'emoji' | null
  const [font, setFont] = useState('Sans Serif');
  const [sigOn, setSigOn] = useState(false);
  const bodyRef = useRef(null);
  const fileRef = useRef(null);
  const savedRange = useRef(null);

  const sigName = account ? account.name : 'Marie Lefebvre';
  const sigEmail = account ? account.email : '';

  // mémorise la sélection courante dans l'éditeur (avant d'ouvrir un popover / champ)
  function saveSel() {
    const s = window.getSelection();
    if (s && s.rangeCount && bodyRef.current && bodyRef.current.contains(s.anchorNode)) {
      savedRange.current = s.getRangeAt(0).cloneRange();
    }
  }
  function restoreSel() {
    bodyRef.current && bodyRef.current.focus();
    const r = savedRange.current;
    if (r) {
      const s = window.getSelection();
      s.removeAllRanges(); s.addRange(r);
    }
  }
  function exec(cmd, val) {
    restoreSel();
    try { document.execCommand(cmd, false, val); } catch (_) {}
    saveSel();
  }
  function insertLink() {
    saveSel();
    const url = window.prompt('Adresse du lien (https://…)', 'https://');
    if (url) exec('createLink', url);
  }
  function openMenu(name) { saveSel(); setMenu((m) => (m === name ? null : name)); }
  function insertEmoji(e) {
    setMenu(null);
    exec('insertText', e);
  }
  function changeFont(e) {
    const v = e.target.value;
    setFont(v);
    exec('fontName', FONTS[v]);
  }
  function onPickImage(ev) {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => exec('insertImage', reader.result);
    reader.readAsDataURL(f);
  }
  function toggleSignature() {
    const root = bodyRef.current;
    if (!root) return;
    const existing = root.querySelector('.cmp-sig');
    if (existing) { existing.remove(); setSigOn(false); return; }
    const sig = document.createElement('div');
    sig.className = 'cmp-sig';
    sig.setAttribute('contenteditable', 'false');
    sig.innerHTML = '—<br><b>' + sigName + '</b>' + (sigEmail ? '<br><span>' + sigEmail + '</span>' : '');
    root.appendChild(sig);
    setSigOn(true);
  }

  function aiDraft() {
    setAiOpen(true);
    const root = bodyRef.current;
    if (!root) return;
    const sig = root.querySelector('.cmp-sig');
    root.innerHTML = '';
    const text = 'Bonjour,\n\nMerci pour votre message. Je reviens vers vous avec les éléments demandés d’ici la fin de semaine.\n\nBien à vous,';
    let i = 0;
    const id = setInterval(() => {
      i += 3;
      root.innerHTML = text.slice(0, i).replace(/\n/g, '<br>');
      if (i >= text.length) {
        clearInterval(id);
        if (sig) root.appendChild(sig);
      }
    }, 16);
  }

  const minimized = mode === 'min';
  const subjectLabel = subject.trim() || 'Nouveau message';

  const tbDown = (e) => e.preventDefault(); // garde la sélection de l'éditeur

  return (
    <div className={'composer composer--' + mode} onMouseDown={(e) => e.stopPropagation()}>
      <div
        className="composer-head"
        onClick={() => { if (minimized) setMode('normal'); }}
        title={minimized ? 'Agrandir' : undefined}
      >
        <b>{minimized ? subjectLabel : 'Nouveau message'}</b>
        <button
          className="icon-btn sm composer-mode-btn"
          style={{ marginLeft: 'auto' }}
          onClick={(e) => { e.stopPropagation(); setMode(minimized ? 'normal' : 'min'); }}
          title={minimized ? 'Agrandir' : 'Réduire'}
        >
          <Icon name={minimized ? 'chevUp' : 'minimize'} size={16} />
        </button>
        <button
          className="icon-btn sm composer-mode-btn"
          onClick={(e) => { e.stopPropagation(); setMode(mode === 'max' ? 'normal' : 'max'); }}
          title={mode === 'max' ? 'Réduire la fenêtre' : 'Plein écran'}
        >
          <Icon name={mode === 'max' ? 'shrink' : 'expand'} size={15} />
        </button>
        <button className="icon-btn sm" onClick={(e) => { e.stopPropagation(); onClose(); }} title="Fermer"><Icon name="x" size={16} /></button>
      </div>
      <div className="composer-body-wrap">
        <div className="composer-field">
          <label>À</label>
          <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="destinataire@exemple.fr" autoFocus />
          <div style={{ display: 'flex', gap: 4 }}>
            {!showCc && <button className="icon-btn sm" style={{ color: 'var(--muted)' }} onClick={() => setShowCc(true)} title="Ajouter Cc">Cc</button>}
            {!showBcc && <button className="icon-btn sm" style={{ color: 'var(--muted)' }} onClick={() => setShowBcc(true)} title="Ajouter Cci">Cci</button>}
          </div>
        </div>
        {showCc && (
          <div className="composer-field">
            <label>Cc</label>
            <input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="copie@exemple.fr" autoFocus />
            <button className="icon-btn sm" onClick={() => { setShowCc(false); setCc(''); }} title="Retirer Cc"><Icon name="x" size={14} /></button>
          </div>
        )}
        {showBcc && (
          <div className="composer-field">
            <label>Cci</label>
            <input value={bcc} onChange={(e) => setBcc(e.target.value)} placeholder="copie cachée@exemple.fr" autoFocus />
            <button className="icon-btn sm" onClick={() => { setShowBcc(false); setBcc(''); }} title="Retirer Cci"><Icon name="x" size={14} /></button>
          </div>
        )}
        <div className="composer-field">
          <label>Objet</label>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Objet du message" />
        </div>
        <div className="composer-ai">
          <Icon name="sparkle" size={16} style={{ color: 'var(--accent)' }} />
          <span style={{ fontSize: 12.5, color: 'var(--ink-2)' }}>Besoin d’aide pour rédiger ?</span>
          <button className="chip" style={{ marginLeft: 'auto' }} onClick={aiDraft}><Icon name="sparkle" size={13} /> Générer un brouillon</button>
        </div>
        <div className="composer-body">
          <div
            ref={bodyRef}
            className="rte"
            contentEditable
            suppressContentEditableWarning
            data-placeholder="Écrivez votre message…"
            onKeyUp={saveSel}
            onMouseUp={saveSel}
          ></div>
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPickImage} />
        {showFormat && (
          <div className="composer-toolbar">
            <button className="tb-btn" title="Annuler" onMouseDown={tbDown} onClick={() => exec('undo')}><Icon name="undo" size={16} /></button>
            <button className="tb-btn" title="Rétablir" onMouseDown={tbDown} onClick={() => exec('redo')}><Icon name="redo" size={16} /></button>
            <span className="tb-sep"></span>
            <select className="tb-font" value={font} onChange={changeFont} title="Police" onMouseDown={saveSel}>
              {Object.keys(FONTS).map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
            <div className="tb-menu-wrap">
              <button className={'tb-btn tb-size' + (menu === 'size' ? ' on' : '')} title="Taille du texte" onMouseDown={tbDown} onClick={() => openMenu('size')}>
                <b>T</b><b className="sm">T</b><Icon name="chevDown" size={11} />
              </button>
              {menu === 'size' && (
                <React.Fragment>
                  <div className="menu-scrim2" onClick={() => setMenu(null)}></div>
                  <div className="tb-pop list">
                    {SIZES.map((s) => <button key={s.v} className="tb-pop-item" onMouseDown={tbDown} onClick={() => { exec('fontSize', s.v); setMenu(null); }}>{s.label}</button>)}
                  </div>
                </React.Fragment>
              )}
            </div>
            <span className="tb-sep"></span>
            <button className="tb-btn" title="Gras" onMouseDown={tbDown} onClick={() => exec('bold')}><Icon name="bold" size={16} /></button>
            <button className="tb-btn" title="Italique" onMouseDown={tbDown} onClick={() => exec('italic')}><Icon name="italic" size={16} /></button>
            <button className="tb-btn" title="Souligné" onMouseDown={tbDown} onClick={() => exec('underline')}><Icon name="underline" size={16} /></button>
            <div className="tb-menu-wrap">
              <button className={'tb-btn' + (menu === 'color' ? ' on' : '')} title="Couleur du texte" onMouseDown={tbDown} onClick={() => openMenu('color')}><Icon name="textColor" size={16} /></button>
              {menu === 'color' && (
                <React.Fragment>
                  <div className="menu-scrim2" onClick={() => setMenu(null)}></div>
                  <div className="tb-pop swatches">
                    {COLORS.map((c) => <button key={c} className="swatch" style={{ background: c }} onMouseDown={tbDown} onClick={() => { exec('foreColor', c); setMenu(null); }} title={c}></button>)}
                  </div>
                </React.Fragment>
              )}
            </div>
            <span className="tb-sep"></span>
            <div className="tb-menu-wrap">
              <button className={'tb-btn' + (menu === 'align' ? ' on' : '')} title="Alignement" onMouseDown={tbDown} onClick={() => openMenu('align')}><Icon name="alignLeft" size={16} /><Icon name="chevDown" size={11} /></button>
              {menu === 'align' && (
                <React.Fragment>
                  <div className="menu-scrim2" onClick={() => setMenu(null)}></div>
                  <div className="tb-pop row">
                    {ALIGNS.map((a) => <button key={a.cmd} className="tb-btn" title={a.title} onMouseDown={tbDown} onClick={() => { exec(a.cmd); setMenu(null); }}><Icon name={a.icon} size={16} /></button>)}
                  </div>
                </React.Fragment>
              )}
            </div>
            <button className="tb-btn" title="Liste numérotée" onMouseDown={tbDown} onClick={() => exec('insertOrderedList')}><Icon name="listNumber" size={16} /></button>
            <button className="tb-btn" title="Liste à puces" onMouseDown={tbDown} onClick={() => exec('insertUnorderedList')}><Icon name="listBullet" size={16} /></button>
            <button className="tb-btn" title="Diminuer le retrait" onMouseDown={tbDown} onClick={() => exec('outdent')}><Icon name="outdent" size={16} /></button>
            <button className="tb-btn" title="Augmenter le retrait" onMouseDown={tbDown} onClick={() => exec('indent')}><Icon name="indent" size={16} /></button>
          </div>
        )}
        <div className="composer-foot">
          <div className="send-split">
            <button className="btn-primary send-main" onClick={() => onSend({ to, subject })}>
              <Icon name="send" size={16} /> Envoyer
            </button>
            <button className="btn-primary send-caret" title="Options d’envoi"><Icon name="chevDown" size={15} /></button>
          </div>
          <button className={'icon-btn' + (showFormat ? ' on' : '')} title="Options de mise en forme" onClick={() => setShowFormat((v) => !v)}><span className="aa-glyph">Aa</span></button>
          <button className="icon-btn" title="Joindre un fichier" onClick={() => fileRef.current && fileRef.current.click()}><Icon name="paperclip" size={17} /></button>
          <button className="icon-btn" title="Insérer un lien" onClick={insertLink}><Icon name="link" size={17} /></button>
          <div className="tb-emoji-wrap">
            <button className={'icon-btn' + (menu === 'emoji' ? ' on' : '')} title="Émoji" onClick={() => openMenu('emoji')}><Icon name="smile" size={17} /></button>
            {menu === 'emoji' && (
              <React.Fragment>
                <div className="emoji-scrim" onClick={() => setMenu(null)}></div>
                <div className="emoji-pop">
                  {EMOJIS.map((e) => <button key={e} className="emoji-cell" onClick={() => insertEmoji(e)}>{e}</button>)}
                </div>
              </React.Fragment>
            )}
          </div>
          <button className="icon-btn" title="Insérer une image" onClick={() => fileRef.current && fileRef.current.click()}><Icon name="image" size={17} /></button>
          <button className={'icon-btn' + (sigOn ? ' on' : '')} title="Signature" onClick={toggleSignature}><Icon name="signature" size={17} /></button>
          <button className="icon-btn" style={{ marginLeft: 'auto' }} onClick={onClose} title="Supprimer le brouillon"><Icon name="trash2" size={17} /></button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Calendrier ---------------- */
function CalendarView({ events, onOpenNav }) {
  // Juin 2026 : 1er juin = lundi. 30 jours.
  const monthName = 'Juin 2026';
  const firstDow = 0; // lundi = colonne 0
  const daysInMonth = 30;
  const today = 8;
  const evByDay = {};
  events.forEach((e) => { (evByDay[e.day] = evByDay[e.day] || []).push(e); });

  const dows = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push({ dim: true, n: '' });
  for (let d = 1; d <= daysInMonth; d++) cells.push({ n: d });
  while (cells.length % 7 !== 0) cells.push({ dim: true, n: '' });

  return (
    <section className="cal">
      <div className="cal-top">
        <button className="icon-btn nav-toggle" onClick={onOpenNav} title="Menu"><Icon name="menu" size={20} /></button>
        <button className="icon-btn sm"><Icon name="chevLeft" size={18} /></button>
        <h2>{monthName}</h2>
        <button className="icon-btn sm"><Icon name="chevRight" size={18} /></button>
        <button className="chip" style={{ marginLeft: 12 }}>Aujourd’hui</button>
        <div style={{ flex: 1 }}></div>
        <button className="btn-primary"><Icon name="plus" size={16} /> Événement</button>
      </div>
      <div className="cal-grid">
        <div className="cal-dow">
          {dows.map((d) => <div key={d}>{d}</div>)}
        </div>
        <div className="cal-cells scroll">
          {cells.map((c, i) => (
            <div key={i} className={'cal-cell' + (c.dim ? ' dim' : '') + (c.n === today ? ' today' : '')}>
              {c.n !== '' && <span className="dnum">{c.n}</span>}
              {(evByDay[c.n] || []).map((e, j) => (
                <div key={j} className="cal-ev" style={{ borderLeftColor: e.color, background: `color-mix(in oklab, ${e.color} 13%, var(--surface))`, color: `color-mix(in oklab, ${e.color} 70%, var(--ink))` }} title={e.title}>
                  {e.start !== '—' && <b style={{ fontFamily: 'var(--mono-font)', fontWeight: 600, marginRight: 4 }}>{e.start}</b>}{e.title}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

Object.assign(window, { Sidebar, MailList, Reader, Composer, CalendarView, LabelMenu, UserMenuItems });
