// CSV d'export Google Contacts (format actuel « E-mail 1 - Label » et ancien « E-mail 1 - Type »).
import { FAVORITE, newUid, type NewCard } from './contacts';

const SEP = ' ::: ';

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
  return l === 'work' ? { work: true } : l === 'home' ? { private: true } : undefined;
};

export function parseGoogleCsv(text: string): NewCard[] {
  const [head, ...body] = rows(text);
  if (!head) return [];
  const out: NewCard[] = [];
  for (const r of body) {
    const get = (h: string) => (r[head.indexOf(h)] ?? '').trim();
    const list = (h: string) => get(h).split(SEP).map((x) => x.trim());
    const lab = (p: string) => list(`${p} - Label`).map((x, i) => x || list(`${p} - Type`)[i] || '');
    const first = (...hs: string[]) => hs.map(get).find(Boolean) ?? '';
    const nums = (re: RegExp) => [...new Set(head.flatMap((h) => re.exec(h)?.[1] ?? []))];
    const card: NewCard = { uid: newUid() };

    const [given, given2, surname] = [first('First Name', 'Given Name'), first('Middle Name', 'Additional Name'), first('Last Name', 'Family Name')];
    const components = [['given', given], ['given2', given2], ['surname', surname]].flatMap(([kind, value]) => (value ? [{ kind, value }] : []));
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
    const org = first('Organization Name', 'Organization 1 - Name'), title = first('Organization Title', 'Organization 1 - Title');
    if (org) card.organizations = { o1: { name: org } };
    if (title) card.titles = { t1: { name: title } };
    const note = get('Notes');
    if (note) card.notes = { n1: { note } };
    const kw = list('Labels').concat(list('Group Membership')).filter((x) => x && x !== FAVORITE);
    if (kw.length) card.keywords = Object.fromEntries(kw.map((k) => [k, true as const]));

    if (card.name || card.emails) out.push(card);
  }
  return out;
}

export const looksLikeCsv = (name: string, text: string) =>
  /\.csv$/i.test(name) || (!/\.(vcf|vcard)$/i.test(name) && !/^\s*BEGIN:VCARD/i.test(text.replace(/^\uFEFF/, '')));
