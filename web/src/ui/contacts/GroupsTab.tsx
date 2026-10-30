// Onglet Groupes (portage de l'onglet Groupes, GroupName, GroupIcon, ctResizeImage, design/mail-contacts.jsx).
// Groupe = carte kind 'group' ; membres par uid ; supprimer un groupe ne touche pas aux contacts.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { navigate } from '../../app/route';
import { colorOf, colorPatch } from '../../jmap/cardColor';
import type { ContactStore } from '../../jmap/contactStore';
import { fullName, norm, photoOf, photoPatch, type Card } from '../../jmap/contacts';
import { t } from '../../strings';
import { Avatar } from '../bits';
import { Icon } from '../icons';
import { ConfirmModal } from '../Modal';
import { ColorPalette } from './ContactSheet';
import { CtMenu, CtOpt } from './menu';

type GSort = 'name' | 'nameDesc' | 'recent' | 'oldest' | 'size';
type GFilter = 'all' | 'filled' | 'empty';

const byName = (a: Card, b: Card) => fullName(a).localeCompare(fullName(b), 'fr');
const byId = (a: Card, b: Card) => a.id.length - b.id.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const haystack = (c: Card) => norm([fullName(c), ...Object.values(c.emails ?? {}).map((e) => e.address), ...Object.values(c.organizations ?? {}).map((o) => o.name ?? '')].join(' '));

export function newGroupName(groups: Card[]) {
  const taken = new Set(groups.map((g) => fullName(g)));
  let n: string = t.contacts.newGroup;
  for (let i = 2; taken.has(n); i++) n = `${t.contacts.newGroup} ${i}`;
  return n;
}

// Image carrée recadrée au centre, 128 px au plus, en JPEG data: (Stalwart n'accepte la photo qu'en URI data:).
export async function resizeImage(file: Blob, max = 128): Promise<string> {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height);
  const out = Math.min(max, side);
  const cv = document.createElement('canvas');
  cv.width = cv.height = out;
  cv.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, out, out);
  img.close();
  return cv.toDataURL('image/jpeg', 0.85);
}

export function GroupIcon({ group, size = 16, xl }: { group: Card; size?: number; xl?: boolean }) {
  const img = photoOf(group);
  const style = { '--c': colorOf(group), ...(img && { backgroundImage: `url("${img}")` }) } as CSSProperties;
  return (
    <span className={'ct-gic' + (img ? ' img' : '') + (xl ? ' xl' : '')} style={style} aria-hidden="true">
      {!img && <Icon name="users" size={size} />}
    </span>
  );
}

// Nom de groupe éditable en place ; vide ou déjà pris : on revient au nom actuel.
function GroupName({ group, groups, autoFocus, onDone, onRename }: { group: Card; groups: Card[]; autoFocus: boolean; onDone: () => void; onRename: (name: string) => void }) {
  const name = fullName(group);
  const [v, setV] = useState(name);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!autoFocus) return;
    ref.current?.focus();
    ref.current?.select();
    onDone();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setV(name), [name]);
  const dup = groups.some((g) => g.id !== group.id && norm(fullName(g)) === norm(v.trim()));
  const commit = () => {
    const n = v.trim();
    if (!n || dup) return setV(name);
    if (n !== name) onRename(n);
  };
  return (
    <>
      <div className="ctg-titlerow">
        <span className="ctg-tw">
          <span className="ctg-title ctg-mirror" aria-hidden="true">{v || ' '}</span>
          <input ref={ref} size={1} className={'ctg-title' + (dup ? ' bad' : '')} value={v} aria-label={t.contacts.groupNamePh} onChange={(e) => setV(e.target.value)} onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') {
                setV(name);
                e.currentTarget.blur();
              }
            }} />
        </span>
        <button type="button" className="icon-btn sm ctg-edit" onMouseDown={(e) => e.preventDefault()} onClick={() => (ref.current?.focus(), ref.current?.select())} aria-label={t.contacts.rename} title={t.contacts.rename}>
          <Icon name="draft" size={16} />
        </button>
      </div>
      {dup && <em className="ctg-err">{t.contacts.groupDup}</em>}
    </>
  );
}

