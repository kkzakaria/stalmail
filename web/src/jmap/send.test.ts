// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Invocation } from './client';
import type { Draft } from './compose';
import { deleteDraft, updateIdentity, SendRefused, undoSend, fromOf, inliner, loadIdentities, pickIdentity, saveDraft, sendDraft } from './send';

type Args = Record<string, any>;
type Res = Record<string, unknown> | ['error', Record<string, unknown>];

function fake(h: Record<string, (a: Args, id: string) => Res>) {
  const log: { method: string; args: Args; id: string }[] = [];
  return {
    log,
    calls: (m: string) => log.filter((l) => l.method === m),
    request: async (calls: Invocation[]) =>
      calls.map(([m, args, id]): Invocation => {
        log.push({ method: m, args: args as Args, id });
        const r = h[m](args as Args, id);
        return Array.isArray(r) ? [r[0], r[1], id] : [m, r, id];
      }),
  };
}
const ROLES = { drafts: 'dr', sent: 'se', inbox: 'in' };
const D: Draft = { from: { email: 'alice@x.fr' }, to: [{ email: 'bob@x.fr' }], cc: [], bcc: [{ email: 'c@x.fr' }], subject: 'S', html: '<p>h</p>', text: 'h', attachments: [], inline: [], inReplyTo: null, references: null };

describe('identités', () => {
  const list = [
    { id: 'p', name: 'alice@x.fr', email: 'postmaster@x.fr', replyTo: null, htmlSignature: '', textSignature: '' },
    { id: 'a', name: 'alice@x.fr', email: 'Alice@x.fr', replyTo: null, htmlSignature: '', textSignature: '' },
  ];
  it('chargement, choix par adresse de connexion, nom seulement s’il diffère de l’adresse', async () => {
    const c = fake({ 'Identity/get': () => ({ list }) });
    expect(await loadIdentities(c)).toEqual(list);
    expect(pickIdentity(list, 'alice@x.fr')?.id).toBe('a');
    expect(pickIdentity(list, 'autre@x.fr')?.id).toBe('p');
    expect(pickIdentity([], 'x')).toBeNull();
    expect(fromOf(list[1])).toEqual({ email: 'Alice@x.fr' });
    expect(fromOf({ ...list[1], name: 'Alice Martin' })).toEqual({ name: 'Alice Martin', email: 'Alice@x.fr' });
  });
});

describe('profil', () => {
  it('Identity/set : correctif sur l’identité ; un refus remonte', async () => {
    const c = fake({ 'Identity/set': () => ({ updated: { a: null } }) });
    await updateIdentity(c, 'a', { name: 'Alice Martin', replyTo: null });
    expect(c.calls('Identity/set')[0].args).toEqual({ update: { a: { name: 'Alice Martin', replyTo: null } } });
    const r = fake({ 'Identity/set': () => ({ notUpdated: { a: { type: 'invalidProperties' } } }) });
    await expect(updateIdentity(r, 'a', { name: 'x' })).rejects.toMatchObject({ type: 'invalidProperties' });
  });
});

describe('brouillons', () => {
  it('enregistrement : nouveau brouillon dans Brouillons, ancien détruit seulement ensuite', async () => {
    const c = fake({ 'Email/set': (a) => (a.create ? { created: { d: { id: 'n2' } } } : { destroyed: ['n1'] }) });
    expect(await saveDraft(c, ROLES, D, 'n1')).toBe('n2');
    const a = c.calls('Email/set')[0].args;
    expect(a).not.toHaveProperty('destroy');
    expect(c.calls('Email/set')[1].args).toEqual({ destroy: ['n1'] });
    expect(a.create.d).toMatchObject({ mailboxIds: { dr: true }, keywords: { $draft: true, $seen: true }, bcc: [{ email: 'c@x.fr' }] });
  });
  it('création refusée : l’ancien brouillon n’est pas touché', async () => {
    const c = fake({ 'Email/set': () => ({ notCreated: { d: { type: 'overQuota' } } }) });
    await expect(saveDraft(c, ROLES, D, 'n1')).rejects.toMatchObject({ type: 'overQuota' });
    expect(c.calls('Email/set')).toHaveLength(1);
  });
  it('un ancien brouillon déjà disparu ne fait pas échouer l’enregistrement', async () => {
    const c = fake({ 'Email/set': () => ({ created: { d: { id: 'n2' } }, notDestroyed: { n1: { type: 'notFound' } } }) });
    expect(await saveDraft(c, ROLES, D, 'n1')).toBe('n2');
  });
  it('suppression', async () => {
    const c = fake({ 'Email/set': () => ({ destroyed: ['n1'] }) });
    await deleteDraft(c, 'n1');
    expect(c.calls('Email/set')[0].args).toEqual({ destroy: ['n1'] });
  });
});

