// Liste des conversations (portage de design/mail-views.jsx : MailList, Row, squelettes).
// Accessibilité (spec §7.5) : listbox, options focusables (tabindex itinérant), Entrée ouvre, flèches déplacent le focus.
import { memo, useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type UIEvent } from 'react';
import { Virtuoso, type ListProps, type VirtuosoHandle } from 'react-virtuoso';
import type { ViewActions } from '../app/actions';
import { listDate } from '../app/format';
import { PAGE, type Action, type Chip, type DateFilter as DateValue, type ListItem } from '../jmap/mail';
import type { ListState } from '../jmap/store';
import { t } from '../strings';
import { Avatar, Tag, colorFor, type Label } from './bits';
import { DateFilter } from './DateFilter';
import { Icon } from './icons';
import { LabelMenu } from './LabelMenu';
import { Popover, below, type Point } from './Popover';
import type { User } from './Sidebar';
import { SWIPE_TRIGGER, useSwipe } from './useSwipe';

const SK_WIDTHS = [[34, 70, 88], [46, 58, 74], [28, 76, 62], [40, 52, 84], [52, 66, 70], [30, 80, 58], [44, 60, 90], [36, 72, 66], [48, 56, 78]];

function SkeletonRows() {
  return (
    <div className="sk-rows" role="status" aria-label={t.list.loading}>
      {SK_WIDTHS.map((w, i) => (
        <div className="sk-row" key={i} style={{ ['--sk-d' as string]: `${i * 70}ms` }}>
          <span className="sk sk-dot" />
          <div className="sk-row-main">
            <span className="sk" style={{ width: `${w[0]}%`, height: 11 }} />
            <span className="sk" style={{ width: `${w[1]}%` }} />
            <span className="sk sk-soft" style={{ width: `${w[2]}%` }} />
          </div>
          <span className="sk" style={{ width: 34, height: 9 }} />
        </div>
      ))}
    </div>
  );
}

interface RowProps {
  item: ListItem;
  labels: Label[];
  lead: string;
  selected: boolean;
  checked: boolean;
  focusable: boolean;
  pos: number; // position dans la liste complète (1…n) : seules les lignes visibles sont dans le DOM
  size: number;
  selecting: boolean;
  touch: boolean;
  acts: ViewActions;
  rowRef: (threadId: string, el: HTMLDivElement | null) => void;
  onOpen: (threadId: string) => void;
  onTab: (threadId: string, e: MouseEvent) => boolean;
  onCheck: (threadId: string, range: boolean) => void;
  onAct: (a: Action, threadIds: string[]) => void;
  onMenu: (threadId: string, at: Point) => void;
}