export function GroupsTab({ store, head, status, groups, contacts, id, fresh, onFresh, createGroup, setMembers, run, onCompose, onToast }: {
  store: ContactStore;
  head: ReactNode;
  status: string | null;
  groups: Card[];
  contacts: Card[];
  id?: string;
  fresh: string | null;
  onFresh: (id: string | null) => void;
  createGroup: (name: string) => Promise<string | null>;
  setMembers: (g: Card, uids: string[], on: boolean) => Promise<unknown>;
  run: (f: () => Promise<unknown>, ok?: string) => Promise<boolean>;
  onCompose: (cards: Card[]) => void;
  onToast: (msg: string) => void;
}) {
  const [gq, setGq] = useState('');
  const [filter, setFilter] = useState<GFilter>('all');
  const [sort, setSort] = useState<GSort>('name');
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [mq, setMq] = useState('');
  const [confirm, setConfirm] = useState<Card | null>(null);

  const countOf = (g: Card) => contacts.filter((c) => g.members?.[c.uid]).length;
  const list = useMemo(() => {
    let l = groups.map((g) => ({ g, n: contacts.filter((c) => g.members?.[c.uid]).length }));
    if (filter === 'filled') l = l.filter((x) => x.n > 0);
    if (filter === 'empty') l = l.filter((x) => x.n === 0);
    const nq = norm(gq.trim());
    if (nq) l = l.filter((x) => norm(fullName(x.g)).includes(nq));
    const cmp: (a: { g: Card; n: number }, b: { g: Card; n: number }) => number =
      sort === 'size' ? (a, b) => b.n - a.n || byName(a.g, b.g) : sort === 'nameDesc' ? (a, b) => byName(b.g, a.g)
        : sort === 'recent' ? (a, b) => byId(b.g, a.g) : sort === 'oldest' ? (a, b) => byId(a.g, b.g) : (a, b) => byName(a.g, b.g);
    return l.sort(cmp);
  }, [groups, contacts, filter, sort, gq]);

  const sel = id ? groups.find((g) => g.id === id) : undefined;
  const members = sel ? contacts.filter((c) => sel.members?.[c.uid]).sort(byName) : [];
  const open = (gid?: string) => navigate({ name: 'contacts', tab: 'groups', id: gid }, { replace: !!id });

  useEffect(() => {
    setPalette(false);
    setAdding(null);
    setMq('');
  }, [id]);

  const add = async (name: string, rename: boolean) => {
    const gid = await createGroup(name);
    if (!gid) return;
    setGq('');
    setFilter('all');
    if (rename) onFresh(gid);
    open(gid);
  };
  const remove = (g: Card) => {
    setConfirm(null);
    void run(async () => {
      await store.destroy([g.id]);
      if (id === g.id) navigate({ name: 'contacts', tab: 'groups' }, { replace: true });
    }, t.contacts.groupDeleted(fullName(g)));
  };
  const setImage = (g: Card, file: File | null) => {
    if (!file) return void run(() => store.update(g.id, photoPatch(g, null)), t.contacts.imageRemoved);
    resizeImage(file).then(
      (uri) => run(() => store.update(g.id, photoPatch(g, uri)), t.contacts.imageUpdated),
      () => onToast(t.contacts.imageBad),
    );
  };

  const nq = norm(mq.trim());
  const shown = nq ? members.filter((c) => haystack(c).includes(nq)) : members;
  const pq = norm(adding?.trim() ?? '');
  const pool = sel && adding !== null ? contacts.filter((c) => !sel.members?.[c.uid] && (!pq || haystack(c).includes(pq))).sort(byName) : [];

  return (
    <>
      <div className={'ct-body' + (sel ? ' has-sel' : '')}>
        <div className="ct-list">
          {head}
          <div className="ct-tools">
            <div className="ct-search">
              <Icon name="search" size={15} />
              <input value={gq} onChange={(e) => setGq(e.target.value)} placeholder={t.contacts.searchGroups} aria-label={t.contacts.searchGroups} />
              {gq && (
                <button type="button" className="icon-btn sm" onClick={() => setGq('')} aria-label={t.contacts.clear} title={t.contacts.clear}>
                  <Icon name="x" size={14} />
                </button>
              )}
            </div>
            <div className="ct-tool">
              <button type="button" className={'icon-btn ghost-line' + (filter !== 'all' || sort !== 'name' ? ' on' : '') + (menu ? ' open' : '')} aria-expanded={menu} onClick={() => setMenu(!menu)} aria-label={t.contacts.filters} title={t.contacts.filters}>
                <Icon name="filter" size={17} />
              </button>
              {menu && (
                <CtMenu onClose={() => setMenu(false)}>
                  <div className="ph">{t.contacts.show}</div>
                  <CtOpt icon="tag" label={t.contacts.allGroups} on={filter === 'all'} onClick={() => setFilter('all')} />
                  <CtOpt icon="users" label={t.contacts.filledGroups} on={filter === 'filled'} onClick={() => setFilter('filled')} />
                  <CtOpt icon="ban" label={t.contacts.emptyGroups} on={filter === 'empty'} onClick={() => setFilter('empty')} />
                  <div className="um-sep" />
                  <div className="ph">{t.contacts.sortBy}</div>
                  <CtOpt icon="sortAsc" label={t.contacts.sortName} on={sort === 'name'} onClick={() => setSort('name')} />
                  <CtOpt icon="sortDesc" label={t.contacts.sortNameDesc} on={sort === 'nameDesc'} onClick={() => setSort('nameDesc')} />
                  <CtOpt icon="clock" label={t.contacts.sortRecent} on={sort === 'recent'} onClick={() => setSort('recent')} />
                  <CtOpt icon="history" label={t.contacts.sortOldest} on={sort === 'oldest'} onClick={() => setSort('oldest')} />
                  <CtOpt icon="users" label={t.contacts.sortSize} on={sort === 'size'} onClick={() => setSort('size')} />
                </CtMenu>
              )}
            </div>
            <button type="button" className="btn-primary ct-add" disabled={!!status} onClick={() => void add(newGroupName(groups), true)} aria-label={t.contacts.newGroup} title={t.contacts.newGroup}>
              <Icon name="plus" size={17} />
            </button>
          </div>

          <div className="ct-rows scroll" role="list" aria-label={t.contacts.groups}>
            {status ? <div className="ct-empty">{status}</div> : list.length ? list.map(({ g, n }) => (
              <div role="listitem" key={g.id}>
                <button type="button" className={'ct-row' + (g.id === id ? ' active' : '')} aria-current={g.id === id ? 'true' : undefined} onClick={() => open(g.id === id ? undefined : g.id)}>
                  <GroupIcon group={g} />
                  <span className="ct-row-tx"><b>{fullName(g)}</b></span>
                  <span className={'ct-nbadge' + (n ? '' : ' zero')} title={t.contacts.memberBadge(n)}>{n}</span>
                </button>
              </div>
            )) : (
              <div className="ct-empty">
                {gq.trim() ? (
                  <>
                    {t.contacts.noGroupResult(gq)}
                    <button type="button" className="btn-soft" onClick={() => void add(gq.trim(), false)}>
                      <Icon name="plus" size={14} /><span>{t.contacts.createFrom(gq.trim())}</span>
                    </button>
                  </>
                ) : t.contacts.noGroups}
              </div>
            )}
          </div>
        </div>

        <div className="ct-detail scroll">
          {sel ? (
            <div className="ct-detail-inner ctg-fill fade-in" key={sel.id}>
              <button type="button" className="icon-btn ct-back" onClick={() => open()}>
                <Icon name="chevLeft" size={19} /> {t.contacts.groups}
              </button>
              <div className="ct-hero">
                <span className="ctg-color">
                  <button type="button" className="ctg-iconbtn" onClick={() => setPalette((p) => !p)} aria-label={t.contacts.customizeGroup} title={t.contacts.customizeGroup}>
                    <GroupIcon group={sel} size={28} xl />
                    <span className="ctg-colorbadge" style={{ background: colorOf(sel) }}><Icon name="draft" size={11} /></span>
                  </button>
                  {palette && (
                    <ColorPalette color={colorOf(sel)} label={t.contacts.customizeGroup} image={photoOf(sel)} onImage={(f) => setImage(sel, f)} onClose={(c) => {
                      setPalette(false);
                      if (c !== colorOf(sel)) void run(() => store.update(sel.id, colorPatch(sel, c)));
                    }} />
                  )}
                </span>
                <div className="ct-hero-tx grow">
                  <GroupName key={sel.id} group={sel} groups={groups} autoFocus={fresh === sel.id} onDone={() => onFresh(null)}
                    onRename={(n) => void run(() => store.update(sel.id, { name: { ...sel.name, full: n } }), t.contacts.renamed)} />
                  <p>{t.contacts.memberCount(members.length)}</p>
                </div>
              </div>
              <div className="ct-actions">
                <button type="button" className="btn-primary" disabled={!members.length} onClick={() => onCompose(members)}>
                  <Icon name="compose" size={16} /> {t.contacts.writeGroup}
                </button>
                <button type="button" className="icon-btn ghost-line act-danger" onClick={() => setConfirm(sel)} aria-label={t.contacts.deleteGroup} title={t.contacts.deleteGroup}>
                  <Icon name="trash2" size={17} />
                </button>
              </div>
              <div className="set-card ctg-mcard">
                <div className="set-card-h ct-card-h">
                  <span>{t.contacts.members} {members.length > 0 && <span className="ct-h-n">{members.length}</span>}</span>
                  {adding === null && (
                    <button type="button" className="ct-link" onClick={() => setAdding('')}>
                      <Icon name="plus" size={14} /> {t.contacts.addMember}
                    </button>
                  )}
                </div>
                {adding !== null && (
                  <div className="ctg-picker">
                    <div className="ct-search">
                      <Icon name="search" size={15} />
                      <input autoFocus value={adding} onChange={(e) => setAdding(e.target.value)} placeholder={t.contacts.addMemberPh} aria-label={t.contacts.addMemberPh} />
                      <button type="button" className="icon-btn sm" onClick={() => setAdding(null)} aria-label={t.contacts.close} title={t.contacts.close}>
                        <Icon name="x" size={14} />
                      </button>
                    </div>
                    <div className="ctg-pool">
                      {pool.length ? pool.slice(0, 8).map((c) => (
                        <button type="button" key={c.id} className="ct-row" onClick={() => void run(() => setMembers(sel, [c.uid], true), t.contacts.memberAdded(fullName(c), fullName(sel)))}>
                          <Avatar name={fullName(c)} color={colorOf(c)} size="sm" />
                          <span className="ct-row-tx"><b>{fullName(c)}</b><span>{Object.values(c.emails ?? {})[0]?.address}</span></span>
                          <Icon name="plus" size={15} />
                        </button>
                      )) : <div className="ct-empty sm">{contacts.length === members.length ? t.contacts.allInGroup : t.contacts.noneFound}</div>}
                    </div>
                  </div>
                )}
                {members.length > 10 && (
                  <div className="ct-mfilter">
                    <div className="ct-search">
                      <Icon name="search" size={14} />
                      <input value={mq} onChange={(e) => setMq(e.target.value)} placeholder={t.contacts.searchMembers(members.length)} aria-label={t.contacts.searchMembers(members.length)} />
                      {mq && (
                        <button type="button" className="icon-btn sm" onClick={() => setMq('')} aria-label={t.contacts.clear} title={t.contacts.clear}>
                          <Icon name="x" size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                )}
                <div className="set-card-body ct-members scroll">
                  {members.length > 0 && !shown.length && <div className="ct-empty sm">{t.contacts.noMemberMatch}</div>}
                  {members.length ? shown.map((c) => {
                    const company = Object.values(c.organizations ?? {})[0]?.name;
                    return (
                      <div className="ct-member" key={c.id}>
                        <button type="button" className="ct-member-main" onClick={() => navigate({ name: 'contacts', tab: 'contacts', id: c.id })}>
                          <Avatar name={fullName(c)} color={colorOf(c)} size="sm" />
                          <span className="ct-row-tx"><b>{fullName(c)}</b><span>{company ? company + ' · ' : ''}{Object.values(c.emails ?? {})[0]?.address}</span></span>
                        </button>
                        <button type="button" className="icon-btn sm" onClick={() => void run(() => setMembers(sel, [c.uid], false), t.contacts.memberRemoved(fullName(c)))}
                          aria-label={t.contacts.removeMember(fullName(c))} title={t.contacts.removeMember(fullName(c))}>
                          <Icon name="x" size={15} />
                        </button>
                      </div>
                    );
                  }) : adding === null && (
                    <button type="button" className="ct-complete" onClick={() => setAdding('')}>
                      <Icon name="plus" size={15} /> {t.contacts.addMembers}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="empty">
              <div>
                <div className="glyph"><Icon name="tag" size={28} /></div>
                <h3>{t.contacts.pickGroup}</h3>
                <p>{t.contacts.pickGroupText}</p>
              </div>
            </div>
          )}
        </div>
      </div>
      {confirm && (
        <ConfirmModal
          icon="trash2"
          title={t.contacts.deleteGroupTitle(fullName(confirm))}
          text={t.contacts.deleteGroupText(countOf(confirm))}
          cancel={t.contacts.cancel}
          confirm={t.contacts.delete}
          onCancel={() => setConfirm(null)}
          onConfirm={() => remove(confirm)}
        />
      )}
    </>
  );
}
