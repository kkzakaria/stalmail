# Tri et alertes (1.5.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rubrique de réglages « Tri et alertes » (réponse automatique, règles simples, expéditeurs bloqués et sûrs) et actions « Bloquer l'expéditeur », « Toujours accepter cet expéditeur », « Filtrer les messages similaires » dans le webmail.

**Architecture:** Un module JMAP pur et testable (`web/src/jmap/filters.ts`) traduit entre les objets Stalwart (`x:BlockedSender`, `x:SafeSender`, `x:MailRule`, `VacationResponse`, `SieveScript`) et des formulaires simples ; une API mince par-dessus `client.request` (nouvelle option `caps`). L'interface tient dans `web/src/ui/Filters.tsx` (panneau + cartes) et `web/src/ui/RuleEditor.tsx` (fenêtre) ; `MailApp` câble le bandeau de réponse automatique et les actions de menu.

**Tech Stack:** React 19 + TypeScript (tsc, pas d'ESLint), Vitest, Playwright (via `tests/e2e-web.sh`), Stalwart 1.2.4.

**Spec:** `docs/superpowers/specs/2026-12-15-tri-et-alertes-design.md` (lire §2 et §5 avant chaque tâche).

## Global Constraints

- Branche `feat/tri-et-alertes` ; aucune Task ne commence avant la fin de la Task 0 ; commits signés (`git commit -S`), messages en français, terminés par :
  `Co-Authored-By: <modèle qui a écrit le code> <noreply@anthropic.com>` (ex. `Claude Opus 5.5`, `Claude Sonnet 5.5`, `Claude Fable 5.2` ; une ligne par modèle ayant contribué, Opus 5.5 toujours présent) puis `Claude-Session: https://claude.ai/code/session_01Nv4Gss9zTDYwPTG44ACsnB`.
- Jamais de push, PR, fusion, tag ni déploiement sans accord explicite de l'utilisateur.
- Ne jamais toucher aux projets docker compose `stalmail` et `stalmail-local` ; ne jamais afficher de secret ; ne jamais commiter `.superpowers/`.
- Textes visibles en français, dans `web/src/strings.ts` (aucune chaîne en dur dans les composants).
- Capacités JMAP : `urn:stalwart:jmap` (listes, règles), `urn:ietf:params:jmap:vacationresponse`, `urn:ietf:params:jmap:sieve` ; toujours sur le **compte principal** (`primaryAccountId`).
- Aucune nouvelle portée OAuth, aucune nouvelle dépendance npm.
- Une mise à jour d'activation de règle n'envoie que `isEnabled` ; une règle hors sous-ensemble n'est jamais réécrite.
- Nouvelle règle : `position` = max existant + 10 (0 si aucune) ; `stopProcessing` jamais envoyé.
- Listes : comparaison insensible à la casse, adresses stockées en minuscules ; `@domaine` couvre ses sous-domaines.
- Domaines grand public (blocage d'adresse seulement) : `gmail.com`, `googlemail.com`, `outlook.com`, `outlook.fr`, `hotmail.com`, `hotmail.fr`, `live.com`, `live.fr`, `msn.com`, `yahoo.com`, `yahoo.fr`, `icloud.com`, `me.com`, `orange.fr`, `wanadoo.fr`, `free.fr`, `sfr.fr`, `laposte.net`, `gmx.fr`, `gmx.com`, `proton.me`, `protonmail.com`.
- Vérification de chaque tâche : `cd web && npm run typecheck && npm test` ; e2e : `bash tests/e2e-web.sh` (filtre : `bash tests/e2e-web.sh filters.spec.ts`).

## Review Focus

1. **Erreur au chargement ou en plein enregistrement** — la carte affiche l'erreur, garde la saisie, et les autres cartes restent utilisables (Task 4 : e2e « carte indisponible » avec `page.route`).
2. **Expéditeur avec majuscules ou nom affiché** (`"Promo" <Promo@Exemple.COM>`) — bloqué en `promo@exemple.com`, détecté comme doublon de l'entrée existante (Task 1 : `senderOf` et `normalizeEntry`).
3. **Règle créée ailleurs avec opérateur `matches` ou condition avancée** — affichée en lecture seule, jamais éditable (Task 1 : `ruleToForm` renvoie `null`). Plusieurs valeurs restent modifiables.
6. **Bloquer quelqu'un de son propre domaine** — seule l'adresse est proposée ; les messages de l'utilisateur ne bougent jamais (Task 3 et Task 6).
4. **Dossier ou étiquette d'une règle supprimé depuis** — le résumé dit « dossier supprimé » au lieu de planter ; l'éditeur ne s'ouvre pas sur un id inconnu (Task 1 : `summarize`, Task 5).
5. **Dates de réponse automatique : fin avant début, ou fin passée** — enregistrement refusé avec un message ; bandeau absent si la fin est passée (Task 1 : `vacationState`, Task 4).

---

### Task 0: Essai préalable de livraison (aucun code produit)

**Files:** aucun dans le dépôt ; journal dans `.superpowers/tri-alertes/task0.log` (jamais commité).

- [ ] **Step 1:** Démarrer l'installation de test comme `tests/e2e-web.sh` (sans lancer Playwright) ou réutiliser la méthode du spike (`.superpowers/tri-alertes/spike-stalwart-1.2.4.log`). Avec JMAP en Basic (alice) et `urn:stalwart:jmap` dans `using` :
  1. règle `Subject contains "t0-trash"` → `moveTo: { <id Corbeille>: true }` ; envoyer un message correspondant → `Email/query` : présent dans la Corbeille ?
  2. créer une étiquette E ; règle `Subject contains "t0-copy"` → `copyTo: { E: true }` ; envoyer → un seul email, `mailboxIds` = {Inbox, E} ? Sinon refaire avec `moveTo: { Inbox: true, E: true }`.
  3. détruire E, renvoyer `t0-copy` → où arrive le message ?
  4. créer un script Sieve personnel actif (`SieveScript/set` + `onSuccessActivateScript`) ; télécharger son blob **avec le jeton OAuth du webmail** (pas en Basic) via `downloadUrl` du compte principal → 200 ?
  5. nettoyer (règles, étiquette, script, réactiver aucun script).
- [ ] **Step 2:** Consigner les 4 résultats dans le journal et dans le ledger ; en déduire : `TRASH_OK` (Corbeille proposée ou non), `LABEL_MODE` = `'copyTo' | 'moveBoth' | 'none'`, comportement étiquette supprimée (avertissement à la suppression requis ou non, Task 5), `SIEVE_BLOB_OK`. Ces valeurs fixent Tasks 1, 2 et 5 ; si `LABEL_MODE` = `'none'` ou `TRASH_OK` faux, prévenir l'utilisateur avant de continuer (la conception promet ces actions).

### Task 1: Modèle et conversions (`filters.ts`, pur)

**Files:**
- Create: `web/src/jmap/filters.ts`
- Test: `web/src/jmap/filters.test.ts`

**Interfaces:**
- Consumes: `Roles` et `Mailbox` de `web/src/jmap/mail.ts`.
- Produces :
  ```ts
  export const STALWART = 'urn:stalwart:jmap', VACATION = 'urn:ietf:params:jmap:vacationresponse', SIEVE = 'urn:ietf:params:jmap:sieve';
  export type SenderKind = 'blocked' | 'safe';
  export interface SenderEntry { id: string; address: string }
  export interface MailRule { id: string; name: string; position: number; isEnabled: boolean; conditions: Record<string, unknown>; actions: Record<string, unknown> }
  export type Field = 'from' | 'to' | 'subject';
  export type Op = 'is' | 'contains' | 'domain';
  export interface RuleForm { name: string; field: Field; op: Op; values: string[]; moveTo: string | null; labels: string[]; seen: boolean; flag: boolean }
  export interface Vacation { isEnabled: boolean; fromDate: string | null; toDate: string | null; subject: string | null; textBody: string | null; htmlBody: string | null }
  export function normalizeEntry(input: string): string | null;              // 'x@y.fr' | '@y.fr' en minuscules, ou null si invalide
  export function senderOf(a: { name?: string | null; email: string }): string; // email en minuscules
  export function isFreeMail(domain: string): boolean;
  export function conflict(entry: string, other: SenderEntry[]): { same: SenderEntry } | { coveredBy: SenderEntry } | null;
  export function ruleToForm(r: MailRule): RuleForm | null;                  // null = « créée ailleurs »
  export function formToRule(f: RuleForm): Pick<MailRule, 'name' | 'conditions' | 'actions'>;
  export function summarize(f: RuleForm, boxName: (id: string) => string | null): string;
  export function nextPosition(rules: MailRule[]): number;
  export function vacationState(v: Vacation, now: Date): { kind: 'active' } | { kind: 'scheduled'; from: Date } | null;
  export function checkVacation(v: Vacation): 'endBeforeStart' | null;
  export function includesManaged(script: string): boolean;                  // /^\s*include\s+(:personal\s+|:once\s+)*"managed"\s*;/m (ponytail: ignore les commentaires /* */ ; faux positif sans gravité)
  export function matchesSender(entry: string, email: string): boolean;      // adresse exacte, ou domaine et sous-domaines si entry commence par '@'
  ```

- [ ] **Step 1: Write the failing tests** (`filters.test.ts`, Vitest) :

```ts
test('normalizeEntry', () => {
  expect(normalizeEntry(' Promo@Exemple.COM ')).toBe('promo@exemple.com');
  expect(normalizeEntry('@Spam.Example')).toBe('@spam.example');
  for (const bad of ['', 'promo', '@', 'a@b', 'a b@c.fr', '@@x.fr']) expect(normalizeEntry(bad)).toBeNull();
});
test('conflict : identique puis couvert par un domaine', () => {
  const safe = [{ id: 's1', address: 'a@x.fr' }, { id: 's2', address: '@y.fr' }];
  expect(conflict('a@x.fr', safe)).toEqual({ same: safe[0] });
  expect(conflict('b@mail.y.fr', safe)).toEqual({ coveredBy: safe[1] });
  expect(conflict('b@x.fr', safe)).toBeNull();
});
test('senderOf', () => { expect(senderOf({ name: 'Promo', email: 'Promo@Exemple.COM' })).toBe('promo@exemple.com'); });
test('matchesSender', () => {
  expect(matchesSender('@x.fr', 'A@Mail.X.fr')).toBe(true);
  expect(matchesSender('@x.fr', 'a@xx.fr')).toBe(false);
  expect(matchesSender('a@x.fr', 'A@X.FR')).toBe(true);
});
test('isFreeMail', () => { expect(isFreeMail('GMAIL.com')).toBe(true); expect(isFreeMail('exemple.fr')).toBe(false); });
const form: RuleForm = { name: 'Factures', field: 'from', op: 'domain', values: ['fournisseur.fr'], moveTo: 'f', labels: ['g'], seen: true, flag: false };
test('formToRule → ruleToForm : aller-retour sans perte', () => {
  const r = { id: 'r', position: 10, isEnabled: true, ...formToRule(form) };
  expect(r.conditions).toEqual({ matchAll: { '0': { '@type': 'From', operator: 'domain', values: { 'fournisseur.fr': true } } } });
  expect(r.actions).toEqual({ moveTo: { f: true }, copyTo: { g: true }, addKeywords: { $seen: true } }); // forme selon LABEL_MODE (Task 0)
  expect(ruleToForm(r)).toEqual(form);
});
test('ruleToForm : null hors sous-ensemble', () => {
  const base = { id: 'r', name: 'n', position: 0, isEnabled: true, ...formToRule(form) };
  const cases = [
    { conditions: { ...base.conditions, matchAny: { '0': { '@type': 'From', operator: 'is', values: { 'a@b.fr': true } } } } },
    { conditions: { matchAll: { '0': { '@type': 'SizeOver', kilobytes: 1000 } } } },
    { conditions: { matchAll: { '0': { '@type': 'Subject', operator: 'matches', values: { 'x*': true } } } } },
    { conditions: { matchAll: { '0': { '@type': 'Subject', operator: 'domain', values: { 'x.fr': true } } } } },
    { actions: { ...base.actions, redirect: { addresses: { 'x@y.fr': true }, keepCopy: true } } },
    { actions: { moveTo: { f: true, h: true } } },
    { actions: { addKeywords: { $seen: true, perso: true } } },
    { actions: { stopProcessing: true } },
  ];
  for (const c of cases) expect(ruleToForm({ ...base, ...c } as MailRule)).toBeNull();
});
test('ruleToForm accepte la forme complète renvoyée par le serveur (valeurs par défaut)', () => {
  const server = { id: 'r', name: 'n', position: 0, isEnabled: true,
    conditions: { matchAll: { '0': { '@type': 'Subject', operator: 'contains', values: { promo: true } } }, matchAny: {}, matchNone: {} },
    actions: { addKeywords: { $flagged: true }, removeKeywords: {}, clearKeywords: false, setImportance: null, redirect: null, reply: null, copyTo: {}, moveTo: {}, discard: false, reject: null, stopProcessing: false } };
  expect(ruleToForm(server as MailRule)).toEqual({ name: 'n', field: 'subject', op: 'contains', values: ['promo'], moveTo: null, labels: [], seen: false, flag: true });
});
test('ToOrCc ↔ to, Subject is/contains', () => {
  const f = { ...form, field: 'to' as const, op: 'is' as const, values: ['moi@x.fr', 'toi@x.fr'] };
  expect(formToRule(f).conditions).toEqual({ matchAll: { '0': { '@type': 'ToOrCc', operator: 'is', values: { 'moi@x.fr': true, 'toi@x.fr': true } } } });
});
test('summarize', () => {
  const name = (id: string) => ({ f: 'Factures', g: 'Compta' })[id] ?? null;
  expect(summarize(form, name)).toBe("Si l'expéditeur est du domaine fournisseur.fr alors ranger dans « Factures », ajouter l'étiquette « Compta », marquer comme lu");
  expect(summarize({ ...form, moveTo: 'zz', labels: [] }, name)).toContain('« dossier supprimé »');
});
test('nextPosition', () => { expect(nextPosition([])).toBe(0); expect(nextPosition([{ position: 5 }, { position: 30 }] as MailRule[])).toBe(40); });
test('vacationState et checkVacation', () => {
  const now = new Date('2026-12-20T10:00:00Z');
  const v: Vacation = { isEnabled: true, fromDate: null, toDate: null, subject: null, textBody: 'x', htmlBody: null };
  expect(vacationState(v, now)).toEqual({ kind: 'active' });
  expect(vacationState({ ...v, toDate: '2026-12-19T00:00:00Z' }, now)).toBeNull();
  expect(vacationState({ ...v, fromDate: '2026-12-22T00:00:00Z' }, now)).toEqual({ kind: 'scheduled', from: new Date('2026-12-22T00:00:00Z') });
  expect(vacationState({ ...v, isEnabled: false }, now)).toBeNull();
  expect(checkVacation({ ...v, fromDate: '2026-12-22T00:00:00Z', toDate: '2026-12-21T00:00:00Z' })).toBe('endBeforeStart');
});
test('includesManaged', () => {
  expect(includesManaged('require "include";\ninclude "managed";\n')).toBe(true);
  expect(includesManaged('include :personal "managed";')).toBe(true);
  expect(includesManaged('include :global "managed";')).toBe(false);
  expect(includesManaged('# include "managed";')).toBe(false);
});
```

- [ ] **Step 2: Run** `cd web && npx vitest run src/jmap/filters.test.ts` — Expected: FAIL (module absent).
- [ ] **Step 3: Implement** `filters.ts`. Mapping champs : `from`↔`From`, `to`↔`ToOrCc`, `subject`↔`Subject` ; opérateurs permis : adresses `is|contains|domain`, objet `contains|is`. Sous-ensemble (spec §5.3) : exactement une entrée dans `matchAll`, `matchAny`/`matchNone` absents ou vides ; actions seulement `moveTo` (≤ 1 boîte, ou {Inbox, étiquettes} si `LABEL_MODE = 'moveBoth'`), `copyTo`, `addKeywords` ⊆ {`$seen`,`$flagged`} ; « vide » = absent, `null`, `false`, `{}` ou `[]` ; toute autre clé d'action non vide → `null` ; une règle sans aucune action reconnue → `null`. `formToRule` omet les actions vides. Libellés de `summarize` : « l'expéditeur / un destinataire / l'objet », « est / contient / est du domaine / est exactement » (objet + `is`), valeurs jointes par « ou », actions : « ranger dans « X » », « ajouter l'étiquette « X » », « marquer comme lu », « ajouter aux favoris ». Le nom de règle par défaut proposé par l'éditeur = `summarize` tronqué à 60 caractères (Task 5).
- [ ] **Step 4: Run** the test again — Expected: PASS.
- [ ] **Step 5: Commit** `git add web/src/jmap/filters.ts web/src/jmap/filters.test.ts && git commit -S -m "Tri et alertes : modèle des règles, listes et réponse automatique" …`

### Task 2: Appels JMAP (`caps` dans le client, `createFiltersApi`)

**Files:**
- Modify: `web/src/jmap/client.ts:105-120` (option `caps`)
- Modify: `web/src/jmap/filters.ts` (API)
- Test: `web/src/jmap/client.test.ts`, `web/src/jmap/filters.test.ts`

**Interfaces:**
- Consumes: `Client` (`request`, `download`, `session`), Task 1.
- Produces :
  ```ts
  // client.request(calls, { caps: string[] }) : ajoute caps à using ET force accountId = primaryAccountId.
  // client.download(blobId, name, type, { primary: true }) : télécharge sur le compte principal (aujourd'hui s.accountId).
  export interface FiltersApi {
    senders(kind: SenderKind): Promise<SenderEntry[]>;
    addSender(kind: SenderKind, address: string): Promise<SenderEntry>;
    removeSender(kind: SenderKind, id: string): Promise<void>;
    rules(): Promise<MailRule[]>;                                   // triées par position puis ordre reçu
    createRule(r: Pick<MailRule, 'name' | 'conditions' | 'actions' | 'position'>): Promise<string>;
    updateRule(id: string, patch: Partial<Pick<MailRule, 'name' | 'conditions' | 'actions' | 'isEnabled'>>): Promise<void>;
    destroyRule(id: string): Promise<void>;
    swapSender(to: SenderKind, address: string, removeId: string): Promise<SenderEntry>; // retrait de l'autre liste + ajout, dans UNE requête
    vacation(): Promise<Vacation>;                                  // VacationResponse/get ids ['singleton']
    setVacation(patch: Partial<Vacation>): Promise<void>;           // n'envoie que les champs donnés
    foreignSieve(): Promise<boolean>;                               // true si un script actif ≠ 'managed' sans include, OU illisible
  }
  export function createFiltersApi(client: Pick<Client, 'request' | 'download'>): FiltersApi;
  ```
  Erreurs : réutiliser `result()`/`setResult()` et `JmapError` existants (pas de nouvelle classe d'erreur).
  Objets : `x:BlockedSender` / `x:SafeSender` (`/get` ids null, `/set` create `{address}`, destroy) ; `x:MailRule/get|set` ; `VacationResponse/get|set` (update `singleton`) ; `SieveScript/get` (ids null, `isActive`, `name`, `blobId`) puis `download(blobId, 'script.siv', 'application/sieve')` et `includesManaged`. `foreignSieve` : `false` seulement si `SieveScript/get` échoue ; script actif étranger dont le téléchargement échoue → `true` (spec §5.1).

- [ ] **Step 1: Write failing tests** : dans `client.test.ts`, `request(calls, { caps: ['urn:stalwart:jmap'] })` envoie `using` contenant `urn:stalwart:jmap` et l'`accountId` principal alors qu'un compte partagé est choisi ; dans `filters.test.ts`, avec un faux `request` : `addSender('blocked','a@x.fr')` envoie `['x:BlockedSender/set', { create: { n: { address: 'a@x.fr' } } }, …]` et renvoie `{ id, address }` ; `notCreated` → rejette avec `JmapError` ; `swapSender('blocked','a@x.fr','s1')` envoie `x:SafeSender/set destroy ['s1']` et `x:BlockedSender/set create` dans la même requête ; `setVacation({ isEnabled: false })` envoie `update: { singleton: { isEnabled: false } }` seul ; `updateRule('r', { isEnabled: false })` envoie `update: { r: { isEnabled: false } }` et rien d'autre ; `rules()` trie `[{position:10},{position:0}]` → `[0,10]` ; `foreignSieve` : `[{name:'managed',isActive:true}]` → false, `[{name:'perso',isActive:true,blobId:'b'}]` avec contenu sans include → true, avec `include "managed";` → false, `download` qui rejette → true, `SieveScript/get` qui rejette → false.
- [ ] **Step 2: Run** `npx vitest run src/jmap` — Expected: FAIL.
- [ ] **Step 3: Implement** (signatures ci-dessus).
- [ ] **Step 4: Run** `npm run typecheck && npx vitest run src/jmap` — Expected: PASS.
- [ ] **Step 5: Commit** (« Tri et alertes : appels JMAP sur le compte principal »).

### Task 3: Store — déplacer seulement les messages d'un expéditeur

**Files:**
- Modify: `web/src/jmap/store.ts:231-290` (`act`)
- Test: `web/src/jmap/store.test.ts`

**Interfaces:**
- Produces : `act(a: Action, threadIds: string[], only?: { from: string; except: string[] }): Promise<Undo | null>` — avec `only`, `Email/get` demande aussi `from` ; seuls les emails dont l'expéditeur vérifie `matchesSender(only.from, …)` **et n'est pas dans `only.except`** (adresses de l'utilisateur) reçoivent le correctif ; pas de mise à jour optimiste (la liste se met à jour par le push habituel). Sans `only` : comportement inchangé. Exposer aussi `ensureArchive(): Promise<string>` (renvoie l'id d'Archivés, créé au besoin).

- [ ] **Step 1: Write failing test** `act spam only from` : fil de 3 emails (de `promo@x.fr`, de `moi@x.fr`, de `Promo@X.fr`), `except: ['moi@x.fr']` → avec `{ from: 'promo@x.fr' }` puis `{ from: '@x.fr' }`, `Email/set` ne met à jour que les 1er et 3e (jamais `moi@x.fr`) ; l'annulation renvoie les inverses de ces deux seuls.
- [ ] **Step 2: Run** `npx vitest run src/jmap/store.test.ts` — FAIL.
- [ ] **Step 3: Implement** avec `matchesSender` (Task 1).
- [ ] **Step 4: Run** `npm run typecheck && npm test` — PASS.
- [ ] **Step 5: Commit** (« Store : action limitée aux messages d'un expéditeur »).

### Task 4: Rubrique « Tri et alertes » (réponse automatique, listes, règles en liste)

**Files:**
- Create: `web/src/ui/Filters.tsx`
- Modify: `web/src/ui/Settings.tsx` (SECTIONS, props, `panel()`), `web/src/strings.ts` (`t.settings.sections.filters` = `{ name: 'Tri et alertes', desc: 'Règles, expéditeurs bloqués, réponse automatique' }` et `t.filters.*`), `web/src/app/MailApp.tsx` (passer `filters`)
- Test: `web/e2e/filters.spec.ts` (créé ici, complété aux tâches suivantes)

**Interfaces:**
- Consumes: `FiltersApi`, fonctions de Task 1 ; `Card`, `Row`, `Switch` de `Settings.tsx` ; `Label` de `ui/bits.tsx`.
- Produces :
  ```ts
  // Settings.tsx : SECTIONS gagne { id: 'filters', icon: 'filter', group: 'account' } entre 'labels' et 'privacy'.
  // SettingsProps gagne : filters: FiltersApi | null (null quand un compte partagé est actif → section masquée de la nav,
  //   et /settings/filters retombe sur 'profile') ; mailboxes: Mailbox[] ; onVacationChange: (v: Vacation) => void ;
  //   editRule: RuleForm | null ; onEditRuleDone: () => void (appelé à la fermeture de l'éditeur, remet editRule à null).
  export function FiltersPanel(p: { api: FiltersApi; mailboxes: Mailbox[]; labels: Label[]; onToast: (m: string) => void; onVacationChange: (v: Vacation) => void; editRule: RuleForm | null; onEditRuleDone: () => void }): JSX.Element;
  ```
  Comportement (spec §5.2) : chaque carte charge ses données indépendamment ; toute erreur de **chargement** → carte remplacée par `t.filters.unavailable` ; erreur d'**enregistrement** → message dans la carte, saisie conservée. Avertissement Sieve (`foreignSieve()` vrai) en tête : `t.filters.sieveWarning`. Réponse automatique : `<input type="date">` début/fin (stockés en UTC à 00:00 du jour local pour le début, 23:59:59 pour la fin), objet, message (`<textarea>`) ; si `htmlBody` non nul, phrase `t.filters.htmlReplaced` et `htmlBody: null` à l'enregistrement ; `checkVacation` bloque avec `t.filters.endBeforeStart`. Listes : champ + bouton « Bloquer » / « Ajouter », `normalizeEntry` → `t.filters.invalidEntry` ; doublon → `t.filters.duplicate` ; `conflict` : `same` → `swapSender` (une requête), toast `t.filters.movedFrom(kind)` ; `coveredBy` → refus `t.filters.covered(domain)` avec bouton « Retirer @domaine ». Règles : liste triée, `summarize` sous le nom, `Switch` (patch `isEnabled` seul), Supprimer (confirmation), Modifier (Task 5) ; `ruleToForm` null → badge `t.filters.foreign` et pas de bouton Modifier.

- [ ] **Step 1: Write failing e2e** `filters.spec.ts` (alice ; nettoyage via `jmap()` en `beforeEach` **et** `afterEach` : vider les deux listes, détruire les règles et scripts Sieve personnels de test, remettre `VacationResponse` inactif — les specs suivantes en dépendent) :
  - « listes : ajouter, refuser l'invalide, exclusion mutuelle » : Réglages → Tri et alertes ; bloquer `Promo@Exemple.COM` → ligne `promo@exemple.com` ; `promo` → « Adresse ou @domaine invalide » ; ajouter `promo@exemple.com` aux sûrs → toast « retiré des expéditeurs bloqués » et la ligne quitte la liste bloquée ; vérifier par `jmap(['x:BlockedSender/get',…])` (ajouter `urn:stalwart:jmap` et `urn:ietf:params:jmap:vacationresponse` au `using` de `helpers.jmap`).
  - « réponse automatique : enregistrée, fin avant début refusée » : activer, dates, objet, message → `VacationResponse/get` reflète les valeurs ; fin < début → message `endBeforeStart`, rien d'envoyé.
  - « carte indisponible » : `page.route` sur l'API JMAP renvoie une erreur de méthode `forbidden` pour `x:MailRule/get` → carte Règles affiche « indisponible », la carte Expéditeurs bloqués reste utilisable.
  - « script Sieve personnel : avertissement » : créer par `jmap` un script personnel actif sans `include` → l'avertissement s'affiche en tête de la rubrique (prouve aussi le téléchargement avec le jeton du webmail).
  - « règle créée ailleurs : lecture seule, désactivation sans perte » : créer par `jmap` une règle `HasAttachment` → `addKeywords: { perso: true }` ; elle s'affiche avec « Créée ailleurs », sans « Modifier » ; l'interrupteur la désactive ; relue par l'API, `conditions` et `actions` sont identiques et `isEnabled` faux.
- [ ] **Step 2: Run** `bash tests/e2e-web.sh filters.spec.ts` — FAIL.
- [ ] **Step 3: Implement** `Filters.tsx`, câblage `Settings.tsx` et `MailApp.tsx` (`createFiltersApi(client)` mémorisé ; `null` si `shared`).
- [ ] **Step 4: Run** `npm run typecheck && npm test && bash tests/e2e-web.sh filters.spec.ts settings.spec.ts` — PASS.
- [ ] **Step 5: Commit** (« Réglages : rubrique Tri et alertes »).

### Task 5: Éditeur de règle

**Files:**
- Create: `web/src/ui/RuleEditor.tsx`
- Modify: `web/src/ui/Filters.tsx`, `web/src/strings.ts`, `web/src/app/MailApp.tsx` (ensureArchive si « Archivés » choisi)
- Test: `web/e2e/filters.spec.ts`

**Interfaces:**
- Consumes: `RuleForm`, `formToRule`, `summarize`, `nextPosition` ; fenêtre existante (`Modal`/focus trap) ; `store.ensureArchive(): Promise<string>` (Task 3 ; utiliser l'id renvoyé, la prop `mailboxes` n'est pas encore à jour). Corbeille proposée seulement si `TRASH_OK` (Task 0). Si Task 0 a montré qu'une étiquette supprimée perd le courrier : la suppression d'une étiquette citée par une règle (Réglages → Étiquettes) affiche un avertissement et propose de désactiver ces règles.
- Produces : `RuleEditor({ initial, mailboxes, labels, roles, onSave, onClose }: { initial: RuleForm; …; onSave: (f: RuleForm) => Promise<void>; onClose: () => void })`. Ouvert par « Nouvelle règle » (form vide : `field 'from'`, `op 'is'`), par « Modifier », et par `FiltersPanel.editRule` (Task 6). Champs : Si [l'expéditeur|un destinataire|l'objet] [opérateur selon le champ] [valeurs séparées par des virgules (ponytail : une virgule dans un fragment d'objet est impossible à saisir), ≤ 64, chaque adresse validée pour `is`, chaque domaine sans `@` pour `domain`] ; Alors : « Ranger dans » (aucun / Archivés / Corbeille / Indésirables / chaque étiquette, ids via `roles`), « Ajouter l'étiquette » (cases), « Marquer comme lu », « Ajouter aux favoris » ; au moins une action sinon `t.filters.needAction` ; Nom prérempli par `summarize` (60 car.) tant que l'utilisateur ne l'a pas modifié. Création : `createRule({...formToRule(f), position: nextPosition(rules)})` ; modification : `updateRule(id, {name, conditions, actions})`.

- [ ] **Step 1: Write failing e2e** « règle : objet contient → étiquette + lu » : créer une étiquette par l'UI existante ; Nouvelle règle : l'objet contient `regle-e2e-<ts>`, ajouter l'étiquette, marquer comme lu, Enregistrer → la règle apparaît avec son résumé ; `sendMail(alice, 'regle-e2e-<ts> test')` → `emailsBySubject` : un email, `$seen`, `mailboxIds` contient l'id de l'étiquette (et la boîte de réception si `copyTo` validé en Task 2) ; « Modifier » rouvre l'éditeur prérempli.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run typecheck && npm test && bash tests/e2e-web.sh filters.spec.ts` — PASS.
- [ ] **Step 5: Commit** (« Tri et alertes : éditeur de règle »).

### Task 6: Actions de message (bloquer, toujours accepter, filtrer)

**Files:**
- Create: `web/src/app/block.ts` (+ `block.test.ts`)
- Modify: `web/src/ui/Reader.tsx` (menu « Plus »), `web/src/ui/RowMenu.tsx`, `web/src/app/MailApp.tsx`, `web/src/strings.ts`, `web/e2e/helpers.ts` (`sendMail(to, subject, opts, as?: { email: string; password: string })` : `From` et l'authentification SMTP prennent `as` ; adresse et mot de passe passés par l'**environnement** du processus python, jamais par argv)
- Test: `web/src/app/block.test.ts`, `web/e2e/filters.spec.ts`

**Interfaces:**
- Consumes: `FiltersApi`, `conflict`, `isFreeMail`, `senderOf`, `store.act(a, ids, { from })` (Task 3), `t.toast.undo`, `show` de `MailApp`.
- Produces :
  ```ts
  // Expéditeur visé : dernier email (ordre du fil) dont l'expéditeur n'est pas dans `mine` ; null → action masquée.
  export function blockTarget(emails: { from: Address[] | null }[], mine: string[]): string | null;
  export function canBlock(folder: string | null, target: string | null, shared: boolean): boolean; // faux dans sent, drafts, et si shared
  ```
  `mine` = adresses des identités + `username`, en minuscules ; passé en `only.except` à `store.act`. Le choix « tout le domaine » est absent si `isFreeMail(d)` **ou si `d` est le domaine d'une adresse de `mine`**. Menu ligne : `emails` = `[item]` (seul l'email de tête est connu ; s'il est de l'utilisateur, l'entrée est masquée). Menu lecteur : tous les emails du fil.
  - **Bloquer l'expéditeur** → fenêtre de confirmation : choix radio « cette adresse » / « tout le domaine @d » (radio domaine absente selon la règle ci-dessus), phrase `t.filters.sieveWarning` si `foreignSieve()`. Confirmer : si `conflict(entry, safe)` → `same` : `swapSender('blocked', entry, id)` ; `coveredBy` : refus avec `t.filters.covered` ; sinon `addSender('blocked', entry)` ; puis `store.act({ type: 'spam' }, [threadId], { from: entry, except: mine })` ; si le lecteur est ouvert et que tous les emails du fil sont de cet expéditeur, `closeThread()`. Toast `t.filters.blocked` + Annuler : `removeSender('blocked', newId)`, ré-ajout de l'entrée sûre retirée, puis l'annulation du déplacement.
  - **Toujours accepter cet expéditeur** (dossier `junk` seulement) : symétrique avec la liste sûre et `{ type: 'inbox' }` ; pas de choix de domaine (adresse seulement) ; confirmation avec `t.filters.sieveWarning` seulement si `foreignSieve()`, sinon action directe avec Annuler.
  - **Filtrer les messages similaires** : navigue vers `/settings/filters` et ouvre l'éditeur avec `{ field: 'from', op: 'is', values: [target], … }` (état passé à `FiltersPanel.editRule`).

- [ ] **Step 1: Write failing unit tests** `block.test.ts` : `blockTarget` sur `[{from:[{email:'a@x.fr'}]},{from:[{email:'Moi@Ici.fr'}]}]` avec `mine=['moi@ici.fr']` → `'a@x.fr'` ; tout de moi → `null` ; `from: null` ignoré ; `canBlock('sent', 'a@x.fr', false)` faux, `canBlock('inbox', 'a@x.fr', true)` faux, `canBlock('inbox','a@x.fr',false)` vrai.
- [ ] **Step 2: Write failing e2e** (`sendMail(..., { from: bob })`) :
  - « bloquer depuis un message » : bob → alice `bloc-e2e-<ts>` ; ouvrir, Plus → Bloquer l'expéditeur → **le choix « tout le domaine @example.test » est absent** (domaine d'alice) ; Confirmer → le message quitte la boîte de réception, toast « Expéditeur bloqué » ; nouvel envoi de bob → `emailsBySubject` : dans Indésirables avec `$junk`.
  - « bloquer puis Annuler » : bob → alice `annul-e2e-<ts>` ; Bloquer, Confirmer, cliquer aussitôt « Annuler » dans le toast → `x:BlockedSender/get` vide et message revenu en boîte de réception.
  - « toujours accepter » : avec bob bloqué, ouvrir son message dans Indésirables → Toujours accepter → bob dans les sûrs, absent des bloqués, message dans la boîte de réception.
  - « filtrer les messages similaires » : depuis un message de bob → l'éditeur s'ouvre avec `bob@example.test` prérempli.
  - « boîte partagée : actions absentes » : dans `shared.spec.ts`, après bascule sur la boîte partagée, le menu Plus n'a ni « Bloquer l'expéditeur » ni « Filtrer », et la nav des réglages n'a pas « Tri et alertes ».
- [ ] **Step 3: Run** `npx vitest run src/app/block.test.ts && bash tests/e2e-web.sh filters.spec.ts shared.spec.ts` — FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** `npm run typecheck && npm test && bash tests/e2e-web.sh` (suite complète) — PASS.
- [ ] **Step 6: Commit** (« Messages : bloquer, toujours accepter, filtrer les messages similaires »).

### Task 7: Bandeau de réponse automatique, aide, version 1.5.0

**Files:**
- Modify: `web/src/app/MailApp.tsx` (état `vacation`, lu au démarrage du compte principal et via `onVacationChange`), `web/src/ui/MailList.tsx` (bandeau au-dessus de la liste), `web/src/ui/Help.tsx` (entrée « Tri et alertes »), `web/src/strings.ts`, `VERSION`, `web/package.json` (`npm version 1.5.0 --no-git-tag-version`), `CHANGELOG.md`, `docs/superpowers/specs/2026-09-30-stalmail-design.md` §7.4
- Test: `web/e2e/filters.spec.ts`

**Interfaces:**
- Consumes: `vacationState`, `FiltersApi.vacation/setVacation`.
- Produces : prop `MailList` `banner?: ReactNode`. Textes : `t.filters.bannerActive` = « Réponse automatique active », bouton « Désactiver » (`setVacation({ isEnabled: false })`, rien d'autre ; toast `t.filters.vacationOff`) ; `t.filters.bannerScheduled(date)` = « Réponse automatique programmée à partir du {date longue} ». Absent si compte partagé ou `vacationState` null. Rafraîchi au démarrage, après enregistrement dans les réglages, et à chaque `onReconnect`/retour d'onglet déjà utilisé par `watchUpdate` (pas de nouvelle minuterie).

- [ ] **Step 1: Write failing e2e** « bandeau » : activer la réponse automatique dans les réglages, fermer → bandeau « Réponse automatique active » ; « Désactiver » → bandeau disparu et `VacationResponse/get` `isEnabled` faux ; date de début à J+2 → « programmée à partir du ».
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** ; Help : entrée « Tri et alertes » qui ouvre `/settings/filters`.
- [ ] **Step 4: Version et docs** : `VERSION` = `1.5.0`, `npm version 1.5.0 --no-git-tag-version` dans `web`, section `## 1.5.0 — <date>` dans `CHANGELOG.md` (Ajouté : rubrique Tri et alertes, actions de message ; `### Migration` : « Rien à faire : `./install.sh upgrade latest`. Si vous avez un script Sieve personnel actif, ajoutez `include "managed";` pour garder vos filtres en plus des règles. ») ; spec parente §7.4 : remplacer « V1.1 » par un renvoi vers `2026-12-15-tri-et-alertes-design.md`.
- [ ] **Step 5: Run** `npm run build && npm test && bash tests/e2e-web.sh` — PASS.
- [ ] **Step 6: Commit** (« 1.5.0 : Tri et alertes »).
