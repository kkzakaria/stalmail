import { describe, expect, it } from 'vitest';
import { STEPS, codeInput, nextLabel, progress } from './steps';

describe('steps', () => {
  it('progress va de 0 à 100, en croissant', () => {
    expect(progress('welcome')).toBe(0);
    expect(progress('done')).toBe(100);
    const p = STEPS.map(progress);
    expect(p).toEqual([...p].sort((a, b) => a - b));
    expect(new Set(p).size).toBe(STEPS.length);
  });
  it('codeInput met en forme', () => {
    expect(codeInput('abcdeab')).toBe('ABCDE-AB');
    expect(codeInput('abc de-fghij kl')).toBe('ABCDE-FGHIJ');
    expect(codeInput('abcde')).toBe('ABCDE');
    expect(codeInput('')).toBe('');
  });
  it('nextLabel', () => {
    expect(nextLabel('checks')).toBe('Installer');
  });
});

import { pollGaveUp, ptrOk, suggestHostname } from './steps';
describe('helpers', () => {
  it('ptrOk ignore le point final et la casse', () => {
    expect(ptrOk('Mail.Exemple.fr.', 'mail.exemple.fr')).toBe(true);
    expect(ptrOk('autre.fr', 'mail.exemple.fr')).toBe(false);
    expect(ptrOk('', 'mail.exemple.fr')).toBe(false);
  });
  it('suggestHostname', () => {
    expect(suggestHostname(' exemple.fr ')).toBe('mail.exemple.fr');
    expect(suggestHostname('')).toBe('');
  });
  it('pollGaveUp après 5 minutes', () => {
    expect(pollGaveUp(null, 1e9)).toBe(false);
    expect(pollGaveUp(1000, 1000 + 299_000)).toBe(false);
    expect(pollGaveUp(1000, 1000 + 300_000)).toBe(true);
  });
});

import { localPartError, passwordError } from './steps';
describe('compte', () => {
  it('localPartError : même jeu de caractères qu’install.sh', () => {
    for (const ok of ['', 'marie', 'a.b+c', 'x_y-z%1']) expect(localPartError(ok)).toBe('');
    for (const ko of ['.marie', 'marie.', 'zoé', 'a b', "o'brien", 'a@b']) expect(localPartError(ko)).not.toBe('');
  });
  it('passwordError : longueur et confirmation', () => {
    expect(passwordError('', '')).toBe('');
    expect(passwordError('court', '')).toBe('');
    expect(passwordError('court', 'court')).toMatch(/12 caractères/);
    expect(passwordError('abcdefghijkl', 'abcdefghijkm')).toBe('Les deux mots de passe ne sont pas identiques.');
    expect(passwordError('abcdefghijkl', '')).toBe('');
    expect(passwordError('abcdefghijkl', 'abcdefghijkl')).toBe('');
    expect(passwordError("abcdef'ghijkl", '')).toMatch(/apostrophe/);
    expect(passwordError('a'.repeat(129), '')).toMatch(/128/);
    expect(passwordError('a'.repeat(128), 'a'.repeat(128))).toBe('');
  });
});

