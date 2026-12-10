// Étapes de l'assistant (mêmes noms que setup/wizard.py) et petits utilitaires d'affichage.
export const STEPS = ['welcome', 'domain', 'account', 'checks', 'install', 'dns', 'done'] as const;
export type Step = (typeof STEPS)[number];

export const progress = (step: Step): number => Math.round((STEPS.indexOf(step) / (STEPS.length - 1)) * 100);

const NEXT: Record<Step, string> = {
  welcome: 'Continuer',
  domain: 'Continuer',
  account: 'Continuer',
  checks: 'Installer',
  install: 'Continuer',
  dns: 'Terminer',
  done: 'Fermer l’assistant',
};
export const nextLabel = (step: Step): string => NEXT[step];

// Code d'accès XXXXX-XXXXX : majuscules, sans espace, tiret après 5 caractères, au plus 10.
export function codeInput(raw: string): string {
  const c = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10);
  return c.length > 5 ? `${c.slice(0, 5)}-${c.slice(5)}` : c;
}

// Le PTR est correct s'il vaut le nom du serveur (point final et casse ignorés).
export const ptrOk = (ptr: string | undefined, host: string): boolean =>
  !!ptr && !!host && ptr.replace(/\.$/, '').toLowerCase() === host.toLowerCase();

// Nom du serveur proposé tant que l'utilisateur n'a pas modifié le champ.
export const suggestHostname = (domain: string): string => (domain.trim() ? `mail.${domain.trim()}` : '');

// Pendant l'installation, les coupures sont normales : fatal seulement après 5 minutes d'échecs consécutifs.
export const POLL_GIVE_UP_MS = 5 * 60 * 1000;
export const pollGaveUp = (failingSince: number | null, now: number): boolean =>
  failingSince !== null && now - failingSince >= POLL_GIVE_UP_MS;

// Début d'adresse (avant @) : même règle qu'install.sh ; message en clair, '' si correct ou vide.
export const localPartError = (local: string): string =>
  !local || (/^[A-Za-z0-9._%+-]+$/.test(local) && !local.startsWith('.') && !local.endsWith('.'))
    ? ''
    : 'Avant le @, seuls les lettres sans accent, les chiffres et . _ % + - sont permis (pas de point au début ni à la fin).';

// Mot de passe et confirmation, mêmes règles que le serveur : message en clair, '' si tout va bien.
// Longueur : signalée dès que la confirmation est commencée ; apostrophe et excès : aussitôt.
export function passwordError(pw: string, confirm: string): string {
  if (pw.includes("'")) return 'L’apostrophe droite (\') n’est pas autorisée dans le mot de passe.';
  if (pw.length > 128) return 'Le mot de passe doit faire 128 caractères au plus.';
  if (!confirm) return '';
  if (pw.length < 12) return 'Le mot de passe doit faire 12 caractères au moins.';
  if (confirm && pw !== confirm) return 'Les deux mots de passe ne sont pas identiques.';
  return '';
}

// ---------- Écran DNS : enregistrements présentés champ par champ ----------
export interface DnsRecord {
  name: string;
  type: string;
  value: string;
  ok: boolean;
}
export interface DnsField {
  label: string;
  value: string;
  /** Valeur affichée (abrégée si longue) ; `value` reste ce que copie le bouton. */
  shown: string;
  copy: boolean;
}
export interface DnsRow extends DnsRecord {
  essential: boolean;
  label: string;
  fields: DnsField[];
}

const noDot = (s: string) => s.trim().replace(/\.+$/, '');

// Nom relatif au domaine : le domaine lui-même → « @ », « mail.exemple.fr » → « mail », sinon le nom complet.
export function relName(name: string, domain: string): string {
  const n = noDot(name);
  const d = noDot(domain).toLowerCase();
  if (!d) return n;
  if (n.toLowerCase() === d) return '@';
  return n.toLowerCase().endsWith(`.${d}`) ? n.slice(0, -d.length - 1) : n;
}

// « 10 mail.exemple.fr. » → priorité 10, serveur mail.exemple.fr.
export function splitMx(value: string): { priority: string; server: string } {
  const m = /^\s*(\d+)\s+(\S+)/.exec(value);
  return m ? { priority: m[1], server: noDot(m[2]) } : { priority: '', server: noDot(value) };
}