// Ligne mémorisée (spec §8.3) : avec des props stables, ouvrir un fil ou charger une page ne réaffiche que les lignes
// qui changent, pas les milliers déjà chargées.
const Row = memo(function Row({ item, labels, lead, selected, checked, focusable, pos, size, selecting, touch, acts, rowRef, onOpen, onTab, onCheck, onAct, onMenu }: RowProps) {
  const unread = !item.keywords.$seen;
  const flagged = !!item.keywords.$flagged;
  const pinned = !!item.keywords.$pinned;
  const tags = labels.filter((l) => item.mailboxIds[l.id]);
  const count = item.emailIds.length;
  const ids = [item.threadId];
  const sw = useSwipe({
    enabled: touch,
    onRight: acts.primary ? () => onAct(acts.primary!.a, ids) : null,
    onLeft: () => onAct(acts.del.a, ids),
    onLongPress: (x, y) => onMenu(item.threadId, { x, y }),
  });
  const click = (e: MouseEvent) => {
    if (sw.consumed.current) {
      sw.consumed.current = false;
      return;
    }
    if (!selecting && !e.shiftKey && onTab(item.threadId, e)) return; // Ctrl/Cmd+clic : nouvel onglet
    if (selecting || e.shiftKey) {
      e.preventDefault();
      onCheck(item.threadId, e.shiftKey);
      return;
    }
    onOpen(item.threadId);
  };
  const stop = (f: () => void) => (e: MouseEvent) => {
    e.stopPropagation();
    f();
  };
  return (
    <div
      ref={(el) => rowRef(item.threadId, el)}
      role="option"
      aria-selected={selected}
      aria-posinset={pos}
      aria-setsize={size}
      tabIndex={focusable ? 0 : -1}
      data-thread={item.threadId}
      className={'row' + (unread ? ' unread' : '') + (selected ? ' sel' : '') + (checked ? ' checked' : '')}
      {...sw.handlers}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!touch) onMenu(item.threadId, { x: e.clientX, y: e.clientY });
      }}
      onClick={click}
      onAuxClick={(e) => {
        if (!selecting) onTab(item.threadId, e); // clic molette : nouvel onglet
      }}
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault(); // pas de défilement automatique du clic molette
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onOpen(item.threadId);
        }
      }}
    >
      {touch && (
        <>
          {acts.primary && <div className={'row-swipe-bg arch' + (sw.dx > 0 ? ' live' : '') + (sw.dx > SWIPE_TRIGGER ? ' armed' : '')} aria-hidden="true">
            <Icon name={acts.primary.icon} size={19} />
            <span>{acts.primary.label}</span>
          </div>}
          <div className={'row-swipe-bg del' + (sw.dx < 0 ? ' live' : '') + (sw.dx < -SWIPE_TRIGGER ? ' armed' : '')} aria-hidden="true">
            <span>{acts.del.label}</span>
            <Icon name="trash2" size={19} />
          </div>
        </>
      )}
      <div className="row-fg" style={touch ? { transform: `translateX(${sw.dx}px)`, transition: sw.snap ? 'transform .22s cubic-bezier(.2,.8,.2,1)' : 'none' } : undefined}>
        <div className="row-rail">
          <div className="rail-top">
            <button type="button" tabIndex={-1} className={'row-cb' + (checked ? ' on' : '')} aria-label={checked ? t.act.unselect : t.act.select} title={checked ? t.act.unselect : t.act.select} aria-pressed={checked} onClick={stop(() => onCheck(item.threadId, false))}>
              <Icon name="check" size={12} />
            </button>
            <span className="unread-dot" />
          </div>
        </div>
        <div className="row-main">
          <div className="row-line1">
            <span className="from-name">
              {lead}
              {count > 1 && <span className="thread-count"> · {count}</span>}
            </span>
          </div>
          <div className="subj">{item.subject || t.list.noSubject}</div>
          <div className="snippet">{item.preview}</div>
          {tags.length > 0 && (
            <div className="row-line3">
              {tags.slice(0, 2).map((l) => <Tag key={l.id} label={l} />)}
              {tags.length > 2 && <span className="tag tag-more" title={tags.slice(2).map((l) => l.name).join(', ')}>+{tags.length - 2}</span>}
            </div>
          )}
        </div>
        <div className="row-right">
          {acts.organize && (
            <button type="button" tabIndex={-1} className={'star-btn' + (flagged ? ' on' : '')} aria-label={flagged ? t.act.unstar : t.act.star} title={flagged ? t.act.unstar : t.act.star} aria-pressed={flagged} onClick={stop(() => onAct({ type: 'flag', on: !flagged }, ids))}>
              <Icon name={flagged ? 'star-fill' : 'star'} size={17} />
            </button>
          )}
          {pinned && <span className="row-pin" role="img" aria-label={t.list.pinnedIcon}><Icon name="pin" size={16} /></span>}
          {item.hasAttachment && <span className="row-clip" role="img" aria-label={t.list.attachment}><Icon name="paperclip" size={16} /></span>}
          <span className="row-time">{listDate(item.receivedAt)}</span>
        </div>
        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
          {acts.organize && (
            <button type="button" tabIndex={-1} className={'mini-btn' + (pinned ? ' on' : '')} aria-label={pinned ? t.act.unpin : t.act.pin} title={pinned ? t.act.unpin : t.act.pin} onClick={() => onAct({ type: 'pin', on: !pinned }, ids)}>
              <Icon name={pinned ? 'pinOff' : 'pin'} size={15} />
            </button>
          )}
          {acts.primary && (
            <button type="button" tabIndex={-1} className="mini-btn" aria-label={acts.primary.label} title={acts.primary.label} onClick={() => onAct(acts.primary!.a, ids)}>
              <Icon name={acts.primary.icon} size={15} />
            </button>
          )}
          {acts.organize && (
            <button type="button" tabIndex={-1} className="mini-btn" aria-label={t.act.label} title={t.act.label} onClick={(e) => onMenu(item.threadId, below(e.currentTarget, 248, 'right'))}>
              <Icon name="tag" size={15} />
            </button>
          )}
          <button type="button" tabIndex={-1} className={'mini-btn' + (acts.del.a.type === 'destroy' ? ' danger' : '')} aria-label={acts.del.label} title={acts.del.label} onClick={() => onAct(acts.del.a, ids)}>
            <Icon name="trash2" size={15} />
          </button>
        </div>
      </div>
    </div>
  );
});

