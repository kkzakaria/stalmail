/* ============================================================
   App principale — webmail
   ============================================================ */
const { useMemo, useCallback } = React;

const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "theme": "light",
  "accent": "#2a6fdb",
  "density": "compact",
  "font": "Onest",
  "listWidth": 392,
  "aiSummary": true,
  "liveMail": true,
  "latency": "normal",
  "screen": "auto"
}/*EDITMODE-END*/;

const SNOOZE_OPTIONS = [
  { label: 'Plus tard aujourd’hui', when: '18:00' },
  { label: 'Demain matin', when: 'Demain · 09:00' },
  { label: 'Ce week-end', when: 'Sam. · 10:00' },
  { label: 'Semaine prochaine', when: 'Lun. · 09:00' },
];

function App() {
  const data = window.MAIL;
  const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);

  /* ----- détection tactile (vrai appareil + simulateur d'écran) ----- */
  const [coarse, setCoarse] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(hover: none) and (pointer: coarse)').matches : false);
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(hover: none) and (pointer: coarse)');
    const on = () => setCoarse(mq.matches);
    mq.addEventListener ? mq.addEventListener('change', on) : mq.addListener(on);
    return () => { mq.removeEventListener ? mq.removeEventListener('change', on) : mq.removeListener(on); };
  }, []);
  const touch = (t.screen === 'mobile' || t.screen === 'tablet') ? true
    : t.screen === 'desktop' ? false : coarse;

  /* ----- multi-compte : un compte actif à la fois ----- */
  const [extras, setExtras] = useState(() => { try { return JSON.parse(localStorage.getItem('mail.extraAccounts') || '[]'); } catch (_) { return []; } });
  useEffect(() => { try { localStorage.setItem('mail.extraAccounts', JSON.stringify(extras)); } catch (_) {} }, [extras]);
  const [adding, setAdding] = useState(false);
  const [activeId, setActiveId] = useState(() => { try { const v = localStorage.getItem('mail.activeAccount'); return v === 'studio' || extras.some((x) => x.id === v) ? v : 'main'; } catch (_) { return 'main'; } });
  const [switching, setSwitching] = useState(null);
  const closeAdding = useCallback(() => setAdding(false), []);
  const switchTimer = useRef(null);
  useEffect(() => { try { localStorage.setItem('mail.activeAccount', activeId); } catch (_) {} }, [activeId]);
  const activeRef = useRef(activeId);
  activeRef.current = activeId;
  const [threadsBy, setThreadsBy] = useState(() => ({ main: data.THREADS.map((x) => ({ ...x })), studio: data.STUDIO.THREADS.map((x) => ({ ...x })) }));
  const [labelsBy, setLabelsBy] = useState(() => ({ main: data.LABELS.map((x) => ({ ...x })), studio: data.STUDIO.LABELS.map((x) => ({ ...x })) }));
  const threads = threadsBy[activeId] || [];
  const labels = labelsBy[activeId] || [];
  const setThreads = useCallback((u) => setThreadsBy((m) => { const k = activeRef.current; const cur = m[k] || []; return { ...m, [k]: typeof u === 'function' ? u(cur) : u }; }), []);
  const setLabels = useCallback((u) => setLabelsBy((m) => { const k = activeRef.current; const cur = m[k] || []; return { ...m, [k]: typeof u === 'function' ? u(cur) : u }; }), []);
  const [acctStore, setAcctStore] = useAccountSettings();
  const [profile, setProfile] = useState(() => {
    try { const raw = localStorage.getItem('mail.profile'); if (raw) return { name: data.ACCOUNT.name, signature: '', ...JSON.parse(raw) }; } catch (_) {}
    return { name: data.ACCOUNT.name, signature: 'Marie Lefebvre\nDirection artistique · Studio Arène' };
  });
  useEffect(() => { try { localStorage.setItem('mail.profile', JSON.stringify(profile)); } catch (_) {} }, [profile]);
  const accounts = useMemo(() => [
    { ...data.ACCOUNT, id: 'main', name: profile.name, color: acctStore.main.color || data.ACCOUNT.color, square: false },
    { ...data.STUDIO.ACCOUNT, name: acctStore.studio.name || data.STUDIO.ACCOUNT.name, color: acctStore.studio.color || data.STUDIO.ACCOUNT.color },
    ...extras.map((x) => ({ ...x, name: (acctStore[x.id] && acctStore[x.id].name) || x.name, color: (acctStore[x.id] && acctStore[x.id].color) || x.color })),
  ], [data, profile.name, acctStore, extras]);
  const account = accounts.find((a) => a.id === activeId) || accounts[0];
  const onProfile = useCallback((patch) => setProfile((p) => ({ ...p, ...patch })), []);
  const [view, setView] = useState('mail');
  const [logoutOpen, setLogoutOpen] = useState(false);
  const closeLogout = useCallback(() => setLogoutOpen(false), []);
  const [folder, setFolder] = useState('inbox');
  const [activeLabel, setActiveLabel] = useState(null);
  // sur mobile (ou aperçu « Mobile »), on démarre sur la liste ; sur grand écran, vue scindée
  const [selectedId, setSelectedId] = useState(() => {
    const narrow = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 639px)').matches;
    return (narrow || t.screen === 'mobile') ? null : 't1';
  });
  const [navOpen, setNavOpen] = useState(false); // tiroir de navigation (tablette / mobile)
  const [userSheet, setUserSheet] = useState(false); // menu utilisateur en feuille (mobile)
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('Tous');
  const [dateFilter, setDateFilter] = useState('all');
  const [customRange, setCustomRange] = useState(null); // { from, to } en 'YYYY-MM-DD'
  const [sortDir, setSortDir] = useState('desc'); // 'desc' = plus récents d'abord
  const [composing, setComposing] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [contacts, setContacts] = useState(() => { try { const r = localStorage.getItem('mail.contacts.v3'); if (r) return JSON.parse(r); } catch (_) {} return CT_SEED(); });
  useEffect(() => { try { localStorage.setItem('mail.contacts.v3', JSON.stringify(contacts)); } catch (_) {} }, [contacts]);
  const [contactGroups, setContactGroups] = useState(() => { try { const r = localStorage.getItem('mail.contactGroups'); if (r) return JSON.parse(r); } catch (_) {} return CT_GROUPS.map((g) => ({ ...g })); });
  useEffect(() => { try { localStorage.setItem('mail.contactGroups', JSON.stringify(contactGroups)); } catch (_) {} }, [contactGroups]);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState(null);
  const [snooze, setSnooze] = useState(null); // { id, x, y }
  const [flashId, setFlashId] = useState(null); // ligne fraîchement arrivée
  const incomingRef = useRef(0);
  const flashTimer = useRef(null);
  const [rowMenu, setRowMenu] = useState(null); // { id, x, y }
  const [sheetTab, setSheetTab] = useState('actions'); // vue du tiroir tactile : 'actions' | 'labels'
  const toastTimer = useRef(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const lastSelRef = useRef(null);
  const sortedRef = useRef([]);

  /* ----- états de chargement (latence réseau simulée) ----- */
  const lat = t.latency === 'off' ? 0 : t.latency === 'slow' ? 2.6 : 1;
  const [bootNonce, setBootNonce] = useState(0);
  const [booting, setBooting] = useState(lat > 0);
  useEffect(() => {
    if (!lat) { setBooting(false); return; }
    setBooting(true);
    const id = setTimeout(() => setBooting(false), 1150 * lat);
    return () => clearTimeout(id);
  }, [bootNonce]);
  const listSig = folder + '|' + activeLabel + '|' + filter + '|' + dateFilter + '|' + sortDir + '|' + JSON.stringify(customRange);
  const [listLoading, setListLoading] = useState(false);
  const sigInit = useRef(true);
  useEffect(() => {
    if (sigInit.current) { sigInit.current = false; return; }
    if (!lat) return;
    setListLoading(true);
    const id = setTimeout(() => setListLoading(false), 480 * lat);
    return () => clearTimeout(id);
  }, [listSig]);
  const [searching, setSearching] = useState(false);
  const qInit = useRef(true);
  useEffect(() => {
    if (qInit.current) { qInit.current = false; return; }
    if (!lat) return;
    setSearching(true);
    const id = setTimeout(() => setSearching(false), 420 * lat);
    return () => clearTimeout(id);
  }, [query]);
  const [readerLoading, setReaderLoading] = useState(false);
  useEffect(() => {
    if (!selectedId || !lat) { setReaderLoading(false); return; }
    setReaderLoading(true);
    const id = setTimeout(() => setReaderLoading(false), 400 * lat);
    return () => clearTimeout(id);
  }, [selectedId]);

  /* ----- thème & accent ----- */
  useEffect(() => {
    const root = document.documentElement;
    const theme = t.theme === 'dark' ? 'dark' : 'light';
    if (t.theme !== theme) setTweak('theme', theme);
    root.setAttribute('data-theme', theme);
    root.style.setProperty('--accent', t.accent);
    root.style.setProperty('--ui-font', `'${t.font}', -apple-system, BlinkMacSystemFont, sans-serif`);
    root.style.setProperty('--row-pad-y', t.density === 'comfy' ? '13px' : t.density === 'compact' ? '8px' : '10px');
    root.style.setProperty('--list-w', t.listWidth + 'px');
    // accent lisibilité texte
    root.style.setProperty('--accent-ink', '#ffffff');
  }, [t.theme, t.accent, t.font, t.density, t.listWidth]);

  /* ----- toast helper ----- */
  const switchAccount = useCallback((id, accObj) => {
    if (id === activeRef.current) return;
    activeRef.current = id;
    setActiveId(id);
    setFolder('inbox'); setActiveLabel(null); setFilter('Tous'); setDateFilter('all'); setCustomRange(null);
    setQuery(''); setSelectedIds(new Set()); setRowMenu(null); setComposing(false);
    const narrow = window.matchMedia && window.matchMedia('(max-width: 639px)').matches;
    const first = (threadsBy[id] || []).find((x) => x.folder === 'inbox');
    setSelectedId(narrow || t.screen === 'mobile' ? null : (first ? first.id : null));
    setBootNonce((n) => n + 1);
    const acc = accObj || accounts.find((a) => a.id === id);
    if (acc && lat) {
      setSwitching(acc);
      clearTimeout(switchTimer.current);
      switchTimer.current = setTimeout(() => setSwitching(null), 750 * lat);
    }
    if (acc) setTimeout(() => showToast('Compte actif : ' + acc.email), lat ? 750 * lat : 0);
  }, [threadsBy, accounts, t.screen, lat]);
  const showToast = useCallback((msg, opts) => {
    setToast({ msg, ...(opts || {}) });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), opts && opts.action ? 6000 : 3600);
  }, []);

  /* ----- refs de suivi pour les raccourcis clavier ----- */
  const selectedIdRef = useRef(selectedId);
  const viewRef = useRef(view);
  useEffect(() => { selectedIdRef.current = selectedId; }, [selectedId]);
  useEffect(() => { viewRef.current = view; }, [view]);

  /* ----- dérivés ----- */
  const counts = useMemo(() => {
    const c = {};
    data.FOLDERS.forEach((f) => {
      c[f.id] = threads.filter((x) => x.folder === f.id && (f.id === 'inbox' || f.id === 'snoozed' ? x.unread || f.id === 'snoozed' : false)).length;
    });
    // pour inbox: non lus ; pour les autres, total si pertinent
    c.inbox = threads.filter((x) => x.folder === 'inbox' && x.unread).length;
    c.snoozed = threads.filter((x) => x.folder === 'snoozed').length;
    c.drafts = threads.filter((x) => x.folder === 'drafts').length;
    return c;
  }, [threads, data.FOLDERS]);

  const visible = useMemo(() => {
    let list = threads;
    if (activeLabel) {
      list = list.filter((x) => (x.labels || []).includes(activeLabel) && x.folder !== 'trash' && x.folder !== 'spam');
    } else {
      list = list.filter((x) => x.folder === folder);
    }
    if (filter === 'Non lus') list = list.filter((x) => x.unread);
    if (filter === 'Favoris') list = list.filter((x) => x.starred);
    if (dateFilter === 'custom' && customRange && (customRange.from || customRange.to)) {
      const t0 = new Date(2026, 5, 8); // aujourd'hui : 8 juin 2026
      t0.setHours(0, 0, 0, 0);
      const fromD = customRange.from ? new Date(customRange.from + 'T00:00:00') : null;
      const toD = customRange.to ? new Date(customRange.to + 'T00:00:00') : null;
      list = list.filter((x) => {
        const off = x.dayOffset == null ? 0 : x.dayOffset;
        const d = new Date(t0);
        d.setDate(d.getDate() - off);
        if (fromD && d < fromD) return false;
        if (toD && d > toD) return false;
        return true;
      });
    } else if (dateFilter !== 'all' && dateFilter !== 'custom') {
      const max = dateFilter === 'today' ? 0 : dateFilter === 'yesterday' ? 1 : dateFilter === '7d' ? 6 : 29;
      const min = dateFilter === 'yesterday' ? 1 : 0;
      list = list.filter((x) => {
        const d = x.dayOffset == null ? 0 : x.dayOffset;
        return d >= min && d <= max;
      });
    }
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter((x) =>
        x.subject.toLowerCase().includes(q) ||
        x.preview.toLowerCase().includes(q) ||
        x.messages.some((m) => m.from.toLowerCase().includes(q) || m.body.join(' ').toLowerCase().includes(q))
      );
    }
    return list;
  }, [threads, folder, activeLabel, filter, query, dateFilter, customRange]);

  const sorted = useMemo(() => {
    const arr = visible.slice();
    arr.sort((a, b) => {
      const oa = a.dayOffset == null ? 0 : a.dayOffset;
      const ob = b.dayOffset == null ? 0 : b.dayOffset;
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return sortDir === 'desc' ? oa - ob : ob - oa;
    });
    return arr;
  }, [visible, sortDir]);
  sortedRef.current = sorted;

  const selMeta = useMemo(() => {
    if (selectedIds.size === 0) return { allRead: true, allStar: false, commonLabels: [] };
    let allRead = true, allStar = true, commonLabels = null;
    threads.forEach((x) => {
      if (!selectedIds.has(x.id)) return;
      if (x.unread) allRead = false;
      if (!x.starred) allStar = false;
      const ls = x.labels || [];
      commonLabels = commonLabels === null ? ls.slice() : commonLabels.filter((l) => ls.includes(l));
    });
    return { allRead, allStar, commonLabels: commonLabels || [] };
  }, [threads, selectedIds]);

  const selected = useMemo(() => {
    if (!t.aiSummary) {
      const s = threads.find((x) => x.id === selectedId);
      return s ? { ...s, ai: null } : null;
    }
    return threads.find((x) => x.id === selectedId) || null;
  }, [threads, selectedId, t.aiSummary]);

  const folderName = activeLabel
    ? (labels.find((l) => l.id === activeLabel) || {}).name
    : (data.FOLDERS.find((f) => f.id === folder) || {}).name;

  /* ----- actions ----- */
  const open = useCallback((id) => {
    setSelectedId(id);
    setThreads((prev) => prev.map((x) => (x.id === id ? { ...x, unread: false } : x)));
  }, []);

  const pin = useCallback((id) => {
    let now = false;
    setThreads((prev) => prev.map((x) => { if (x.id !== id) return x; now = !x.pinned; return { ...x, pinned: now }; }));
    setTimeout(() => showToast(now ? 'Conversation épinglée' : 'Conversation désépinglée'), 0);
  }, [showToast]);

  const star = useCallback((id) => {
    setThreads((prev) => prev.map((x) => (x.id === id ? { ...x, starred: !x.starred } : x)));
  }, []);

  const toggleLabel = useCallback((id, labelId) => {
    setThreads((prev) => prev.map((x) => {
      if (x.id !== id) return x;
      const has = (x.labels || []).includes(labelId);
      return { ...x, labels: has ? x.labels.filter((l) => l !== labelId) : [...(x.labels || []), labelId] };
    }));
    const lab = labels.find((l) => l.id === labelId);
    showToast('Étiquette « ' + (lab ? lab.name : '') + ' » mise à jour');
  }, [labels, showToast]);

  const addLabel = useCallback((name, color, threadId) => {
    const id = 'lbl-' + Date.now();
    setLabels((prev) => [...prev, { id, name, color }]);
    if (threadId) {
      setThreads((prev) => prev.map((x) => (x.id === threadId ? { ...x, labels: [...(x.labels || []), id] } : x)));
    }
    showToast('Étiquette « ' + name + ' » créée');
  }, [showToast]);

  const renameLabel = useCallback((id, name) => {
    setLabels((prev) => prev.map((l) => (l.id === id ? { ...l, name } : l)));
  }, []);
  const recolorLabel = useCallback((id, color) => {
    setLabels((prev) => prev.map((l) => (l.id === id ? { ...l, color } : l)));
  }, []);
  const deleteLabel = useCallback((id) => {
    setLabels((prev) => prev.filter((l) => l.id !== id));
    setThreads((prev) => prev.map((x) => ((x.labels && x.labels.includes(id)) ? { ...x, labels: x.labels.filter((l) => l !== id) } : x)));
    setActiveLabel((a) => (a === id ? null : a));
    showToast('Étiquette supprimée');
  }, [showToast]);

  const openRowMenu = useCallback((id, e) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.min(e.clientX || 0, window.innerWidth - 264);
    const y = Math.min(e.clientY || 0, window.innerHeight - 380);
    setSheetTab('actions');
    setRowMenu({ id, x: Math.max(8, x), y: Math.max(8, y) });
  }, []);

  // restaure le dossier d'origine d'un lot de conversations (annulation)
  const restoreSnapshot = useCallback((snap) => {
    if (!snap || !snap.length) return;
    setThreads((prev) => prev.map((x) => {
      const u = snap.find((s) => s.id === x.id);
      return u ? { ...x, folder: u.folder, snoozedUntil: u.snoozedUntil } : x;
    }));
  }, []);

  const moveTo = useCallback((id, dest, msg, undo) => {
    const snap = [];
    setThreads((prev) => prev.map((x) => {
      if (x.id !== id) return x;
      if (undo) snap.push({ id: x.id, folder: x.folder, snoozedUntil: x.snoozedUntil || null });
      return { ...x, folder: dest, snoozedUntil: dest === 'snoozed' ? x.snoozedUntil : null };
    }));
    if (selectedId === id) setSelectedId(null);
    if (undo) showToast(msg, { action: { label: 'Annuler', onClick: () => restoreSnapshot(snap) } });
    else showToast(msg);
  }, [selectedId, showToast, restoreSnapshot]);

  const archive = useCallback((id) => moveTo(id, 'archive', 'Conversation archivée', true), [moveTo]);
  const trash = useCallback((id) => moveTo(id, 'trash', 'Conversation supprimée', true), [moveTo]);
  const spam = useCallback((id) => moveTo(id, 'spam', 'Signalé comme spam', true), [moveTo]);
  const notSpam = useCallback((id) => moveTo(id, 'inbox', 'Retiré des indésirables'), [moveTo]);

  const openSnooze = useCallback((id, e) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    setSnooze({ id, x: Math.min(r.left, window.innerWidth - 240), y: r.bottom + 6 });
  }, []);

  const applySnooze = useCallback((opt) => {
    const id = snooze.id;
    const snap = [];
    setThreads((prev) => prev.map((x) => {
      if (x.id !== id) return x;
      snap.push({ id: x.id, folder: x.folder, snoozedUntil: x.snoozedUntil || null });
      return { ...x, folder: 'snoozed', snoozedUntil: opt.when };
    }));
    if (selectedId === id) setSelectedId(null);
    setSnooze(null);
    showToast('Reporté à ' + opt.when, { action: { label: 'Annuler', onClick: () => restoreSnapshot(snap) } });
  }, [snooze, selectedId, showToast, restoreSnapshot]);

  /* ----- sélection multiple ----- */
  const clearSel = useCallback(() => { setSelectedIds(new Set()); lastSelRef.current = null; }, []);

  const toggleSelect = useCallback((id, e) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (e && e.shiftKey && lastSelRef.current && lastSelRef.current !== id) {
        const order = sortedRef.current.map((x) => x.id);
        const a = order.indexOf(lastSelRef.current);
        const b = order.indexOf(id);
        if (a !== -1 && b !== -1) {
          const [lo, hi] = a < b ? [a, b] : [b, a];
          for (let i = lo; i <= hi; i++) next.add(order[i]);
          lastSelRef.current = id;
          return next;
        }
      }
      if (next.has(id)) next.delete(id); else next.add(id);
      lastSelRef.current = id;
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => {
      const order = sortedRef.current;
      const allSel = order.length > 0 && order.every((x) => prev.has(x.id));
      return allSel ? new Set() : new Set(order.map((x) => x.id));
    });
  }, []);

  const frPlural = (n, sing, plur) => n + ' ' + (n > 1 ? plur : sing);

  const bulkArchive = useCallback(() => {
    const ids = selectedIds; const n = ids.size; if (!n) return;
    const snap = [];
    setThreads((prev) => prev.map((x) => {
      if (!ids.has(x.id)) return x;
      snap.push({ id: x.id, folder: x.folder, snoozedUntil: x.snoozedUntil || null });
      return { ...x, folder: 'archive' };
    }));
    if (ids.has(selectedId)) setSelectedId(null);
    clearSel();
    showToast(frPlural(n, 'conversation archivée', 'conversations archivées'), { action: { label: 'Annuler', onClick: () => restoreSnapshot(snap) } });
  }, [selectedIds, selectedId, clearSel, showToast, restoreSnapshot]);

  const bulkTrash = useCallback(() => {
    const ids = selectedIds; const n = ids.size; if (!n) return;
    const snap = [];
    setThreads((prev) => prev.map((x) => {
      if (!ids.has(x.id)) return x;
      snap.push({ id: x.id, folder: x.folder, snoozedUntil: x.snoozedUntil || null });
      return { ...x, folder: 'trash' };
    }));
    if (ids.has(selectedId)) setSelectedId(null);
    clearSel();
    showToast(frPlural(n, 'conversation supprimée', 'conversations supprimées'), { action: { label: 'Annuler', onClick: () => restoreSnapshot(snap) } });
  }, [selectedIds, selectedId, clearSel, showToast, restoreSnapshot]);

  const bulkToggleRead = useCallback(() => {
    const ids = selectedIds; if (!ids.size) return;
    const allRead = threads.every((x) => (ids.has(x.id) ? !x.unread : true));
    setThreads((prev) => prev.map((x) => (ids.has(x.id) ? { ...x, unread: allRead } : x)));
    showToast(allRead ? 'Marqué comme non lu' : 'Marqué comme lu');
  }, [selectedIds, threads, showToast]);

  const bulkToggleStar = useCallback(() => {
    const ids = selectedIds; if (!ids.size) return;
    const allStar = threads.every((x) => (ids.has(x.id) ? x.starred : true));
    setThreads((prev) => prev.map((x) => (ids.has(x.id) ? { ...x, starred: !allStar } : x)));
    showToast(allStar ? 'Retiré des favoris' : 'Ajouté aux favoris');
  }, [selectedIds, threads, showToast]);

  const bulkToggleLabel = useCallback((labelId) => {
    const ids = selectedIds; if (!ids.size) return;
    const allHave = threads.every((x) => (ids.has(x.id) ? (x.labels || []).includes(labelId) : true));
    setThreads((prev) => prev.map((x) => {
      if (!ids.has(x.id)) return x;
      const has = (x.labels || []).includes(labelId);
      if (allHave) return { ...x, labels: (x.labels || []).filter((l) => l !== labelId) };
      return has ? x : { ...x, labels: [...(x.labels || []), labelId] };
    }));
    const lab = labels.find((l) => l.id === labelId);
    showToast('Étiquette « ' + (lab ? lab.name : '') + ' » mise à jour');
  }, [selectedIds, threads, labels, showToast]);

  const bulkCreateLabel = useCallback((name, color) => {
    const id = 'lbl-' + Date.now();
    const ids = selectedIds;
    setLabels((prev) => [...prev, { id, name, color }]);
    setThreads((prev) => prev.map((x) => (ids.has(x.id) ? { ...x, labels: [...(x.labels || []), id] } : x)));
    showToast('Étiquette « ' + name + ' » créée');
  }, [selectedIds, showToast]);

  /* ----- arrivée d'un nouvel email ----- */
  const receiveMail = useCallback(() => {
    if (activeRef.current !== 'main') return;
    const pool = data.INCOMING || [];
    if (!pool.length) return;
    const inc = pool[incomingRef.current % pool.length];
    incomingRef.current += 1;
    const now = new Date();
    const hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    const id = 'in-' + Date.now();
    const thread = {
      id, folder: 'inbox', unread: true, starred: false, dayOffset: 0,
      labels: (inc.labels || []).slice(), attachments: !!inc.attachments,
      subject: inc.subject, preview: inc.preview, ai: null, arrived: true,
      people: [inc.from, { name: data.ACCOUNT.name, email: data.ACCOUNT.email, color: data.ACCOUNT.color }],
      messages: [{
        from: inc.from.name, email: inc.from.email, color: inc.from.color,
        to: data.ACCOUNT.name, time: hm, date: 'Aujourd’hui',
        body: inc.body, signature: inc.signature,
        attachments: inc.attach ? [{ ...inc.attach }] : undefined,
      }],
    };
    setThreads((prev) => [thread, ...prev]);
    setFlashId(id);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashId(null), 2200);
    // remonter la liste pour rendre l'arrivée visible (si on est bien dans la boîte)
    if (folder === 'inbox' && !activeLabel) {
      setTimeout(() => { const el = document.querySelector('.list-rows'); if (el) el.scrollTop = 0; }, 0);
    }
    showToast('Nouveau message — ' + inc.from.name, {
      tone: 'mail', from: inc.from,
      action: { label: 'Ouvrir', onClick: () => { setFolder('inbox'); setActiveLabel(null); open(id); } },
    });
  }, [data, folder, activeLabel, showToast, open]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    setTimeout(() => { setRefreshing(false); receiveMail(); }, 800);
  }, [receiveMail]);

  /* ----- arrivée automatique (« live ») ----- */
  useEffect(() => {
    if (!t.liveMail) return;
    let alive = true; let timer;
    const schedule = (delay) => {
      timer = setTimeout(() => {
        if (!alive) return;
        receiveMail();
        schedule(20000 + Math.random() * 12000);
      }, delay);
    };
    schedule(4500);
    return () => { alive = false; clearTimeout(timer); };
  }, [t.liveMail, receiveMail]);

  const send = useCallback((info) => {
    setComposing(false);
    showToast(info && info.to ? 'Message envoyé à ' + info.to : 'Message envoyé');
  }, [showToast]);

  const reply = useCallback(() => showToast('Réponse envoyée'), [showToast]);

  /* ----- navigation rapide (raccourci « g » puis dossier) ----- */
  const goFolder = useCallback((f) => {
    setView('mail'); setFolder(f); setActiveLabel(null);
    setFilter('Tous'); setDateFilter('all'); setCustomRange(null);
    clearSel(); setNavOpen(false);
  }, [clearSel]);

  /* ----- déplacement au clavier dans la liste (j / k) ----- */
  const stepThread = useCallback((dir) => {
    const order = sortedRef.current;
    if (!order.length) return;
    let idx = order.findIndex((x) => x.id === selectedIdRef.current);
    if (idx === -1) idx = dir > 0 ? -1 : 0;
    const next = Math.max(0, Math.min(order.length - 1, idx + dir));
    open(order[next].id);
  }, [open]);

  /* ----- raccourcis clavier ----- */
  useEffect(() => {
    let awaitingG = false; let gTimer = null;
    const inField = () => {
      const el = document.activeElement;
      return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    };
    function onKey(e) {
      if (e.key === '/' && !inField()) {
        e.preventDefault();
        const inp = document.querySelector('.search input');
        inp && inp.focus();
        return;
      }
      if (e.key === 'Escape') {
        setComposing(false); setSnooze(null); setRowMenu(null); setNavOpen(false);
        setSelectedIds(new Set()); lastSelRef.current = null; awaitingG = false;
        if (viewRef.current === 'help') setView('mail');
        return;
      }
      if (inField() || e.metaKey || e.ctrlKey || e.altKey) return;

      // « g » puis une lettre : aller à un dossier
      if (awaitingG) {
        awaitingG = false; if (gTimer) { clearTimeout(gTimer); gTimer = null; }
        const map = { i: 'inbox', f: 'starred', e: 'sent', b: 'drafts', a: 'archive', c: 'trash' };
        const dest = map[e.key.toLowerCase()];
        if (dest) { e.preventDefault(); goFolder(dest); }
        return;
      }
      if (e.key === 'g' || e.key === 'G') {
        awaitingG = true;
        if (gTimer) clearTimeout(gTimer);
        gTimer = setTimeout(() => { awaitingG = false; }, 1200);
        return;
      }

      const id = selectedIdRef.current;
      switch (e.key) {
        case '?': e.preventDefault(); setView('help'); break;
        case 'c': case 'C': setComposing(true); break;
        case 'j': case 'J': if (viewRef.current === 'mail') { e.preventDefault(); stepThread(1); } break;
        case 'k': case 'K': if (viewRef.current === 'mail') { e.preventDefault(); stepThread(-1); } break;
        case 'u': case 'U': if (id) setSelectedId(null); break;
        case 'e': case 'E': if (id) { e.preventDefault(); archive(id); } break;
        case '#': if (id) { e.preventDefault(); trash(id); } break;
        case 's': case 'S': if (id) { e.preventDefault(); star(id); } break;
        case 'x': case 'X': if (id) { e.preventDefault(); toggleSelect(id); } break;
        default: break;
      }
    }
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); if (gTimer) clearTimeout(gTimer); };
  }, [goFolder, stepThread, archive, trash, star, toggleSelect, open]);

  /* ----- rendu ----- */
  const closeNav = useCallback(() => setNavOpen(false), []);
  const appCls = 'app'
    + (view === 'calendar' ? ' calendar-mode' : '')
    + (view === 'settings' ? ' settings-mode' : '')
    + (view === 'help' ? ' help-mode' : '')
    + (view === 'contacts' ? ' contacts-mode' : '')
    + (selected && view === 'mail' ? ' reading' : '')
    + (touch ? ' touch' : '')
    + (navOpen ? ' nav-open' : '');

  return (
    <React.Fragment>
    <div className="app-frame" data-screen={t.screen || 'auto'}>
    <div className={appCls}>
      <Sidebar
        data={data} account={account} labels={labels} folder={folder}
        onSettings={() => setView('settings')}
        onHelp={() => setView('help')}
        onLogout={() => setLogoutOpen(true)}
        accounts={accounts} onSwitchAccount={switchAccount} onAddAccount={() => setAdding(true)}
        onFolder={(f) => { setFolder(f); setActiveLabel(null); setFilter('Tous'); setDateFilter('all'); setCustomRange(null); clearSel(); closeNav(); }}
        counts={counts} onCompose={() => { setComposing(true); closeNav(); }}
        activeLabel={activeLabel}
        onLabel={(l) => { setActiveLabel(l); setFilter('Tous'); setDateFilter('all'); setCustomRange(null); clearSel(); closeNav(); }}
        view={view} onView={setView}
        navOpen={navOpen} onCloseNav={closeNav}
        onToast={showToast} loading={booting}
        theme={t.theme} onTheme={(v) => setTweak('theme', v)}
      />

      {view === 'calendar' ? (
        <CalendarView events={data.EVENTS} onOpenNav={() => setNavOpen(true)} />
      ) : view === 'settings' ? (
        <SettingsView
          account={account} profile={profile} onProfile={onProfile}
          accounts={accounts} activeId={activeId} onSwitchAccount={switchAccount}
          store={acctStore} setStore={setAcctStore}
          t={t} setTweak={setTweak}
          labels={labels} onAddLabel={addLabel} onRenameLabel={renameLabel}
          onRecolorLabel={recolorLabel} onDeleteLabel={deleteLabel}
          touch={touch} onOpenNav={() => setNavOpen(true)}
          onClose={() => setView('mail')} onToast={showToast}
        />
      ) : view === 'contacts' ? (
        <ContactsView
          contacts={contacts} setContacts={setContacts} groups={contactGroups} setGroups={setContactGroups} threads={threads} account={account}
          onOpenNav={() => setNavOpen(true)} onToast={showToast}
          onCompose={(to) => { setComposeTo(to); setComposing(true); }}
          onOpenThread={(th) => { setView('mail'); setFolder(th.folder); setActiveLabel(null); setFilter('Tous'); setDateFilter('all'); setCustomRange(null); setQuery(''); open(th.id); }}
        />
      ) : view === 'help' ? (
        <HelpView
          touch={touch} onOpenNav={() => setNavOpen(true)}
          onClose={() => setView('mail')} onToast={showToast}
        />
      ) : (
        <React.Fragment>
          <MailList
            data={data} account={account} labels={labels} threads={sorted} folderName={folderName}
            selectedId={selected && selected.id} density={t.density} touch={touch}
            onOpenNav={() => setNavOpen(true)}
            onOpenUserMenu={() => setUserSheet(true)}
            query={query} onQuery={setQuery}
            loading={booting || listLoading} searching={searching}
            filter={filter} onFilter={setFilter}
            dateFilter={dateFilter} onDateFilter={(id) => { setDateFilter(id); setCustomRange(null); }}
            customRange={customRange} onCustomRange={(r) => { setCustomRange(r); setDateFilter('custom'); }}
            sortDir={sortDir} onToggleSort={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
            onOpen={open} onStar={star} onPin={pin} onArchive={archive} onSnooze={openSnooze} onTrash={trash}
            onRefresh={refresh} refreshing={refreshing} onMenu={openRowMenu} flashId={flashId}
            selSet={selectedIds} selCount={selectedIds.size} selMeta={selMeta}
            onToggleSelect={toggleSelect} onToggleAll={toggleSelectAll} onClearSel={clearSel}
            onBulkArchive={bulkArchive} onBulkTrash={bulkTrash} onBulkToggleRead={bulkToggleRead}
            onBulkToggleStar={bulkToggleStar} onBulkToggleLabel={bulkToggleLabel} onBulkCreateLabel={bulkCreateLabel}
          />
          <Reader
            data={data} labels={labels} thread={selected} touch={touch} loading={booting || readerLoading}
            onArchive={archive} onTrash={trash} onStar={star} onPin={pin} onSnooze={openSnooze}
            onReply={reply} onBack={() => setSelectedId(null)}
            onToggleLabel={toggleLabel} onCreateLabel={addLabel}
            onSpam={spam}
            onNotSpam={notSpam}
            onToast={showToast}
          />
        </React.Fragment>
      )}

      {!composing && (
        <button className="fab" onClick={() => setComposing(true)} title="Nouveau message">
          <Icon name="compose" size={19} />
          <span className="fab-label">Nouveau message</span>
        </button>
      )}

      {composing && <Composer key={composeTo} account={account} initialTo={composeTo} onClose={() => { setComposing(false); setComposeTo(''); }} onSend={(i) => { setComposeTo(''); send(i); }} />}

      {snooze && (
        <React.Fragment>
          <div style={{ position: 'fixed', inset: 0, zIndex: 55 }} onClick={() => setSnooze(null)}></div>
          <div className="popover" style={{ position: 'fixed', left: snooze.x, top: snooze.y }}>
            <div className="ph">Reporter à</div>
            {SNOOZE_OPTIONS.map((o) => (
              <button key={o.label} className="pop-item" onClick={() => applySnooze(o)}>
                <Icon name="clock" size={16} className="ico" />
                {o.label}
                <span className="when">{o.when}</span>
              </button>
            ))}
          </div>
        </React.Fragment>
      )}

      {rowMenu && (() => {
        const th = threads.find((x) => x.id === rowMenu.id);
        if (!th) return null;
        const lead = th.folder === 'sent' || th.folder === 'drafts'
          ? th.people[0]
          : { name: th.messages[0].from, color: th.messages[0].color };
        const items = (
          <React.Fragment>
            <button className="pop-item" onClick={() => { open(th.id); setRowMenu(null); }}>
              <Icon name="mailOpen" size={16} className="ico" /> Ouvrir
            </button>
            <button className="pop-item" onClick={() => { toggleSelect(th.id); setRowMenu(null); }}>
              <Icon name="check" size={16} className="ico" /> Sélectionner
            </button>
            <button className="pop-item" onClick={() => { star(th.id); }}>
              <Icon name={th.starred ? 'star-fill' : 'star'} size={16} className="ico" style={th.starred ? { color: '#e8b23a' } : null} />
              {th.starred ? 'Retirer le favori' : 'Mettre en favori'}
            </button>
            <button className="pop-item" onClick={() => { archive(th.id); setRowMenu(null); }}>
              <Icon name="archive" size={16} className="ico" /> Archiver
            </button>
            <button className="pop-item" onClick={(e) => { openSnooze(th.id, e); setRowMenu(null); }}>
              <Icon name="clock" size={16} className="ico" /> Reporter
            </button>
            <div className="um-sep"></div>
            <LabelMenu
              labels={labels} active={th.labels || []}
              onToggle={(lid) => toggleLabel(th.id, lid)}
              onCreate={(n, c) => addLabel(n, c, th.id)}
              title="Étiquettes"
            />
            <div className="um-sep"></div>
            <button className="pop-item danger" onClick={() => { trash(th.id); setRowMenu(null); }}>
              <Icon name="trash2" size={16} className="ico" /> Supprimer
            </button>
          </React.Fragment>
        );
        if (touch) {
          const nLabels = (th.labels || []).length;
          return (
            <React.Fragment>
              <div className="sheet-scrim" onClick={() => setRowMenu(null)}></div>
              <div className="sheet row-sheet" role="dialog" aria-modal="true">
                <div className="sheet-grab"></div>
                {sheetTab === 'labels' ? (
                  <React.Fragment>
                    <div className="sheet-head">
                      <button className="icon-btn sm" onClick={() => setSheetTab('actions')} title="Retour"><Icon name="chevLeft" size={19} /></button>
                      <div className="sheet-meta">
                        <b>Étiqueter</b>
                        <span>{th.subject}</span>
                      </div>
                      <button className="icon-btn sm" onClick={() => setRowMenu(null)} title="Fermer"><Icon name="x" size={17} /></button>
                    </div>
                    <div className="sheet-body scroll" key="labels">
                      <LabelMenu
                        labels={labels} active={th.labels || []}
                        onToggle={(lid) => toggleLabel(th.id, lid)}
                        onCreate={(n, c) => addLabel(n, c, th.id)}
                        title=""
                      />
                    </div>
                  </React.Fragment>
                ) : (
                  <React.Fragment>
                    <div className="sheet-head">
                      <Avatar name={lead.name} color={lead.color} size="md" />
                      <div className="sheet-meta">
                        <b>{lead.name}</b>
                        <span>{th.subject}</span>
                      </div>
                      <button className="icon-btn sm" onClick={() => setRowMenu(null)} title="Fermer"><Icon name="x" size={17} /></button>
                    </div>
                    <div className="sheet-body scroll" key="actions">
                      <button className="pop-item" onClick={() => { open(th.id); setRowMenu(null); }}>
                        <Icon name="mailOpen" size={17} className="ico" /> Ouvrir
                      </button>
                      <button className="pop-item" onClick={() => { toggleSelect(th.id); setRowMenu(null); }}>
                        <Icon name="check" size={17} className="ico" /> Sélectionner
                      </button>
                      <button className="pop-item" onClick={() => { star(th.id); }}>
                        <Icon name={th.starred ? 'star-fill' : 'star'} size={17} className="ico" style={th.starred ? { color: '#e8b23a' } : null} />
                        {th.starred ? 'Retirer le favori' : 'Mettre en favori'}
                      </button>
                      <button className="pop-item" onClick={() => { archive(th.id); setRowMenu(null); }}>
                        <Icon name="archive" size={17} className="ico" /> Archiver
                      </button>
                      <button className="pop-item" onClick={(e) => { openSnooze(th.id, e); setRowMenu(null); }}>
                        <Icon name="clock" size={17} className="ico" /> Reporter
                      </button>
                      <button className="pop-item sheet-nav" onClick={() => setSheetTab('labels')}>
                        <Icon name="tag" size={17} className="ico" /> Étiqueter
                        <span className="sheet-nav-end">
                          {nLabels > 0 && <span className="sheet-nav-val">{nLabels}</span>}
                          <Icon name="chevRight" size={17} className="sheet-nav-caret" />
                        </span>
                      </button>
                      <div className="um-sep"></div>
                      <button className="pop-item danger" onClick={() => { trash(th.id); setRowMenu(null); }}>
                        <Icon name="trash2" size={17} className="ico" /> Supprimer
                      </button>
                    </div>
                  </React.Fragment>
                )}
              </div>
            </React.Fragment>
          );
        }
        return (
          <React.Fragment>
            <div
              style={{ position: 'fixed', inset: 0, zIndex: 55 }}
              onClick={() => setRowMenu(null)}
              onContextMenu={(e) => { e.preventDefault(); setRowMenu(null); }}
            ></div>
            <div className="popover row-menu" style={{ position: 'fixed', left: rowMenu.x, top: rowMenu.y, minWidth: 248, zIndex: 60 }}>
              {items}
            </div>
          </React.Fragment>
        );
      })()}

      {userSheet && (
        <React.Fragment>
          <div className="sheet-scrim" onClick={() => setUserSheet(false)}></div>
          <div className="sheet user-sheet" role="dialog" aria-modal="true">
            <div className="sheet-grab"></div>
            <div className="sheet-head">
              <Avatar name={account.name} color={account.color} size="md" />
              <div className="sheet-meta">
                <b>{account.name}</b>
                <span>{account.email}</span>
              </div>
              <button className="icon-btn sm" onClick={() => setUserSheet(false)} title="Fermer"><Icon name="x" size={17} /></button>
            </div>
            <div className="sheet-body scroll">
              <UserMenuItems
                act={(label) => { setUserSheet(false); showToast(label); }}
                onSettings={() => { setUserSheet(false); setView('settings'); }}
                onHelp={() => { setUserSheet(false); setView('help'); }}
                onLogout={() => { setUserSheet(false); setLogoutOpen(true); }}
                accounts={accounts} activeId={activeId}
                onSwitchAccount={(id) => { setUserSheet(false); switchAccount(id); }}
                onAddAccount={() => { setUserSheet(false); setAdding(true); }}
                theme={t.theme} onTheme={(v) => setTweak('theme', v)}
              />
            </div>
          </div>
        </React.Fragment>
      )}

      {adding && (
        <AddAccountView
          accounts={accounts} lat={lat} onToast={showToast}
          onCancel={closeAdding}
          onAdded={(acc) => {
            setExtras((x) => [...x, acc]);
            setThreadsBy((m) => ({ ...m, [acc.id]: [] }));
            setLabelsBy((m) => ({ ...m, [acc.id]: [] }));
            setAdding(false); setView('mail');
            switchAccount(acc.id, acc);
          }}
        />
      )}

      {switching && (
        <div className="acct-switch" role="status" aria-live="polite">
          <div className="acct-switch-card">
            <div className="acct-switch-av">
              <Avatar name={switching.name} color={switching.color} size="lg" square={switching.square} />
              <span className="acct-switch-ring"></span>
            </div>
            <b>{switching.name}</b>
            <span>Ouverture de {switching.email}…</span>
          </div>
        </div>
      )}

      {logoutOpen && (
        <LogoutModal acct={account} onCancel={closeLogout} onConfirm={() => { setLogoutOpen(false); showToast('Déconnexion de ' + account.email); }} />
      )}

      {toast && (
        <div className="toast-wrap">
          <div className={'toast' + (toast.tone === 'mail' ? ' toast-mail' : '')}>
            {toast.tone === 'mail' && toast.from && (
              <Avatar name={toast.from.name} color={toast.from.color} size="sm" />
            )}
            <span className="toast-msg">{toast.msg}</span>
            {toast.action
              ? <button onClick={() => { toast.action.onClick(); setToast(null); }}>{toast.action.label}</button>
              : <button onClick={() => setToast(null)}>OK</button>}
          </div>
        </div>
      )}
      </div>
      </div>

      <TweaksPanel>
        <TweakSection label="Aperçu" />
        <TweakSelect
          label="Écran" value={t.screen || 'auto'}
          options={[
            { value: 'auto', label: 'Auto (fenêtre)' },
            { value: 'desktop', label: 'Bureau' },
            { value: 'tablet', label: 'Tablette' },
            { value: 'mobile', label: 'Mobile' },
          ]}
          onChange={(v) => setTweak('screen', v)}
        />
        <TweakSelect
          label="Latence réseau" value={t.latency || 'normal'}
          options={[
            { value: 'off', label: 'Instantané' },
            { value: 'normal', label: 'Normale' },
            { value: 'slow', label: 'Lente (3G)' },
          ]}
          onChange={(v) => setTweak('latency', v)}
        />
        <TweakButton label="Rejouer le chargement" onClick={() => setBootNonce((n) => n + 1)} />
        <TweakSection label="Direction visuelle" />
        <TweakSelect
          label="Thème" value={t.theme}
          options={[
            { value: 'light', label: 'Clair épuré' },
            { value: 'dark', label: 'Sombre focus' },
          ]}
          onChange={(v) => setTweak('theme', v)}
        />
        <TweakColor
          label="Accent" value={t.accent}
          options={['#2a6fdb', '#1f8a5b', '#d97757', '#7a5ae0', '#c2417a']}
          onChange={(v) => setTweak('accent', v)}
        />
        <TweakSelect
          label="Police" value={t.font}
          options={[
            { value: 'Onest', label: 'Onest' },
            { value: 'Inter Tight', label: 'Inter Tight' },
            { value: 'Newsreader', label: 'Newsreader (serif)' },
            { value: 'Geist Mono', label: 'Geist Mono' },
          ]}
          onChange={(v) => setTweak('font', v)}
        />
        <TweakSection label="Liste" />
        <TweakRadio
          label="Densité" value={t.density}
          options={['compact', 'regular', 'comfy']}
          onChange={(v) => setTweak('density', v)}
        />
        <TweakSlider
          label="Largeur liste" value={t.listWidth} min={320} max={460} step={4} unit="px"
          onChange={(v) => setTweak('listWidth', v)}
        />
        <TweakSection label="Intelligence" />
        <TweakToggle label="Résumés IA" value={t.aiSummary} onChange={(v) => setTweak('aiSummary', v)} />
        <TweakToggle label="Arrivée auto des messages" value={t.liveMail} onChange={(v) => setTweak('liveMail', v)} />
      </TweaksPanel>
    </React.Fragment>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
