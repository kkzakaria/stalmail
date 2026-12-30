// Rubrique « Tri et alertes » (spec §5.2) : réponse automatique, règles, expéditeurs bloqués et sûrs.
// Chaque carte charge ses données seule : une erreur de chargement ne remplace que sa carte.
import { useEffect, useState, type ReactNode } from 'react';
import {
  canAddForward, ChangedElsewhereError, checkVacation, conflict, ForwardMaxError, forwardError, forwardCount, formToRule, globalForward, globalForwardRule, nextPosition, normalizeEntry, parseForwardTarget, PartialSwapError, ruleToForm, sameForm, summarize,
  type FiltersApi, type GlobalForward, type MailRule, type RuleForm, type SenderEntry, type SenderKind, type Vacation,
} from '../jmap/filters';
import type { ToastAction } from '../app/useToast';
import { rolesOf, type Mailbox } from '../jmap/mail';
import { t } from '../strings';
import type { Label } from './bits';
import { Icon } from './icons';
import { ConfirmModal } from './Modal';
import { RuleEditor } from './RuleEditor';
import { Card, Row, Switch } from './Settings';

interface Loaded<T> { data: T | null; failed: boolean; n: number } // n : numéro de la dernière lecture réussie

type Setter<T> = (v: T | ((prev: T) => T)) => void;

function useLoad<T>(load: () => Promise<T>, dep: unknown[]): [Loaded<T>, (v: T | ((prev: T) => T)) => void] {
  const [s, setS] = useState<Loaded<T>>({ data: null, failed: false, n: 0 });
  useEffect(() => {
    let off = false;
    load().then(
      (data) => !off && setS((p) => ({ data, failed: false, n: p.n + 1 })),
      () => !off && setS((p) => (p.data == null ? { ...p, failed: true } : p)), // relecture en échec : on garde la donnée chargée
    );
    return () => { off = true; };
  }, dep); // eslint-disable-line react-hooks/exhaustive-deps
  return [s, (v) => setS((p) => ({ ...p, data: typeof v === 'function' ? (v as (prev: T) => T)(p.data as T) : v, failed: false }))];
}

// Carte titrée (région nommée) ; chargement en cours ou échec : phrase à la place du contenu.
function Section<T>({ title, state, children, last }: { title: string; state: Loaded<T>; children: (data: T) => ReactNode; last?: boolean }) {
  return (
    <section aria-label={title}>
      <Card title={title} last={last}>
        {state.failed ? <Row title={t.filters.unavailable} /> : state.data == null ? <Row title={t.filters.loading} /> : children(state.data)}
      </Card>
    </section>
  );
}

const Problem = ({ children }: { children: ReactNode }) => <div className="set-row-desc" role="alert" style={{ padding: '0 16px 12px', color: '#d6493b' }}>{children}</div>;

// --- Réponse automatique ---

