# Plan 4b — Rédaction : éditeur, envoi annulable, brouillons, réponses — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Écrire et envoyer du courrier depuis le webmail : éditeur du design (destinataires, mise en forme, pièces jointes, images intégrées, signature), brouillons enregistrés automatiquement, envoi avec « Annuler » pendant un délai, réponse rapide dans le lecteur, répondre à tous, transférer, raccourcis `c` et Ctrl+Entrée.

**Architecture:** Deux modules JMAP sans interface, testés sans navigateur : `jmap/compose.ts` (fonctions pures : destinataires, réponses, citations, structure MIME, enveloppe) et `jmap/send.ts` (identités, brouillons, envoi, annulation, images intégrées). L'envoi est différé **côté serveur** (extension SMTP `FUTURERELEASE`, paramètre `HOLDFOR` de l'enveloppe) : « Annuler » passe la soumission en `undoStatus: canceled` et remet le message en Brouillons, même si l'onglet a été fermé entre-temps. L'éditeur est un portage du `Composer` de `design/mail-views.jsx` ; tout HTML injecté dans la zone d'édition (citation, signature, brouillon rouvert, collage) passe par `sanitizeEmailHtml`.

**Tech Stack:** React 19, TypeScript 7, Vite 8, Vitest 5 (+ jsdom), Playwright (Chromium), Stalwart `v0.16.24`.

**Spec:** `docs/superpowers/specs/2026-09-30-stalmail-design.md` (rév. 6) — §6 (correspondance : Envoi, Annulation d'envoi, Signature), §7.3 (Rédaction), §7.4 (réglage « annulation d'envoi » : stockage seulement), §8.1 (Composer : parsing des destinataires), §8.2 (scénarios 3 et 6).

