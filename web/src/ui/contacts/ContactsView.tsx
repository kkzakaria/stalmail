// Carnet d'adresses (portage de ContactsView, design/mail-contacts.jsx) : onglet Contacts — liste, filtres, tris,
// sélection multiple, fiche, formulaire ; onglet Groupes dans GroupsTab. Données du magasin JMAP ; chaque écriture est suivie d'un sync.
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { GroupedVirtuoso, type GroupedVirtuosoHandle } from 'react-virtuoso';
import { navigate } from '../../app/route';
import { suggestedContacts, type RecentMail } from '../../jmap/contactMail';
import { colorOf, colorPatch } from '../../jmap/cardColor';
import { formatAddress } from '../../jmap/compose';
import type { ContactState, ContactStore, Correspondent } from '../../jmap/contactStore';
import { byId, byName, FAVORITE, fullName, isFavorite, isGroup, memberPatch, newUid, norm, type Card, type NewCard } from '../../jmap/contacts';
import { toVcf } from '../../jmap/vcard';
import { t } from '../../strings';
import { Avatar, colorFor } from '../bits';
import { Icon } from '../icons';
import { ConfirmModal } from '../Modal';
import { ContactForm, type ContactFields, type FormResult } from './ContactForm';
import { ContactSheet } from './ContactSheet';
import { GroupsTab, newGroupName } from './GroupsTab';
import { ImportDialog } from './ImportDialog';
import { CtMenu, CtOpt } from './menu';

type Sort = 'name' | 'nameDesc' | 'recent' | 'oldest';
type Filter = 'all' | 'fav' | 'sugg' | string; // string : id d'une carte de groupe
type FormState = { card: NewCard & { id?: string }; seed?: Partial<ContactFields> };

const toLine = (cards: Card[]) => cards.flatMap((c) => {
  const e = Object.values(c.emails ?? {})[0];
  return e ? [formatAddress({ name: fullName(c), email: e.address })] : [];
}).join(', ');