describe('envoi', () => {
  it('un lot : message (sans Cci), soumission avec enveloppe HOLDFOR, rangement dans Envoyés, brouillon détruit', async () => {
    const c = fake({
      'Email/set': () => ({ created: { m: { id: 'E' } }, destroyed: ['n1'] }),
      'EmailSubmission/set': () => ({ created: { s: { id: 'S', undoStatus: 'pending' } } }),
    });
    expect(await sendDraft(c, ROLES, 'id-a', D, 10, 'n1')).toEqual({ emailId: 'E', submissionId: 'S' });
    const e = c.calls('Email/set')[0].args;
    expect(e).not.toHaveProperty('destroy');
    expect(c.calls('Email/set')[1].args).toEqual({ destroy: ['n1'] });
    expect(e.create.m).not.toHaveProperty('bcc');
    expect(c.calls('EmailSubmission/set')[0].args).toEqual({
      create: { s: { identityId: 'id-a', emailId: '#m', envelope: { mailFrom: { email: 'alice@x.fr', parameters: { HOLDFOR: '10' } }, rcptTo: [{ email: 'bob@x.fr', parameters: null }, { email: 'c@x.fr', parameters: null }] } } },
      onSuccessUpdateEmail: { '#s': { 'mailboxIds/dr': null, 'mailboxIds/se': true, 'keywords/$draft': null } },
    });
  });
  it('soumission refusée : le message créé reste en Brouillons (seule copie serveur) et son identifiant remonte', async () => {
    const c = fake({
      'Email/set': () => ({ created: { m: { id: 'E' } }, destroyed: ['OLD'] }),
      'EmailSubmission/set': () => ({ notCreated: { s: { type: 'forbiddenFrom' } } }),
    });
    const err = await sendDraft(c, ROLES, 'id-a', D, 0, 'OLD').catch((e) => e);
    expect(err).toBeInstanceOf(SendRefused);
    expect(err).toMatchObject({ draftId: 'E', cause: { type: 'forbiddenFrom' } });
    expect(c.calls('Email/set').map((l) => l.args.destroy)).toEqual([undefined, ['OLD']]); // E jamais détruit
  });
  it('annulation trop tardive : erreur, le message reste dans Envoyés', async () => {
    const c = fake({ 'EmailSubmission/set': () => ({ notUpdated: { S: { type: 'cannotUnsend' } } }), 'Email/set': () => ({}) });
    await expect(undoSend(c, ROLES, { emailId: 'E', submissionId: 'S' }, D)).rejects.toMatchObject({ type: 'cannotUnsend' });
    expect(c.calls('Email/set')).toHaveLength(0);
  });
});

describe('annulation depuis le toast', () => {
  it('le brouillon remis en place garde ses Cci (réenregistré depuis le brouillon d’origine)', async () => {
    const c = fake({ 'EmailSubmission/set': () => ({ updated: { S: null } }), 'Email/set': (a) => (a.create ? { created: { d: { id: 'N' } } } : { updated: { E: null } }) });
    expect(await undoSend(c, ROLES, { emailId: 'E', submissionId: 'S' }, D)).toEqual({ id: 'N', saved: true });
    expect(c.calls('EmailSubmission/set')[0].args).toEqual({ update: { S: { undoStatus: 'canceled' } } });
    const [save, drop] = c.calls('Email/set').map((l) => l.args);
    expect(drop).toEqual({ destroy: ['E'] });
    expect(save.create.d.bcc).toEqual([{ email: 'c@x.fr' }]);
  });
});

describe('annulation : retour en Brouillons refusé', () => {
  it('soumission bien annulée : pas de « trop tard », le brouillon d’origine remplace le message resté dans Envoyés', async () => {
    const c = fake({ 'EmailSubmission/set': () => ({ updated: { S: null } }), 'Email/set': (a) => (a.create ? { created: { d: { id: 'N' } } } : { notUpdated: { E: { type: 'serverFail' } } }) });
    expect(await undoSend(c, ROLES, { emailId: 'E', submissionId: 'S' }, D)).toEqual({ id: 'N', saved: true });
    expect(c.calls('Email/set').at(-1)!.args.destroy).toEqual(['E']);
  });
});

describe('annulation : réenregistrement refusé', () => {
  it('l’éditeur rouvert devra réenregistrer (saved: false), sur le message remis en Brouillons', async () => {
    const c = fake({ 'EmailSubmission/set': () => ({ updated: { S: null } }), 'Email/set': (a) => (a.create ? { notCreated: { d: { type: 'overQuota' } } } : { updated: { E: null } }) });
    expect(await undoSend(c, ROLES, { emailId: 'E', submissionId: 'S' }, D)).toEqual({ id: 'E', saved: false });
  });
});

describe('images intégrées', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('data: non image ou mal formée : retirée sans téléversement ni erreur', async () => {
    const ups: Blob[] = [];
    const inline = inliner(async (b) => (ups.push(b), { blobId: 'B', type: b.type }));
    const r = await inline('<img src="data:text/html,<b>x</b>"><img src="data:image/png;base64,%%%"><img src="data:image/svg+xml,<svg/>">');
    expect(ups).toHaveLength(0);
    expect(r.inline).toHaveLength(0);
    expect(r.html).not.toContain('data:');
  });
  it('data: → cid:, téléversée une seule fois (même image, appels successifs)', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('fetch interdit par la CSP')));
    const ups: Blob[] = [];
    const inline = inliner(async (b) => (ups.push(b), { blobId: `B${ups.length}`, type: b.type }));
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    const first = await inline(`<p>a</p><img src="${png}"><img src="${png}"><img src="https://x.fr/y.png">`);
    expect(ups).toHaveLength(1);
    expect(first.inline).toHaveLength(1);
    expect(first.inline[0]).toMatchObject({ blobId: 'B1', type: 'image/png' });
    expect(ups[0].type).toBe('image/png');
    expect(ups[0].size).toBe(8); // octets décodés de iVBORw0KGgo=
    expect(first.html).not.toContain('data:');
    expect(first.html.match(/cid:/g)).toHaveLength(2);
    const again = await inline(`<img src="${png}">`);
    expect(ups).toHaveLength(1);
    expect(again.inline[0].cid).toBe(first.inline[0].cid);
  });
});