**Découpage du plan 4** : 4a Lecture (livré) · **4b Rédaction** (ce plan) · 4c Finition (Réglages dont délai d'annulation et signature, Aide, PWA, polices, performance, release GHCR, comptes partagés, notifications ; issue #10).

## Sources vérifiées pour ce plan (règle : documentation d'abord, puis confirmation)

Le serveur de documentation (context7) est indisponible pendant la rédaction ; la documentation de Stalwart renvoie au standard pour l'envoi JMAP. Références : RFC 8621 (JMAP Mail : `Email/set`, `EmailSubmission`, `Identity`), RFC 8620 §6.1 (téléversement), RFC 4865 (`FUTURERELEASE`). Confirmations sur le Stalwart de dev (`compose.dev.yml`), le 2026-10-05 :

| Comportement | Documentation | Confirmation |
|---|---|---|
| Capacité `urn:ietf:params:jmap:submission` ; `maxDelayedSend` 2592000 ; `submissionExtensions` contient `FUTURERELEASE` | RFC 8621 §1.3.2, §7 | session de dev |
| `maxSizeUpload` 50 000 000 dans `urn:ietf:params:jmap:core` | RFC 8620 §2 | session de dev |
| Téléversement : `POST` du contenu brut sur `uploadUrl` (`{accountId}`) → `{blobId, type, size}` | RFC 8620 §6.1 | PNG et PDF téléversés |
| `Identity/get` : une identité par adresse (adresse principale et alias), `name` vaut l'adresse par défaut, signatures vides | RFC 8621 §6 | 3 identités pour alice (alice, postmaster, abuse) |
| `Email/set` `create` avec `bodyStructure` (`multipart/mixed` › `related` › `alternative`) et `bodyValues` ; image `disposition: inline` + `cid` ; pièce jointe `attachment` | RFC 8621 §4.6 | brouillon créé, `attachments` relus avec `cid` et `disposition` |
| `Message-ID` attribué par le serveur à un `Email/set create` sans `messageId` | RFC 8621 §4.6 | `messageId: ["…@mail.example.test"]` (question laissée ouverte au plan 4a : réglée) |
| Un champ d'adresses à `null` (`"cc": null`) est **refusé** (`invalidProperties`) : omettre la propriété | RFC 8621 §4.1.2 | `notCreated … properties: ["cc"]` |
| Un `Email` est immuable hors `mailboxIds`/`keywords` : modifier un brouillon = créer le nouveau et détruire l'ancien dans le même `Email/set` | RFC 8621 §4.6 | `update {subject}` → `invalidProperties` ; `create` + `destroy` → OK |
| `EmailSubmission/set` `create {identityId, emailId: "#m"}` dans le même lot que l'`Email/set` ; `onSuccessUpdateEmail {"#s": {mailboxIds/<brouillons>: null, mailboxIds/<envoyés>: true, keywords/$draft: null}}` | RFC 8621 §7.5 | message reçu, copie dans Envoyés sans `$draft` |
| Enveloppe explicite `{mailFrom, rcptTo}` : les destinataires de `rcptTo` reçoivent le message ; aucun en-tête `Bcc` n'est produit | RFC 8621 §7 | envoi à un alias via `rcptTo` seul, `bcc` absent à la réception |
| Envoi différé : `mailFrom.parameters {HOLDFOR: "<s>"}` → `undoStatus: pending`, `sendAt` = maintenant + délai ; `update {undoStatus: "canceled"}` → rien n'est livré | RFC 4865, RFC 8621 §7 | soumissions annulées à 30 s et 20 s : 0 livraison après le délai |
| Annuler après `onSuccessUpdateEmail` : la copie est déjà dans Envoyés ; la remettre en Brouillons (`mailboxIds`, `$draft`) | RFC 8621 §7.5 | annulation + retour en Brouillons → message absent de la réception et d'Envoyés |
| Limite d'arrivée par défaut : `MtaInboundThrottle` « Sender address to recipient throttle », 25 messages/heure par domaine expéditeur + destinataire (puis 452) ; une modification est prise en compte au redémarrage | stalw.art *MTA › Rate limits* (pas de valeur par défaut documentée) | lu sur l'installation ; 30 + 30 envois acceptés après désactivation et redémarrage |
| Le flux d'évènements ne notifie que les changements postérieurs à l'abonnement : un message livré pendant l'ouverture du flux n'est jamais signalé | RFC 8620 §7.3 | trace Playwright de la vérification de ce plan |
| Réponse avec `inReplyTo` / `references` = `messageId` de l'original : même `threadId` | RFC 8621 §3 | réponse rattachée au fil « Devis projet » |

## Écarts à la spec (à valider par l'utilisateur avant exécution ; la tâche 5 met la spec à jour)

1. **Annulation d'envoi côté serveur** (au lieu d'un « délai client avant `EmailSubmission/set` ») : soumission immédiate avec `HOLDFOR` ; « Annuler » = `undoStatus: canceled` + retour en Brouillons + réouverture de l'éditeur. Le message part même si l'onglet est fermé pendant le délai. Délai par défaut **10 s** ; valeurs 0 / 10 / 30 lues dans `localStorage` `stalmail.sendDelay` (l'écran de réglage arrive au plan 4c). À 0 : envoi immédiat, pas de « Annuler ».
2. **Cci** : uniquement dans l'enveloppe à l'envoi (aucun en-tête `Bcc`, ni dans le message reçu ni dans la copie Envoyés) ; conservé dans les brouillons.
3. **Réponse rapide** dans le lecteur (zone de texte simple, comme le design) pour « Répondre » et « Répondre à tous », avec un bouton « Ouvrir dans l’éditeur » ; **« Transférer » ouvre l'éditeur complet** (il faut saisir des destinataires).
4. **Citation construite depuis le texte de l'original** (pas son HTML) : sûre, sans ressource distante.
5. **Transfert** : reprend les pièces jointes (non intégrées) de l'original.
6. **Ouvrir un brouillon** depuis le dossier Brouillons ouvre l'éditeur, pas le lecteur.
7. **Expéditeur** : identité dont l'adresse est l'adresse de connexion (sinon la première) ; nom affiché seulement s'il diffère de l'adresse ; signature de l'identité si elle existe (édition au plan 4c), sinon nom + adresse comme le design.
8. **Retirés du design** : IA (« Générer un brouillon », « Améliorer », suggestions), menu « Options d'envoi » (déjà retiré par la spec §2), sélection de l'expéditeur.
9. **Boutons « Cc » / « Cci » hors de l'ordre de tabulation** : parcours clavier À → Objet → corps (les boutons restent cliquables).
10. **Push : rattrapage à chaque connexion**, y compris la première (la spec §6 dit « après toute tentative précédente ») : un message livré pendant l'ouverture du flux d'évènements n'est pas notifié par Stalwart, la liste restait alors sans lui. Constaté en vérifiant ce plan (trace Playwright : flux ouvert à 41,984 s, mail livré à 41,994 s, aucune synchronisation ensuite).

## Global Constraints

- Runtime web inchangé : `react`, `react-dom`, `dompurify@3.4.16`. Aucune nouvelle dépendance.
- JMAP : `using` inclut `urn:ietf:params:jmap:submission` ; ne jamais envoyer un champ d'adresses à `null` (omettre la propriété) ; un brouillon modifié = `create` du nouveau + `destroy` de l'ancien dans le même `Email/set`.
- Brouillons : boîte de rôle `drafts`, mots-clés `$draft` et `$seen`. Envoi : `onSuccessUpdateEmail` retire la boîte `drafts` et `$draft`, ajoute la boîte `sent`.
- Envoi différé : `envelope.mailFrom.parameters = { HOLDFOR: "<délai>" }` si délai > 0, sinon `null` ; `rcptTo` = À + Cc + Cci, adresses en minuscules, sans doublon. Délais autorisés : `0`, `10`, `30` (clé `localStorage` `stalmail.sendDelay`, défaut `10`).
- Tout HTML inséré dans la zone d'édition (citation, signature, brouillon rouvert, collage) passe par `sanitizeEmailHtml(html, { allowRemote: false, cid: () => undefined })`.
- Enregistrement automatique du brouillon : 1500 ms après la dernière modification ; un seul enregistrement à la fois (file).
- Toutes les chaînes UI en français dans `web/src/strings.ts` ; boutons à icône seule avec `aria-label`.
- Toute tâche se termine par `cd web && npm run build && npm test` vert ; les tâches 3 à 5 aussi par `bash tests/e2e-web.sh` vert (installation localhost ; ports 25/80/443/465/993/4190/8443/18080 libres ; le Stalwart de dev de `compose.dev.yml` n'utilise que 8080 et 2525).

## Review Focus

- **Fermer l'onglet pendant le délai d'annulation** : le message part quand même (envoi côté serveur) ; « Annuler » après la fin du délai → message « Trop tard », rien n'est cassé — tâches 2 (unitaire `cancelSend`) et 3 (Playwright, annulation).
- **Brouillon modifié vite puis envoyé** : aucun brouillon orphelin ni doublon (file d'enregistrement, `destroy` de l'ancien à chaque enregistrement et à l'envoi) — tâches 2 et 3.
- **HTML hostile dans un brouillon rouvert ou collé** (`<img onerror>`, `<script>`) : rien ne s'exécute dans la page — tâche 3 (assainissement avant insertion).
- **Répondre à son propre message** et **Répondre à tous** : pas de doublon, l'utilisateur n'est pas destinataire de sa réponse — tâche 1 (unitaire `replyRecipients`).
- **Cci** : jamais visible des destinataires — tâche 1 (unitaire `buildEmail`, pas de `bcc` à l'envoi) et vérification serveur du chapitre Sources.

---

## Structure des fichiers

| Fichier | Rôle |
|---|---|
| `web/src/jmap/mail.ts` | `FullEmail` + `bcc`, `inReplyTo`, `references` (et `BODY_PROPS`). |
| `web/src/jmap/compose.ts` (+ `.test.ts`) | Destinataires, sujets, réponses, citations, `buildEmail`, `envelopeFor`, initialisations de l'éditeur. |
| `web/src/jmap/client.ts` (+ `.test.ts`) | Capacité `submission`, `maxSizeUpload`, `upload`. |
| `web/src/jmap/send.ts` (+ `.test.ts`) | Identités, brouillons, envoi différé, annulation, images intégrées. |
| `web/src/app/useSend.ts` | Envoi depuis l'interface : délai, toast « Annuler », réouverture. |
| `web/src/app/useToast.ts` | Durée de toast paramétrable. |
| `web/src/ui/Composer.tsx` | Éditeur (portage du design). |
| `web/src/ui/Reader.tsx` | Barre de réponse, réponse rapide, transfert. |
| `web/src/ui/Sidebar.tsx`, `web/src/app/MailApp.tsx`, `web/src/app/useShortcuts.ts` | Bouton « Nouveau message », bouton flottant, `c`, ouverture des brouillons. |
| `web/src/strings.ts`, `web/src/mail.css` | Chaînes et styles ajoutés. |
| `web/e2e/helpers.ts`, `web/e2e/compose.spec.ts`, `web/e2e/reply.spec.ts`, `web/e2e/keyboard.spec.ts` | Scénarios 3 et 6. |
| `docs/superpowers/specs/2026-09-30-stalmail-design.md`, `CHANGELOG.md`, `README.md` | Tâche 5. |

---

### Task 1: `jmap/compose.ts` — destinataires, réponses, citations, structure MIME

**Files:**
- Create: `web/src/jmap/compose.ts`, `web/src/jmap/compose.test.ts`
- Modify: `web/src/jmap/mail.ts`, `web/src/strings.ts`

**Interfaces:**
- Consumes : `Address`, `FullEmail`, `BodyPart` (`jmap/mail.ts`) ; `t` (`strings.ts`).
- Produces (tâches 2 à 4) :
  - `FullEmail` gagne `bcc: Address[] | null`, `inReplyTo: string[] | null`, `references: string[] | null` (et `BODY_PROPS` les demande).
  - Types : `Recipients {valid, invalid}`, `ReplyMode = 'reply' | 'replyAll' | 'forward'`, `Attachment {blobId, name, type, size}`, `Inline {blobId, type, cid}`, `Draft {from, to, cc, bcc, subject, html, text, attachments, inline, inReplyTo, references}`, `ComposeInit {to, cc, bcc, subject, html, attachments, inReplyTo, references, draftId?}`.
  - `parseRecipients(text)`, `formatAddress(a)`, `formatRecipients(list)`, `replySubject(subject, mode)`, `replyRecipients(email, mode, me)`, `threadHeaders(email)`, `textToHtml(text)`, `htmlToText(html)`, `bodyText(email)`, `quoteOf(email, mode, date)`, `buildEmail(draft, mailboxId, forDraft)`, `envelopeFor(draft, delay)`, `replyDraft(email, mode, text, from, me, date)`, `replyInit(email, mode, text, me, date)`, `forwardInit(email, date)`, `draftInit(draft, draftId)`, `emailInit(email)`.

- [ ] **Step 1: Propriétés du message complet**

Dans `web/src/jmap/mail.ts`, interface `FullEmail` : ajouter après `cc: Address[] | null;` la ligne `bcc: Address[] | null;`, et après `messageId: string[] | null;` les lignes `inReplyTo: string[] | null;` et `references: string[] | null;`. Remplacer la constante `BODY_PROPS` par :

```ts
export const BODY_PROPS = [...LIST_PROPS, 'cc', 'bcc', 'replyTo', 'sentAt', 'blobId', 'size', 'messageId', 'inReplyTo', 'references', 'htmlBody', 'textBody', 'attachments', 'bodyValues'];
```

- [ ] **Step 2: Chaînes**

Dans `web/src/strings.ts`, ajouter à `t` (après `swipe`) :

```ts
  compose: {
    new: 'Nouveau message',
    dialog: 'Rédaction',
    to: 'À',
    cc: 'Cc',
    bcc: 'Cci',
    subject: 'Objet',
    body: 'Corps du message',
    placeholder: 'Écrivez votre message…',
    addCc: 'Ajouter des destinataires en copie',
    addBcc: 'Ajouter des destinataires en copie cachée',
    removeCc: 'Retirer la copie',
    removeBcc: 'Retirer la copie cachée',
    send: 'Envoyer',
    format: 'Options de mise en forme',
    attach: 'Joindre un fichier',
    link: 'Insérer un lien',
    linkPrompt: 'Adresse du lien (https://…)',
    emoji: 'Émoji',
    image: 'Insérer une image',
    signature: 'Signature',
    discard: 'Supprimer le brouillon',
    minimize: 'Réduire',
    expand: 'Agrandir',
    fullscreen: 'Plein écran',
    shrink: 'Quitter le plein écran',
    close: 'Fermer',
    undo: 'Annuler la frappe',
    redo: 'Rétablir',
    font: 'Police',
    size: 'Taille du texte',
    sizes: ['Petit', 'Normal', 'Grand', 'Très grand'],
    bold: 'Gras',
    italic: 'Italique',
    underline: 'Souligné',
    color: 'Couleur du texte',
    align: 'Alignement',
    alignLeft: 'Aligner à gauche',
    alignCenter: 'Centrer',
    alignRight: 'Aligner à droite',
    listNumber: 'Liste numérotée',
    listBullet: 'Liste à puces',
    outdent: 'Diminuer le retrait',
    indent: 'Augmenter le retrait',
    removeAttachment: (name: string) => `Retirer ${name}`,
    uploading: 'Envoi des fichiers…',
    tooBig: (name: string) => `${name} dépasse la taille maximale autorisée.`,
    uploadFailed: (name: string) => `Impossible de joindre ${name}.`,
    invalid: (list: string) => `Adresse non valide : ${list}`,
    noRecipient: 'Ajoutez au moins un destinataire.',
    sent: 'Message envoyé',
    sending: (s: number) => `Message programmé — envoi dans ${s} s`,
    tooLate: 'Trop tard : le message est déjà parti.',
    failed: 'L’envoi a échoué. Le brouillon est conservé.',
    draftSaved: 'Brouillon enregistré',
    fwdHeader: '---------- Message transféré ----------',
    fromLabel: 'De :',
    dateLabel: 'Date :',
    subjectLabel: 'Objet :',
    toLabel: 'À :',
    wrote: (date: string, who: string) => `Le ${date}, ${who} a écrit :`,
    reply: (who: string) => `Répondre à ${who}…`,
    replyAll: 'Répondre à tous',
    forward: 'Transférer',
    replyTitle: 'Répondre à',
    replyAllTitle: 'Répondre à tous',
    yourReply: 'Votre réponse',
    openEditor: 'Ouvrir dans l’éditeur',
    cancelReply: 'Fermer la réponse',
  },
```

- [ ] **Step 3: Tests (rouges)**

`web/src/jmap/compose.test.ts` :

```ts
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  buildEmail,
  emailInit,
  envelopeFor,
  formatRecipients,
  forwardInit,
  htmlToText,
  parseRecipients,
  quoteOf,
  replyDraft,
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
  it('réponse à son propre message : destinataires d’origine', () => {
    const own = email({ from: [{ email: ME }], to: [{ email: 'bob@x.fr' }] });
    expect(replyRecipients(own, 'reply', ME).to).toEqual([{ email: 'bob@x.fr' }]);
  });
  it('en-têtes de fil : références cumulées', () => {
    expect(threadHeaders(email())).toEqual({ inReplyTo: ['m1@x.fr'], references: ['m0@x.fr', 'm1@x.fr'] });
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
    expect(init).toMatchObject({ to: `${ME}, Carla <carla@x.fr>`, cc: 'dan@x.fr', bcc: 'secret@x.fr', html: '<p>x</p>', draftId: 'e1' });
  });
});
```

Run: `cd web && npx vitest run src/jmap/compose.test.ts`
Expected: FAIL (`Cannot find module './compose'`).

- [ ] **Step 4: `web/src/jmap/compose.ts`**

```ts
// Rédaction (spec §7.3) : destinataires, réponses, citations, structure MIME, enveloppe. Fonctions pures.
// htmlToText s'appuie sur DOMParser (document inerte : aucun script, aucune ressource chargée).
import { t } from '../strings';
import type { Address, FullEmail } from './mail';

export interface Recipients { valid: Address[]; invalid: string[] }
export type ReplyMode = 'reply' | 'replyAll' | 'forward';
export interface Attachment { blobId: string; name: string; type: string; size: number }
export interface Inline { blobId: string; type: string; cid: string }
export interface Draft {
  from: Address;
  to: Address[];
  cc: Address[];
  bcc: Address[];
  subject: string;
  html: string;
  text: string;
  attachments: Attachment[];
  inline: Inline[];
  inReplyTo: string[] | null;
  references: string[] | null;
}
// État initial de l'éditeur : destinataires en texte libre, corps HTML (assaini à l'insertion).
export interface ComposeInit {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  html: string;
  attachments: Attachment[];
  inReplyTo: string[] | null;
  references: string[] | null;
  draftId?: string;
}

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".]{2,}$/;

// « Nom <adresse> » ou « adresse », séparés par virgule ou point-virgule (hors guillemets).
export function parseRecipients(input: string): Recipients {
  const parts: string[] = [];
  let cur = '';
  let quoted = false;
  for (const ch of input) {
    if (ch === '"') quoted = !quoted;
    if ((ch === ',' || ch === ';') && !quoted) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  const out: Recipients = { valid: [], invalid: [] };
  for (const raw of parts.map((p) => p.trim()).filter(Boolean)) {
    const m = raw.match(/^(.*?)\s*<([^<>]+)>$/);
    const email = (m ? m[2] : raw).trim();
    const name = m ? m[1].trim().replace(/^"(.*)"$/, '$1').trim() : '';
    if (EMAIL_RE.test(email)) out.valid.push(name ? { name, email } : { email });
    else out.invalid.push(raw);
  }
  return out;
}

export const formatAddress = (a: Address) => (a.name ? `${/[,;"]/.test(a.name) ? `"${a.name.replace(/"/g, '')}"` : a.name} <${a.email}>` : a.email);
export const formatRecipients = (list: Address[]) => list.map(formatAddress).join(', ');

// « Re: » et « Fwd: » (reconnus par le regroupement des fils), préfixes existants fusionnés.
export function replySubject(subject: string | null, mode: ReplyMode) {
  const base = (subject ?? '').replace(/^((re|fwd?|tr)\s*:\s*)+/i, '').trim();
  return (mode === 'forward' ? 'Fwd: ' : 'Re: ') + base;
}

export function replyRecipients(e: FullEmail, mode: ReplyMode, me: string): { to: Address[]; cc: Address[] } {
  if (mode === 'forward') return { to: [], cc: [] };
  const mine = (a: Address) => a.email.toLowerCase() === me.toLowerCase();
  const from = e.replyTo?.length ? e.replyTo : (e.from ?? []);
  // Réponse à son propre message : on répond aux destinataires d'origine.
  const to = from.length && from.every(mine) ? (e.to ?? []) : from;
  if (mode === 'reply') return { to, cc: [] };
  const seen = new Set(to.map((a) => a.email.toLowerCase()));
  const cc = [...(e.to ?? []), ...(e.cc ?? [])].filter((a) => {
    const k = a.email.toLowerCase();
    if (mine(a) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { to, cc };
}

export function threadHeaders(e: FullEmail): { inReplyTo: string[] | null; references: string[] | null } {
  if (!e.messageId?.length) return { inReplyTo: null, references: null };
  return { inReplyTo: e.messageId, references: [...(e.references ?? []), ...e.messageId] };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const textToHtml = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

export function htmlToText(html: string): string {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script, style').forEach((el) => el.remove());
  d.querySelectorAll('br').forEach((el) => el.replaceWith('\n'));
  d.querySelectorAll('p, div, li, tr, h1, h2, h3, h4, h5, h6, blockquote').forEach((el) => el.append('\n'));
  return (d.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
}

const valueOf = (e: FullEmail, partId: string | null) => (partId ? (e.bodyValues[partId]?.value ?? '') : '');

// Texte de l'original : partie text/plain si elle existe, sinon le HTML converti.
export function bodyText(e: FullEmail): string {
  const text = e.textBody.filter((p) => p.type === 'text/plain').map((p) => valueOf(e, p.partId)).join('\n');
  if (text.trim()) return text.trim();
  return htmlToText(e.htmlBody.filter((p) => p.type === 'text/html').map((p) => valueOf(e, p.partId)).join(''));
}

// Citation construite depuis le texte de l'original (écart n° 4) : jamais son HTML.
export function quoteOf(e: FullEmail, mode: ReplyMode, date: string): { html: string; text: string } {
  const from = e.from?.[0];
  const text = bodyText(e);
  if (mode === 'forward') {
    const head = [
      t.compose.fwdHeader,
      `${t.compose.fromLabel} ${from ? formatAddress(from) : ''}`,
      `${t.compose.dateLabel} ${date}`,
      `${t.compose.subjectLabel} ${e.subject ?? ''}`,
      `${t.compose.toLabel} ${formatRecipients(e.to ?? [])}`,
    ].join('\n');
    return { text: `\n\n${head}\n\n${text}`, html: `<br><br><div class="stalmail-fwd">${textToHtml(head)}<br><br>${textToHtml(text)}</div>` };
  }
  const intro = t.compose.wrote(date, from?.name || from?.email || '');
  return {
    text: `\n\n${intro}\n${text.split('\n').map((l) => `> ${l}`).join('\n')}`,
    html: `<br><br><div class="stalmail-quote">${esc(intro)}<blockquote type="cite" style="margin:0 0 0 .8ex;border-left:2px solid #ccc;padding-left:1ex">${textToHtml(text)}</blockquote></div>`,
  };
}

// Objet Email pour Email/set (spec §7.3) : texte + HTML, images intégrées, pièces jointes. Champs vides omis (Stalwart refuse null).
export function buildEmail(d: Draft, mailboxId: string, forDraft: boolean) {
  const alt = { type: 'multipart/alternative', subParts: [{ partId: 't', type: 'text/plain' }, { partId: 'h', type: 'text/html' }] };
  const related = d.inline.length
    ? { type: 'multipart/related', subParts: [alt, ...d.inline.map((i) => ({ blobId: i.blobId, type: i.type, disposition: 'inline', cid: i.cid }))] }
    : alt;
  const body = d.attachments.length
    ? { type: 'multipart/mixed', subParts: [related, ...d.attachments.map((a) => ({ blobId: a.blobId, type: a.type, name: a.name, disposition: 'attachment' }))] }
    : related;
  return {
    mailboxIds: { [mailboxId]: true },
    keywords: { $draft: true, $seen: true },
    from: [d.from],
    ...(d.to.length && { to: d.to }),
    ...(d.cc.length && { cc: d.cc }),
    ...(forDraft && d.bcc.length && { bcc: d.bcc }), // écart n° 2 : Cci seulement dans l'enveloppe à l'envoi
    subject: d.subject,
    ...(d.inReplyTo && { inReplyTo: d.inReplyTo }),
    ...(d.references && { references: d.references }),
    bodyStructure: body,
    bodyValues: { t: { value: d.text }, h: { value: d.html } },
  };
}

export function envelopeFor(d: Draft, delay: number) {
  const rcpt = [...new Set([...d.to, ...d.cc, ...d.bcc].map((a) => a.email.toLowerCase()))];
  return {
    mailFrom: { email: d.from.email, parameters: delay > 0 ? { HOLDFOR: String(delay) } : null },
    rcptTo: rcpt.map((email) => ({ email, parameters: null })),
  };
}

export function replyDraft(e: FullEmail, mode: 'reply' | 'replyAll', text: string, from: Address, me: string, date: string): Draft {
  const { to, cc } = replyRecipients(e, mode, me);
  const q = quoteOf(e, mode, date);
  return { from, to, cc, bcc: [], subject: replySubject(e.subject, mode), html: textToHtml(text) + q.html, text: text + q.text, attachments: [], inline: [], ...threadHeaders(e) };
}

export function replyInit(e: FullEmail, mode: 'reply' | 'replyAll', text: string, me: string, date: string): ComposeInit {
  const { to, cc } = replyRecipients(e, mode, me);
  return { to: formatRecipients(to), cc: formatRecipients(cc), bcc: '', subject: replySubject(e.subject, mode), html: textToHtml(text) + quoteOf(e, mode, date).html, attachments: [], ...threadHeaders(e) };
}

const fileAttachments = (e: FullEmail): Attachment[] =>
  e.attachments
    .filter((a) => a.blobId && a.disposition !== 'inline')
    .map((a) => ({ blobId: a.blobId!, name: a.name ?? 'piece-jointe', type: a.type, size: a.size }));

export function forwardInit(e: FullEmail, date: string): ComposeInit {
  return { to: '', cc: '', bcc: '', subject: replySubject(e.subject, 'forward'), html: quoteOf(e, 'forward', date).html, attachments: fileAttachments(e), inReplyTo: null, references: null };
}

export function draftInit(d: Draft, draftId?: string): ComposeInit {
  return { to: formatRecipients(d.to), cc: formatRecipients(d.cc), bcc: formatRecipients(d.bcc), subject: d.subject, html: d.html, attachments: d.attachments, inReplyTo: d.inReplyTo, references: d.references, draftId };
}

// Brouillon existant rouvert dans l'éditeur (écart n° 6).
export function emailInit(e: FullEmail): ComposeInit {
  const html = e.htmlBody.some((p) => p.type === 'text/html')
    ? e.htmlBody.map((p) => valueOf(e, p.partId)).join('')
    : textToHtml(e.textBody.map((p) => valueOf(e, p.partId)).join('\n'));
  return {
    to: formatRecipients(e.to ?? []),
    cc: formatRecipients(e.cc ?? []),
    bcc: formatRecipients(e.bcc ?? []),
    subject: e.subject ?? '',
    html,
    attachments: fileAttachments(e),
    inReplyTo: e.inReplyTo,
    references: e.references,
    draftId: e.id,
  };
}
```

- [ ] **Step 5: Vérifier**

Run: `cd web && npx vitest run src/jmap/compose.test.ts && npm run build && npm test`
Expected: PASS (18 tests dans `compose.test.ts`) ; build OK ; suite verte.

- [ ] **Step 6: Commit**

```bash
git add web/src/jmap/compose.ts web/src/jmap/compose.test.ts web/src/jmap/mail.ts web/src/strings.ts
git commit -m "feat(web): rédaction — destinataires, réponses, citations, structure MIME, enveloppe"
```

---


### Task 2: Téléversement, envoi différé et annulation — `client.upload`, `jmap/send.ts`

**Files:**
- Modify: `web/src/jmap/client.ts`, `web/src/jmap/client.test.ts`, `web/src/jmap/push.ts`, `web/src/jmap/push.test.ts`
- Create: `web/src/jmap/send.ts`, `web/src/jmap/send.test.ts`

**Interfaces:**
- Consumes : `buildEmail`, `envelopeFor`, `Draft`, `Inline` (tâche 1) ; `BODY_PROPS`, `MAX_BODY_BYTES`, `setResult`, `Roles`, `Address`, `FullEmail` (`jmap/mail.ts`) ; `result`, `JmapError`, `Client`.
- Produces (tâches 3 et 4) :
  - `JmapSession.maxSizeUpload: number` ; `client.upload(blob) → Promise<{blobId, type, size}>` ; `request` annonce aussi `urn:ietf:params:jmap:submission`.
  - `Identity {id, name, email, replyTo, htmlSignature, textSignature}`, `loadIdentities(client)`, `pickIdentity(list, username)`, `fromOf(identity)`.
  - `saveDraft(client, roles, draft, previousId?) → Promise<string>`, `deleteDraft(client, id)`, `loadEmail(client, id) → Promise<FullEmail>`.
  - `Sent {emailId, submissionId}`, `sendDraft(client, roles, identityId, draft, delay, draftId?) → Promise<Sent>`, `cancelSend(client, roles, sent)`.
  - `inliner(upload) → (html) => Promise<{html, inline}>` (images `data:` téléversées une fois, remplacées par `cid:`).
  - `startPush` émet un `onChange` de rattrapage à **chaque** connexion (écart n° 10).

- [ ] **Step 1: Tests (rouges)**

Ajouter à la fin de `web/src/jmap/client.test.ts` :

```ts
describe('upload et session', () => {
  it('téléverse le contenu brut sur uploadUrl (origine du webmail), avec le Bearer et le type', async () => {
    let sent: { url: string; type: string | null; body: unknown } | undefined;
    const fetch = (async (url: string, init: RequestInit = {}) => {
      if (url.endsWith('/.well-known/jmap')) return json(SESSION);
      sent = { url, type: new Headers(init.headers).get('Content-Type'), body: init.body };
      return json({ accountId: 'acc1', blobId: 'B1', type: 'image/png', size: 3 });
    }) as unknown as typeof globalThis.fetch;
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T']), fetch });
    const blob = new Blob(['abc'], { type: 'image/png' });
    expect(await c.upload(blob)).toMatchObject({ blobId: 'B1', type: 'image/png', size: 3 });
    expect(sent).toMatchObject({ url: `${ORIGIN}/jmap/upload/acc1/`, type: 'image/png', body: blob });
  });

  it('maxSizeUpload lu dans les capacités, 50 Mo par défaut', async () => {
    const withCaps = { ...SESSION, capabilities: { 'urn:ietf:params:jmap:core': { maxSizeUpload: 1234 } } };
    const a = createClient({ origin: ORIGIN, auth: authStub(['T']), fetch: server(() => json(withCaps)).fetch });
    expect((await a.loadSession()).maxSizeUpload).toBe(1234);
    const b = createClient({ origin: ORIGIN, auth: authStub(['T']), fetch: server(() => json(SESSION)).fetch });
    expect((await b.loadSession()).maxSizeUpload).toBe(50_000_000);
  });

  it('les requêtes annoncent la capacité d’envoi', async () => {
    const s = server((url) => (url.endsWith('/.well-known/jmap') ? json(SESSION) : json({ methodResponses: [] })));
    const c = createClient({ origin: ORIGIN, auth: authStub(['T', 'T']), fetch: s.fetch });
    await c.request([]);
    expect((s.seen.at(-1)!.body as { using: string[] }).using).toContain('urn:ietf:params:jmap:submission');
  });
});
```

`web/src/jmap/send.test.ts` :

```ts
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Invocation } from './client';
import type { Draft } from './compose';
import { cancelSend, deleteDraft, fromOf, inliner, loadIdentities, pickIdentity, saveDraft, sendDraft } from './send';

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

describe('brouillons', () => {
  it('enregistrement : nouveau brouillon dans Brouillons, ancien détruit dans le même appel', async () => {
    const c = fake({ 'Email/set': () => ({ created: { d: { id: 'n2' } }, destroyed: ['n1'] }) });
    expect(await saveDraft(c, ROLES, D, 'n1')).toBe('n2');
    const a = c.calls('Email/set')[0].args;
    expect(a.destroy).toEqual(['n1']);
    expect(a.create.d).toMatchObject({ mailboxIds: { dr: true }, keywords: { $draft: true, $seen: true }, bcc: [{ email: 'c@x.fr' }] });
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
    expect(e.destroy).toEqual(['n1']);
    expect(e.create.m).not.toHaveProperty('bcc');
    expect(c.calls('EmailSubmission/set')[0].args).toEqual({
      create: { s: { identityId: 'id-a', emailId: '#m', envelope: { mailFrom: { email: 'alice@x.fr', parameters: { HOLDFOR: '10' } }, rcptTo: [{ email: 'bob@x.fr', parameters: null }, { email: 'c@x.fr', parameters: null }] } } },
      onSuccessUpdateEmail: { '#s': { 'mailboxIds/dr': null, 'mailboxIds/se': true, 'keywords/$draft': null } },
    });
  });
  it('soumission refusée : le message créé est détruit et l’erreur remonte', async () => {
    const c = fake({
      'Email/set': (a) => (a.create ? { created: { m: { id: 'E' } } } : { destroyed: ['E'] }),
      'EmailSubmission/set': () => ({ notCreated: { s: { type: 'forbiddenFrom' } } }),
    });
    await expect(sendDraft(c, ROLES, 'id-a', D, 0)).rejects.toMatchObject({ type: 'forbiddenFrom' });
    expect(c.calls('Email/set').at(-1)!.args).toEqual({ destroy: ['E'] });
  });
  it('annulation : soumission annulée puis message remis en Brouillons', async () => {
    const c = fake({ 'EmailSubmission/set': () => ({ updated: { S: null } }), 'Email/set': () => ({ updated: { E: null } }) });
    await cancelSend(c, ROLES, { emailId: 'E', submissionId: 'S' });
    expect(c.calls('EmailSubmission/set')[0].args).toEqual({ update: { S: { undoStatus: 'canceled' } } });
    expect(c.calls('Email/set')[0].args).toEqual({ update: { E: { 'mailboxIds/se': null, 'mailboxIds/dr': true, 'keywords/$draft': true } } });
  });
  it('annulation trop tardive : erreur, le message reste dans Envoyés', async () => {
    const c = fake({ 'EmailSubmission/set': () => ({ notUpdated: { S: { type: 'cannotUnsend' } } }), 'Email/set': () => ({}) });
    await expect(cancelSend(c, ROLES, { emailId: 'E', submissionId: 'S' })).rejects.toMatchObject({ type: 'cannotUnsend' });
    expect(c.calls('Email/set')).toHaveLength(0);
  });
});

describe('images intégrées', () => {
  it('data: → cid:, téléversée une seule fois (même image, appels successifs)', async () => {
    const ups: Blob[] = [];
    const inline = inliner(async (b) => (ups.push(b), { blobId: `B${ups.length}`, type: b.type }));
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    const first = await inline(`<p>a</p><img src="${png}"><img src="${png}"><img src="https://x.fr/y.png">`);
    expect(ups).toHaveLength(1);
    expect(first.inline).toHaveLength(1);
    expect(first.inline[0]).toMatchObject({ blobId: 'B1', type: 'image/png' });
    expect(first.html).not.toContain('data:');
    expect(first.html.match(/cid:/g)).toHaveLength(2);
    const again = await inline(`<img src="${png}">`);
    expect(ups).toHaveLength(1);
    expect(again.inline[0].cid).toBe(first.inline[0].cid);
  });
});
```

Run: `cd web && npx vitest run src/jmap/send.test.ts src/jmap/client.test.ts`
Expected: FAIL (`Cannot find module './send'` ; `c.upload is not a function`).

- [ ] **Step 2: `client.ts`**

Dans `web/src/jmap/client.ts` :
1. `interface JmapSession` : ajouter `maxSizeUpload: number;`.
2. Dans `loadSession`, objet `loaded` : ajouter `maxSizeUpload: Number(s.capabilities?.['urn:ietf:params:jmap:core']?.maxSizeUpload) || 50_000_000,`.
3. Dans `request`, `using` devient `['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission']`.
4. Après `download`, ajouter :

```ts
  // Pièces jointes et images de l'éditeur (spec §7.3) : contenu brut sur uploadUrl, avec le Bearer.
  async function upload(blob: Blob): Promise<{ blobId: string; type: string; size: number }> {
    const s = session ?? (await loadSession());
    const url = s.uploadUrl.replace('{accountId}', encodeURIComponent(s.accountId));
    const res = await authed(url, { method: 'POST', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob });
    if (!res.ok) throw new JmapError('upload', `HTTP ${res.status}`);
    return res.json();
  }
```

5. L'exposer : `return { loadSession, request, authed, download, upload, session: () => session, reset() { … } };` (garder `reset` tel quel).

- [ ] **Step 3: `web/src/jmap/send.ts`**

```ts
// Envoi (spec §6, §7.3) : identités, brouillons, envoi différé côté serveur (FUTURERELEASE), annulation, images intégrées.
import { JmapError, result, type Client, type Invocation } from './client';
import { buildEmail, envelopeFor, type Draft, type Inline } from './compose';
import { BODY_PROPS, MAX_BODY_BYTES, setResult, type Address, type FullEmail, type Roles } from './mail';

export interface Identity { id: string; name: string; email: string; replyTo: Address[] | null; htmlSignature: string; textSignature: string }
export interface Sent { emailId: string; submissionId: string }
type Api = Pick<Client, 'request'>;

export async function loadIdentities(c: Api): Promise<Identity[]> {
  return result<{ list: Identity[] }>(await c.request([['Identity/get', { ids: null }, 'i']]), 'i').list;
}

export const pickIdentity = (list: Identity[], username: string): Identity | null =>
  list.find((i) => i.email.toLowerCase() === username.toLowerCase()) ?? list[0] ?? null;

// Nom affiché seulement s'il diffère de l'adresse : Stalwart met l'adresse comme nom par défaut (écart n° 7).
export const fromOf = (i: Identity): Address => (i.name && i.name.toLowerCase() !== i.email.toLowerCase() ? { name: i.name, email: i.email } : { email: i.email });

// Identifiant créé ; seules les erreurs de création comptent (un ancien brouillon déjà disparu n'est pas une erreur).
function createdId(r: Invocation[], callId: string, key: string): string {
  const s = result<{ created?: Record<string, { id: string }> | null; notCreated?: Record<string, { type: string; description?: string }> | null }>(r, callId);
  const err = s.notCreated?.[key];
  if (err) throw new JmapError(err.type, err.description ?? err.type);
  const id = s.created?.[key]?.id;
  if (!id) throw new JmapError('notCreated', key);
  return id;
}

// Un Email est immuable : le nouveau brouillon remplace l'ancien dans le même Email/set.
export async function saveDraft(c: Api, roles: Roles, d: Draft, previousId?: string): Promise<string> {
  const r = await c.request([['Email/set', { create: { d: buildEmail(d, roles.drafts!, true) }, ...(previousId && { destroy: [previousId] }) }, 's']]);
  return createdId(r, 's', 'd');
}

export async function deleteDraft(c: Api, id: string) {
  setResult(await c.request([['Email/set', { destroy: [id] }, 's']]), 's');
}

export async function loadEmail(c: Api, id: string): Promise<FullEmail> {
  const r = await c.request([['Email/get', { ids: [id], properties: BODY_PROPS, fetchHTMLBodyValues: true, fetchTextBodyValues: true, maxBodyValueBytes: MAX_BODY_BYTES }, 'g']]);
  const e = result<{ list: FullEmail[] }>(r, 'g').list[0];
  if (!e) throw new JmapError('notFound', id);
  return e;
}

// Envoi différé côté serveur (écart n° 1) : HOLDFOR dans l'enveloppe ; la copie va dans Envoyés dès la soumission acceptée.
export async function sendDraft(c: Api, roles: Roles, identityId: string, d: Draft, delay: number, draftId?: string): Promise<Sent> {
  const r = await c.request([
    ['Email/set', { create: { m: buildEmail(d, roles.drafts!, false) }, ...(draftId && { destroy: [draftId] }) }, 'e'],
    [
      'EmailSubmission/set',
      {
        create: { s: { identityId, emailId: '#m', envelope: envelopeFor(d, delay) } },
        onSuccessUpdateEmail: { '#s': { [`mailboxIds/${roles.drafts}`]: null, [`mailboxIds/${roles.sent}`]: true, 'keywords/$draft': null } },
      },
      's',
    ],
  ]);
  const emailId = createdId(r, 'e', 'm');
  try {
    return { emailId, submissionId: createdId(r, 's', 's') };
  } catch (e) {
    // Soumission refusée : pas de message orphelin en Brouillons (l'éditeur, resté ouvert, réenregistre).
    await c.request([['Email/set', { destroy: [emailId] }, 'x']]).catch(() => undefined);
    throw e;
  }
}

// « Annuler » : soumission annulée (refusée si déjà partie), puis message remis en Brouillons.
export async function cancelSend(c: Api, roles: Roles, s: Sent): Promise<void> {
  setResult(await c.request([['EmailSubmission/set', { update: { [s.submissionId]: { undoStatus: 'canceled' } } }, 'c']]), 'c');
  setResult(
    await c.request([['Email/set', { update: { [s.emailId]: { [`mailboxIds/${roles.sent}`]: null, [`mailboxIds/${roles.drafts}`]: true, 'keywords/$draft': true } } }, 'm']]),
    'm',
  );
}

// Images collées ou insérées (data:) → pièces intégrées cid: (spec §7.3), téléversées une seule fois par éditeur.
// ponytail: les images cid: d'un brouillon rouvert sont perdues (l'assainissement retire leur src) ; à traiter si l'usage le demande.
export function inliner(upload: (b: Blob) => Promise<{ blobId: string; type: string }>) {
  const cache = new Map<string, Inline>();
  return async (html: string): Promise<{ html: string; inline: Inline[] }> => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const used = new Map<string, Inline>();
    for (const img of doc.querySelectorAll<HTMLImageElement>('img[src^="data:"]')) {
      const src = img.getAttribute('src')!;
      let inl = cache.get(src);
      if (!inl) {
        const blob = await (await fetch(src)).blob();
        const up = await upload(blob);
        inl = { blobId: up.blobId, type: up.type || blob.type, cid: `${crypto.randomUUID()}@stalmail` };
        cache.set(src, inl);
      }
      img.setAttribute('src', `cid:${inl.cid}`);
      used.set(inl.cid, inl);
    }
    return { html: doc.body.innerHTML, inline: [...used.values()] };
  };
}
```

- [ ] **Step 4: Push — rattrapage à chaque connexion (écart n° 10)**

Dans `web/src/jmap/push.test.ts` :
- ajouter, avant le test « le chien de garde… », le test :

```ts
  it('rattrape dès la première connexion (changement survenu pendant l’ouverture du flux)', async () => {
    let changes = 0;
    const push = startPush({ url: () => 'u', authed: async () => new Response(controlledStream().body), onChange: () => changes++, sleep: () => new Promise(() => {}) });
    await tick();
    expect(changes).toBe(1);
    push.stop();
  });
```

- dans le test « appelle onChange sur un évènement state… », l'attendu devient `expect(changes).toBe(2); // rattrapage à la connexion + évènement state` ;
- dans le test « se reconnecte après une coupure… », l'attendu devient `expect(changes).toBe(2); // rattrapage à chaque connexion (première, puis reconnexion)`.

Run: `cd web && npx vitest run src/jmap/push.test.ts`
Expected: FAIL (le nouveau test trouve 0 appel ; les deux attendus modifiés trouvent 1).

Dans `web/src/jmap/push.ts` : supprimer la variable `attempts` (sa déclaration `let attempts = 0;` et `attempts++;`) et remplacer la ligne `if (attempts > 0) deps.onChange(); // rattrapage : …` par :

```ts
        // Rattrapage à chaque connexion : un changement survenu pendant l'ouverture du flux n'est pas notifié.
        deps.onChange();
```

Run: `cd web && npx vitest run src/jmap/push.test.ts`
Expected: PASS (12 tests).

- [ ] **Step 5: Vérifier**

Run: `cd web && npx vitest run src/jmap && npm run build && npm test`
Expected: PASS (dont 9 tests dans `send.test.ts`, 3 nouveaux dans `client.test.ts`, 12 dans `push.test.ts`) ; build OK.

- [ ] **Step 6: Commit**

```bash
git add web/src/jmap/client.ts web/src/jmap/client.test.ts web/src/jmap/send.ts web/src/jmap/send.test.ts web/src/jmap/push.ts web/src/jmap/push.test.ts
git commit -m "feat(web): téléversement, brouillons, envoi différé côté serveur et annulation, images intégrées ; push : rattrapage à chaque connexion"
```

---

### Task 3: Éditeur — `Composer.tsx`, envoi annulable, brouillons, points d'entrée

**Files:**
- Create: `web/src/ui/Composer.tsx`, `web/src/app/useSend.ts`, `web/e2e/compose.spec.ts`
- Modify: `web/src/app/useToast.ts`, `web/src/app/MailApp.tsx`, `web/src/app/useShortcuts.ts`, `web/src/ui/Sidebar.tsx`, `web/src/mail.css`, `tests/e2e-web.sh`

**Interfaces:**
- Consumes : `compose.ts` (tâche 1), `send.ts` et `client.upload` (tâche 2), `sanitizeEmailHtml` (`ui/sanitize.ts`), `formatSize`, `rolesOf`, `t.compose`.
- Produces (tâches 4 et 5) :
  - `useToast().show(msg, action?, ms?)` (durée facultative).
  - `sendDelay() → 0 | 10 | 30` ; `useSend(client, store, show, reopen) → (identityId, draft, draftId?) => Promise<boolean>`.
  - `<Composer init identity ensureIdentity maxUpload upload inline saveDraft deleteDraft onSend onClose onError />` (`role="dialog"`, nom « Rédaction ») ; `ensureIdentity` charge l'identité une seule fois et l'éditeur l'attend s'il s'ouvre avant.
  - Dans `MailApp` : `openCompose(init)`, `identity`, `ensureIdentity`, `send` (utilisés par le lecteur à la tâche 4) ; raccourci `c` ; bouton « Nouveau message » (barre latérale) et bouton flottant ; ouvrir une ligne du dossier Brouillons ouvre l'éditeur.
  - Sélecteurs Playwright : bouton « Nouveau message », `dialog` « Rédaction », champs « À », « Objet », `textbox` « Corps du message », boutons « Envoyer », « Fermer », toasts « Message envoyé », « Message programmé — envoi dans 10 s » (+ « Annuler »), « Brouillon enregistré ».

- [ ] **Step 1: Scénarios Playwright (rouges)**

`web/e2e/compose.spec.ts` :

```ts
import { expect, test, type Page } from '@playwright/test';
import { emailsBySubject, env, expectInbox, roleId, row, signIn } from './helpers';

const alice = () => env('E2E_ALICE_EMAIL');

async function start(page: Page, delay: '0' | '10') {
  await page.addInitScript((d) => localStorage.setItem('stalmail.sendDelay', d), delay);
  await signIn(page, alice(), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
}

async function write(page: Page, subject: string) {
  await page.getByRole('button', { name: 'Nouveau message' }).first().click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  await c.getByLabel('À', { exact: true }).fill(alice());
  await c.getByLabel('Objet').fill(subject);
  await c.getByRole('textbox', { name: 'Corps du message' }).fill('Bonjour depuis stalmail');
  return c;
}

test('rédiger et envoyer : le message arrive et une copie va dans Envoyés (spec §8.2 scénario 3)', async ({ page }) => {
  await start(page, '0');
  const subject = `envoi ${Date.now()}`;
  const c = await write(page, subject);
  await c.getByRole('button', { name: 'Envoyer' }).click();
  await expect(c).toHaveCount(0);
  await expect(page.getByRole('status').getByText('Message envoyé')).toBeVisible();
  await expect(row(page, subject)).toBeVisible({ timeout: 20_000 });
  const sent = (await roleId('sent'))!;
  await expect.poll(async () => (await emailsBySubject(subject)).some((e) => e.mailboxIds[sent] && !e.keywords.$draft)).toBe(true);
});

test('annuler pendant le délai : rien n’est envoyé, le brouillon revient dans l’éditeur', async ({ page }) => {
  test.setTimeout(90_000);
  await start(page, '10');
  const subject = `annulé ${Date.now()}`;
  const c = await write(page, subject);
  await c.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByRole('status').getByText('Message programmé — envoi dans 10 s')).toBeVisible();
  await page.getByRole('status').getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('dialog', { name: 'Rédaction' }).getByLabel('Objet')).toHaveValue(subject);
  await page.waitForTimeout(15_000); // au-delà du délai : le serveur n'a rien livré
  const drafts = (await roleId('drafts'))!;
  const inbox = (await roleId('inbox'))!;
  const emails = await emailsBySubject(subject);
  expect(emails.some((e) => e.mailboxIds[inbox])).toBe(false);
  expect(emails.some((e) => e.mailboxIds[drafts] && e.keywords.$draft)).toBe(true);
});

test('brouillon enregistré automatiquement, rouvert depuis Brouillons', async ({ page }) => {
  await start(page, '0');
  const subject = `brouillon ${Date.now()}`;
  const c = await write(page, subject);
  const drafts = (await roleId('drafts'))!;
  await expect.poll(async () => (await emailsBySubject(subject)).some((e) => e.mailboxIds[drafts]), { timeout: 15_000 }).toBe(true);
  await c.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByRole('status').getByText('Brouillon enregistré')).toBeVisible();
  await page.getByRole('navigation', { name: 'Dossiers' }).getByRole('button', { name: 'Brouillons' }).click();
  await row(page, subject).click();
  await expect(page.getByRole('dialog', { name: 'Rédaction' }).getByLabel('Objet')).toHaveValue(subject);
});
```

Run: `bash tests/e2e-web.sh`
Expected: FAIL (pas de bouton « Nouveau message »).

- [ ] **Step 1b: Installation de test — limite d'arrivée par défaut de Stalwart**

La suite envoie plus de 25 messages par heure d'`example.test` vers alice. Au-delà, la limite par défaut de Stalwart (`MtaInboundThrottle` « Sender address to recipient throttle », 25 par heure, clé domaine expéditeur + destinataire) retarde la livraison puis refuse (452). Dans `tests/e2e-web.sh`, juste avant la ligne `E2E_ALICE_PASSWORD=…`, ajouter :

```bash
# La suite dépasse 25 messages par heure d'example.test vers alice : limite par défaut de Stalwart désactivée pour
# l'installation de test seulement (prise en compte au redémarrage). Le produit garde la valeur par défaut.
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; API_AUTH=$STALWART_ADMIN
  q="[[\"x:MtaInboundThrottle/query\",{},\"q\"],[\"x:MtaInboundThrottle/get\",{\"#ids\":{\"resultOf\":\"q\",\"name\":\"x:MtaInboundThrottle/query\",\"path\":\"/ids\"}},\"g\"]]"
  tid=$(echo "$q" | stalwart_api | jq -r ".methodResponses[1][1].list[] | select(.key.senderDomain and .key.rcpt) | .id")
  T=$tid jq -cn "[[\"x:MtaInboundThrottle/set\",{update:{(env.T):{enable:false}}},\"s\"]]" | stalwart_api | jq -e ".methodResponses[0][1].updated" >/dev/null'
docker compose -p "$COMPOSE_PROJECT_NAME" up -d --force-recreate --wait stalwart >/dev/null # restart n'attend pas la santé
```

- [ ] **Step 2: Durée des toasts, envoi depuis l'interface**

Dans `web/src/app/useToast.ts`, remplacer `show` par :

```ts
  const show = useCallback((msg: string, action?: ToastAction, ms?: number) => {
    clearTimeout(timer.current);
    setToast({ msg, action });
    timer.current = setTimeout(() => setToast(null), ms ?? (action ? 6000 : 3600));
  }, []);
```

`web/src/app/useSend.ts` :

```ts
// Envoi depuis l'interface (écart n° 1) : délai réglé sur l'appareil, toast « Annuler » pendant le délai,
// annulation côté serveur puis réouverture du brouillon dans l'éditeur.
import { useCallback } from 'react';
import type { Client } from '../jmap/client';
import { draftInit, type ComposeInit, type Draft } from '../jmap/compose';
import { rolesOf } from '../jmap/mail';
import { cancelSend, sendDraft } from '../jmap/send';
import type { Store } from '../jmap/store';
import { t } from '../strings';
import type { ToastAction } from './useToast';

const DELAYS = [0, 10, 30];

export function sendDelay(): number {
  try {
    const v = localStorage.getItem('stalmail.sendDelay');
    if (v !== null && DELAYS.includes(Number(v))) return Number(v);
  } catch {
    // stockage indisponible : délai par défaut
  }
  return 10;
}

export function useSend(client: Client, store: Store, show: (msg: string, action?: ToastAction, ms?: number) => void, reopen: (init: ComposeInit) => void) {
  return useCallback(
    async (identityId: string, d: Draft, draftId?: string): Promise<boolean> => {
      const roles = rolesOf(store.getState().mailboxes);
      const delay = sendDelay();
      try {
        const sent = await sendDraft(client, roles, identityId, d, delay, draftId);
        if (!delay) show(t.compose.sent);
        else
          show(
            t.compose.sending(delay),
            { label: t.toast.undo, run: () => void cancelSend(client, roles, sent).then(() => reopen(draftInit(d, sent.emailId)), () => show(t.compose.tooLate)) },
            delay * 1000,
          );
        return true;
      } catch {
        show(t.compose.failed);
        return false;
      }
    },
    [client, store, show, reopen],
  );
}
```

- [ ] **Step 3: `web/src/ui/Composer.tsx`**

```tsx
// Éditeur de message (portage de design/mail-views.jsx : Composer) : destinataires, mise en forme, pièces jointes,
// images intégrées, signature ; brouillon enregistré automatiquement ; envoi par le bouton ou Ctrl+Entrée.
// Retirés (écart n° 8) : IA, « Options d'envoi ». Tout HTML inséré est assaini (citation, signature, brouillon, collage).
import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from 'react';
import { formatSize } from '../app/format';
import { htmlToText, parseRecipients, type Attachment, type ComposeInit, type Draft, type Inline } from '../jmap/compose';
import { fromOf, type Identity } from '../jmap/send';
import { t } from '../strings';
import { Icon } from './icons';
import { sanitizeEmailHtml } from './sanitize';

const EMOJIS = ['😊', '😄', '😉', '🙏', '👍', '👌', '🔥', '✨', '🎉', '✅', '❤️', '🙌', '📎', '📅', '📧', '🚀', '🙃', '😅', '👀', '💡'];
const FONTS: Record<string, string> = { 'Sans Serif': 'Arial, Helvetica, sans-serif', Serif: 'Georgia, serif', 'Largeur fixe': 'ui-monospace, monospace' };
const SIZES = ['1', '3', '5', '7'];
const COLORS = ['#1f2937', '#d6493b', '#d97706', '#1f8a5b', '#2a6fdb', '#7c3aed', '#be185d', '#6b7280'];
const ALIGNS = [
  { cmd: 'justifyLeft', icon: 'alignLeft', label: t.compose.alignLeft },
  { cmd: 'justifyCenter', icon: 'alignCenter', label: t.compose.alignCenter },
  { cmd: 'justifyRight', icon: 'alignRight', label: t.compose.alignRight },
];
const clean = (html: string) => sanitizeEmailHtml(html, { allowRemote: false, cid: () => undefined }).html;
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface ComposerProps {
  init: ComposeInit;
  identity: Identity | null;
  ensureIdentity: () => Promise<Identity | null>;
  maxUpload: number;
  upload: (b: Blob) => Promise<{ blobId: string; type: string; size: number }>;
  inline: (html: string) => Promise<{ html: string; inline: Inline[] }>;
  saveDraft: (d: Draft, previousId?: string) => Promise<string>;
  deleteDraft: (id: string) => Promise<void>;
  onSend: (d: Draft, draftId?: string) => Promise<boolean>;
  onClose: (saved: boolean) => void;
  onError: (msg: string) => void;
}

export function Composer(p: ComposerProps) {
  const [to, setTo] = useState(p.init.to);
  const [cc, setCc] = useState(p.init.cc);
  const [bcc, setBcc] = useState(p.init.bcc);
  const [subject, setSubject] = useState(p.init.subject);
  const [showCc, setShowCc] = useState(!!p.init.cc);
  const [showBcc, setShowBcc] = useState(!!p.init.bcc);
  const [mode, setMode] = useState<'normal' | 'min' | 'max'>('normal');
  const [showFormat, setShowFormat] = useState(false);
  const [menu, setMenu] = useState<'size' | 'color' | 'align' | 'emoji' | null>(null);
  const [font, setFont] = useState('Sans Serif');
  const [attachments, setAttachments] = useState<Attachment[]>(p.init.attachments);
  const [uploading, setUploading] = useState(0);
  const [errors, setErrors] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const savedRange = useRef<Range | null>(null);
  const draftId = useRef(p.init.draftId);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closed = useRef(false);
  const dirty = useRef(false);
  // Les enregistrements différés lisent toujours l'état et les props courants (pas ceux du rendu qui les a programmés).
  const latest = useRef({ to, cc, bcc, subject, attachments });
  latest.current = { to, cc, bcc, subject, attachments };
  const props = useRef(p);
  props.current = p;

  useEffect(() => {
    if (body.current) body.current.innerHTML = clean(p.init.html);
    if (p.init.to) body.current?.focus();
    return () => clearTimeout(timer.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const recipients = () => {
    const l = latest.current;
    return { to: parseRecipients(l.to), cc: parseRecipients(l.cc), bcc: parseRecipients(l.bcc) };
  };

  const isEmpty = () => {
    const l = latest.current;
    const text = body.current?.innerText.trim() ?? '';
    return !l.to.trim() && !l.cc.trim() && !l.bcc.trim() && !l.subject.trim() && !text && !body.current?.querySelector('img') && !l.attachments.length;
  };

  async function draft(): Promise<Draft | null> {
    const { init } = props.current;
    // Identité pas encore chargée (éditeur ouvert juste après la connexion) : on l'attend.
    const identity = props.current.identity ?? (await props.current.ensureIdentity());
    if (!identity || !body.current) return null;
    const r = recipients();
    const { html, inline } = await props.current.inline(body.current.innerHTML);
    return {
      from: fromOf(identity),
      to: r.to.valid,
      cc: r.cc.valid,
      bcc: r.bcc.valid,
      subject: latest.current.subject.trim(),
      html,
      text: htmlToText(html),
      attachments: latest.current.attachments,
      inline,
      inReplyTo: init.inReplyTo,
      references: init.references,
    };
  }

  // Un seul enregistrement à la fois : le suivant attend le précédent (pas de brouillon orphelin).
  function save(): Promise<void> {
    queue.current = queue.current.then(async () => {
      if (closed.current || !dirty.current || isEmpty()) return;
      dirty.current = false;
      try {
        const d = await draft();
        if (d) draftId.current = await props.current.saveDraft(d, draftId.current);
        else dirty.current = true; // identité introuvable : nouvel essai à la prochaine modification
      } catch {
        dirty.current = true;
      }
    });
    return queue.current;
  }

  const touch = () => {
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 1500);
  };

  async function close() {
    clearTimeout(timer.current);
    if (dirty.current) await save();
    await queue.current;
    closed.current = true;
    props.current.onClose(!!draftId.current);
  }

  async function discard() {
    clearTimeout(timer.current);
    closed.current = true;
    await queue.current;
    if (draftId.current) await props.current.deleteDraft(draftId.current).catch(() => undefined);
    props.current.onClose(false);
  }

  async function send() {
    if (sending || uploading) return;
    const r = recipients();
    const bad = [...r.to.invalid, ...r.cc.invalid, ...r.bcc.invalid];
    if (bad.length) return setErrors(t.compose.invalid(bad.join(', ')));
    if (!r.to.valid.length && !r.cc.valid.length && !r.bcc.valid.length) return setErrors(t.compose.noRecipient);
    setErrors(null);
    setSending(true);
    clearTimeout(timer.current);
    closed.current = true; // plus d'enregistrement automatique pendant l'envoi
    await queue.current;
    const d = await draft();
    if (d && (await props.current.onSend(d, draftId.current))) return props.current.onClose(false);
    // Échec : l'ancien brouillon a pu être détruit ; on réenregistre depuis l'éditeur, resté ouvert.
    draftId.current = undefined;
    closed.current = false;
    setSending(false);
    touch();
  }

  // Sélection de l'éditeur mémorisée avant d'ouvrir un menu ou un champ.
  function saveSel() {
    const s = window.getSelection();
    if (s?.rangeCount && body.current?.contains(s.anchorNode)) savedRange.current = s.getRangeAt(0).cloneRange();
  }
  function restoreSel() {
    body.current?.focus();
    const r = savedRange.current;
    const s = window.getSelection();
    if (r && s) {
      s.removeAllRanges();
      s.addRange(r);
    }
  }
  function exec(cmd: string, value?: string) {
    restoreSel();
    document.execCommand(cmd, false, value);
    saveSel();
    touch();
  }
  const openMenu = (m: NonNullable<typeof menu>) => {
    saveSel();
    setMenu((cur) => (cur === m ? null : m));
  };

  function insertLink() {
    saveSel();
    const url = window.prompt(t.compose.linkPrompt, 'https://');
    if (url && /^(https?:|mailto:)/i.test(url)) exec('createLink', url);
  }

  const readDataUrl = (f: Blob) =>
    new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(f);
    });

  async function onPickImage(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) exec('insertImage', await readDataUrl(f));
  }

  function toggleSignature() {
    const root = body.current;
    if (!root || !p.identity) return;
    const existing = root.querySelector('.cmp-sig');
    if (existing) {
      existing.remove();
      return touch();
    }
    const sig = document.createElement('div');
    sig.className = 'cmp-sig';
    sig.setAttribute('contenteditable', 'false');
    const i = p.identity;
    sig.innerHTML = i.htmlSignature ? clean(i.htmlSignature) : `—<br><b>${escapeHtml(fromOf(i).name ?? i.email)}</b><br><span>${escapeHtml(i.email)}</span>`;
    root.appendChild(sig);
    touch();
  }

  async function addFiles(files: FileList | null) {
    for (const f of Array.from(files ?? [])) {
      if (f.size > p.maxUpload) {
        p.onError(t.compose.tooBig(f.name));
        continue;
      }
      setUploading((n) => n + 1);
      try {
        const b = await p.upload(f);
        setAttachments((list) => [...list, { blobId: b.blobId, name: f.name, type: b.type || f.type || 'application/octet-stream', size: b.size }]);
        touch();
      } catch {
        p.onError(t.compose.uploadFailed(f.name));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  }

  // Collage : HTML assaini (jamais inséré brut) ; images collées → data: (téléversées à l'enregistrement).
  async function onPaste(e: ClipboardEvent<HTMLDivElement>) {
    const image = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'));
    const html = e.clipboardData.getData('text/html');
    if (!image && !html) return; // texte brut : comportement natif
    e.preventDefault();
    if (image) exec('insertImage', await readDataUrl(image));
    else exec('insertHTML', clean(html));
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void send();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      if (menu) setMenu(null);
      else void close();
    }
  };

  const field = (value: string, set: (v: string) => void) => ({
    value,
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      set(e.target.value);
      touch();
    },
  });
  const tb = (e: { preventDefault: () => void }) => e.preventDefault(); // garde la sélection de l'éditeur
  const minimized = mode === 'min';

  return (
    <div className={'composer composer--' + mode} role="dialog" aria-label={t.compose.dialog} onKeyDown={onKey}>
      <div className="composer-head" onClick={() => minimized && setMode('normal')}>
        <b>{minimized ? subject.trim() || t.compose.new : t.compose.new}</b>
        <button type="button" className="icon-btn sm composer-mode-btn cmp-first" aria-label={minimized ? t.compose.expand : t.compose.minimize} onClick={(e) => { e.stopPropagation(); setMode(minimized ? 'normal' : 'min'); }}>
          <Icon name={minimized ? 'chevUp' : 'minimize'} size={16} />
        </button>
        <button type="button" className="icon-btn sm composer-mode-btn" aria-label={mode === 'max' ? t.compose.shrink : t.compose.fullscreen} onClick={(e) => { e.stopPropagation(); setMode(mode === 'max' ? 'normal' : 'max'); }}>
          <Icon name={mode === 'max' ? 'shrink' : 'expand'} size={15} />
        </button>
        <button type="button" className="icon-btn sm" aria-label={t.compose.close} onClick={(e) => { e.stopPropagation(); void close(); }}>
          <Icon name="x" size={16} />
        </button>
      </div>
      <div className="composer-body-wrap">
        <div className="composer-field">
          <label htmlFor="cmp-to">{t.compose.to}</label>
          <input id="cmp-to" autoComplete="off" placeholder="destinataire@exemple.fr" autoFocus={!p.init.to} {...field(to, setTo)} />
          <div className="cmp-toggles">
            {!showCc && <button type="button" tabIndex={-1} className="icon-btn sm" aria-label={t.compose.addCc} onClick={() => setShowCc(true)}>{t.compose.cc}</button>}
            {!showBcc && <button type="button" tabIndex={-1} className="icon-btn sm" aria-label={t.compose.addBcc} onClick={() => setShowBcc(true)}>{t.compose.bcc}</button>}
          </div>
        </div>
        {showCc && (
          <div className="composer-field">
            <label htmlFor="cmp-cc">{t.compose.cc}</label>
            <input id="cmp-cc" autoComplete="off" {...field(cc, setCc)} />
            <button type="button" className="icon-btn sm" aria-label={t.compose.removeCc} onClick={() => { setShowCc(false); setCc(''); touch(); }}><Icon name="x" size={14} /></button>
          </div>
        )}
        {showBcc && (
          <div className="composer-field">
            <label htmlFor="cmp-bcc">{t.compose.bcc}</label>
            <input id="cmp-bcc" autoComplete="off" {...field(bcc, setBcc)} />
            <button type="button" className="icon-btn sm" aria-label={t.compose.removeBcc} onClick={() => { setShowBcc(false); setBcc(''); touch(); }}><Icon name="x" size={14} /></button>
          </div>
        )}
        <div className="composer-field">
          <label htmlFor="cmp-subject">{t.compose.subject}</label>
          <input id="cmp-subject" autoComplete="off" {...field(subject, setSubject)} />
        </div>
        {errors && <p className="msg-error" role="alert">{errors}</p>}
        <div className="composer-body">
          <div
            ref={body}
            className="rte"
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={t.compose.body}
            data-placeholder={t.compose.placeholder}
            onInput={touch}
            onKeyUp={saveSel}
            onMouseUp={saveSel}
            onPaste={(e) => void onPaste(e)}
          />
        </div>
        {(attachments.length > 0 || uploading > 0) && (
          <div className="composer-attach">
            {attachments.map((a) => (
              <div className="attach" key={a.blobId}>
                <div className="fi">{(a.name.split('.').pop() ?? '').slice(0, 4).toUpperCase() || 'FIC'}</div>
                <div className="attach-tx">
                  <div className="fn">{a.name}</div>
                  <div className="fs">{formatSize(a.size)}</div>
                </div>
                <button type="button" className="icon-btn sm attach-dl" aria-label={t.compose.removeAttachment(a.name)} onClick={() => { setAttachments((l) => l.filter((x) => x.blobId !== a.blobId)); touch(); }}>
                  <Icon name="x" size={14} />
                </button>
              </div>
            ))}
            {uploading > 0 && <span className="cmp-uploading" role="status">{t.compose.uploading}</span>}
          </div>
        )}
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
        <input ref={imageRef} type="file" accept="image/*" hidden onChange={(e) => void onPickImage(e)} />
        {showFormat && (
          <div className="composer-toolbar">
            <button type="button" className="tb-btn" aria-label={t.compose.undo} onMouseDown={tb} onClick={() => exec('undo')}><Icon name="undo" size={16} /></button>
            <button type="button" className="tb-btn" aria-label={t.compose.redo} onMouseDown={tb} onClick={() => exec('redo')}><Icon name="redo" size={16} /></button>
            <span className="tb-sep" />
            <select className="tb-font" value={font} aria-label={t.compose.font} onMouseDown={saveSel} onChange={(e) => { setFont(e.target.value); exec('fontName', FONTS[e.target.value]); }}>
              {Object.keys(FONTS).map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
            <div className="tb-menu-wrap">
              <button type="button" className={'tb-btn tb-size' + (menu === 'size' ? ' on' : '')} aria-label={t.compose.size} onMouseDown={tb} onClick={() => openMenu('size')}>
                <b>T</b><b className="sm">T</b><Icon name="chevDown" size={11} />
              </button>
              {menu === 'size' && (
                <>
                  <div className="menu-scrim2" onClick={() => setMenu(null)} />
                  <div className="tb-pop list">
                    {SIZES.map((v, i) => <button type="button" key={v} className="tb-pop-item" onMouseDown={tb} onClick={() => { exec('fontSize', v); setMenu(null); }}>{t.compose.sizes[i]}</button>)}
                  </div>
                </>
              )}
            </div>
            <span className="tb-sep" />
            <button type="button" className="tb-btn" aria-label={t.compose.bold} onMouseDown={tb} onClick={() => exec('bold')}><Icon name="bold" size={16} /></button>
            <button type="button" className="tb-btn" aria-label={t.compose.italic} onMouseDown={tb} onClick={() => exec('italic')}><Icon name="italic" size={16} /></button>
            <button type="button" className="tb-btn" aria-label={t.compose.underline} onMouseDown={tb} onClick={() => exec('underline')}><Icon name="underline" size={16} /></button>
            <div className="tb-menu-wrap">
              <button type="button" className={'tb-btn' + (menu === 'color' ? ' on' : '')} aria-label={t.compose.color} onMouseDown={tb} onClick={() => openMenu('color')}><Icon name="textColor" size={16} /></button>
              {menu === 'color' && (
                <>
                  <div className="menu-scrim2" onClick={() => setMenu(null)} />
                  <div className="tb-pop swatches">
                    {COLORS.map((c) => <button type="button" key={c} className="swatch" style={{ background: c }} aria-label={c} onMouseDown={tb} onClick={() => { exec('foreColor', c); setMenu(null); }} />)}
                  </div>
                </>
              )}
            </div>
            <span className="tb-sep" />
            <div className="tb-menu-wrap">
              <button type="button" className={'tb-btn' + (menu === 'align' ? ' on' : '')} aria-label={t.compose.align} onMouseDown={tb} onClick={() => openMenu('align')}><Icon name="alignLeft" size={16} /><Icon name="chevDown" size={11} /></button>
              {menu === 'align' && (
                <>
                  <div className="menu-scrim2" onClick={() => setMenu(null)} />
                  <div className="tb-pop row">
                    {ALIGNS.map((a) => <button type="button" key={a.cmd} className="tb-btn" aria-label={a.label} onMouseDown={tb} onClick={() => { exec(a.cmd); setMenu(null); }}><Icon name={a.icon} size={16} /></button>)}
                  </div>
                </>
              )}
            </div>
            <button type="button" className="tb-btn" aria-label={t.compose.listNumber} onMouseDown={tb} onClick={() => exec('insertOrderedList')}><Icon name="listNumber" size={16} /></button>
            <button type="button" className="tb-btn" aria-label={t.compose.listBullet} onMouseDown={tb} onClick={() => exec('insertUnorderedList')}><Icon name="listBullet" size={16} /></button>
            <button type="button" className="tb-btn" aria-label={t.compose.outdent} onMouseDown={tb} onClick={() => exec('outdent')}><Icon name="outdent" size={16} /></button>
            <button type="button" className="tb-btn" aria-label={t.compose.indent} onMouseDown={tb} onClick={() => exec('indent')}><Icon name="indent" size={16} /></button>
          </div>
        )}
        <div className="composer-foot">
          <div className="send-split">
            <button type="button" className="btn-primary send-main" disabled={sending || uploading > 0} onClick={() => void send()}>
              <Icon name="send" size={16} /> {t.compose.send}
            </button>
          </div>
          <button type="button" className={'icon-btn' + (showFormat ? ' on' : '')} aria-label={t.compose.format} aria-pressed={showFormat} onClick={() => setShowFormat((v) => !v)}><span className="aa-glyph">Aa</span></button>
          <button type="button" className="icon-btn" aria-label={t.compose.attach} onClick={() => fileRef.current?.click()}><Icon name="paperclip" size={17} /></button>
          <button type="button" className="icon-btn" aria-label={t.compose.link} onClick={insertLink}><Icon name="link" size={17} /></button>
          <div className="tb-emoji-wrap">
            <button type="button" className={'icon-btn' + (menu === 'emoji' ? ' on' : '')} aria-label={t.compose.emoji} onClick={() => openMenu('emoji')}><Icon name="smile" size={17} /></button>
            {menu === 'emoji' && (
              <>
                <div className="emoji-scrim" onClick={() => setMenu(null)} />
                <div className="emoji-pop">
                  {EMOJIS.map((e) => <button type="button" key={e} className="emoji-cell" onClick={() => { setMenu(null); exec('insertText', e); }}>{e}</button>)}
                </div>
              </>
            )}
          </div>
          <button type="button" className="icon-btn" aria-label={t.compose.image} onClick={() => imageRef.current?.click()}><Icon name="image" size={17} /></button>
          <button type="button" className="icon-btn" aria-label={t.compose.signature} onClick={toggleSignature}><Icon name="signature" size={17} /></button>
          <button type="button" className="icon-btn cmp-discard" aria-label={t.compose.discard} onClick={() => void discard()}><Icon name="trash2" size={17} /></button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Points d'entrée — barre latérale, bouton flottant, `c`, brouillons**

1. `web/src/ui/Sidebar.tsx` : ajouter la prop `onCompose: () => void;` (type et déstructuration), et juste après la `div` `account-wrap` :

```tsx
        <button type="button" className="compose-btn" onClick={onCompose}>
          <Icon name="compose" size={17} /> {t.compose.new}
        </button>
```

2. `web/src/app/useShortcuts.ts` :
   - interface `Shortcuts` : ajouter `compose(): void;` ;
   - la garde `inPopup` vise aussi l'éditeur : `document.activeElement?.closest('.popover, .user-menu, .composer')` ;
   - dans le `switch`, ajouter `case 'c':` et `case 'C':` → `return run(k.compose);` (le `g` puis `c` reste traité avant, dans la branche `awaitingG`).

3. `web/src/app/MailApp.tsx` :
   - import React : ajouter `useRef` (`import { useCallback, useEffect, useMemo, useRef, useState } from 'react';`) ;
   - imports : `import { emailInit, type ComposeInit } from '../jmap/compose';`, `import { rolesOf } from '../jmap/mail';` (ajouter à l'import existant de `../jmap/mail`), `import { deleteDraft, inliner, loadEmail, loadIdentities, pickIdentity, saveDraft, type Identity } from '../jmap/send';`, `import { Composer } from '../ui/Composer';`, `import { Icon } from '../ui/icons';`, `import { useSend } from './useSend';`.
   - après les autres `useState` :

```tsx
  const [compose, setCompose] = useState<{ key: number; init: ComposeInit } | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const identityLoad = useRef<Promise<Identity | null> | null>(null);
  const openCompose = useCallback((init: ComposeInit) => setCompose({ key: Date.now(), init }), []);
  const send = useSend(client, store, show, openCompose);
  // Un cache d'images intégrées par éditeur ouvert.
  const inline = useMemo(() => inliner(client.upload), [client, compose?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const newMessage = useCallback(() => openCompose({ to: '', cc: '', bcc: '', subject: '', html: '', attachments: [], inReplyTo: null, references: null }), [openCompose]);
```

   - après l'effet qui ouvre/ferme le fil :

```tsx
  // Identité d'envoi : celle de l'adresse de connexion (écart n° 7) ; chargée une fois, attendue par l'éditeur si besoin.
  const ensureIdentity = useCallback(
    () =>
      (identityLoad.current ??= loadIdentities(client).then(
        (list) => {
          const i = pickIdentity(list, client.session()?.username ?? '');
          setIdentity(i);
          return i;
        },
        () => {
          identityLoad.current = null;
          return null;
        },
      )),
    [client],
  );
  useEffect(() => {
    if (s.status === 'ready') void ensureIdentity();
  }, [s.status, ensureIdentity]);
```

   - après `createLabel` :

```tsx
  // Dossier Brouillons : ouvrir une ligne rouvre le brouillon dans l'éditeur (écart n° 6).
  const inDrafts = route.name === 'folder' && route.folder === 'drafts';
  const openDraft = async (threadId: string) => {
    const row = s.list?.items.find((i) => i.threadId === threadId);
    if (!row) return;
    try {
      openCompose(emailInit(await loadEmail(client, row.id)));
    } catch {
      show(t.toast.failed);
    }
  };
```

   - `useShortcuts({ … })` : ajouter `compose: () => { if (!compose) newMessage(); },`.
   - `<Sidebar …>` : ajouter `onCompose={() => { setNavOpen(false); newMessage(); }}`.
   - `<MailList …>` : remplacer `onOpen={openThread}` par `onOpen={(id) => (inDrafts ? void openDraft(id) : openThread(id))}`.
   - à la fin de la `div` `.app` (après `<Reader … />`) :

```tsx
        {compose ? (
          <Composer
            key={compose.key}
            init={compose.init}
            identity={identity}
            ensureIdentity={ensureIdentity}
            maxUpload={client.session()?.maxSizeUpload ?? 50_000_000}
            upload={client.upload}
            inline={inline}
            saveDraft={(d, previousId) => saveDraft(client, rolesOf(s.mailboxes), d, previousId)}
            deleteDraft={(id) => deleteDraft(client, id)}
            onSend={async (d, draftId) => {
              const i = identity ?? (await ensureIdentity());
              return i ? send(i.id, d, draftId) : false;
            }}
            onClose={(saved) => {
              setCompose(null);
              if (saved) show(t.compose.draftSaved);
            }}
            onError={(msg) => show(msg)}
          />
        ) : (
          <button type="button" className="fab" aria-label={t.compose.new} onClick={newMessage}>
            <Icon name="compose" size={19} />
            <span className="fab-label">{t.compose.new}</span>
          </button>
        )}
```

- [ ] **Step 5: Styles**

Ajouter en fin de `web/src/mail.css` :

```css
/* ===== Plan 4b : rédaction ===== */
.composer .cmp-toggles { display: flex; gap: 4px; }
.composer .cmp-first { margin-left: auto; }
.composer .msg-error { margin: 4px 14px; }
.composer .cmp-discard { margin-left: auto; }
.composer-attach { display: flex; flex-wrap: wrap; gap: 8px; padding: 6px 14px; }
.composer-attach .attach { max-width: 230px; }
.composer-attach .cmp-uploading { align-self: center; font-size: 12px; color: var(--muted); }
.send-split .send-main:only-child { border-radius: var(--r-sm); }
```

- [ ] **Step 6: Vérifier**

Run: `cd web && npm run build && npm test`
Expected: build OK ; suite verte.

Run: `bash tests/e2e-web.sh`
Expected: PASS (20 tests : 17 existants + 3 rédaction).

- [ ] **Step 7: Commit**

```bash
git add web/src/ui/Composer.tsx web/src/app/useSend.ts web/src/app/useToast.ts web/src/app/MailApp.tsx web/src/app/useShortcuts.ts web/src/ui/Sidebar.tsx web/src/mail.css web/e2e/compose.spec.ts tests/e2e-web.sh
git commit -m "feat(web): éditeur de message — envoi annulable côté serveur, brouillons automatiques, pièces jointes, raccourci c"
```

---

### Task 4: Répondre, répondre à tous, transférer — barre de réponse et réponse rapide

**Files:**
- Modify: `web/src/ui/Reader.tsx`, `web/src/app/MailApp.tsx`, `web/src/mail.css`, `web/e2e/helpers.ts`
- Create: `web/e2e/reply.spec.ts`

**Interfaces:**
- Consumes : `replyDraft`, `replyInit`, `forwardInit`, `replyRecipients`, `ComposeInit`, `Draft` (tâche 1) ; `fromOf`, `Identity` (tâche 2) ; `openCompose`, `identity`, `send` (`MailApp`, tâche 3) ; `fullDate` ; `nameOf`.
- Produces : `ReaderProps` gagne `me: string`, `identity: Identity | null`, `onQuickSend: (d: Draft) => Promise<boolean>`, `onCompose: (init: ComposeInit) => void`. Sélecteurs Playwright : bouton « Répondre à <nom>… », « Répondre à tous » (si plusieurs destinataires), « Transférer » ; champ « Votre réponse » ; bouton « Envoyer » de la réponse rapide ; bouton « Ouvrir dans l’éditeur ».
- `helpers.ts` : `MailOptions.attachment?: { name: string; content: string }` ; `ServerEmail.hasAttachment`.

- [ ] **Step 1: Aides et scénarios Playwright (rouges)**

Dans `web/e2e/helpers.ts` :
- `MailOptions` devient `export interface MailOptions { html?: string; messageId?: string; inReplyTo?: string; attachment?: { name: string; content: string } }` ;
- dans `sendMail`, après la ligne `'if o.get("html"): …',` ajouter la ligne `'if o.get("attachment"): a = o["attachment"]; m.add_attachment(a["content"].encode(), maintype="application", subtype="octet-stream", filename=a["name"])',` ;
- `ServerEmail` gagne `hasAttachment: boolean` et la liste `properties` d'`emailsBySubject` gagne `'hasAttachment'`.

`web/e2e/reply.spec.ts` :

```ts
import { expect, test } from '@playwright/test';
import { emailsBySubject, env, expectInbox, roleId, row, sendMail, signIn } from './helpers';

const alice = () => env('E2E_ALICE_EMAIL');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('stalmail.sendDelay', '0'));
  await signIn(page, alice(), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
});

test('réponse rapide dans un fil : la réponse part avec les en-têtes du fil', async ({ page }) => {
  const id = `rep-${Date.now()}`;
  const subject = `question ${id}`;
  sendMail(alice(), subject, { messageId: `${id}@e2e.test` });
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).click();
  await page.getByRole('button', { name: /^Répondre à .+…$/ }).click();
  await page.getByLabel('Votre réponse').fill('Bien reçu, merci.');
  await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(page.getByRole('status').getByText('Message envoyé')).toBeVisible();
  const sent = (await roleId('sent'))!;
  await expect.poll(async () => {
    const emails = await emailsBySubject(subject);
    return emails.some((e) => e.mailboxIds[sent]) && new Set(emails.map((e) => e.threadId)).size === 1;
  }, { timeout: 20_000 }).toBe(true);
});

test('transférer : l’éditeur reprend la pièce jointe, le message transféré la contient', async ({ page }) => {
  const subject = `transfert ${Date.now()}`;
  sendMail(alice(), subject, { attachment: { name: 'devis.pdf', content: 'PDF e2e' } });
  await expect(row(page, subject)).toBeVisible({ timeout: 15_000 });
  await row(page, subject).click();
  await page.getByRole('button', { name: 'Transférer' }).click();
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  await expect(c.getByLabel('Objet')).toHaveValue(`Fwd: ${subject}`);
  await expect(c.getByText('devis.pdf')).toBeVisible();
  await c.getByLabel('À', { exact: true }).fill(alice());
  await c.getByRole('button', { name: 'Envoyer' }).click();
  // Le filtre « sujet » de Stalwart ignore le préfixe « Fwd: » : on cherche le sujet de base.
  await expect.poll(async () => (await emailsBySubject(subject)).some((e) => e.subject.startsWith('Fwd: ') && e.hasAttachment), { timeout: 20_000 }).toBe(true);
});
```

Run: `bash tests/e2e-web.sh`
Expected: FAIL (pas de barre de réponse).

- [ ] **Step 2: `web/src/ui/Reader.tsx`**

1. Imports : ajouter `import { forwardInit, replyDraft, replyInit, replyRecipients, type ComposeInit, type Draft } from '../jmap/compose';` et `import { fromOf, type Identity } from '../jmap/send';`.
2. `ReaderProps` : ajouter

```ts
  me: string;
  identity: Identity | null;
  onQuickSend: (d: Draft) => Promise<boolean>;
  onCompose: (init: ComposeInit) => void;
```

   et les déstructurer dans `Reader`.
3. Avec les autres hooks (avant le `if (!thread)`) :

```tsx
  const [replyMode, setReplyMode] = useState<'reply' | 'replyAll' | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (replyMode) replyRef.current?.focus();
  }, [replyMode]);
```

   et dans l'effet existant qui suit `thread?.id`, ajouter `setReplyMode(null);` et `setReplyText('');`.
4. Après les calculs (`const spam = acts.spam;` …), ajouter :

```tsx
  const quoteDate = last ? fullDate(last.sentAt ?? last.receivedAt) : '';
  const recipientsCount = (last?.to?.length ?? 0) + (last?.cc?.length ?? 0);
  const closeReply = () => {
    setReplyMode(null);
    setReplyText('');
  };
  const sendReply = async () => {
    if (!last || !replyMode || !identity || !replyText.trim()) return;
    setReplying(true);
    const ok = await onQuickSend(replyDraft(last, replyMode, replyText.trim(), fromOf(identity), me, quoteDate));
    setReplying(false);
    if (ok) closeReply();
  };
```

5. Juste après la `div` `rows-in` qui liste les messages (toujours dans le fragment du fil chargé), ajouter :

```tsx
              {replyMode ? (
                <div className="quick-reply fade-in">
                  <div className="qr-head">
                    <Icon name={replyMode === 'replyAll' ? 'replyAll' : 'reply'} size={15} />
                    {replyMode === 'replyAll' ? t.compose.replyAllTitle : t.compose.replyTitle}
                    {replyMode === 'reply' && <b className="qr-who"> {nameOf(replyRecipients(last, 'reply', me).to[0])}</b>}
                    <button type="button" className="icon-btn sm qr-expand" aria-label={t.compose.openEditor} onClick={() => { onCompose(replyInit(last, replyMode, replyText, me, quoteDate)); closeReply(); }}>
                      <Icon name="expand" size={15} />
                    </button>
                    <button type="button" className="icon-btn sm" aria-label={t.compose.cancelReply} onClick={closeReply}>
                      <Icon name="x" size={16} />
                    </button>
                  </div>
                  <textarea
                    ref={replyRef}
                    value={replyText}
                    aria-label={t.compose.yourReply}
                    placeholder={t.compose.placeholder}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        void sendReply();
                      } else if (e.key === 'Escape' && !replyText) {
                        e.stopPropagation();
                        closeReply();
                      }
                    }}
                  />
                  <div className="qr-foot">
                    <button type="button" className="btn-primary" disabled={!replyText.trim() || replying || !identity} onClick={() => void sendReply()}>
                      <Icon name="send" size={16} /> {t.compose.send}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="reply-bar">
                  <button type="button" className="reply-bar-main" onClick={() => setReplyMode('reply')}>
                    <Icon name="reply" size={16} />
                    <span className="rb-text">{t.compose.reply(nameOf(replyRecipients(last, 'reply', me).to[0]))}</span>
                  </button>
                  {recipientsCount > 1 && (
                    <button type="button" className="reply-bar-alt" onClick={() => setReplyMode('replyAll')}>
                      <Icon name="replyAll" size={17} />
                      <span>{t.compose.replyAll}</span>
                    </button>
                  )}
                  <button type="button" className="reply-bar-alt" onClick={() => onCompose(forwardInit(last, quoteDate))}>
                    <Icon name="forward" size={17} />
                    <span>{t.compose.forward}</span>
                  </button>
                </div>
              )}
```

- [ ] **Step 3: `MailApp.tsx`**

Passer au `<Reader …>` : `me={username}`, `identity={identity}`, `onQuickSend={(d) => (identity ? send(identity.id, d) : Promise.resolve(false))}`, `onCompose={openCompose}`.

- [ ] **Step 4: Styles**

Ajouter en fin de `web/src/mail.css` :

```css
.quick-reply .qr-expand { margin-left: auto; }
.quick-reply .qr-who { color: var(--ink); font-weight: 600; }
.quick-reply .qr-foot { display: flex; gap: 8px; padding: 8px 12px 12px; }
```

- [ ] **Step 5: Vérifier**

Run: `cd web && npm run build && npm test`
Expected: build OK ; suite verte.

Run: `bash tests/e2e-web.sh`
Expected: PASS (22 tests).

- [ ] **Step 6: Commit**

```bash
git add web/src/ui/Reader.tsx web/src/app/MailApp.tsx web/src/mail.css web/e2e/helpers.ts web/e2e/reply.spec.ts
git commit -m "feat(web): réponse rapide, répondre à tous, transfert avec les pièces jointes"
```

---

### Task 5: Clavier, spec, README, CHANGELOG

**Files:**
- Modify: `web/e2e/keyboard.spec.ts`, `docs/superpowers/specs/2026-09-30-stalmail-design.md`, `README.md`, `CHANGELOG.md`

**Interfaces:** aucune nouvelle.

- [ ] **Step 1: Scénario clavier (rédaction)**

Ajouter à la fin de `web/e2e/keyboard.spec.ts` :

```ts
test('rédiger et envoyer au clavier : c, Tab, Ctrl+Entrée (spec §8.2 scénario 6)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('stalmail.sendDelay', '0'));
  await signIn(page, env('E2E_ALICE_EMAIL'), env('E2E_ALICE_PASSWORD'));
  await expectInbox(page);
  const subject = `clavier-envoi ${Date.now()}`;
  await page.keyboard.press('c');
  const c = page.getByRole('dialog', { name: 'Rédaction' });
  await expect(c.getByLabel('À', { exact: true })).toBeFocused();
  await page.keyboard.type(env('E2E_ALICE_EMAIL'));
  await page.keyboard.press('Tab');
  await expect(c.getByLabel('Objet')).toBeFocused();
  await page.keyboard.type(subject);
  await page.keyboard.press('Tab');
  await page.keyboard.type('Envoyé au clavier.');
  await page.keyboard.press('Control+Enter');
  await expect(c).toHaveCount(0);
  await expect(row(page, subject)).toBeVisible({ timeout: 20_000 });
});
```

Run: `bash tests/e2e-web.sh`
Expected: PASS (23 tests) — ce scénario passe dès la tâche 3 ; il fixe le parcours.

- [ ] **Step 2: Spec (rév. 7)**

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md` :
1. En-tête : `Statut : en revue (rév. 7, après plan 4b ; rév. 6 : après plan 4a ; …)`.
2. §6, tableau de correspondance : ligne « Annulation d'envoi » → « soumission immédiate avec `HOLDFOR` (extension `FUTURERELEASE`) ; « Annuler » = `EmailSubmission/set` `undoStatus: canceled` + retour en Brouillons ; délai 0 / 10 / 30 s (défaut 10, `localStorage` `stalmail.sendDelay`) ». Ligne « Envoi » : préciser « enveloppe explicite (À + Cc + Cci) ; Cci absent des en-têtes ».
3. §7.3 : ajouter les points « Brouillon = `create` du nouveau + `destroy` de l'ancien (un Email est immuable), 1500 ms après la dernière modification, un enregistrement à la fois » ; « Champs d'adresses vides omis (Stalwart refuse `null`) » ; « Tout HTML inséré dans l'éditeur (citation, signature, brouillon rouvert, collage) est assaini » ; « Réponse rapide (texte) pour Répondre / Répondre à tous, avec passage à l'éditeur ; Transférer ouvre l'éditeur et reprend les pièces jointes » ; « Citation construite depuis le texte de l'original » ; « Ouvrir un brouillon depuis Brouillons ouvre l'éditeur » ; « Expéditeur : identité de l'adresse de connexion, nom seulement s'il diffère de l'adresse ».
4. §7 (blocs « livré ») : ajouter « **Plan 4b (livré)** : éditeur, envoi annulable côté serveur, brouillons automatiques, pièces jointes et images intégrées, réponse rapide, répondre à tous, transfert, raccourcis `c` et Ctrl+Entrée. »
5. §8.2 : scénarios 3 et 6 (rédaction comprise) livrés au plan 4b ; reste le 7.
6. §6, paragraphe **`push.ts`** : remplacer « un `onChange` de rattrapage est émis après toute tentative précédente » par « un `onChange` de rattrapage est émis à chaque connexion, la première comprise (un changement survenu pendant l'ouverture du flux n'est pas notifié) ».
7. §11, tableau : ajouter « Envoi différé | `FUTURERELEASE` (`HOLDFOR`) + `undoStatus: canceled` : rien n'est livré, essai réel » ; « Message-ID | attribué par le serveur à un `Email/set create` : essai réel » ; « Champs d'adresses | `null` refusé (`invalidProperties`) → propriété omise : essai réel ».

- [ ] **Step 3: README et CHANGELOG**

`README.md`, ligne des raccourcis du webmail (section Développement) : ajouter « `c` nouveau message, Ctrl+Entrée envoyer ».

`CHANGELOG.md`, `[Unreleased]` → `### Ajouté` :

```markdown
- Webmail : rédaction — éditeur (mise en forme, pièces jointes, images intégrées, signature), brouillons enregistrés automatiquement, envoi avec « Annuler » pendant 10 s (différé côté serveur : le message part même si l'onglet est fermé), réponse rapide, répondre à tous, transfert avec les pièces jointes, raccourcis `c` et Ctrl+Entrée.
```

- [ ] **Step 4: Commit**

```bash
git add web/e2e/keyboard.spec.ts docs/superpowers/specs/2026-09-30-stalmail-design.md README.md CHANGELOG.md
git commit -m "docs: spec rév. 7 (plan 4b) ; parcours clavier de rédaction testé"
```
