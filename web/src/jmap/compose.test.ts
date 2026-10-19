// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  buildEmail,
  draftInit,
  keepInline,
  emailInit,
  envelopeFor,
  formatRecipients,
  forwardInit,
  htmlToText,
  parseRecipients,
  quoteOf,
  replyDraft,
  replyAllAdds,
  replyRecipients,
  replySubject,
  textToHtml,
  threadHeaders,
  type Draft,
} from './compose';
import type { FullEmail } from './mail';

const ME = 'alice@example.test';
const email = (over: Partial<FullEmail> = {}): FullEmail => ({
  id: 'e1', threadId: 't1', mailboxIds: { in: true }, keywords: {}, blobId: 'B', size: 10,
  subject: 'Projet', from: [{ name: 'Bob', email: 'bob@x.fr' }], to: [{ email: ME }, { name: 'Carla', email: 'carla@x.fr' }],
  cc: [{ email: 'dan@x.fr' }], bcc: null, replyTo: null, sentAt: '2026-10-05T08:00:00Z', receivedAt: '2026-10-05T08:00:00Z',
  preview: '', hasAttachment: false, messageId: ['m1@x.fr'], inReplyTo: null, references: ['m0@x.fr'],
  htmlBody: [{ partId: '1', blobId: 'b1', size: 1, name: null, type: 'text/plain', charset: null, disposition: null, cid: null }],
  textBody: [{ partId: '1', blobId: 'b1', size: 1, name: null, type: 'text/plain', charset: null, disposition: null, cid: null }],
  attachments: [], bodyValues: { '1': { value: 'Ligne 1\nLigne <2>', isTruncated: false } },
  ...over,
});
const draft = (over: Partial<Draft> = {}): Draft => ({
  from: { email: ME }, to: [{ email: 'bob@x.fr' }], cc: [], bcc: [], subject: 'S', html: '<p>h</p>', text: 'h',
  attachments: [], inline: [], inReplyTo: null, references: null, ...over,
});

describe('parseRecipients (spec §8.1)', () => {
  it('nom affiché avec une longue suite d\'espaces : temps linéaire (audit F3, ReDoS)', () => {
    const name = 'a' + '\u00a0'.repeat(50000) + 'b';
    const t0 = performance.now();
    const r = parseRecipients(`${name} <x@y.fr>, ${name}`);
    expect(performance.now() - t0).toBeLessThan(200);
    expect(r.valid).toEqual([{ name, email: 'x@y.fr' }]);
    expect(r.invalid).toHaveLength(1);
  });
  it('nom et adresse, adresse seule, séparateurs virgule et point-virgule, virgule entre guillemets', () => {
    expect(parseRecipients('Alice <a@x.fr>, b@y.fr; "Dupont, Jean" <j@z.fr>')).toEqual({
      valid: [{ name: 'Alice', email: 'a@x.fr' }, { email: 'b@y.fr' }, { name: 'Dupont, Jean', email: 'j@z.fr' }],
      invalid: [],
    });
  });
  it('adresses invalides signalées, vide ignoré', () => {
    expect(parseRecipients('foo, a@b, <x@y.fr, ok@z.fr,  ,')).toEqual({ valid: [{ email: 'ok@z.fr' }], invalid: ['foo', 'a@b', '<x@y.fr'] });
    expect(parseRecipients('   ')).toEqual({ valid: [], invalid: [] });
  });
  it('nom contenant < ou > : mis entre guillemets, relu à l’identique (issue #12)', () => {
    const list = [{ name: 'Service <ventes>', email: 'v@x.fr' }];
    expect(formatRecipients(list)).toBe('"Service <ventes>" <v@x.fr>');
    expect(parseRecipients(formatRecipients(list)).valid).toEqual(list);
  });
  it('aller-retour avec formatRecipients', () => {
    const list = [{ name: 'Dupont, Jean', email: 'j@z.fr' }, { email: 'b@y.fr' }];
    expect(parseRecipients(formatRecipients(list)).valid).toEqual(list);
  });
});