export function ContactsView({ store, state, me, fetchRecent, tab, id, onCompose, onToast, onOpenNav }: {
  store: ContactStore;
  state: ContactState;
  me: string;
  fetchRecent: (emails: string[]) => Promise<RecentMail[]>;
  tab: 'contacts' | 'groups';
  id?: string;
  onCompose: (to: string) => void;
  onToast: (msg: string) => void;
  onOpenNav: () => void;
}) {
  const [q, setQ] = useState('');
  const [grp, setGrp] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('name');
  const [menu, setMenu] = useState<'filter' | 'bulkGroup' | 'io' | null>(null);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const lastPick = useRef<string | null>(null);
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [confirm, setConfirm] = useState<Card[] | null>(null);
  const [fresh, setFresh] = useState<string | null>(null); // groupe juste créé : son nom prend le focus
  const [importing, setImporting] = useState<{ target?: string } | null>(null);

  const contacts = useMemo(() => state.cards.filter((c) => !isGroup(c)), [state.cards]);
  const groups = useMemo(() => state.cards.filter(isGroup).sort(byName), [state.cards]);
  const suggestions = useMemo(() => suggestedContacts(state.correspondents, state.cards, me), [state.correspondents, state.cards, me]);
  const sel = tab === 'contacts' && id ? contacts.find((c) => c.id === id) : undefined;
  const open = (cid?: string) => navigate({ name: 'contacts', tab: 'contacts', id: cid }, { replace: !!id });

  useEffect(() => {
    setPicked(new Set());
    lastPick.current = null;
  }, [tab, grp]);
  // Filtre sur un groupe supprimé entre-temps : retour à « Tous ».
  useEffect(() => {
    if (grp !== 'all' && grp !== 'fav' && grp !== 'sugg' && !groups.some((g) => g.id === grp)) setGrp('all');
  }, [grp, groups]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || menu || form || confirm || importing || /INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) return;
      if (id) navigate({ name: 'contacts', tab }, { replace: true });
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [id, tab, menu, form, confirm, importing]);

  const list = useMemo(() => {
    let l = contacts;
    if (grp === 'sugg') l = [];
    else if (grp === 'fav') l = l.filter(isFavorite);
    else if (grp !== 'all') {
      const g = groups.find((x) => x.id === grp);
      l = l.filter((c) => !!g?.members?.[c.uid]);
    }
    const nq = norm(q.trim());
    if (nq) {
      l = l.filter((c) => norm([fullName(c), ...Object.values(c.emails ?? {}).map((e) => e.address), ...Object.values(c.organizations ?? {}).map((o) => o.name ?? ''),
        ...Object.values(c.titles ?? {}).map((x) => x.name), ...Object.values(c.phones ?? {}).map((p) => p.number)].join(' ')).includes(nq));
    }
    const cmp = sort === 'nameDesc' ? (a: Card, b: Card) => byName(b, a) : sort === 'recent' ? (a: Card, b: Card) => byId(b, a) : sort === 'oldest' ? byId : byName;
    return [...l].sort(cmp);
  }, [contacts, groups, grp, q, sort]);

  const sections = useMemo(() => {
    const s: { L: string; items: Card[] }[] = [];
    const alpha = sort === 'name' || sort === 'nameDesc';
    for (const c of list) {
      const L = alpha ? norm(fullName(c))[0]?.toUpperCase() || '#' : '';
      if (!s.length || s[s.length - 1].L !== L) s.push({ L, items: [] });
      s[s.length - 1].items.push(c);
    }
    return s;
  }, [list, sort]);

  // Fiche ouverte par un lien (au montage de la liste) ou après une création : sa ligne est amenée à l'écran
  // (rien ne bouge si elle y est déjà).
  const virtuoso = useRef<GroupedVirtuosoHandle>(null);
  const selIndex = id ? list.findIndex((c) => c.id === id) : -1;
  useEffect(() => {
    if (selIndex >= 0) virtuoso.current?.scrollIntoView({ index: selIndex });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, selIndex >= 0, scroller]);

  const keys = list.map((c) => c.id);
  const allPicked = keys.length > 0 && keys.every((k) => picked.has(k));
  const pickedCards = contacts.filter((c) => picked.has(c.id));
  const togglePick = (key: string, e?: MouseEvent) => {
    e?.stopPropagation();
    setPicked((prev) => {
      const next = new Set(prev);
      if (e?.shiftKey && lastPick.current && lastPick.current !== key) {
        const a = keys.indexOf(lastPick.current), b = keys.indexOf(key);
        if (a > -1 && b > -1) {
          for (let i = Math.min(a, b); i <= Math.max(a, b); i++) next.add(keys[i]);
          lastPick.current = key;
          return next;
        }
      }
      if (next.has(key)) next.delete(key);
      else next.add(key);
      lastPick.current = key;
      return next;
    });
  };
  const clearPick = () => {
    setPicked(new Set());
    lastPick.current = null;
    setMenu(null);
  };

  // Écriture JMAP ; échec : toast, faux (le formulaire reste ouvert, rien n'est perdu).
  const run = async (f: () => Promise<unknown>, ok?: string) => {
    try {
      await f();
      if (ok) onToast(ok);
      return true;
    } catch {
      onToast(t.contacts.failed);
      return false;
    }
  };
  const setMembers = async (g: Card, uids: string[], on: boolean) => {
    const p = memberPatch(g, uids, on);
    if (Object.keys(p).length) await store.update(g.id, p);
  };
  // members: {} dès la création : les ajouts suivants passent par chemins (members/<uid>).
  const createGroup = async (name: string, uids: string[] = []) => {
    try {
      const [gid] = await store.create([{ uid: newUid(), kind: 'group', name: { full: name }, members: Object.fromEntries(uids.map((u) => [u, true as const])) }]);
      onToast(t.contacts.groupCreated(name));
      return gid ?? null;
    } catch {
      onToast(t.contacts.failed);
      return null;
    }
  };

  const save = async (r: FormResult) => {
    const editing = form!.card;
    const ok = await run(async () => {
      if (editing.id) {
        if (Object.keys(r.patch).length) await store.update(editing.id, r.patch);
      } else {
        const card = Object.fromEntries(Object.entries({ ...editing, ...r.patch }).filter(([, v]) => v != null)) as NewCard;
        const [cid] = await store.create([card]);
        setGrp('all');
        setQ('');
        navigate({ name: 'contacts', tab: 'contacts', id: cid }, { replace: !!id });
      }
    }, editing.id ? t.contacts.updated : t.contacts.created(String(r.patch.name?.full ?? fullName(editing))));
    if (!ok) return false;
    // Contact enregistré : le formulaire se ferme ; un échec sur les groupes est signalé à part (pas de faux doublon au réessai).
    setForm(null);
    try {
      // État courant du magasin : un groupe créé à la volée pendant le formulaire n'est pas dans le rendu de la soumission.
      for (const g of store.getState().cards.filter(isGroup)) {
        if (r.groups.add.includes(g.id)) await setMembers(g, [editing.uid], true);
        if (r.groups.remove.includes(g.id)) await setMembers(g, [editing.uid], false);
      }
    } catch {
      onToast(t.contacts.groupsFailed);
    }
    return true;
  };

  const remove = async (cards: Card[]) => {
    setConfirm(null);
    const ids = cards.map((c) => c.id);
    const uids = cards.map((c) => c.uid);
    await run(async () => {
      await store.destroy(ids);
      // Les groupes ne gardent pas de membre fantôme.
      for (const g of groups) if (uids.some((u) => g.members?.[u])) await setMembers(g, uids, false);
      if (id && ids.includes(id)) navigate({ name: 'contacts', tab: 'contacts' }, { replace: true });
      clearPick();
    }, cards.length === 1 ? t.contacts.deleted(fullName(cards[0])) : t.contacts.deletedMany(cards.length));
  };

  const bulkGroup = (g: Card) => {
    const allIn = pickedCards.every((c) => g.members?.[c.uid]);
    const n = pickedCards.length;
    void run(() => setMembers(g, pickedCards.map((c) => c.uid), !allIn), allIn ? t.contacts.groupRemoved(n, fullName(g)) : t.contacts.groupAdded(n, fullName(g)));
  };
  const groupFromPick = async () => {
    const uids = pickedCards.map((c) => c.uid);
    clearPick();
    const gid = await createGroup(newGroupName(groups), uids);
    if (!gid) return;
    setFresh(gid);
    navigate({ name: 'contacts', tab: 'groups', id: gid });
  };

  // Ajout d'une suggestion : le sync met à jour le carnet, la suggestion disparaît (dérivée).
  const adding = useRef(new Set<string>()); // double clic : une seule carte par adresse
  const addSuggestion = (s: Correspondent) => {
    if (adding.current.has(s.email)) return;
    adding.current.add(s.email);
    const name = s.name || s.email;
    void run(() => store.create([{ uid: newUid(), kind: 'individual', name: { full: name }, emails: { e1: { address: s.email } } }]), t.contacts.created(name)).finally(() => adding.current.delete(s.email));
  };

  const favorite = (c: Card) => {
    const keywords = { ...c.keywords };
    if (isFavorite(c)) delete keywords[FAVORITE];
    else keywords[FAVORITE] = true;
    void run(() => store.update(c.id, { keywords }));
  };

  const download = (cards: Card[]) => {
    setMenu(null);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toVcf(cards, state.cards)], { type: 'text/vcard' }));
    a.download = 'contacts.vcf';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    onToast(t.contacts.exported(cards.length));
  };
  const startImport = (target?: string) => {
    setMenu(null);
    setImporting({ target });
  };

  const groupName = grp === 'all' ? null : grp === 'sugg' ? t.contacts.suggestions : grp === 'fav' ? t.contacts.favorites : fullName(groups.find((g) => g.id === grp) ?? ({} as Card));
  const status = state.status === 'off' ? t.contacts.unavailable : state.status === 'error' ? t.contacts.loadFailed : state.status !== 'ready' ? t.contacts.loading : null;

  const head = (
    <div className="ct-head">
      <button type="button" className="icon-btn nav-toggle" aria-label={t.nav.menu} title={t.nav.menu} onClick={onOpenNav}>
        <Icon name="menu" size={20} />
      </button>
      <div className="ct-tabs" role="tablist" aria-label={t.contacts.tabs}>
        {(['contacts', 'groups'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={'ct-tab' + (tab === k ? ' on' : '')} onClick={() => navigate({ name: 'contacts', tab: k })}>
            <Icon name={k === 'contacts' ? 'user' : 'users'} size={15} />
            {t.contacts[k]}
            <small>{k === 'contacts' ? contacts.length : groups.length}</small>
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <section className="ct" aria-label={t.contacts.title}>
      {tab === 'groups' ? (
        <GroupsTab store={store} head={head} status={status} groups={groups} contacts={contacts} id={id} fresh={fresh} onFresh={setFresh} createGroup={createGroup}
          setMembers={setMembers} run={run} onCompose={(cards) => onCompose(toLine(cards))} onToast={onToast} />
      ) : (
        <div className={'ct-body' + (sel ? ' has-sel' : '')}>
          <div className="ct-list">
            {head}
            {picked.size > 0 ? (
              <div className="ct-tools ct-bulk">
                <button type="button" className={'ct-cb' + (allPicked ? ' on' : ' part')} onClick={() => setPicked(allPicked ? new Set() : new Set(keys))} aria-label={allPicked ? t.contacts.unselectAll : t.contacts.selectAll} title={allPicked ? t.contacts.unselectAll : t.contacts.selectAll}>
                  {allPicked ? <Icon name="check" size={13} /> : <span className="ct-cb-dash" />}
                </button>
                <b className="ct-bulk-n">{t.contacts.selected(picked.size)}</b>
                <button type="button" className="icon-btn ghost-line" onClick={() => onCompose(toLine(pickedCards))} aria-label={t.contacts.writeSelection} title={t.contacts.writeSelection}>
                  <Icon name="compose" size={17} />
                </button>
                <button type="button" className="icon-btn ghost-line" onClick={() => download(pickedCards)} aria-label={t.contacts.exportSel} title={t.contacts.exportSel}>
                  <Icon name="download" size={17} />
                </button>
                <div className="ct-tool">
                  <button type="button" className={'icon-btn ghost-line' + (menu === 'bulkGroup' ? ' open' : '')} aria-expanded={menu === 'bulkGroup'} onClick={() => setMenu(menu === 'bulkGroup' ? null : 'bulkGroup')} aria-label={t.contacts.addToGroup} title={t.contacts.addToGroup}>
                    <Icon name="users" size={17} />
                  </button>
                  {menu === 'bulkGroup' && (
                    <CtMenu onClose={() => setMenu(null)}>
                      <div className="ph">{t.contacts.toGroup}</div>
                      {groups.map((g) => <CtOpt key={g.id} dot={colorOf(g)} label={fullName(g)} on={pickedCards.every((c) => g.members?.[c.uid])} onClick={() => bulkGroup(g)} />)}
                      {groups.length > 0 && <div className="um-sep" />}
                      <button type="button" role="menuitem" className="pop-item" onClick={() => void groupFromPick()}>
                        <Icon name="plus" size={16} className="ico" /> {t.contacts.newGroupWithSel}
                      </button>
                    </CtMenu>
                  )}
                </div>
                <button type="button" className="icon-btn ghost-line act-danger" onClick={() => setConfirm(pickedCards)} aria-label={t.contacts.deleteSelection} title={t.contacts.deleteSelection}>
                  <Icon name="trash2" size={17} />
                </button>
                <button type="button" className="icon-btn" onClick={clearPick} aria-label={t.contacts.cancelSelection} title={t.contacts.cancelSelection}>
                  <Icon name="x" size={17} />
                </button>
              </div>
            ) : (
              <div className="ct-tools">
                <div className="ct-search">
                  <Icon name="search" size={15} />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.contacts.search} aria-label={t.contacts.search} />
                  {q && (
                    <button type="button" className="icon-btn sm" onClick={() => setQ('')} aria-label={t.contacts.clear} title={t.contacts.clear}>
                      <Icon name="x" size={14} />
                    </button>
                  )}
                </div>
                <div className="ct-tool">
                  <button type="button" className={'icon-btn ghost-line' + (grp !== 'all' || sort !== 'name' ? ' on' : '') + (menu === 'filter' ? ' open' : '')} aria-expanded={menu === 'filter'} onClick={() => setMenu(menu === 'filter' ? null : 'filter')} aria-label={t.contacts.filters} title={t.contacts.filters}>
                    <Icon name="filter" size={17} />
                  </button>
                  {menu === 'filter' && (
                    <CtMenu onClose={() => setMenu(null)}>
                      <div className="ph">{t.contacts.show}</div>
                      <CtOpt icon="users" label={t.contacts.all} n={contacts.length} on={grp === 'all'} onClick={() => { setGrp('all'); setMenu(null); }} />
                      <CtOpt icon="star" label={t.contacts.favorites} n={contacts.filter(isFavorite).length} on={grp === 'fav'} onClick={() => { setGrp('fav'); setMenu(null); }} />
                      <CtOpt icon="sparkle" label={t.contacts.suggestions} n={suggestions.length} on={grp === 'sugg'} onClick={() => { setGrp('sugg'); setMenu(null); }} />
                      {groups.length > 0 && <div className="um-sep" />}
                      {groups.length > 0 && <div className="ph">{t.contacts.groups}</div>}
                      {groups.map((g) => (
                        <CtOpt key={g.id} dot={colorOf(g)} label={fullName(g)} n={contacts.filter((c) => g.members?.[c.uid]).length} on={grp === g.id} onClick={() => { setGrp(g.id); setMenu(null); }} />
                      ))}
                      <div className="um-sep" />
                      <div className="ph">{t.contacts.sortBy}</div>
                      <CtOpt icon="sortAsc" label={t.contacts.sortName} on={sort === 'name'} onClick={() => setSort('name')} />
                      <CtOpt icon="sortDesc" label={t.contacts.sortNameDesc} on={sort === 'nameDesc'} onClick={() => setSort('nameDesc')} />
                      <CtOpt icon="clock" label={t.contacts.sortRecent} on={sort === 'recent'} onClick={() => setSort('recent')} />
                      <CtOpt icon="history" label={t.contacts.sortOldest} on={sort === 'oldest'} onClick={() => setSort('oldest')} />
                    </CtMenu>
                  )}
                </div>
                <div className="ct-tool">
                  <button type="button" className={'icon-btn ghost-line' + (menu === 'io' ? ' open' : '')} aria-expanded={menu === 'io'} onClick={() => setMenu(menu === 'io' ? null : 'io')} aria-label={t.contacts.io} title={t.contacts.io}>
                    <Icon name="importExport" size={17} />
                  </button>
                  {menu === 'io' && (
                    <CtMenu onClose={() => setMenu(null)} width={260}>
                      <button type="button" role="menuitem" className="pop-item" disabled={state.status !== 'ready'} onClick={() => startImport()}>
                        <Icon name="upload" size={16} className="ico" /> {t.contacts.importFile}
                      </button>
                      {groups.length > 0 && state.status === 'ready' && (
                        <>
                          <div className="ph">{t.contacts.importInto}</div>
                          {groups.map((g) => <CtOpt key={g.id} dot={colorOf(g)} label={fullName(g)} onClick={() => startImport(fullName(g))} />)}
                        </>
                      )}
                      <div className="um-sep" />
                      <button type="button" role="menuitem" className="pop-item" disabled={!contacts.length} onClick={() => download(contacts)}>
                        <Icon name="download" size={16} className="ico" /> {t.contacts.exportAll}<span className="when">{contacts.length}</span>
                      </button>
                      {groupName && grp !== 'sugg' && (
                        <button type="button" role="menuitem" className="pop-item" disabled={!list.length} onClick={() => download(list)}>
                          <Icon name="filter" size={16} className="ico" /> {t.contacts.exportFilter(groupName)}<span className="when">{list.length}</span>
                        </button>
                      )}
                    </CtMenu>
                  )}
                </div>
                <button type="button" className="btn-primary ct-add" disabled={state.status !== 'ready'} onClick={() => setForm({ card: { uid: newUid() } })} aria-label={t.contacts.add} title={t.contacts.add}>
                  <Icon name="plus" size={17} />
                </button>
              </div>
            )}

            {groupName && (
              <div className="ct-activef">
                <span>{t.contacts.filter}</span>
                <b>{groupName}</b>
                <button type="button" className="icon-btn sm" onClick={() => setGrp('all')} aria-label={t.contacts.removeFilter} title={t.contacts.removeFilter}>
                  <Icon name="x" size={13} />
                </button>
              </div>
            )}

            <div className="ct-rows scroll" role="list" aria-label={t.contacts.title} ref={setScroller}>
              {status ? <div className="ct-empty">{status}</div> : grp === 'sugg' ? (
                suggestions.length ? (
                  <>
                    <p className="ct-hint">{t.contacts.suggestionsHint}</p>
                    {suggestions.map((s) => (
                      <div role="listitem" className="ct-row sugg" key={s.email}>
                        <span className="ct-pick"><Avatar name={s.name || s.email} color={colorFor(s.email)} /></span>
                        <div className="ct-row-tx"><b>{s.name || s.email}</b><span>{s.email} · {t.contacts.suggestionCount(s.sent + s.received)}</span></div>
                        <button type="button" className="icon-btn sm ghost-line" onClick={() => addSuggestion(s)} aria-label={`${t.contacts.addSuggestion} ${s.email}`} title={t.contacts.addSuggestion}><Icon name="plus" size={15} /></button>
                      </div>
                    ))}
                  </>
                ) : <div className="ct-empty">{t.contacts.suggestionsEmpty}</div>
              ) : sections.length ? scroller && (
                // Carnet de plusieurs milliers de contacts : seules les lignes proches de l'écran sont rendues.
                <GroupedVirtuoso
                  ref={virtuoso}
                  customScrollParent={scroller}
                  initialTopMostItemIndex={selIndex >= 0 ? { index: selIndex, align: 'center' } : 0}
                  increaseViewportBy={600}
                  groupCounts={sections.map((s) => s.items.length)}
                  groupContent={(g) => <div className="ct-letter">{sections[g].L || (sort === 'recent' ? t.contacts.recentFirst : t.contacts.oldestFirst)}</div>}
                  itemContent={(i) => {
                    const c = list[i];
                    const name = fullName(c);
                    const company = Object.values(c.organizations ?? {})[0]?.name;
                    const sub = Object.values(c.emails ?? {})[0]?.address ?? Object.values(c.phones ?? {})[0]?.number ?? ''; // e-mail, sinon numéro
                    return (
                      <div role="listitem" className={'ct-row' + (c.id === id ? ' active' : '') + (picked.has(c.id) ? ' picked' : '') + (picked.size ? ' picking' : '')}
                        onClick={(e) => (picked.size || e.metaKey || e.ctrlKey || e.shiftKey ? togglePick(c.id, e) : open(c.id === id ? undefined : c.id))}>
                        <button type="button" className="ct-pick" onClick={(e) => togglePick(c.id, e)} aria-pressed={picked.has(c.id)} aria-label={`${t.contacts.select} ${name}`} title={t.contacts.select}>
                          <Avatar name={name} color={colorOf(c)} />
                          <span className="ct-cb">{picked.has(c.id) && <Icon name="check" size={13} />}</span>
                        </button>
                        <button type="button" className="ct-row-tx" aria-current={c.id === id ? 'true' : undefined}>
                          <b>{name}</b>
                          <span>{company ? company + ' · ' : ''}{sub}</span>
                        </button>
                        {isFavorite(c) && <span className="ct-fav"><Icon name="star-fill" size={14} /></span>}
                      </div>
                    );
                  }}
                />
              ) : (
                <div className="ct-empty">
                  {q ? (
                    <>
                      {t.contacts.noResult(q)}
                      <button type="button" className="btn-soft" onClick={() => setForm({ card: { uid: newUid() }, seed: q.includes('@') ? { emails: [{ key: '', value: q.trim() }] } : { name: q.trim() } })}>
                        <Icon name="plus" size={14} /><span>{t.contacts.createFrom(q.trim())}</span>
                      </button>
                    </>
                  ) : t.contacts.emptyFilter}
                </div>
              )}
            </div>
          </div>

          <div className="ct-detail scroll">
            {sel ? (
              <ContactSheet
                key={sel.id}
                card={sel}
                groups={groups}
                onBack={() => navigate({ name: 'contacts', tab: 'contacts' }, { replace: true })}
                onCompose={() => onCompose(toLine([sel]))}
                onFavorite={() => favorite(sel)}
                onEdit={() => setForm({ card: sel })}
                onDelete={() => setConfirm([sel])}
                onColor={(c) => void run(() => store.update(sel.id, colorPatch(sel, c)))}
                onMember={(g, on) => void run(() => setMembers(g, [sel.uid], on))}
                onOpenGroup={(g) => navigate({ name: 'contacts', tab: 'groups', id: g.id })}
                onToast={onToast}
                fetchRecent={fetchRecent}
                onOpenThread={(m) => navigate({ name: 'search', q: Object.values(sel.emails ?? {})[0]?.address ?? '', threadId: m.threadId })}
              />
            ) : (
              <div className="empty">
                <div>
                  <div className="glyph"><Icon name="users" size={28} /></div>
                  <h3>{t.contacts.pickOne}</h3>
                  <p>{t.contacts.pickOneText}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {importing && <ImportDialog store={store} target={importing.target} onClose={() => setImporting(null)} onToast={onToast} />}
      {form && <ContactForm card={form.card} seed={form.seed} cards={state.cards} onCancel={() => setForm(null)} onSave={save} onCreateGroup={(n) => createGroup(n)} />}
      {confirm && (
        <ConfirmModal
          icon="trash2"
          title={confirm.length === 1 ? t.contacts.deleteTitle : t.contacts.deleteManyTitle(confirm.length)}
          text={confirm.length === 1 ? t.contacts.deleteText : t.contacts.deleteManyText}
          cancel={t.contacts.cancel}
          confirm={t.contacts.delete}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void remove(confirm)}
        />
      )}
    </section>
  );
}