import { abbrev, dnsRows, relName, splitMx, type DnsRecord } from './steps';
describe('dns', () => {
  const D = 'locagesst.com';
  it('relName', () => {
    expect(relName('locagesst.com.', D)).toBe('@');
    expect(relName('mail.locagesst.com', D)).toBe('mail');
    expect(relName('v1._domainkey.LocageSST.com.', D)).toBe('v1._domainkey');
    expect(relName('mail.autre.fr.', D)).toBe('mail.autre.fr');
    expect(relName('xlocagesst.com', D)).toBe('xlocagesst.com');
  });
  it('splitMx', () => {
    expect(splitMx('10 mail.locagesst.com.')).toEqual({ priority: '10', server: 'mail.locagesst.com' });
    expect(splitMx('mail.x.fr')).toEqual({ priority: '', server: 'mail.x.fr' });
  });
  it('abbrev', () => {
    expect(abbrev('court')).toBe('court');
    const long = 'v=DKIM1; k=rsa; p=' + 'A'.repeat(300);
    expect(abbrev(long)).toHaveLength(60);
    expect(abbrev(long).endsWith('…')).toBe(true);
  });
  it('dnsRows : classement, ordre, libellés, valeur entière copiée', () => {
    const rsa = 'v=DKIM1; k=rsa; h=sha256; p=' + 'M'.repeat(300);
    const recs: DnsRecord[] = [
      { name: 'locagesst.com', type: 'MX', value: '10 mail.locagesst.com.', ok: false },
      { name: 'autoconfig.locagesst.com', type: 'CNAME', value: 'mail.locagesst.com.', ok: false },
      { name: 'mail.locagesst.com', type: 'TXT', value: 'v=spf1 a -all', ok: false },
      { name: 'v1-ed25519._domainkey.locagesst.com', type: 'TXT', value: 'v=DKIM1; k=ed25519; p=abc', ok: false },
      { name: 'v1-rsa._domainkey.locagesst.com', type: 'TXT', value: rsa, ok: false },
      { name: '_dmarc.locagesst.com', type: 'TXT', value: 'v=DMARC1; p=reject', ok: false },
      { name: '_smtp._tls.locagesst.com', type: 'TXT', value: 'v=TLSRPTv1; rua=mailto:a@b', ok: false },
      { name: 'locagesst.com', type: 'TXT', value: 'v=spf1 mx -all', ok: false },
      { name: 'x.locagesst.com', type: 'SRV', value: '0 1 993 mail', ok: false },
      { name: 'mail.locagesst.com', type: 'A', value: '203.0.113.7', ok: true },
    ];
    const rows = dnsRows(recs, D);
    expect(rows.map((r) => r.label)).toEqual([
      'Recevoir votre courrier',
      'Prouver que vos mails viennent bien de vous (SPF)',
      'Signature de vos mails (DKIM, 1 sur 2)',
      'Signature de vos mails (DKIM, 2 sur 2)',
      'Politique anti-usurpation (DMARC)',
      'Prouver que les mails du serveur viennent bien de lui (SPF du nom du serveur)',
      'Le nom de votre serveur',
      'Configuration automatique des logiciels de mail',
      'Rapports sur la sécurité du transport (TLS-RPT)',
      'Autre enregistrement (SRV)',
    ]);
    expect(rows.filter((r) => r.essential)).toHaveLength(7);
    expect(rows[0].fields.map((f) => [f.label, f.value])).toEqual([['Type', 'MX'], ['Nom', '@'], ['Serveur', 'mail.locagesst.com'], ['Priorité', '10']]);
    const k = rows[3].fields[2];
    expect(k.value).toBe(rsa);
    expect(k.shown).not.toBe(rsa);
    expect(rows[7].fields[2].value).toBe('mail.locagesst.com');
  });
});

import { zoneFile } from './steps';
describe('zoneFile', () => {
  const rsa = 'v=DKIM1; k=rsa; p=' + 'M'.repeat(400);
  const z = zoneFile('locagesst.com', [
    { name: 'mail.locagesst.com', type: 'A', value: '203.0.113.7', ok: true },
    { name: 'locagesst.com', type: 'MX', value: '10 mail.locagesst.com.', ok: false },
    { name: 'autoconfig.locagesst.com', type: 'CNAME', value: 'mail.locagesst.com', ok: false },
    { name: 'v1-rsa._domainkey.locagesst.com', type: 'TXT', value: rsa, ok: false },
    { name: '_x.locagesst.com', type: 'TXT', value: 'a"b\\c', ok: false },
  ]);
  const lines = z.trimEnd().split('\n');
  it('en-tête, pas de SOA ni NS', () => {
    expect(lines.slice(0, 3)).toEqual(['; stalmail — enregistrements pour locagesst.com', '$ORIGIN locagesst.com.', '$TTL 3600']);
    expect(z).not.toMatch(/\bIN (SOA|NS)\b/);
  });
  it('noms et cibles complets avec point final, cf-proxied', () => {
    expect(lines[3]).toBe('mail.locagesst.com. 3600 IN A 203.0.113.7 ; cf-proxied:false');
    expect(lines[4]).toBe('locagesst.com. 3600 IN MX 10 mail.locagesst.com.');
    expect(lines[5]).toBe('autoconfig.locagesst.com. 3600 IN CNAME mail.locagesst.com. ; cf-proxied:false');
  });
  it('TXT coupé en chaînes de 255 au plus, guillemets et barres échappés', () => {
    const chunks = lines[6].split(' IN TXT ')[1].match(/"[^"]*"/g)!;
    expect(chunks.length).toBe(2);
    expect(chunks.every((c) => c.length - 2 <= 255)).toBe(true);
    expect(chunks.map((c) => c.slice(1, -1)).join('')).toBe(rsa);
    expect(lines[6]).not.toMatch(/cf-proxied/);
    expect(lines[7]).toBe('_x.locagesst.com. 3600 IN TXT "a\\"b\\\\c"');
  });
});