describe('réponses', () => {
  it('sujet : préfixes fusionnés', () => {
    expect(replySubject('Projet', 'reply')).toBe('Re: Projet');
    expect(replySubject('Re: RE: Projet', 'replyAll')).toBe('Re: Projet');
    expect(replySubject('TR : Projet', 'forward')).toBe('Fwd: Projet');
    expect(replySubject(null, 'reply')).toBe('Re: ');
  });
  it('destinataires : expéditeur, Reply-To prioritaire, répondre à tous sans soi ni doublon', () => {
    expect(replyRecipients(email(), 'reply', ME)).toEqual({ to: [{ name: 'Bob', email: 'bob@x.fr' }], cc: [] });
    expect(replyRecipients(email({ replyTo: [{ email: 'liste@x.fr' }] }), 'reply', ME).to).toEqual([{ email: 'liste@x.fr' }]);
    expect(replyRecipients(email({ cc: [{ email: 'BOB@x.fr' }, { email: 'dan@x.fr' }] }), 'replyAll', ME)).toEqual({
      to: [{ name: 'Bob', email: 'bob@x.fr' }],
      cc: [{ name: 'Carla', email: 'carla@x.fr' }, { email: 'dan@x.fr' }],
    });
  });
  it('réponse à son propre message : destinataires d’origine, sans soi (issue #12)', () => {
    const own = email({ from: [{ email: ME }], to: [{ email: 'bob@x.fr' }] });
    expect(replyRecipients(own, 'reply', ME).to).toEqual([{ email: 'bob@x.fr' }]);
    expect(replyRecipients(email({ from: [{ email: ME }], to: [{ email: 'ALICE@example.test' }, { email: 'bob@x.fr' }] }), 'reply', ME).to).toEqual([{ email: 'bob@x.fr' }]);
    expect(replyRecipients(email({ from: [{ email: ME }], to: [{ email: ME }] }), 'reply', ME).to).toEqual([{ email: ME }]); // note à soi-même
  });
  it('expéditeurs « moi et un autre » : réponse à l’autre seulement (issue #13)', () => {
    expect(replyRecipients(email({ from: [{ email: ME }, { email: 'chef@x.fr' }] }), 'reply', ME).to).toEqual([{ email: 'chef@x.fr' }]);
  });
  it('« Répondre à tous » proposé seulement s’il ajoute quelqu’un (issue #13)', () => {
    expect(replyAllAdds(email(), ME)).toBe(true); // Carla et Dan en plus de Bob
    expect(replyAllAdds(email({ to: [{ email: ME }], cc: null }), ME)).toBe(false);
    expect(replyAllAdds(email({ from: [{ email: ME }], to: [{ email: 'bob@x.fr' }, { email: 'carla@x.fr' }], cc: null }), ME)).toBe(false); // son propre message : « Répondre » vise déjà tout le monde
  });
  it('répondre à tous avec Reply-To : l’expéditeur d’origine reste en copie (issue #12)', () => {
    expect(replyRecipients(email({ replyTo: [{ email: 'liste@x.fr' }], cc: null }), 'replyAll', ME)).toEqual({
      to: [{ email: 'liste@x.fr' }],
      cc: [{ name: 'Bob', email: 'bob@x.fr' }, { name: 'Carla', email: 'carla@x.fr' }],
    });
  });
  it('en-têtes de fil : références cumulées, sans doublon (issue #12)', () => {
    expect(threadHeaders(email())).toEqual({ inReplyTo: ['m1@x.fr'], references: ['m0@x.fr', 'm1@x.fr'] });
    expect(threadHeaders(email({ references: ['m0@x.fr', 'm1@x.fr'] })).references).toEqual(['m0@x.fr', 'm1@x.fr']);
    expect(threadHeaders(email({ messageId: null }))).toEqual({ inReplyTo: null, references: null });
  });
});

describe('texte et citations', () => {
  it('textToHtml échappe et garde les sauts de ligne', () => expect(textToHtml('a <b>\nc & d')).toBe('a &lt;b&gt;<br>c &amp; d'));
  it('htmlToText : blocs et retours à la ligne', () => expect(htmlToText('<p>a</p><p>b<br>c</p><script>x</script>')).toBe('a\nb\nc'));
  it('citation de réponse : texte de l’original préfixé, HTML échappé', () => {
    const q = quoteOf(email(), 'reply', 'lun. 5 oct.');
    expect(q.text).toContain('Le lun. 5 oct., Bob a écrit :\n> Ligne 1\n> Ligne <2>');
    expect(q.html).toContain('Ligne &lt;2&gt;');
    expect(q.html).not.toContain('<2>');
  });
  it('citation de transfert : en-tête du message transféré', () => {
    const q = quoteOf(email(), 'forward', 'lun. 5 oct.');
    expect(q.text).toContain('---------- Message transféré ----------\nDe : Bob <bob@x.fr>');
  });
});