export interface MailListProps {
  title: string;
  list: ListState | null;
  booting: boolean;
  error: boolean;
  labels: Label[];
  leadOf: (item: ListItem) => string;
  selectedId?: string;
  checked: Set<string>;
  touch: boolean;
  acts: ViewActions;
  user: User;
  query: string;
  chip: Chip;
  date: DateValue;
  sort: 'desc' | 'asc';
  refreshing: boolean;
  onRetry: () => void;
  onQuery: (q: string) => void;
  onChip: (c: Chip) => void;
  onDate: (d: DateValue) => void;
  onSort: () => void;
  onRefresh: () => void;
  onOpen: (threadId: string) => void;
  onOpenTab?: (threadId: string, e: MouseEvent) => boolean; // absent : pas de nouvel onglet (brouillons)
  onMore: () => void;
  onCheck: (threadId: string, range: boolean) => void;
  onCheckAll: () => void;
  onClearChecks: () => void;
  onAct: (a: Action, threadIds: string[]) => void;
  onMenu: (threadId: string, at: Point) => void;
  onCreateLabel: (name: string, color: string, threadIds: string[]) => void;
  onOpenNav: () => void;
  onOpenUserMenu: () => void;
  banner?: ReactNode; // rappels au-dessus de la liste (réponse automatique, transferts)
}

// Conteneur des lignes (react-virtuoso) : la liste d'options au sens ARIA, flèches haut/bas.
// La liste elle-même reçoit le focus (tabIndex -1) quand la ligne focalisée sort du rendu : les flèches continuent.
function RowsList({ context, ...props }: ListProps & { context: { onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void; onFocus: (id: string) => void; loaded: number } }) {
  return (
    <div
      {...props}
      data-loaded={context.loaded}
      className="rows-in"
      role="listbox"
      tabIndex={-1}
      aria-label={t.list.label}
      aria-multiselectable="true"
      onKeyDown={context.onKeyDown}
      onFocus={(e) => {
        const id = (e.target as HTMLElement).dataset.thread;
        if (id) context.onFocus(id);
      }}
    />
  );
}

