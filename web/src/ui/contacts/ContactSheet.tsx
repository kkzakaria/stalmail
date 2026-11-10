// Fiche d'un contact (portage de la colonne de détail de ContactsView et de CtColorPicker, design/mail-contacts.jsx).
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { listDate } from '../../app/format';
import type { RecentMail } from '../../jmap/contactMail';
import { birthdayOf } from '../../jmap/birthdays';
import { colorOf, CT_COLORS } from '../../jmap/cardColor';
import { addressText, byName, fullName, isFavorite, type Card } from '../../jmap/contacts';
import { t } from '../../strings';
import { Avatar } from '../bits';
import { Icon } from '../icons';
import { CtMenu, CtOpt, GroupIcon, useEscape } from './menu';

type Hsv = { h: number; s: number; v: number };
function hexToHsv(hex: string): Hsv {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return { h: 210, s: 0.7, v: 0.85 };
  const n = parseInt(m[1], 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
}
function hsvToHex({ h, s, v }: Hsv) {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return '#' + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

// Sélecteur de couleur intégré (TSV) : saturation/valeur, teinte, saisie hexadécimale.
export function CtColorPicker({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const [hsv, setHsv] = useState(() => hexToHsv(value));
  const [hex, setHex] = useState(value);
  const svRef = useRef<HTMLDivElement>(null);
  const hueRef = useRef<HTMLDivElement>(null);
  const emit = (n: Hsv) => {
    setHsv(n);
    const x = hsvToHex(n);
    setHex(x);
    onChange(x);
  };
  const drag = (ref: RefObject<HTMLDivElement | null>, fn: (x: number, y: number) => void) => (e: ReactPointerEvent) => {
    e.preventDefault();
    const move = (ev: { clientX: number; clientY: number }) => {
      const r = ref.current!.getBoundingClientRect();
      fn(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height)));
    };
    move(e);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const cur = hsvToHex(hsv);
  return (
    <div className="ccp">
      <div className="ccp-sv" ref={svRef} style={{ background: `hsl(${hsv.h} 100% 50%)` }} onPointerDown={drag(svRef, (x, y) => emit({ ...hsv, s: x, v: 1 - y }))}>
        <span className="ccp-knob" style={{ left: hsv.s * 100 + '%', top: (1 - hsv.v) * 100 + '%', background: cur }} />
      </div>
      <div className="ccp-hue" ref={hueRef} onPointerDown={drag(hueRef, (x) => emit({ ...hsv, h: x * 360 }))}>
        <span className="ccp-knob" style={{ left: hsv.h / 3.6 + '%', top: '50%', background: `hsl(${hsv.h} 100% 50%)` }} />
      </div>
      <div className="ccp-row">
        <span className="ct-sw" style={{ background: cur }} />
        <input className="set-input ccp-hex" aria-label={t.contacts.custom} value={hex} spellCheck={false} maxLength={7}
          onChange={(e) => {
            let v = e.target.value.trim();
            if (v && v[0] !== '#') v = '#' + v;
            setHex(v);
            if (/^#[0-9a-f]{6}$/i.test(v)) {
              setHsv(hexToHsv(v));
              onChange(v.toLowerCase());
            }
          }} />
      </div>
    </div>
  );
}

// Palette de l'avatar (et de l'icône d'un groupe, avec image : portage d'IconCustomizer) : la couleur n'est enregistrée
// qu'à la fermeture (pas une requête par mouvement du curseur). Échap ne ferme que la palette et annule le choix.
export function ColorPalette({ color, label, image, onImage, onClose }: {
  color: string;
  label: string;
  image?: string;
  onImage?: (file: File | null) => void;
  onClose: (c: string) => void;
}) {
  const [cur, setCur] = useState(color);
  const [custom, setCustom] = useState(!CT_COLORS.includes(color));
  useEscape(() => onClose(color));
  return (
    <>
      <div className="ct-menu-scrim" onClick={() => onClose(cur)} />
      <div className="popover ctg-pal" role="dialog" aria-label={label}>
        {onImage && (
          <>
            <div className="ctg-pal-h">{t.contacts.image}</div>
            <div className="ctg-imgrow">
              <label className="btn-soft ctg-imgbtn">
                <Icon name="image" size={15} />
                {image ? t.contacts.imageReplace : t.contacts.imagePick}
                <input type="file" accept="image/*" hidden onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) onImage(f);
                }} />
              </label>
              {image && (
                <button type="button" className="icon-btn sm act-danger" onClick={() => onImage(null)} aria-label={t.contacts.imageRemove} title={t.contacts.imageRemove}>
                  <Icon name="trash2" size={15} />
                </button>
              )}
            </div>
          </>
        )}
        <div className="ctg-pal-h">{image ? t.contacts.imageBg : t.contacts.colorLabel}</div>
        <div className="ctg-pal-grid">
          {CT_COLORS.map((c) => (
            <button type="button" key={c} className={'ct-sw' + (cur === c ? ' on' : '')} style={{ background: c }} title={c} aria-label={c} onClick={() => onClose(c)} />
          ))}
        </div>
        <button type="button" className={'ctg-custom' + (custom ? ' open' : '')} aria-expanded={custom} onClick={() => setCustom((v) => !v)}>
          <span className="ct-sw custom" style={{ background: CT_COLORS.includes(cur) ? 'conic-gradient(#e1664d,#d6932b,#1f8a5b,#0a9396,#2a6fdb,#7a5ae0,#c2417a,#e1664d)' : cur }} />
          {t.contacts.custom}
          <code>{cur}</code>
          <Icon name={custom ? 'chevUp' : 'chevDown'} size={14} />
        </button>
        {custom && <CtColorPicker value={cur} onChange={setCur} />}
      </div>
    </>
  );
}

