// vCard 3.0/4.0 : lecture (plusieurs cartes) et export. Couleur et favori ne sont ni lus ni écrits.
import { fullName, isGroup, newUid, FAVORITE, type Card, type NewCard } from './contacts';

type Ctx = Record<string, boolean>;
const unesc = (s: string) => s.replace(/\\([\s\S])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
// Tout saut de ligne devient \n, autres caractères de contrôle retirés (sinon injection de propriété à l'export).
const esc = (s: string) => s.replace(/\r\n|\r|\n/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
// Découpe sur un séparateur non échappé ; les valeurs restent échappées.
function splitEsc(s: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && i + 1 < s.length) cur += s[i] + s[++i];
    else if (s[i] === sep) { out.push(cur); cur = ''; } else cur += s[i];
  }
  return [...out, cur];
}

const KINDS = ['name', 'locality', 'region', 'postcode', 'country'];

function ctx(types: string[]): Ctx | undefined {
  const c: Ctx = {};
  if (types.includes('HOME')) c.private = true;
  if (types.includes('WORK')) c.work = true;
  return Object.keys(c).length ? c : undefined;
}

function fromBlock(lines: string[]): NewCard | null {
  const card: NewCard = { uid: newUid() };
  let fn = '';
  const emails: NonNullable<NewCard['emails']> = {}, phones: NonNullable<NewCard['phones']> = {}, addresses: NonNullable<NewCard['addresses']> = {};
  const keywords: Record<string, true> = {};
  let k = 0;
  for (const line of lines) {
    const i = line.indexOf(':');
    if (i < 1) continue;
    const [head, ...params] = line.slice(0, i).split(';');
    const prop = head.replace(/^[\w-]+\./, '').toUpperCase();
    const raw = line.slice(i + 1);
    const types = params.flatMap((p) => (/^TYPE=/i.test(p) ? p.slice(5) : /=/.test(p) ? '' : p).replace(/"/g, '').split(',')).map((x) => x.toUpperCase()).filter(Boolean);
    const text = unesc(raw).trim();
    const n = k++;
    const cx = ctx(types);
    if (prop === 'FN') fn = text;
    else if (prop === 'N') {
      const [surname, given, given2] = splitEsc(raw, ';').map((x) => unesc(x).trim());
      const components = [['surname', surname], ['given', given], ['given2', given2]].flatMap(([kind, value]) => (value ? [{ kind, value }] : []));
      if (components.length) card.name = { components };
    } else if (prop === 'EMAIL' && text) emails[`e${n}`] = { address: text, ...(cx && { contexts: cx }) };
    else if (prop === 'TEL' && text) {
      const features: Ctx = {};
      if (types.includes('CELL')) features.mobile = true;
      if (types.includes('FAX')) features.fax = true;
      phones[`p${n}`] = { number: text.replace(/^tel:/i, ''), ...(cx && { contexts: cx }), ...(Object.keys(features).length && { features }) };
    } else if (prop === 'ADR') {
      const p = splitEsc(raw, ';').map((x) => unesc(x).trim());
      const components = [p[2], p[3], p[4], p[5], p[6]].flatMap((value, k) => (value ? [{ kind: KINDS[k], value }] : []));
      if (components.length) addresses[`a${n}`] = { components, ...(cx && { contexts: cx }) };
    } else if (prop === 'ORG') { const name = unesc(splitEsc(raw, ';')[0]).trim(); if (name) card.organizations = { o1: { name } }; }
    else if (prop === 'TITLE' && text) card.titles = { t1: { name: text } };
    else if (prop === 'NOTE' && text) card.notes = { n1: { note: card.notes ? `${card.notes.n1.note}\n${unesc(raw)}` : unesc(raw) } };
    else if (prop === 'CATEGORIES') splitEsc(raw, ',').map((x) => unesc(x).trim()).filter((x) => x && x !== FAVORITE).forEach((x) => { keywords[x] = true; });
  }
  const kv = (k: string) => card.name?.components?.find((c) => c.kind === k)?.value;
  const given = [kv('given'), kv('surname')].filter(Boolean).join(' ');
  if (!fn && !card.name && !Object.keys(emails).length && !Object.keys(phones).length) return null;
  if (fn || given) card.name = { ...card.name, full: fn || given };
  if (Object.keys(emails).length) card.emails = emails;
  if (Object.keys(phones).length) card.phones = phones;
  if (Object.keys(addresses).length) card.addresses = addresses;
  if (Object.keys(keywords).length) card.keywords = keywords;
  return card;
}

export function parseVcf(text: string): NewCard[] {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?|\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out: NewCard[] = [];
  let block: string[] | null = null;
  // Carte tronquée (BEGIN sans END) : on garde ce qui a été lu.
  const flush = () => { const c = block && fromBlock(block); if (c) out.push(c); block = null; };
  for (const l of lines) {
    if (/^BEGIN:VCARD$/i.test(l.trim())) { flush(); block = []; }
    else if (/^END:VCARD$/i.test(l.trim())) flush(); else block?.push(l);
  }
  flush();
  return out;
}

// Pliage à 75 caractères (RFC 6350 §3.2 compte des octets : approximation pour le non-ASCII).
const fold = (l: string) => l.replace(/(.{75})(?=.)/gu, '$1\r\n ');
const types = (c?: Ctx, f?: Ctx) => [c?.work && 'WORK', c?.private && 'HOME', f?.mobile && 'CELL', f?.fax && 'FAX'].filter(Boolean).join(',');
const withType = (name: string, t: string) => name + (t ? `;TYPE=${t}` : '');

export function toVcf(cards: Card[], all: Card[]): string {
  const groups = all.filter(isGroup);
  return cards.filter((c) => !isGroup(c)).map((c) => {
    const comp = (k: string) => c.name?.components?.find((x) => x.kind === k)?.value ?? '';
    const labels = new Set([...Object.keys(c.keywords ?? {}).filter((k) => k !== FAVORITE), ...groups.filter((g) => g.members?.[c.uid]).map(fullName)]);
    const lines = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${esc(fullName(c))}`, `N:${[comp('surname'), comp('given'), comp('given2'), '', ''].map(esc).join(';')}`];
    for (const e of Object.values(c.emails ?? {})) lines.push(`${withType('EMAIL', types(e.contexts))}:${esc(e.address)}`);
    for (const p of Object.values(c.phones ?? {})) lines.push(`${withType('TEL', types(p.contexts, p.features))}:${esc(p.number)}`);
    for (const a of Object.values(c.addresses ?? {})) {
      const k = (kind: string) => a.components?.find((x) => x.kind === kind)?.value ?? '';
      const street = a.components?.length ? k('name') : a.full ?? '';
      lines.push(`${withType('ADR', types(a.contexts))}:;;${[street, k('locality'), k('region'), k('postcode'), k('country')].map(esc).join(';')}`);
    }
    const org = Object.values(c.organizations ?? {})[0]?.name, title = Object.values(c.titles ?? {})[0]?.name, note = Object.values(c.notes ?? {})[0]?.note;
    if (org) lines.push(`ORG:${esc(org)}`);
    if (title) lines.push(`TITLE:${esc(title)}`);
    if (note) lines.push(`NOTE:${esc(note)}`);
    if (labels.size) lines.push(`CATEGORIES:${[...labels].map(esc).join(',')}`);
    lines.push('END:VCARD');
    return lines.map(fold).join('\r\n');
  }).join('\r\n') + (cards.length ? '\r\n' : '');
}
