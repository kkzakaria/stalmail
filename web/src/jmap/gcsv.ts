// CSV d'export Google Contacts : format actuel « E-mail 1 - Label », ancien « E-mail 1 - Type » et « CSV Outlook »
// (« E-mail Address », « Mobile Phone », « Home Street »…, catégories séparées par « ; »).
import { FAVORITE, newUid, type NewCard } from './contacts';

// Plusieurs valeurs dans une cellule ; valeurs vides possibles (« ::: » seul) : découpe avant de retirer les espaces.
const SEP = /\s*:::\s*/;

// RFC 4180 : guillemets, "" et retours à la ligne entre guillemets.
function rows(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cur = '', q = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"' && !cur) q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cur); out.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); out.push(row); }
  return out.filter((r) => r.some((x) => x.trim()));
}

const ctx = (label: string): Record<string, boolean> | undefined => {
  const l = label.replace(/^\*\s*/, '').trim().toLowerCase();
  return l === 'work' || l === 'travail' ? { work: true } : l === 'home' || l === 'domicile' ? { private: true } : undefined;
};

// Outlook : téléphones par colonne, contexte et nature déduits du nom de colonne.
const OUTLOOK_PHONE = /^(Primary|Home|Mobile|Company Main|Business|Assistant's|Other|Car|Radio|TTY\/TDD) (Phone|Fax)( 2)?$|^(ISDN|Telex|Callback|Pager)$/;
const place = (h: string): Record<string, boolean> | undefined => (/^Home/.test(h) ? { private: true } : /^(Business|Company)/.test(h) ? { work: true } : undefined);

// Outlook : ce qui ne tient pas dans les colonnes est écrit par Google dans les notes (« Téléphone (Mobile): … »,
// « Adresse (Domicile): … » sur plusieurs lignes). Repris en téléphones et adresses ; le reste reste en note.
const OVERFLOW = /^(Téléphone|Phone|Adresse|Address)(?: \(([^)]*)\))?\s*:\s*(.*)$/i;
function overflow(note: string, card: NewCard): string {
  const rest: string[] = [];
  let adr: { lines: string[]; label: string } | null = null, k = 0;
  const flush = () => {
    const full = adr?.lines.join('\n').trim(), cx = ctx(adr?.label ?? '');
    if (full) (card.addresses ??= {})[`n${k++}`] = { full, ...(cx && { contexts: cx }) };
    adr = null;
  };
  for (const line of note.split('\n')) {
    const m = OVERFLOW.exec(line.trim());
    if (adr && !m && line.trim()) { adr.lines.push(line.trim()); continue; }
    flush();
    if (!m) { rest.push(line); continue; }
    const [, kind, label = '', value] = m;
    if (/^ad/i.test(kind)) adr = { lines: [value], label };
    else if (value.trim()) {
      const cx = ctx(label);
      (card.phones ??= {})[`n${k++}`] = { number: value.trim(), ...(cx && { contexts: cx }), ...(/^mobile$/i.test(label.trim()) && { features: { mobile: true } }) };
    }
  }
  flush();
  return rest.join('\n').trim();
}