export function MailList(p: MailListProps) {
  const { list } = p;
  const items = list?.items ?? [];
  const loading = p.booting || list?.status === 'loading';
  const scroller = useRef<HTMLDivElement>(null);
  const filters = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<string, HTMLDivElement>());
  // Liste virtualisée (spec §8.3, étape 2) : react-virtuoso dans le conteneur de défilement existant.
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const virtuoso = useRef<VirtuosoHandle>(null);
  const attachScroller = useCallback((el: HTMLDivElement | null) => {
    scroller.current = el;
    setScrollEl(el);
  }, []);
  // Ligne pas forcément montée : on la fait défiler dans la vue, puis on lui donne le focus.
  const focusRow = useCallback((id: string) => {
    const index = latest.current.list?.items.findIndex((i) => i.threadId === id) ?? -1;
    if (index < 0) return;
    const el = rows.current.get(id);
    if (el) return el.focus();
    virtuoso.current?.scrollIntoView({ index, done: () => requestAnimationFrame(() => rows.current.get(id)?.focus()) });
  }, []);
  // Rappels stables pour les lignes mémorisées : ils appellent toujours les props courantes.
  const latest = useRef(p);
  latest.current = p;
  // Ligne focalisée retirée du rendu (défilement à la molette) : le focus passe à la liste au lieu de tomber sur la page.
  const lastFocus = useRef<string | null>(null);
  const setRow = useCallback((threadId: string, el: HTMLDivElement | null) => {
    if (el) return void rows.current.set(threadId, el);
    const prev = rows.current.get(threadId);
    rows.current.delete(threadId);
    if (!prev || document.activeElement !== prev) return;
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (rows.current.has(threadId) || (active && active !== document.body)) return; // simple nouveau rendu de la ligne
      scroller.current?.querySelector<HTMLElement>('[role="listbox"]')?.focus({ preventScroll: true });
    });
  }, []);
  const onOpen = useCallback((id: string) => latest.current.onOpen(id), []);
  const onTab = useCallback((id: string, e: MouseEvent) => latest.current.onOpenTab?.(id, e) ?? false, []);
  const onCheck = useCallback((id: string, range: boolean) => latest.current.onCheck(id, range), []);
  const onAct = useCallback((a: Action, ids: string[]) => latest.current.onAct(a, ids), []);
  const onMenu = useCallback((id: string, at: Point) => latest.current.onMenu(id, at), []);
  const [q, setQ] = useState(p.query);
  const [bulkAt, setBulkAt] = useState<Point | null>(null);
  const [hint, setHint] = useState(false);
  useEffect(() => {
    if (!p.touch) return setHint(false);
    try {
      setHint(!localStorage.getItem('stalmail.swipeHint'));
    } catch {
      setHint(false);
    }
  }, [p.touch]);
  const dismissHint = () => {
    setHint(false);
    try {
      localStorage.setItem('stalmail.swipeHint', '1');
    } catch {
      // stockage indisponible : l'astuce reviendra au prochain chargement
    }
  };

  // Recherche : la saisie suit la route, la route suit la saisie (300 ms).
  useEffect(() => {
    setQ((cur) => (cur.trim() === p.query ? cur : p.query));
  }, [p.query]);
  useEffect(() => {
    if (q.trim() === p.query) return;
    const id = setTimeout(() => p.onQuery(q), 300);
    return () => clearTimeout(id);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  // Nouvelle liste : retour en haut.
  useEffect(() => {
    scroller.current?.scrollTo?.(0, 0);
  }, [list?.key]);

  // Le focus suit la conversation ouverte (j/k, clic) tant qu'il est dans la liste ou nulle part.
  useEffect(() => {
    const active = document.activeElement;
    if (p.selectedId && (active === document.body || scroller.current?.contains(active))) focusRow(p.selectedId);
  }, [p.selectedId, focusRow]);

  // Molette verticale → défilement horizontal des filtres.
  useEffect(() => {
    const el = filters.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (list && list.next < list.total && !list.loadingMore && el.scrollHeight - el.scrollTop - el.clientHeight < 420) p.onMore();
  };

  const moveFocus = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const ids = items.map((i) => i.threadId);
    const active = document.activeElement as HTMLElement | null;
    // Focus sur la liste elle-même : on repart de la dernière ligne focalisée.
    const cur = ids.indexOf(active?.dataset.thread ?? (active?.getAttribute('role') === 'listbox' ? (lastFocus.current ?? '') : ''));
    const next = ids[Math.max(0, Math.min(ids.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next) {
      e.preventDefault();
      focusRow(next);
    }
  };

  const selecting = p.checked.size > 0;
  useEffect(() => {
    if (!selecting) setBulkAt(null);
  }, [selecting]);
  const allSel = items.length > 0 && items.every((i) => p.checked.has(i.threadId));
  const sel = [...p.checked];
  const picked = items.filter((i) => p.checked.has(i.threadId));
  const common = p.labels.filter((l) => picked.length > 0 && picked.every((i) => i.mailboxIds[l.id])).map((l) => l.id);
  const allRead = picked.every((i) => i.keywords.$seen);
  const allStar = picked.length > 0 && picked.every((i) => i.keywords.$flagged);
  const unread = items.filter((i) => !i.keywords.$seen).length;
  const pinnedOf = (i: ListItem) => !!i.keywords.$pinned;
  const hasPinned = items.some(pinnedOf);
  // Arrêt de tabulation itinérant : la ligne sélectionnée si elle est rendue, sinon la première ligne rendue.
  const [range, setRange] = useState({ startIndex: 0, endIndex: 0 });
  const selIndex = items.findIndex((i) => i.threadId === p.selectedId);
  const tabIndex = selIndex >= range.startIndex && selIndex <= range.endIndex ? selIndex : Math.min(range.startIndex, items.length - 1);
  const pinnedCount = items.filter(pinnedOf).length;
  // list.total compte les « autres » seulement (requête sans les épinglés) : les épinglés s'y ajoutent.
  const setSize = Math.max(items.length, pinnedCount + (list?.total ?? 0));
  const emptyText = p.query ? t.list.emptySearch : p.date.id !== 'all' ? t.list.emptyDate : t.list.emptyFolder;

  return (
    <section className="list" aria-label={p.title}>
      <div className="list-top">
        <button type="button" className="icon-btn nav-toggle" aria-label={t.nav.menu} title={t.nav.menu} onClick={p.onOpenNav}>
          <Icon name="menu" size={20} />
        </button>
        <div className="search" role="search">
          {loading && p.query ? <span className="ring-spin" role="status" aria-label={t.list.searching} /> : <Icon name="search" size={17} className="search-ico" />}
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.list.search} aria-label={t.list.searchLabel} />
          {q ? (
            <button type="button" className="icon-btn sm search-x" aria-label={t.list.clearSearch} title={t.list.clearSearch} onClick={() => { setQ(''); p.onQuery(''); }}>
              <Icon name="x" size={14} />
            </button>
          ) : (
            <span className="kbd" aria-hidden="true">/</span>
          )}
        </div>
        <button type="button" className="top-avatar" aria-label={t.nav.account} title={t.nav.account} aria-haspopup="dialog" onClick={p.onOpenUserMenu}>
          <Avatar name={p.user.name} color={colorFor(p.user.email)} size="sm" />
        </button>
      </div>

      <div className="list-toolbar">
        <div className="lt-title-row">
          <h1 className="title">
            {p.title}
            {unread > 0 && <small>{t.list.unread(unread)}</small>}
          </h1>
        </div>
        {selecting ? (
          <div className="sel-bar" role="toolbar" aria-label={t.sel.toolbar}>
            <button type="button" role="checkbox" className={'sel-check' + (allSel ? ' on' : ' ind')} aria-checked={allSel ? 'true' : 'mixed'} aria-label={allSel ? t.sel.none : t.sel.all} title={allSel ? t.sel.none : t.sel.all} onClick={p.onCheckAll}>
              {allSel ? <Icon name="check" size={14} /> : <span className="dash" />}
            </button>
            <span className="sel-count">{t.sel.count(p.checked.size)}</span>
            <div className="sel-actions">
              {p.acts.primary && (
                <button type="button" className="icon-btn sm" aria-label={p.acts.primary.label} title={p.acts.primary.label} onClick={() => p.onAct(p.acts.primary!.a, sel)}>
                  <Icon name={p.acts.primary.icon} size={17} />
                </button>
              )}
              <button type="button" className={'icon-btn sm' + (p.acts.del.a.type === 'destroy' ? ' act-danger' : '')} aria-label={p.acts.del.label} title={p.acts.del.label} onClick={() => p.onAct(p.acts.del.a, sel)}>
                <Icon name="trash2" size={17} />
              </button>
              <button type="button" className="icon-btn sm" aria-label={allRead ? t.act.unread : t.act.read} title={allRead ? t.act.unread : t.act.read} onClick={() => p.onAct({ type: 'seen', on: !allRead }, sel)}>
                <Icon name={allRead ? 'mail' : 'mailOpen'} size={17} />
              </button>
              {p.acts.organize && <>
              <button type="button" className={'icon-btn sm' + (allStar ? ' act-star on' : '')} aria-label={allStar ? t.act.unstar : t.act.star} title={allStar ? t.act.unstar : t.act.star} onClick={() => p.onAct({ type: 'flag', on: !allStar }, sel)}>
                <Icon name={allStar ? 'star-fill' : 'star'} size={17} />
              </button>
              <button type="button" className={'icon-btn sm' + (bulkAt ? ' on-soft' : '')} aria-label={t.act.label} title={t.act.label} aria-haspopup="dialog" aria-expanded={!!bulkAt} onClick={(e) => setBulkAt(bulkAt ? null : below(e.currentTarget, 234, 'right'))}>
                <Icon name="tag" size={17} />
              </button>
              {bulkAt && (
                <Popover at={bulkAt} title={t.sel.labelTitle(p.checked.size)} width={234} onClose={() => setBulkAt(null)}>
                  <LabelMenu labels={p.labels} active={common} onToggle={(id, on) => p.onAct({ type: 'label', id, on }, sel)} onCreate={(n, c) => p.onCreateLabel(n, c, sel)} />
                </Popover>
              )}
              </>}
              <div className="sel-sep" />
              <button type="button" className="icon-btn sm" aria-label={t.sel.clear} title={t.sel.clear} onClick={p.onClearChecks}>
                <Icon name="x" size={17} />
              </button>
            </div>
          </div>
        ) : (
          <div className="lt-actions">
            <div className="lt-filters" ref={filters}>
              {(['all', 'unread', 'flagged'] as const).map((c) => (
                <button key={c} type="button" className={'chip' + (p.chip === c ? ' on' : '')} aria-pressed={p.chip === c} onClick={() => p.onChip(c)}>
                  {t.list.chips[c]}
                </button>
              ))}
              <DateFilter value={p.date} onChange={p.onDate} touch={p.touch} />
            </div>
            <div className="lt-tools">
              <button type="button" className="icon-btn sm" aria-label={p.sort === 'desc' ? t.list.sortDesc : t.list.sortAsc} title={p.sort === 'desc' ? t.list.sortDesc : t.list.sortAsc} onClick={p.onSort}>
                <Icon name={p.sort === 'desc' ? 'sortDesc' : 'sortAsc'} size={17} />
              </button>
              <button type="button" className="icon-btn sm lt-refresh" aria-label={t.list.refresh} title={t.list.refresh} onClick={p.onRefresh}>
                <Icon name="refresh" size={16} className={p.refreshing ? 'spin' : ''} />
              </button>
            </div>
          </div>
        )}
        {p.refreshing && <div className="list-progress" role="status" aria-label={t.list.refresh}><span /></div>}
      </div>
      {p.banner}

      {hint && !selecting && (
        <div className="swipe-hint">
          <span className="sh-seg"><Icon name="archive" size={14} /> {t.swipe.hintArchive}</span>
          <span className="sh-seg">{t.swipe.hintTrash} <Icon name="trash2" size={14} /></span>
          <span className="sh-seg sh-lp">{t.swipe.hintLong}</span>
          <button type="button" className="sh-x" aria-label={t.swipe.hide} title={t.swipe.hide} onClick={dismissHint}>
            <Icon name="x" size={14} />
          </button>
        </div>
      )}
      <div className={'list-rows scroll' + (selecting ? ' selecting' : '')} ref={attachScroller} onScroll={onScroll}>
        {p.error ? (
          <div className="empty fade-in">
            <div>
              <h3>{t.list.error}</h3>
              <button type="button" className="btn-soft" onClick={p.onRetry}>{t.list.retry}</button>
            </div>
          </div>
        ) : loading && !items.length ? (
          <SkeletonRows />
        ) : !items.length ? (
          <div className="empty fade-in">
            <div>
              <div className="glyph"><Icon name="search" size={26} /></div>
              <h3>{t.list.empty}</h3>
              <p>{emptyText}</p>
            </div>
          </div>
        ) : (
          scrollEl && (
            <Virtuoso
              ref={virtuoso}
              customScrollParent={scrollEl}
              data={items}
              computeItemKey={(_, it) => it.threadId}
              increaseViewportBy={600}
              rangeChanged={setRange}
              context={{ onKeyDown: moveFocus, onFocus: (id: string) => (lastFocus.current = id), loaded: items.length }}
              components={{ List: RowsList }}
              itemContent={(i, it) => (
                <>
                  {hasPinned && (i === 0 || (pinnedOf(items[i - 1]) && !pinnedOf(it))) && (
                    <div className="list-group" role="presentation">{pinnedOf(it) ? t.list.pinned : t.list.others}</div>
                  )}
                  <Row
                    item={it}
                    labels={p.labels}
                    lead={p.leadOf(it)}
                    selected={it.threadId === p.selectedId}
                    checked={p.checked.has(it.threadId)}
                    focusable={i === tabIndex}
                    pos={i + 1}
                    size={setSize}
                    selecting={selecting}
                    touch={p.touch}
                    acts={p.acts}
                    rowRef={setRow}
                    onOpen={onOpen}
                    onTab={onTab}
                    onCheck={onCheck}
                    onAct={onAct}
                    onMenu={onMenu}
                  />
                </>
              )}
            />
          )
        )}
        {list && items.length > 0 && list.next < list.total && (
          <div className="list-loader" role="status" aria-label={t.list.loadingMore}>
            <span className="ldot" />
            <span className="ldot" />
            <span className="ldot" />
            <span className="ltxt">{t.list.loadingMore}</span>
          </div>
        )}
        {list && items.length > PAGE && list.next >= list.total && <div className="list-end">{t.list.end(items.length)}</div>}
      </div>
    </section>
  );
}