// Jour local → instant UTC (00:00 pour le début, 23:59:59 pour la fin du jour local).
function toUtc(day: string, end: boolean): string | null {
  if (!day) return null;
  const [y, m, d] = day.split('-').map(Number);
  return (end ? new Date(y, m - 1, d, 23, 59, 59) : new Date(y, m - 1, d)).toISOString().replace(/\.\d+Z$/, 'Z');
}
function toDay(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function VacationForm({ api, initial, onToast, onChange }: { api: FiltersApi; initial: Vacation; onToast: (m: string) => void; onChange: (v: Vacation) => void }) {
  const [on, setOn] = useState(initial.isEnabled);
  const [saved, setSaved] = useState(initial.isEnabled);
  const [from, setFrom] = useState(toDay(initial.fromDate));
  const [to, setTo] = useState(toDay(initial.toDate));
  const [subject, setSubject] = useState(initial.subject ?? '');
  const [text, setText] = useState(initial.textBody ?? '');
  const [html, setHtml] = useState(initial.htmlBody != null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const v: Vacation = { isEnabled: on, fromDate: toUtc(from, false), toDate: toUtc(to, true), subject: subject.trim() || null, textBody: text || null, htmlBody: null };
    if (checkVacation(v)) return setErr(t.filters.endBeforeStart);
    setErr(null);
    setBusy(true);
    try {
      await api.setVacation(v);
      setHtml(false);
      setSaved(on);
      onChange(v);
      onToast(t.filters.saved);
    } catch {
      setErr(t.filters.saveFailed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Row title={t.filters.vacationEnable} desc={t.filters.vacationEnableDesc}>
        <Switch on={on} label={t.filters.vacationEnable} onChange={setOn} />
      </Row>
      <div className="set-row-desc" role="status" style={{ padding: on !== saved ? '0 16px 8px' : 0 }}>{on !== saved && t.filters.unsaved}</div>
      <Row title={t.filters.datesDesc}>
        <label>{t.filters.from} <input type="date" className="set-input" style={{ minWidth: 0 }} value={from} onChange={(e) => setFrom(e.target.value)} /></label>{' '}
        <label>{t.filters.to} <input type="date" className="set-input" style={{ minWidth: 0 }} value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </Row>
      <Row stacked title={t.filters.subject}>
        <input className="set-input" aria-label={t.filters.subject} value={subject} onChange={(e) => setSubject(e.target.value)} />
      </Row>
      <Row stacked title={t.filters.message} desc={html ? t.filters.htmlReplaced : undefined}>
        <textarea className="set-textarea" aria-label={t.filters.message} value={text} onChange={(e) => setText(e.target.value)} />
      </Row>
      {err && <Problem>{err}</Problem>}
      <div className="set-block-add" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>{t.filters.save}</button>
      </div>
    </>
  );
}

// --- Transfert ---

function ForwardForm({ api, rules, setRules, mine, foreignSieve, onToast, onChange }: {
  api: FiltersApi; rules: MailRule[]; setRules: Setter<MailRule[]>; mine: string[]; foreignSieve: boolean;
  onToast: (m: string) => void; onChange: (f: GlobalForward | null) => void;
}) {
  const L = t.filters.forward;
  const g = globalForward(rules);
  const [on, setOn] = useState(!!g?.rule.isEnabled);
  const [saved, setSaved] = useState(on); // état enregistré de l'interrupteur
  const [to, setTo] = useState(g?.to ?? '');
  const [keep, setKeep] = useState(g?.keepCopy ?? true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null); // adresse à confirmer
  const done = (next: MailRule[]) => { setRules(next); setSaved(!!globalForward(next)?.rule.isEnabled); onChange(globalForward(next)); onToast(L.saved); };
  const save = async () => {
    if (busy) return;
    setErr(null);
    setBusy(true);
    try {
      if (!on) { // désactiver : jamais de confirmation ni de contrôle de plafond
        if (g) {
          await api.updateRule(g.rule.id, { isEnabled: false });
          done(rules.map((r) => (r.id === g.rule.id ? { ...r, isEnabled: false } : r)));
        }
        return;
      }
      if (!mine.length) return setErr(L.noMine);
      const p = parseForwardTarget(to, mine);
      if ('error' in p) return setErr(p.error);
      const fresh = await api.rules();
      const cur = globalForward(fresh);
      const adds = !cur || !cur.rule.isEnabled;
      if (adds && !canAddForward(fresh.filter((r) => r.id !== cur?.rule.id), 1)) return setErr(L.max);
      // confirmation à l'activation, au changement d'adresse ou quand la copie est retirée ; sinon on enregistre directement
      if (adds || cur!.to !== p.to || (!keep && cur!.keepCopy)) setConfirm(p.to);
      else { setRules(fresh); await apply(p.to); }
    } catch (e) {
      setErr(forwardError(e));
    } finally {
      setBusy(false);
    }
  };
  const apply = async (addr: string) => {
    if (busy) return;
    setConfirm(null);
    setBusy(true);
    try {
      const fresh = await api.rules();
      const cur = globalForward(fresh);
      if ((!cur || !cur.rule.isEnabled) && !canAddForward(fresh.filter((r) => r.id !== cur?.rule.id), 1)) return setErr(L.max);
      const actions = { redirect: { addresses: { [addr]: true }, keepCopy: keep } };
      if (cur) {
        await api.updateRule(cur.rule.id, { isEnabled: true, actions });
        done(fresh.map((r) => (r.id === cur.rule.id ? { ...r, isEnabled: true, actions } : r)));
      } else {
        const rule = globalForwardRule(addr, keep, fresh, L.ruleName);
        const id = await api.createRule(rule);
        done([...fresh, { ...rule, id, isEnabled: true }]);
      }
      setTo(addr);
    } catch (e) {
      setErr(forwardError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Row title={L.enable} desc={L.enableDesc}>
        <Switch on={on} label={L.enable} onChange={setOn} />
      </Row>
      <div className="set-row-desc" role="status" style={{ padding: on !== saved ? '0 16px 8px' : 0 }}>{on !== saved && t.filters.unsaved}</div>
      <Row stacked title={L.to}>
        <input className="set-input" type="email" aria-label={L.to} value={to} onChange={(e) => { setTo(e.target.value); setErr(null); }} />
      </Row>
      <Row title={L.keep}>
        <Switch on={keep} label={L.keep} onChange={setKeep} />
      </Row>
      {!keep && <div className="set-row-desc" style={{ padding: '0 16px 8px' }}>{L.lossNote}</div>}
      <div className="set-row-desc" style={{ padding: '0 16px 8px' }}>{L.spamNote} {L.refusedNote}</div>
      {err && <Problem>{err}</Problem>}
      <div className="set-block-add" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>{t.filters.save}</button>
      </div>
      {confirm && (
        <ConfirmModal
          icon="send" title={L.confirmTitle} cancel={t.filters.cancel} confirm={L.confirm} primary
          text={[L.all(confirm), keep ? '' : L.noKeepNote, keep ? '' : L.lossNote, foreignSieve ? t.filters.sieveWarning : ''].filter(Boolean).join(' ')}
          onCancel={() => setConfirm(null)} onConfirm={() => void apply(confirm)}
        />
      )}
    </>
  );
}

// --- Listes d'expéditeurs ---

const OTHER: Record<SenderKind, SenderKind> = { blocked: 'safe', safe: 'blocked' };

function SenderCard({ api, kind, own, setOwn, other, setOther, onToast }: {
  api: FiltersApi; kind: SenderKind; own: Loaded<SenderEntry[]>; setOwn: Setter<SenderEntry[]>;
  other: Loaded<SenderEntry[]>; setOther: Setter<SenderEntry[]>; onToast: (m: string, action?: ToastAction) => void;
}) {
  const [input, setInput] = useState('');
  const [err, setErr] = useState<{ msg: string; cover?: SenderEntry } | null>(null);
  const [busy, setBusy] = useState(false);
  const L = t.filters;
  const add = async (list: SenderEntry[], otherList: SenderEntry[]) => {
    if (busy) return;
    const address = normalizeEntry(input);
    if (!address) return setErr({ msg: L.invalidEntry });
    const c = conflict(kind, address, otherList);
    const there = list.some((e) => e.address === address);
    if (there && !(c && 'same' in c)) return setErr({ msg: L.duplicate });
    if (c && 'coveredBy' in c) return setErr({ msg: L.covered(c.coveredBy.address), cover: c.coveredBy });
    setBusy(true);
    try {
      if (c && there) { // relance après un échange partiel : l'adresse est déjà dans la liste d'arrivée
        await api.removeSender(OTHER[kind], c.same.id);
        setOther((p) => p.filter((x) => x.id !== c.same.id));
      } else if (c) {
        const e = await api.swapSender(kind, address, c.same.id);
        setOther((p) => p.filter((x) => x.id !== c.same.id));
        setOwn((p) => [...p, e]);
        const undo = async () => {
          try {
            const back = await api.swapSender(OTHER[kind], address, e.id);
            setOwn((p) => p.filter((x) => x.id !== e.id));
            setOther((p) => [...p, back]);
          } catch (x) {
            if (x instanceof PartialSwapError) setOther((p) => [...p, x.entry]);
            throw x;
          }
        };
        onToast(L.movedFrom(OTHER[kind]), { label: t.toast.undo, run: () => void undo().catch(() => onToast(t.toast.undoFailed)) });
      } else {
        const e = await api.addSender(kind, address);
        setOwn((p) => [...p, e]);
      }
      setInput('');
      setErr(null);
    } catch (x) {
      if (x instanceof PartialSwapError) setOwn((p) => [...p, x.entry]); // dans les deux listes : la liste sûre l'emporte
      setErr({ msg: L.saveFailed });
    } finally {
      setBusy(false);
    }
  };
  const drop = async (id: string) => {
    try {
      await api.removeSender(kind, id);
      setOwn((p) => p.filter((e) => e.id !== id));
      setErr(null);
    } catch {
      setErr({ msg: L.saveFailed });
    }
  };
  const uncover = async (e: SenderEntry) => {
    try {
      await api.removeSender(OTHER[kind], e.id);
      const rest = other.data!.filter((x) => x.id !== e.id);
      setOther((p) => p.filter((x) => x.id !== e.id));
      await add(own.data!, rest);
    } catch {
      setErr({ msg: L.saveFailed });
    }
  };
  const blocked = kind === 'blocked';
  return (
    <Section title={blocked ? L.blocked : L.safe} state={own} last={!blocked}>
      {(list) => (
        <>
          <div className="set-blocked-list">
            {!list.length && <div className="set-empty">{blocked ? L.blockedEmpty : L.safeEmpty}</div>}
            {list.map((e) => (
              <div className="set-blocked" key={e.id}>
                <span className="sb-mail">{e.address}</span>
                <button type="button" className="icon-btn sm" aria-label={L.remove(e.address)} title={L.remove(e.address)} onClick={() => void drop(e.id)}>
                  <Icon name="x" size={15} />
                </button>
              </div>
            ))}
          </div>
          <div className="set-block-add">
            <input
              className="set-input" aria-label={L.entry} placeholder={L.entryPlaceholder} value={input}
              onChange={(e) => { setInput(e.target.value); setErr(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && other.data) void add(list, other.data); }}
            />
            <button type="button" className="btn-soft" disabled={!input.trim() || !other.data || busy} onClick={() => void add(list, other.data!)}>{blocked ? L.block : L.add}</button>
          </div>
          {!other.data && <div className="set-row-desc" style={{ padding: '0 16px 8px' }}>{L.otherNotLoaded}</div>}
          {err && (
            <Problem>
              {err.msg}{' '}
              {err.cover && <button type="button" className="btn-soft" onClick={() => void uncover(err.cover!)}>{L.removeDomain(err.cover.address)}</button>}
            </Problem>
          )}
          <div className="set-row-desc" style={{ padding: '0 16px 12px' }}>{blocked ? L.blockedDesc : L.safeDesc}</div>
        </>
      )}
    </Section>
  );
}

// --- Règles ---

const EMPTY_RULE: RuleForm = { name: '', field: 'from', op: 'is', values: [], moveTo: null, labels: [], seen: false, flag: false, forward: null };

function Rules({ api, rules, setRules, mine, mailboxes, labels, ensureArchive, editRule, onEditRuleDone }: {
  api: FiltersApi; rules: Loaded<MailRule[]>; setRules: Setter<MailRule[]>; mine: string[]; mailboxes: Mailbox[]; labels: Label[]; ensureArchive: () => Promise<string>; editRule: RuleForm | null; onEditRuleDone: () => void;
}) {
  // id null : création (éventuellement préremplie par editRule)
  const [editing, setEditing] = useState<{ id: string | null; form: RuleForm; enabled?: boolean } | null>(editRule ? { id: null, form: editRule } : null);
  // Consommée : l'état de l'application est vidé pour que l'éditeur ne se rouvre pas à la visite suivante.
  useEffect(() => { if (editRule) { setEditing({ id: null, form: editRule }); onEditRuleDone(); } }, [editRule]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeEditor = () => { setEditing(null); onEditRuleDone(); };
  const save = async (f: RuleForm) => {
    const rule = formToRule(f);
    let base = rules.data!;
    // une règle existante est relue (modification concurrente) ; un transfert ajouté est aussi contrôlé contre le plafond, sur une liste relue
    if (editing!.id || (f.forward && !editing!.form.forward)) {
      base = await api.rules();
      setRules(base);
    }
    let wasActive = true;
    if (editing!.id) {
      const cur = base.find((x) => x.id === editing!.id);
      if (!cur || cur.isEnabled !== editing!.enabled || !sameForm(ruleToForm(cur), editing!.form)) throw new ChangedElsewhereError();
      wasActive = cur.isEnabled;
    }
    if (f.forward && !editing!.form.forward && wasActive && !canAddForward(base.filter((x) => x.id !== editing!.id), 1)) throw new ForwardMaxError();
    if (editing!.id) {
      await api.updateRule(editing!.id, rule);
      setRules((p) => p.map((x) => (x.id === editing!.id ? { ...x, ...rule } : x)));
    } else {
      const position = nextPosition(base);
      const id = await api.createRule({ ...rule, position });
      setRules((p) => [...p, { ...rule, id, position, isEnabled: true }]);
    }
    closeEditor();
  };
  const [del, setDel] = useState<MailRule | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const boxName = (id: string) => mailboxes.find((m) => m.id === id)?.name ?? labels.find((l) => l.id === id)?.name ?? null;
  const toggle = async (r: MailRule, isEnabled: boolean) => {
    try {
      if (isEnabled) { // activer une règle qui transfère ajoute un transfert actif : plafond sur une liste relue
        const added = forwardCount([{ ...r, isEnabled: true }]);
        if (added) {
          const fresh = await api.rules();
          setRules(fresh);
          if (!canAddForward(fresh.filter((x) => x.id !== r.id), added)) return setErr(t.filters.forward.max);
        }
      }
      await api.updateRule(r.id, { isEnabled }); // le patch ne porte que l'activation : rien d'autre n'est réécrit
      setRules((p) => p.map((x) => (x.id === r.id ? { ...x, isEnabled } : x)));
      setErr(null);
    } catch (e) {
      setErr(forwardError(e));
    }
  };
  const destroy = async (r: MailRule) => {
    setDel(null);
    try {
      await api.destroyRule(r.id);
      setRules((p) => p.filter((x) => x.id !== r.id));
      setErr(null);
    } catch {
      setErr(t.filters.saveFailed);
    }
  };
  return (
    <>
      <Section title={t.filters.rules} state={rules}>
        {(all) => {
          const hidden = globalForward(all)?.rule.id; // la carte Transfert représente cette règle
          const list = all.filter((r) => r.id !== hidden);
          return (
          <>
            <div className="set-blocked-list">
              {!list.length && <div className="set-empty">{t.filters.rulesEmpty}</div>}
              {list.map((r) => {
                const form: RuleForm | null = ruleToForm(r);
                return (
                  <div className="set-blocked" key={r.id}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="set-row-title">
                        {r.name} {!form && <span className="set-badge">{t.filters.foreign}</span>}
                      </div>
                      <div className="set-row-desc">{form ? summarize(form, boxName) : t.filters.foreignDesc}</div>
                    </div>
                    {form && (
                      <button type="button" className="btn-soft" aria-label={t.filters.ruleEdit(r.name)} title={t.filters.ruleEdit(r.name)} onClick={() => setEditing({ id: r.id, form, enabled: r.isEnabled })}>{t.filters.edit}</button>
                    )}
                    <Switch on={r.isEnabled} label={t.filters.ruleToggle(r.name)} onChange={(v) => void toggle(r, v)} />
                    <button type="button" className="icon-btn sm" aria-label={t.filters.ruleDelete(r.name)} title={t.filters.ruleDelete(r.name)} onClick={() => setDel(r)}>
                      <Icon name="trash2" size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
            {err && <Problem>{err}</Problem>}
            <div className="set-block-add" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn-soft" onClick={() => setEditing({ id: null, form: EMPTY_RULE })}>{t.filters.newRule}</button>
            </div>
          </>
          );
        }}
      </Section>
      {editing && rules.data && (
        <RuleEditor
          initial={editing.form} mailboxes={mailboxes} labels={labels} roles={rolesOf(mailboxes)} mine={mine}
          title={editing.id ? t.filters.editRule : t.filters.newRule} onSave={save} ensureArchive={ensureArchive} onClose={closeEditor}
        />
      )}
      {del && (
        <ConfirmModal icon="trash2" title={t.filters.deleteTitle} text={t.filters.deleteText(del.name)} cancel={t.filters.cancel} confirm={t.filters.delete} onCancel={() => setDel(null)} onConfirm={() => void destroy(del)} />
      )}
    </>
  );
}

export function FiltersPanel(p: {
  api: FiltersApi; mailboxes: Mailbox[]; labels: Label[]; onToast: (m: string, action?: ToastAction) => void; mine: string[];
  onVacationChange: (v: Vacation) => void; onForwardChange: (f: GlobalForward | null) => void; editRule: RuleForm | null; onEditRuleDone: () => void; ensureArchive: () => Promise<string>; vacationRev: number; rulesRev: number;
}) {
  const [sieve] = useLoad(() => p.api.foreignSieve(), [p.api]);
  const [vacation] = useLoad(() => p.api.vacation(), [p.api, p.vacationRev]);
  const [rules, setRules] = useLoad(() => p.api.rules(), [p.api, p.rulesRev]);
  const [blocked, setBlocked] = useLoad(() => p.api.senders('blocked'), [p.api]);
  const [safe, setSafe] = useLoad(() => p.api.senders('safe'), [p.api]);
  return (
    <>
      {sieve.data && (
        <div className="set-note" role="note" style={{ marginBottom: 16 }}>
          <Icon name="alert" size={16} />
          <span>{t.filters.sieveWarning}</span>
        </div>
      )}
      <Section title={t.filters.vacation} state={vacation}>
        {(v) => <VacationForm api={p.api} key={vacation.n} initial={v} onToast={p.onToast} onChange={p.onVacationChange} />}
      </Section>
      <Section title={t.filters.forward.title} state={rules}>
        {(list) => <ForwardForm key={`${globalForward(list)?.rule.id ?? 'new'}-${rules.n}`} api={p.api} rules={list} setRules={setRules} mine={p.mine} foreignSieve={!!sieve.data} onToast={p.onToast} onChange={p.onForwardChange} />}
      </Section>
      <Rules api={p.api} rules={rules} setRules={setRules} mine={p.mine} mailboxes={p.mailboxes} labels={p.labels} ensureArchive={p.ensureArchive} editRule={p.editRule} onEditRuleDone={p.onEditRuleDone} />
      <SenderCard api={p.api} kind="blocked" own={blocked} setOwn={setBlocked} other={safe} setOther={setSafe} onToast={p.onToast} />
      <SenderCard api={p.api} kind="safe" own={safe} setOwn={setSafe} other={blocked} setOther={setBlocked} onToast={p.onToast} />
    </>
  );
}