export function parseGoogleCsv(text: string): NewCard[] {
  const [head, ...body] = rows(text);
  if (!head) return [];
  const out: NewCard[] = [];
  const outlook = head.includes('E-mail Address');
  for (const r of body) {
    const get = (h: string) => (r[head.indexOf(h)] ?? '').trim();
    const list = (h: string) => (r[head.indexOf(h)] ?? '').split(SEP).map((x) => x.trim());
    const lab = (p: string) => list(`${p} - Label`).map((x, i) => x || list(`${p} - Type`)[i] || '');
    const first = (...hs: string[]) => hs.map(get).find(Boolean) ?? '';
    const nums = (re: RegExp) => [...new Set(head.flatMap((h) => re.exec(h)?.[1] ?? []))];
    const card: NewCard = { uid: newUid() };

    const [given, given2, surname] = [first('First Name', 'Given Name'), first('Middle Name', 'Additional Name'), first('Last Name', 'Family Name')];
    const components = [['title', first('Title', 'Name Prefix')], ['given', given], ['given2', given2], ['surname', surname], ['generation', first('Suffix', 'Name Suffix')]]
      .flatMap(([kind, value]) => (value ? [{ kind, value }] : []));
    const full = get('Name') || [given, given2, surname].filter(Boolean).join(' ');
    if (full || components.length) card.name = { ...(full && { full }), ...(components.length && { components }) };

    for (const n of nums(/^E-mail (\d+) - Value$/)) {
      const labels = lab(`E-mail ${n}`);
      list(`E-mail ${n} - Value`).forEach((address, i) => {
        const cx = ctx(labels[i] ?? '');
        if (address) (card.emails ??= {})[`e${n}_${i}`] = { address, ...(cx && { contexts: cx }) };
      });
    }
    for (const n of nums(/^Phone (\d+) - Value$/)) {
      const labels = lab(`Phone ${n}`);
      list(`Phone ${n} - Value`).forEach((number, i) => {
        const l = (labels[i] ?? '').replace(/^\*\s*/, '').toLowerCase();
        const cx = ctx(l);
        if (number) (card.phones ??= {})[`p${n}_${i}`] = { number, ...(cx && { contexts: cx }), ...(l === 'mobile' && { features: { mobile: true } }) };
      });
    }
    ['E-mail Address', 'E-mail 2 Address', 'E-mail 3 Address'].forEach((h, i) => {
      const address = get(h);
      if (address) (card.emails ??= {})[`o${i}`] = { address };
    });
    head.forEach((h, i) => {
      const number = (r[i] ?? '').trim();
      if (!number || !OUTLOOK_PHONE.test(h)) return;
      const cx = place(h), features: Record<string, boolean> | undefined = h === 'Mobile Phone' ? { mobile: true } : /Fax$/.test(h) ? { fax: true } : h === 'Pager' ? { pager: true } : undefined;
      (card.phones ??= {})[`o${i}`] = { number, ...(cx && { contexts: cx }), ...(features && { features }) };
    });
    for (const w of ['Home', 'Business', 'Other']) {
      const street = [`${w} Street`, `${w} Street 2`, `${w} Street 3`, `${w} Address PO Box`].map(get).filter(Boolean).join(', ');
      const components = [street, get(`${w} City`), get(`${w} State`), get(`${w} Postal Code`), get(`${w} Country`)]
        .flatMap((value, k) => (value ? [{ kind: ['name', 'locality', 'region', 'postcode', 'country'][k], value }] : []));
      const formatted = get(`${w} Address`), cx = place(w);
      if (components.length || formatted) (card.addresses ??= {})[`o${w}`] = { ...(components.length ? { components } : { full: formatted }), ...(cx && { contexts: cx }) };
    }
    for (const n of nums(/^Address (\d+) - (?:Formatted|Street)$/)) {
      const f = (k: string) => list(`Address ${n} - ${k}`);
      const labels = lab(`Address ${n}`);
      const parts = [f('Street'), f('City'), f('Region'), f('Postal Code'), f('Country')];
      const kinds = ['name', 'locality', 'region', 'postcode', 'country'];
      for (let i = 0; i < Math.max(...parts.map((p) => p.length), f('Formatted').length); i++) {
        const components = parts.flatMap((p, k) => (p[i] ? [{ kind: kinds[k], value: p[i] }] : []));
        const formatted = f('Formatted')[i];
        const cx = ctx(labels[i] ?? '');
        if (components.length || formatted) (card.addresses ??= {})[`a${n}_${i}`] = { ...(components.length ? { components } : { full: formatted }), ...(cx && { contexts: cx }) };
      }
    }
    const org = first('Organization Name', 'Organization 1 - Name', 'Company'), title = first('Organization Title', 'Organization 1 - Title', 'Job Title');
    if (org) card.organizations = { o1: { name: org } };
    if (title) card.titles = { t1: { name: title } };
    const note = outlook ? overflow(get('Notes'), card) : get('Notes');
    if (note) card.notes = { n1: { note } };
    const kw = list('Labels').concat(list('Group Membership'), get('Categories').split(';').map((x) => x.trim())).filter((x) => x && x !== FAVORITE);
    if (kw.length) card.keywords = Object.fromEntries(kw.map((k) => [k, true as const]));

    if (card.name || card.emails || card.phones) out.push(card);
  }
  return out;
}

export const looksLikeCsv = (name: string, text: string) =>
  /\.csv$/i.test(name) || (!/\.(vcf|vcard)$/i.test(name) && !/^\s*BEGIN:VCARD/i.test(text.replace(/^\uFEFF/, '')));