describe('zoneFile : octets, contrôles, MX', () => {
  const line = (r: DnsRecord) => zoneFile('x.fr', [r]).trimEnd().split('\n')[3];
  const chunks = (l: string) => l.split(' IN TXT ')[1].match(/"(?:[^"\\]|\\.)*"/g)!;
  const bytesOf = (c: string) => c.slice(1, -1).replace(/\\\d{3}|\\./g, '_').length;
  it('coupe à 255 octets, accents en \\DDD, octets exacts une fois recollés', () => {
    const l = line({ name: 'x.fr', type: 'TXT', value: 'é'.repeat(200), ok: false }); // 400 octets
    const c = chunks(l);
    expect(c.map(bytesOf)).toEqual([255, 145]);
    const back = c.flatMap((s) => s.slice(1, -1).match(/\\\d{3}|\\.|./g)!.map((t) => (t.length === 4 ? Number(t.slice(1)) : t.at(-1)!.charCodeAt(0))));
    expect(new TextDecoder().decode(new Uint8Array(back))).toBe('é'.repeat(200));
    expect(l).not.toMatch(/[^\x20-\x7e]/);
    expect(l).toContain('\\195\\169');
  });
  it('caractères de contrôle en \\DDD', () => {
    expect(line({ name: 'x.fr', type: 'TXT', value: 'a\tb\u007f', ok: false })).toBe('x.fr. 3600 IN TXT "a\\009b\\127"');
  });
  it('MX sans priorité : valeur brute, à l’écran comme dans le fichier', () => {
    const r = { name: 'x.fr', type: 'MX', value: 'mail.x.fr.', ok: false };
    expect(line(r)).toBe('x.fr. 3600 IN MX mail.x.fr.');
    expect(dnsRows([r], 'x.fr')[0].fields.map((f) => [f.label, f.value])).toEqual([['Type', 'MX'], ['Nom', '@'], ['Valeur', 'mail.x.fr.']]);
  });
});

import { RESUME_HASH, nextProbe, resumeUrl, switchView } from './steps';
describe('bascule', () => {
  it('resumeUrl porte le fragment', () => {
    expect(resumeUrl('mail.x.fr')).toBe('https://mail.x.fr/setup/#suite');
    expect(RESUME_HASH).toBe('#suite');
  });
  it('nextProbe : deux réussites espacées de 3 s au moins, un échec remet à zéro', () => {
    let s = nextProbe(null, true, 1000);
    expect(s).toEqual({ lastOk: 1000, ready: false });
    expect(nextProbe(s.lastOk, true, 3999).ready).toBe(false);
    expect(nextProbe(s.lastOk, false, 4000)).toEqual({ lastOk: null, ready: false });
    s = nextProbe(s.lastOk, true, 4000);
    expect(s.ready).toBe(true);
  });
  it('switchView', () => {
    const base = { tls: false, ready: false, slow: false, left: 3, host: 'mail.x.fr' };
    expect(switchView(base)).toEqual({ status: 'Préparation de la nouvelle adresse…', hint: '' });
    expect(switchView({ ...base, slow: true }).hint).toMatch(/^Le certificat de sécurité de mail\.x\.fr n’est pas encore prêt/);
    expect(switchView({ ...base, tls: true }).status).toMatch(/presque prête/);
    expect(switchView({ ...base, tls: true, slow: true }).hint).toMatch(/^Toujours rien \?/);
    expect(switchView({ ...base, tls: true, ready: true, slow: true, left: 2 })).toEqual({ status: 'Nouvelle adresse prête. Redirection dans 2…', hint: '' });
  });
});

import { webAfterDetach } from './steps';
describe('fin', () => {
  it('webAfterDetach : webmail servi sans l’assistant seulement', () => {
    expect(webAfterDetach(true, false)).toBe(true); // après detach
    expect(webAfterDetach(true, true)).toBe(false); // assistant encore servi
    expect(webAfterDetach(false, false)).toBe(false); // recréation en cours
  });
});