const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const dayMonthYear = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
// « 14 mars 1990 », « 14 mars » sans année.
function birthdayText(b: { day: number; month: number; year?: number }) {
  const d = new Date(Date.UTC(2000, b.month - 1, b.day));
  if (b.year) d.setUTCFullYear(b.year);
  return (b.year ? dayMonthYear : dayMonth).format(d);
}

function Field({ icon, label, value, onCopy }: { icon: string; label: string; value: string; onCopy?: () => void }) {
  return (
    <div className="ct-field">
      <Icon name={icon} size={17} />
      <div>
        <small>{label}</small>
        <b>{value}</b>
      </div>
      {onCopy && (
        <button type="button" className="icon-btn sm" onClick={onCopy} aria-label={`${t.contacts.copy} ${value}`} title={t.contacts.copy}>
          <Icon name="copy" size={15} />
        </button>
      )}
    </div>
  );
}

export function ContactSheet({ card, groups, onBack, onCompose, onFavorite, onEdit, onDelete, onColor, onMember, onOpenGroup, onToast, fetchRecent, onOpenThread }: {
  card: Card;
  groups: Card[];
  onBack: () => void;
  onCompose: () => void;
  onFavorite: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onColor: (c: string) => void;
  onMember: (group: Card, on: boolean) => void;
  onOpenGroup: (group: Card) => void;
  onToast: (msg: string) => void;
  fetchRecent: (emails: string[]) => Promise<RecentMail[]>;
  onOpenThread: (m: RecentMail) => void;
}) {
  const [palette, setPalette] = useState(false);
  const [menu, setMenu] = useState(false);
  const name = fullName(card);
  const color = colorOf(card);
  const fav = isFavorite(card);
  const emails = Object.values(card.emails ?? {});
  const phones = Object.values(card.phones ?? {});
  const addresses = Object.values(card.addresses ?? {}).map(addressText).filter(Boolean);
  const company = Object.values(card.organizations ?? {})[0]?.name ?? '';
  const role = Object.values(card.titles ?? {})[0]?.name ?? '';
  const note = Object.values(card.notes ?? {})[0]?.note ?? '';
  const birthday = birthdayOf(card);
  const mine = groups.filter((g) => g.members?.[card.uid]).sort(byName);
  const others = groups.filter((g) => !g.members?.[card.uid]).sort(byName);
  const [convs, setConvs] = useState<RecentMail[] | null>(null);
  const addrs = emails.map((e) => e.address).join('\n');
  useEffect(() => {
    let live = true;
    setConvs(null);
    if (addrs) fetchRecent(addrs.split('\n')).then((l) => live && setConvs(l), () => live && setConvs([]));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addrs]);
  const copy = (txt: string, what: string) => {
    void navigator.clipboard?.writeText(txt).catch(() => {});
    onToast(t.contacts.copied(what));
  };
  return (
    <div className="ct-detail-inner fade-in" key={card.id}>
      <button type="button" className="icon-btn ct-back" onClick={onBack}>
        <Icon name="chevLeft" size={19} /> {t.contacts.back}
      </button>
      <div className="ct-hero">
        <span className="ctg-color ct-av">
          <button type="button" className="ctg-iconbtn round" onClick={() => setPalette((p) => !p)} aria-label={t.contacts.customize} title={t.contacts.customize}>
            <Avatar name={name} color={color} size="lg" />
            <span className="ctg-colorbadge" style={{ background: color }}><Icon name="draft" size={11} /></span>
          </button>
          {palette && (
            <ColorPalette color={color} label={t.contacts.customize} onClose={(c) => {
              setPalette(false);
              if (c !== color) onColor(c);
            }} />
          )}
        </span>
        <div className="ct-hero-tx">
          <h1>{name}</h1>
          {(role || company) && <p>{[role, company].filter(Boolean).join(' · ')}</p>}
        </div>
      </div>
      <div className="ct-actions">
        <button type="button" className="btn-primary" onClick={onCompose} disabled={!emails.length}>
          <Icon name="compose" size={16} /> {t.contacts.write}
        </button>
        <button type="button" className={'icon-btn ghost-line' + (fav ? ' act-star' : '')} onClick={onFavorite} aria-pressed={fav} aria-label={fav ? t.contacts.favRemove : t.contacts.favAdd} title={fav ? t.contacts.favRemove : t.contacts.favAdd}>
          <Icon name={fav ? 'star-fill' : 'star'} size={17} />
        </button>
        <button type="button" className="icon-btn ghost-line" onClick={onEdit} aria-label={t.contacts.edit} title={t.contacts.edit}>
          <Icon name="draft" size={17} />
        </button>
        <button type="button" className="icon-btn ghost-line act-danger" onClick={onDelete} aria-label={t.contacts.delete} title={t.contacts.delete}>
          <Icon name="trash2" size={17} />
        </button>
      </div>
      <div className="set-card">
        <div className="set-card-h">{t.contacts.details}</div>
        <div className="set-card-body">
          {emails.map((e, i) => <Field key={'e' + i} icon="mail" label={t.contacts.email} value={e.address} onCopy={() => copy(e.address, t.contacts.email)} />)}
          {phones.map((p, i) => <Field key={'p' + i} icon="phone" label={t.contacts.phone} value={p.number} onCopy={() => copy(p.number, t.contacts.phone)} />)}
          {company && <Field icon="building" label={t.contacts.company} value={company + (role ? ' — ' + role : '')} />}
          {addresses.map((a, i) => <Field key={'a' + i} icon="mapPin" label={t.contacts.address} value={a} />)}
          {birthday && <Field icon="calendar" label={t.contacts.birthday} value={birthdayText(birthday)} />}
          {!phones.length && !company && !addresses.length && (
            <button type="button" className="ct-complete" onClick={onEdit}>
              <Icon name="plus" size={15} /> {t.contacts.complete}
            </button>
          )}
        </div>
      </div>
      <div className="set-card ct-gcard">
        <div className="set-card-h ct-card-h">
          <span>{t.contacts.groupsCard} {mine.length > 0 && <span className="ct-h-n">{mine.length}</span>}</span>
          {others.length > 0 && (
            <span className="ct-tool">
              <button type="button" className="ct-link" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
                <Icon name="plus" size={14} /> {t.contacts.addToGroup}
              </button>
              {menu && (
                <CtMenu onClose={() => setMenu(false)}>
                  <div className="ph">{t.contacts.addToGroup}</div>
                  {others.map((g) => (
                    <CtOpt key={g.id} dot={colorOf(g)} label={fullName(g)} n={Object.keys(g.members ?? {}).length} onClick={() => {
                      setMenu(false);
                      onMember(g, true);
                    }} />
                  ))}
                </CtMenu>
              )}
            </span>
          )}
        </div>
        <div className="set-card-body">
          {mine.length ? mine.map((g) => (
            <div className="ct-member" key={g.id}>
              <button type="button" className="ct-member-main" onClick={() => onOpenGroup(g)}>
                <GroupIcon group={g} size={15} />
                <span className="ct-row-tx"><b>{fullName(g)}</b></span>
              </button>
              <button type="button" className="icon-btn sm" onClick={() => onMember(g, false)} aria-label={t.contacts.removeRow(fullName(g))} title={t.contacts.removeRow(fullName(g))}>
                <Icon name="x" size={15} />
              </button>
            </div>
          )) : <div className="ct-empty sm">{t.contacts.noGroup}</div>}
        </div>
      </div>
      {addrs && convs && (
        <div className="set-card">
          <div className="set-card-h">{t.contacts.recentConvs} {convs.length > 0 && <span className="ct-h-n">{convs.length}</span>}</div>
          <div className="set-card-body">
            {convs.length ? convs.map((m) => (
              <button type="button" className="ct-conv" key={m.id} onClick={() => onOpenThread(m)}>
                <span className={'ct-conv-dot' + (m.keywords.$seen ? '' : ' on')} />
                <span className="ct-conv-tx"><b>{m.subject || t.list.noSubject}</b><span>{m.preview}</span></span>
                <span className="ct-conv-time">{listDate(m.receivedAt)}</span>
              </button>
            )) : <div className="ct-empty sm">{t.contacts.noConv}</div>}
          </div>
        </div>
      )}
      {note && (
        <div className="set-card">
          <div className="set-card-h">{t.contacts.notes}</div>
          <p className="ct-notes">{note}</p>
        </div>
      )}
    </div>
  );
}