describe('buildEmail / envelopeFor', () => {
  it('texte + HTML : multipart/alternative ; champs vides omis', () => {
    const e = buildEmail(draft(), 'dr', false);
    expect(e.bodyStructure).toEqual({ type: 'multipart/alternative', subParts: [{ partId: 't', type: 'text/plain' }, { partId: 'h', type: 'text/html' }] });
    expect(e).not.toHaveProperty('cc');
    expect(e).not.toHaveProperty('bcc');
    expect(e).toMatchObject({ mailboxIds: { dr: true }, keywords: { $draft: true, $seen: true }, bodyValues: { t: { value: 'h' }, h: { value: '<p>h</p>' } } });
  });
  it('images intégrées → related ; pièces jointes → mixed ; fil', () => {
    const e = buildEmail(draft({ inline: [{ blobId: 'I', type: 'image/png', cid: 'c1@stalmail' }], attachments: [{ blobId: 'A', name: 'a.pdf', type: 'application/pdf', size: 3 }], inReplyTo: ['m1'], references: ['m0', 'm1'] }), 'dr', false);
    expect(e.bodyStructure).toEqual({
      type: 'multipart/mixed',
      subParts: [
        { type: 'multipart/related', subParts: [{ type: 'multipart/alternative', subParts: [{ partId: 't', type: 'text/plain' }, { partId: 'h', type: 'text/html' }] }, { blobId: 'I', type: 'image/png', disposition: 'inline', cid: 'c1@stalmail' }] },
        { blobId: 'A', type: 'application/pdf', name: 'a.pdf', disposition: 'attachment' },
      ],
    });
    expect(e).toMatchObject({ inReplyTo: ['m1'], references: ['m0', 'm1'] });
  });
  it('adresse de réponse du profil reprise ; absente si le profil n’en a pas', () => {
    expect(buildEmail(draft({ replyTo: [{ email: 'reponses@x.fr' }] }), 'dr', false).replyTo).toEqual([{ email: 'reponses@x.fr' }]);
    expect(buildEmail(draft({ replyTo: null }), 'dr', false)).not.toHaveProperty('replyTo');
  });
  it('Cci : gardé dans le brouillon, jamais dans le message envoyé', () => {
    const d = draft({ bcc: [{ email: 'secret@x.fr' }] });
    expect(buildEmail(d, 'dr', true).bcc).toEqual([{ email: 'secret@x.fr' }]);
    expect(buildEmail(d, 'dr', false)).not.toHaveProperty('bcc');
  });
  it('enveloppe : tous les destinataires une fois, HOLDFOR si délai', () => {
    const d = draft({ to: [{ email: 'Bob@x.fr' }], cc: [{ email: 'bob@x.fr' }], bcc: [{ email: 'secret@x.fr' }] });
    expect(envelopeFor(d, 10)).toEqual({
      mailFrom: { email: ME, parameters: { HOLDFOR: '10' } },
      rcptTo: [{ email: 'bob@x.fr', parameters: null }, { email: 'secret@x.fr', parameters: null }],
    });
    expect(envelopeFor(d, 0).mailFrom.parameters).toBeNull();
  });
});

describe('initialisations', () => {
  it('replyDraft : destinataires, sujet, texte + citation, en-têtes de fil', () => {
    const d = replyDraft(email(), 'replyAll', 'Merci !', { email: ME }, ME, 'lun. 5 oct.');
    expect(d).toMatchObject({ subject: 'Re: Projet', inReplyTo: ['m1@x.fr'], to: [{ name: 'Bob', email: 'bob@x.fr' }] });
    expect(d.cc.map((a) => a.email)).toEqual(['carla@x.fr', 'dan@x.fr']);
    expect(d.text.startsWith('Merci !\n\nLe lun. 5 oct., Bob a écrit :')).toBe(true);
    expect(d.html.startsWith('Merci !<br><br>')).toBe(true);
  });
  it('forwardInit : pièces jointes non intégrées reprises', () => {
    const att = (over: object) => ({ partId: null, blobId: 'X', size: 5, name: 'a.pdf', type: 'application/pdf', charset: null, disposition: 'attachment', cid: null, ...over });
    const init = forwardInit(email({ attachments: [att({}), att({ blobId: 'Y', disposition: 'inline', cid: 'c' })] }), 'lun. 5 oct.');
    expect(init).toMatchObject({ to: '', subject: 'Fwd: Projet', attachments: [{ blobId: 'X', name: 'a.pdf', type: 'application/pdf', size: 5 }] });
  });
  it('emailInit : brouillon rouvert (destinataires formatés, Cci, identifiant)', () => {
    const init = emailInit(email({ bcc: [{ email: 'secret@x.fr' }], htmlBody: [{ partId: '1', blobId: 'b', size: 1, name: null, type: 'text/html', charset: null, disposition: null, cid: null }], bodyValues: { '1': { value: '<p>x</p>', isTruncated: false } } }));
    expect(init).toMatchObject({ to: `${ME}, Carla <carla@x.fr>`, cc: 'dan@x.fr', bcc: 'secret@x.fr', html: '<p>x</p>', draftId: 'e1', inline: [] });
  });
  it('keepInline : garde les images du brouillon encore référencées en cid:, sans doublon', () => {
    const a = { blobId: 'A', type: 'image/png', cid: 'a@x' };
    const b = { blobId: 'B', type: 'image/png', cid: 'b@x' };
    expect(keepInline('<img src="cid:a@x">', [], [a, b])).toEqual([a]);
    expect(keepInline('<img src="cid:a@x">', [a], [a])).toEqual([a]);
    expect(keepInline('<p>x</p>', [b], [a])).toEqual([b]);
  });
  it('emailInit : images intégrées (cid sans <>) reprises ; draftInit garde d.inline', () => {
    const att = { partId: null, blobId: 'B1', size: 5, name: null, type: 'image/png', charset: null, disposition: 'inline', cid: '<logo@x>' };
    expect(emailInit(email({ attachments: [att, { ...att, blobId: 'B9', disposition: 'attachment', cid: 'z' }] })).inline).toEqual([{ blobId: 'B1', type: 'image/png', cid: 'logo@x' }]);
    const inline = [{ blobId: 'B2', type: 'image/png', cid: 'c2' }];
    expect(draftInit({ ...replyDraft(email({}), 'reply', 't', { email: ME }, ME, 'd'), inline }, 'id').inline).toEqual(inline);
  });
});
