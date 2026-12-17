import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { expect, type Page } from '@playwright/test';

export const env = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`variable ${name} manquante (lancer via tests/e2e-web.sh)`);
  return v;
};

// TOTP RFC 6238 (SHA-1, 6 chiffres, 30 s) pour le compte de test.
export function totp(secretBase32: string, t = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bits = [...secretBase32].map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(t / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto('/');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByRole('button', { name: 'Suivant' }).click();
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

export async function expectInbox(page: Page) {
  await expect(page.getByRole('heading', { name: 'Boîte de réception' })).toBeVisible();
}

export const messages = (page: Page) => page.getByRole('listbox', { name: 'Messages' });
export const row = (page: Page, subject: string) => messages(page).getByRole('option').filter({ hasText: subject });

export async function logout(page: Page) {
  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await page.getByRole('button', { name: 'Se déconnecter de cet appareil' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Se déconnecter' }).click();
}

export interface MailOptions { html?: string; messageId?: string; inReplyTo?: string; attachment?: { name: string; content: string } }

// Soumission authentifiée (465, comme un vrai client) : un envoi anonyme depuis un domaine fictif est classé en « Indésirables » par le filtre anti-spam.
// Message-ID et Date toujours présents, comme un vrai client : Stalwart écarte une réponse sans Message-ID rattachée à un fil.
// `as` : expéditeur et compte SMTP (alice par défaut). Adresse et mot de passe passent par l'environnement du processus, jamais par argv.
export function sendMail(to: string, subject: string, opts: MailOptions = {}, as?: { email: string; password: string }) {
  execFileSync('python3', ['-c', [
    'import email.utils, json, os, smtplib, ssl, sys',
    'from email.message import EmailMessage',
    'o = json.loads(sys.argv[3])',
    'm = EmailMessage(); m["From"] = os.environ["E2E_FROM_EMAIL"]; m["To"] = sys.argv[1]; m["Subject"] = sys.argv[2]',
    'm["Date"] = email.utils.formatdate(localtime=True)',
    'm["Message-ID"] = "<" + o["messageId"] + ">" if o.get("messageId") else email.utils.make_msgid(domain="e2e.test")',
    'if o.get("inReplyTo"): m["In-Reply-To"] = "<" + o["inReplyTo"] + ">"; m["References"] = "<" + o["inReplyTo"] + ">"',
    'm.set_content("e2e")',
    'if o.get("html"): m.add_alternative(o["html"], subtype="html")',
    'if o.get("attachment"): a = o["attachment"]; m.add_attachment(a["content"].encode(), maintype="application", subtype="octet-stream", filename=a["name"])',
    'c = ssl.create_default_context(); c.check_hostname = False; c.verify_mode = ssl.CERT_NONE',
    's = smtplib.SMTP_SSL("127.0.0.1", 465, timeout=10, context=c)',
    's.user = os.environ["E2E_FROM_EMAIL"]; s.password = os.environ["E2E_FROM_PASSWORD"]; s.auth("PLAIN", s.auth_plain)',
    's.send_message(m); s.quit()',
  ].join('\n'), to, subject, JSON.stringify(opts)], {
    stdio: 'pipe',
    env: { ...process.env, E2E_FROM_EMAIL: as?.email ?? env('E2E_ALICE_EMAIL'), E2E_FROM_PASSWORD: as?.password ?? env('E2E_ALICE_PASSWORD') },
  });
}

// Message GTUBE reçu par SMTP anonyme sur le port 25 publié (la soumission authentifiée n'est pas notée par le filtre anti-spam) : classé en « Indésirables ».
export function sendSpam(to: string, subject: string) {
  execFileSync('python3', ['-c', [
    'import email.utils, smtplib, sys',
    'from email.message import EmailMessage',
    'm = EmailMessage(); m["From"] = "spam@external.test"; m["To"] = sys.argv[1]; m["Subject"] = sys.argv[2]',
    'm["Date"] = email.utils.formatdate(localtime=True); m["Message-ID"] = email.utils.make_msgid(domain="external.test")',
    'm.set_content("XJS*C4JDBQADN1.NSBN3*2IDNEN*GTUBE-STANDARD-ANTI-UBE-TEST-EMAIL*C.34X")',
    's = smtplib.SMTP("127.0.0.1", 25, timeout=10); s.send_message(m); s.quit()',
  ].join('\n'), to, subject], { stdio: 'pipe' });
}

// Message ordinaire d'un domaine tiers, reçu par SMTP anonyme sur le port 25 (modèle de sendSpam, sans GTUBE).
export function sendFromDomain(to: string, subject: string, from: string) {
  execFileSync('python3', ['-c', [
    'import email.utils, smtplib, sys',
    'from email.message import EmailMessage',
    'm = EmailMessage(); m["From"] = sys.argv[3]; m["To"] = sys.argv[1]; m["Subject"] = sys.argv[2]',
    'm["Date"] = email.utils.formatdate(localtime=True); m["Message-ID"] = email.utils.make_msgid(domain="external.test")',
    'm.set_content("e2e")',
    's = smtplib.SMTP("127.0.0.1", 25, timeout=10); s.send_message(m); s.quit()',
  ].join('\n'), to, subject, from], { stdio: 'pipe' });
}

// Vérifications côté serveur : JMAP en Basic (alice par défaut, ou `as`) sur l'API locale publiée par install.sh.
type Call = [string, Record<string, unknown>, string];
export async function jmap(calls: Call[], as?: { email: string; password: string }): Promise<[string, Record<string, any>, string][]> {
  const api = process.env.E2E_API_URL ?? 'http://127.0.0.1:18080';
  const { email, password } = as ?? { email: env('E2E_ALICE_EMAIL'), password: env('E2E_ALICE_PASSWORD') };
  const auth = 'Basic ' + Buffer.from(`${email}:${password}`).toString('base64');
  const session = await (await fetch(`${api}/jmap/session`, { headers: { Authorization: auth } })).json();
  const accountId = session.primaryAccounts['urn:ietf:params:jmap:mail'];
  const r = await fetch(`${api}/jmap/`, {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission', 'urn:ietf:params:jmap:contacts', 'urn:ietf:params:jmap:calendars', 'urn:ietf:params:jmap:calendars:parse', 'urn:stalwart:jmap', 'urn:ietf:params:jmap:vacationresponse', 'urn:ietf:params:jmap:sieve'], methodCalls: calls.map(([m, a, id]) => [m, { accountId, ...a }, id]) }),
  });
  return (await r.json()).methodResponses;
}

export interface ServerEmail { id: string; threadId: string; subject: string; mailboxIds: Record<string, boolean>; keywords: Record<string, boolean>; hasAttachment: boolean }
export async function emailsBySubject(subject: string, as?: { email: string; password: string }): Promise<ServerEmail[]> {
  const r = await jmap([
    ['Email/query', { filter: { subject } }, 'q'],
    ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['id', 'threadId', 'subject', 'mailboxIds', 'keywords', 'hasAttachment'] }, 'g'],
  ], as);
  return r[1][1].list;
}

export async function roleId(role: string): Promise<string | undefined> {
  const r = await jmap([['Mailbox/query', { filter: { role } }, 'q']]);
  return r[0][1].ids[0];
}

// Téléverse un blob (compte principal d'alice, Basic) et renvoie son blobId.
export async function uploadBlob(type: string, content: string): Promise<string> {
  const api = process.env.E2E_API_URL ?? 'http://127.0.0.1:18080';
  const auth = 'Basic ' + Buffer.from(`${env('E2E_ALICE_EMAIL')}:${env('E2E_ALICE_PASSWORD')}`).toString('base64');
  const session = await (await fetch(`${api}/jmap/session`, { headers: { Authorization: auth } })).json();
  const accountId = session.primaryAccounts['urn:ietf:params:jmap:mail'];
  const r = await fetch(`${api}/jmap/upload/${accountId}/`, { method: 'POST', headers: { Authorization: auth, 'Content-Type': type }, body: content });
  return (await r.json()).blobId;
}