// Valeur longue (clé DKIM) abrégée à l'écran ; le bouton Copier copie toujours la valeur entière.
export const ABBREV_AT = 60;
export const abbrev = (value: string, max = ABBREV_AT): string => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

const field = (label: string, value: string, copy = true): DnsField => ({ label, value, shown: copy ? abbrev(value) : value, copy });

// Rôle de l'enregistrement, d'après son type et le début de son nom. Rang : ordre d'affichage.
function kind(r: DnsRecord, domain: string): { rank: number; essential: boolean; label: string } {
  const n = noDot(r.name).toLowerCase();
  const apex = n === noDot(domain).toLowerCase();
  const t = r.type.toUpperCase();
  const spf = t === 'TXT' && /^v=spf1/i.test(r.value);
  if (t === 'A' || t === 'AAAA') return { rank: 0, essential: true, label: 'Le nom de votre serveur' };
  if (t === 'MX') return { rank: 1, essential: true, label: 'Recevoir votre courrier' };
  if (spf && apex) return { rank: 2, essential: true, label: 'Prouver que vos mails viennent bien de vous (SPF)' };
  if (t === 'TXT' && n.includes('._domainkey.')) return { rank: 3, essential: true, label: 'Signature de vos mails (DKIM)' };
  if (t === 'TXT' && n.startsWith('_dmarc.')) return { rank: 4, essential: true, label: 'Politique anti-usurpation (DMARC)' };
  if (spf) return { rank: 5, essential: true, label: 'Prouver que les mails du serveur viennent bien de lui (SPF du nom du serveur)' };
  if (t === 'CNAME' && /^(autoconfig|autodiscover)\./.test(n)) return { rank: 10, essential: false, label: 'Configuration automatique des logiciels de mail' };
  if (t === 'CNAME' && n.startsWith('mta-sts.')) return { rank: 11, essential: false, label: 'Sécurité du transport (MTA-STS)' };
  if (t === 'TXT' && n.startsWith('_mta-sts.')) return { rank: 12, essential: false, label: 'Sécurité du transport (MTA-STS)' };
  if (t === 'TXT' && n.startsWith('_smtp._tls.')) return { rank: 13, essential: false, label: 'Rapports sur la sécurité du transport (TLS-RPT)' };
  return { rank: 20, essential: false, label: `Autre enregistrement (${t})` };
}

function fields(r: DnsRecord, domain: string): DnsField[] {
  const t = r.type.toUpperCase();
  const name = field('Nom', relName(r.name, domain));
  const { priority, server } = splitMx(r.value);
  if (t === 'MX' && !priority) return [field('Type', t, false), name, field('Valeur', r.value.trim())];
  if (t === 'MX') {
    return [field('Type', t, false), name, field('Serveur', server), field('Priorité', priority, false)];
  }
  const label = t === 'A' || t === 'AAAA' ? 'Adresse IP' : t === 'CNAME' ? 'Cible' : 'Contenu';
  return [field('Type', t, false), name, field(label, t === 'CNAME' ? noDot(r.value) : r.value)];
}

// Indispensables (à faire d'abord, faits à la fin du groupe), puis recommandés ; DKIM numérotés « 1 sur N ».
export function dnsRows(records: DnsRecord[], domain: string): DnsRow[] {
  const dkim = records.filter((r) => kind(r, domain).rank === 3);
  const rows = records.map((r, i) => {
    const k = kind(r, domain);
    const label = k.rank === 3 && dkim.length > 1 ? `Signature de vos mails (DKIM, ${dkim.indexOf(r) + 1} sur ${dkim.length})` : k.label;
    return { row: { ...r, essential: k.essential, label, fields: fields(r, domain) }, rank: k.rank, i };
  });
  const group = (row: DnsRow) => (row.essential ? (row.ok ? 1 : 0) : 2);
  rows.sort((a, b) => group(a.row) - group(b.row) || a.rank - b.rank || a.i - b.i);
  return rows.map((x) => x.row);
}

