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

// Soumission authentifiée (465, comme un vrai client) : un envoi anonyme depuis un domaine fictif est classé en « Indésirables » par le filtre anti-spam.
// Le mot de passe passe par l'environnement du processus, jamais par argv.
export function sendMail(to: string, subject: string) {
  execFileSync('python3', ['-c', [
    'import os, smtplib, ssl, sys',
    'from email.message import EmailMessage',
    'm = EmailMessage(); m["From"] = os.environ["E2E_ALICE_EMAIL"]; m["To"] = sys.argv[1]; m["Subject"] = sys.argv[2]; m.set_content("e2e")',
    'c = ssl.create_default_context(); c.check_hostname = False; c.verify_mode = ssl.CERT_NONE',
    's = smtplib.SMTP_SSL("127.0.0.1", 465, timeout=10, context=c)',
    's.user = os.environ["E2E_ALICE_EMAIL"]; s.password = os.environ["E2E_ALICE_PASSWORD"]; s.auth("PLAIN", s.auth_plain)',
    's.send_message(m); s.quit()',
  ].join('\n'), to, subject], { stdio: 'pipe' });
}