// Fichier de zone (RFC 1035, format BIND) à importer chez le fournisseur : ces enregistrements seulement,
// sans SOA ni NS (refusés ou en conflit chez OVH, GoDaddy…). Cibles en nom complet avec point final (Cloudflare).
const fqdn = (s: string) => `${noDot(s)}.`;
// Chaînes de 255 octets au plus (UTF-8). Hors ASCII imprimable (contrôles, accents) : \DDD octet par octet,
// le fichier reste en ASCII et les chaînes recollées redonnent les octets exacts ; " et \ échappés.
const txt = (v: string) => {
  const bytes = new TextEncoder().encode(v);
  const parts: string[] = [];
  for (let i = 0; i < bytes.length || i === 0; i += 255) {
    let s = '';
    for (const b of bytes.subarray(i, i + 255))
      s += b < 0x20 || b > 0x7e ? `\\${String(b).padStart(3, '0')}` : b === 0x22 || b === 0x5c ? `\\${String.fromCharCode(b)}` : String.fromCharCode(b);
    parts.push(`"${s}"`);
  }
  return parts.join(' ');
};
export function zoneFile(domain: string, records: DnsRecord[]): string {
  const d = noDot(domain);
  const lines = [`; stalmail — enregistrements pour ${d}`, `$ORIGIN ${d}.`, '$TTL 3600'];
  for (const r of records) {
    const t = r.type.toUpperCase();
    let rdata = r.value.trim();
    if (t === 'TXT') rdata = txt(r.value);
    else if (t === 'MX') {
      // Sans priorité lisible : valeur brute, comme à l'écran.
      const { priority, server } = splitMx(rdata);
      if (priority) rdata = `${priority} ${fqdn(server)}`;
    } else if (t === 'CNAME') rdata = fqdn(rdata);
    // Commentaire lu par Cloudflare (« DNS uniquement », nuage gris), ignoré ailleurs.
    const cf = t === 'A' || t === 'AAAA' || t === 'CNAME' ? ' ; cf-proxied:false' : '';
    lines.push(`${fqdn(r.name)} 3600 IN ${t} ${rdata}${cf}`);
  }
  return `${lines.join('\n')}\n`;
}

// ---------- Bascule vers le nom du serveur ----------
// Le fragment ne part jamais au serveur : il ne change que le texte de l'écran du code, pas le comportement.
export const RESUME_HASH = '#suite';
export const resumeUrl = (host: string): string => `https://${host}/setup/${RESUME_HASH}`;
export const SWITCH_COUNTDOWN = 3;
// Le message « relancez la ligne » n'apparaît qu'après 2 minutes d'attente.
export const SWITCH_SLOW_MS = 2 * 60 * 1000;

// Sonde du signal de bascule (ready.svg) : prête après deux réussites consécutives espacées d'au moins 3 s.
export const READY_GAP_MS = 3000;
export function nextProbe(lastOk: number | null, ok: boolean, now: number): { lastOk: number | null; ready: boolean } {
  if (!ok) return { lastOk: null, ready: false };
  if (lastOk !== null && now - lastOk >= READY_GAP_MS) return { lastOk, ready: true };
  return { lastOk: lastOk ?? now, ready: false };
}

// Texte de l'écran de bascule. tls : le nom répond en HTTPS (certificat valide) ; slow : plus de 2 minutes d'attente.
export function switchView(o: { tls: boolean; ready: boolean; slow: boolean; left: number; host: string }): { status: string; hint: string } {
  if (o.ready) return { status: `Nouvelle adresse prête. Redirection dans ${o.left}…`, hint: '' };
  if (o.tls)
    return {
      status: 'Nouvelle adresse presque prête : fin de la mise en route…',
      hint: o.slow ? 'Toujours rien ? Si rien ne change d’ici 5 minutes, relancez la ligne dans le terminal.' : '',
    };
  return {
    status: 'Préparation de la nouvelle adresse…',
    hint: o.slow
      ? `Le certificat de sécurité de ${o.host} n’est pas encore prêt. Cela arrive si le nom vient d’être créé ou si le fournisseur de certificats limite les demandes. Patientez quelques minutes ; sinon relancez la ligne dans le terminal : elle vous dira ce qui bloque.`
      : '',
  };
}

// ---------- Fin : stalmail-web recréé sans l'assistant (wizard detach) ----------
// Signal : l'icône du webmail répond et /setup/probe.svg ne répond plus (404 hors assistant, Caddyfile setup-off).
// Avant detach, probe.svg répond ; pendant la recréation, rien ne répond. Sondes à partir de 5 s après /finish,
// deux signaux espacés de 3 s (nextProbe) avant la redirection.
export const FINISH_PROBE_DELAY_MS = 5000;
export const webAfterDetach = (iconOk: boolean, setupProbeOk: boolean): boolean => iconOk && !setupProbeOk;
