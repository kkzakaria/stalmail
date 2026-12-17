# Transfert du courrier (1.6.0) Implementation Plan

> **Note :** aucun avis de non-remise n'est généré (voir la conception 1.6.0 §9).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transférer tout le courrier (carte « Transfert ») ou certains messages (action « transférer à » de l'éditeur de règle) depuis « Tri et alertes », sans jamais transférer de spam ni perdre un transfert en silence.

**Architecture:** Tout passe par `x:MailRule` (action `redirect`), comme les règles de la 1.5.0. `web/src/jmap/filters.ts` (pur) apprend la forme « transfert » ; `Filters.tsx` gagne la carte ; `RuleEditor.tsx` l'action ; `MailApp` les rappels au-dessus de la liste. `install.sh` relève le plafond de transferts du serveur (`x:SieveUserInterpreter`).

**Tech Stack:** React 19 + TypeScript, Vitest, Playwright via `tests/e2e-web.sh`, bash (`tests/unit.sh`), Stalwart 1.2.4.

**Spec:** `docs/superpowers/specs/2026-12-16-transfert-design.md` (lire §2 et §5 avant chaque tâche ; la spec 1.5.0 `2026-12-15-tri-et-alertes-design.md` §5 décrit l'existant). Essai réel : `.superpowers/tri-alertes-1-6/spike-transfert.md` et ses journaux (non commités).

## Global Constraints

- Branche `feat/transfert` ; aucune tâche de code ne commence avant la fin de la Task 0 ; commits signés (`git commit -S`), messages en français, terminés par une ligne `Co-Authored-By: Claude <Modèle> <noreply@anthropic.com>` par modèle ayant contribué (Opus 5.5 toujours présent), puis `Claude-Session: https://claude.ai/code/session_01Nv4Gss9zTDYwPTG44ACsnB`.
- Jamais de push, PR, fusion, tag ni déploiement sans accord explicite de l'utilisateur.
- Ne jamais toucher aux projets docker compose `stalmail` et `stalmail-local` ; ne jamais afficher de secret ; ne jamais commiter `.superpowers/`.
- e2e : une seule exécution à la fois (attendre que `docker ps -a --filter name=stalmail-webe2e -q` soit vide) ; jamais de `pkill` ni de `docker compose down` à la main.
- Textes visibles en français dans `web/src/strings.ts`. Aucune nouvelle dépendance, aucune nouvelle portée OAuth.
- Exception spam, toujours écrite dans une règle qui transfère : `matchNone: { "0": { "@type": "SpamScore", "percent": 50 } }` (plus l'exception « avis de non-remise » si la Task 0 l'exige, même traitement partout). Reconnaissance **champ par champ**, jamais par `JSON.stringify` (le serveur réordonne les clés).
- Action : `redirect: { addresses: { "<adresse>": true }, keepCopy: <bool> }`, **une** adresse, en minuscules. `stopProcessing` jamais envoyé. Mise à jour d'une règle de transfert global : `isEnabled` et/ou `actions` entier — jamais de chemin de patch (`actions/redirect`).
- Plafond webmail : `FORWARD_MAX = 5` adresses de transfert actives. Serveur (`install.sh`) : `maxRedirects` ≥ 5, `maxOutMessages` ≥ 10, jamais abaissés ; échec = arrêt, comme les autres réglages.
- Erreurs d'enregistrement ou d'activation : `JmapError` `forbidden` → texte « administrateur » ; autre `JmapError` → sa `message` (description du serveur) ; jamais avalées en « échec » générique.
- Compte partagé actif : carte, action et rappels masqués (comme la 1.5.0).
- e2e : assertion négative (« rien chez X ») seulement **après** un fait positif sur le même envoi (arrivée chez une autre boîte, ou message sentinelle arrivé). Quand bob est la cible, l'expéditeur est perf (`E2E_PERF_EMAIL`).
- Vérification : `cd web && npm run typecheck && npm test` ; `bash tests/unit.sh` pour `install.sh` ; e2e `bash tests/e2e-web.sh filters.spec.ts` (suite complète à la dernière tâche).

## Review Focus

1. **Adresse saisie avec majuscules, espaces, chevrons ou nom affiché** (`" Moi@Perso.FR "`, `<a@b.fr>`, `a@b.fr;`) — `moi@perso.fr` accepté, le reste refusé avec un message (Task 2 : `parseForwardTarget`).
2. **Compte déjà au-dessus du plafond** — désactiver ou supprimer reste possible ; seul un geste qui ajoute un transfert actif est refusé (Task 2 : `canAddForward` ; Task 3).
3. **Règle « globale » modifiée ailleurs** (2ᵉ adresse, autre action, sans exception spam) — plus reconnue : carte vide, règle en lecture seule, jamais écrasée (Task 2 : `globalForward`, jeu d'essai = réponse serveur réelle).
4. **Droit de transférer retiré** (`forbidden`) à l'enregistrement **ou** à l'activation depuis la liste — message clair, saisie gardée (Task 3, Task 4).
5. **Transfert vers un alias de l'utilisateur** (`postmaster@…`) — refusé comme ses autres adresses (Task 3 e2e ; compléter `mine` si besoin).

---

### Task 0: Essai — avis de non-remise et transfert global (aucun code produit)

**But :** savoir si un avis de non-remise est retransféré par la règle globale (boucle possible), avant la Task 2.

- [ ] **Step 1:** Sur l'installation de test (méthode de l'essai `.superpowers/tri-alertes-1-6/spike-transfert.md` : spec Playwright temporaire `web/e2e/zz-dsn.spec.ts` lancée par `bash tests/e2e-web.sh zz-dsn.spec.ts`, supprimée à la fin), créer pour alice la règle globale exacte de la spec (`conditions: { matchAll: {}, matchNone: SPAM_GUARD }`, `redirect` vers `x@external.invalid`), d'abord avec `keepCopy: true` puis `false`.
- [ ] **Step 2:** Envoyer un message à alice ; pendant 60 s, compter dans les journaux du conteneur de test les envois Sieve (« Sieve sending message » ou équivalent) et les avis de non-remise ; lister les boîtes d'alice (avis reçu ? où ?).
- [ ] **Step 3:** Si l'avis est retransféré (plus d'un envoi Sieve) : essayer une seconde exception dans `matchNone` (expéditeur vide / `mailer-daemon@` via un test `From`, ou en-tête `Auto-Submitted` si le type de test existe dans la doc `x:MailRule`) et refaire l'essai jusqu'à un seul envoi. Relever la forme exacte **renvoyée** par `x:MailRule/get`.
- [ ] **Step 4:** Rapport `.superpowers/tri-alertes-1-6/task0-dsn.md` : faits, forme exacte de l'éventuelle exception (`DSN_GUARD`), réponse serveur complète d'une règle globale (pour le jeu d'essai de la Task 2). `git status` propre, aucun conteneur `stalmail-webe2e` restant.
- [ ] **Step 5:** Si l'exception est nécessaire, le contrôleur l'ajoute à la Global Constraint « Exception spam » (Task 2 l'écrit et la reconnaît avec `SPAM_GUARD`).

### Task 1: `install.sh` relève le plafond de transferts

**Files:**
- Modify: `install.sh` (nouvelle `sieve_limits_ensure` près de `rsvp_url_ensure` ; appel dans `stalwart_hardening` après `rsvp_url_ensure`)
- Test: `tests/unit.sh`
- Doc: `README.md` (section administration)

**Interfaces:**
- Produces: `sieve_limits_ensure` — lit `x:SieveUserInterpreter/get` `{ids:["singleton"]}` ; champ absent = défaut (`maxRedirects` 1, `maxOutMessages` 3) ; si l'un est sous le seuil (5 / 10), `x:SieveUserInterpreter/set` `update.singleton` avec **seulement** les champs à relever ; rc 0 rien à faire, 2 écrit, 1 échec (lecture ou écriture).
- Dans `stalwart_hardening` : rc 1 → `warn "réglage impossible : plafond de transferts"; return 1` (comme les autres) ; rc 2 → `reload=1`.

- [ ] **Step 1: Write failing tests** dans `tests/unit.sh` (mock `stalwart_api` comme `rsvp_mock`) :
  - « défauts (champs absents) → relevés, rc 2 » : requête == `[["x:SieveUserInterpreter/set",{update:{singleton:{maxRedirects:5,maxOutMessages:10}}},…]]` ;
  - « 1 / 3 explicites → relevés, rc 2 » ; « maxRedirects 8, maxOutMessages 3 → seul `maxOutMessages: 10` écrit, rc 2 » ;
  - « 5 / 10 ou plus → aucune écriture, rc 0 » ; « écriture refusée → rc 1 » ; « lecture en erreur → rc 1 » ;
  - « stalwart_hardening : plafond impossible → avertissement, rc 1 ; relevé → ReloadSettings ».
- [ ] **Step 2:** Dans **tous** les tests existants de `stalwart_hardening` qui simulent les `*_ensure` (`proxy_listener_ensure() { :; }` …), ajouter `sieve_limits_ensure() { :; }`.
- [ ] **Step 3: Run** `bash tests/unit.sh` — les nouveaux tests échouent, les anciens passent.
- [ ] **Step 4: Implement** `sieve_limits_ensure` (jq comme `rsvp_url_ensure`) et l'appel.
- [ ] **Step 5: README** (administration) : (1) `install.sh` relève le plafond de transferts du serveur — au plus 5 adresses de transfert et 10 messages sortants (réponse automatique comprise) par message reçu — à l'installation et à chaque mise à jour, sans abaisser une valeur plus haute ; (2) retirer le droit de transférer à un compte : désactiver dans la console d'administration les trois permissions `jmapSieveScriptCreate`, `jmapSieveScriptUpdate`, `sievePutScript` du compte (une seule ne suffit pas). Chemin exact des écrans s'il est relevable sur l'installation de test, sinon les permissions seules.
- [ ] **Step 6: Run** `bash tests/unit.sh` et `shellcheck install.sh` — PASS.
- [ ] **Step 7: Commit** (« install.sh : relever le plafond de transferts Sieve »).

### Task 2: Modèle du transfert (`filters.ts`, pur)

**Files:**
- Modify: `web/src/jmap/filters.ts`, `web/src/jmap/compose.ts` (exporter `EMAIL_RE`), `web/src/strings.ts` (`t.filters.forward.*`, `t.filters.summary.forward*`), et les littéraux `RuleForm` existants avec `forward: null` : `web/src/app/MailApp.tsx` (`similar`, « Filtrer les messages similaires »), `web/src/ui/Filters.tsx` (`EMPTY_RULE`), `web/src/ui/RuleEditor.tsx` (`draft`)
- Test: `web/src/jmap/filters.test.ts` (jeux d'essai existants complétés avec `forward: null`)

**Interfaces:**
- Consumes: `MailRule`, `RuleForm`, `ruleToForm`, `formToRule`, `summarize` (existants) ; `DSN_GUARD` si la Task 0 l'a fixé.
- Produces:
  - `RuleForm.forward: { to: string; keepCopy: boolean } | null`.
  - `export const SPAM_GUARD = { '0': { '@type': 'SpamScore', percent: 50 } }` ; `export const FORWARD_MAX = 5` ; `isGuard(matchNone: unknown): boolean` (comparaison champ par champ : clés attendues seulement, `@type` et `percent` exacts, tout ordre).
  - `ruleToForm` : accepte `matchNone` reconnu par `isGuard` **seulement** si `actions.redirect` est non vide ; `redirect` avec exactement une adresse et `keepCopy` booléen → `forward` ; avec `keepCopy: false`, toute autre action non vide → `null` ; règle dont la seule action est `redirect` valide. Plusieurs adresses, `keepCopy` absent, `redirect` sans garde, garde sans `redirect`, autre `matchNone` → `null`. Les champs d'action renvoyés à `null`/`false` par le serveur (`reply`, `setImportance`, `stopProcessing: false`…) restent « vides » (fonction `empty` existante).
  - `formToRule` : si `forward`, écrit `actions.redirect` et `conditions.matchNone = SPAM_GUARD` (+ garde Task 0) ; si `forward.keepCopy === false`, n'écrit **aucune** autre action.
  - `summarize` : « transférer à <adresse> » (+ « sans garder de copie »).
  - `export interface GlobalForward { rule: MailRule; to: string; keepCopy: boolean }` ; `export function globalForward(rules: MailRule[]): GlobalForward | null` — `matchAll` et `matchAny` vides, `isGuard(matchNone)`, seule action non vide `redirect` (une adresse, `keepCopy` booléen) ; plusieurs → plus petite `position`.
  - `export function globalForwardRule(to: string, keepCopy: boolean, rules: MailRule[], name: string): Pick<MailRule, 'name' | 'conditions' | 'actions' | 'position'>` — `conditions: { matchAll: {}, matchNone: SPAM_GUARD }`, `position = max(0, min(positions) − 10)` (0 si aucune règle).
  - `export function forwardCount(rules: MailRule[]): number` — somme des adresses `redirect` des règles `isEnabled`.
  - `export function canAddForward(rules: MailRule[], added: number): boolean` — `forwardCount(rules) + added <= FORWARD_MAX`.
  - `export function parseForwardTarget(raw: string, mine: string[]): { to: string } | { error: string }` — `trim` puis `EMAIL_RE` ; refus si invalide, `@domaine`, chevrons, nom affiché, plusieurs adresses, ou égale (insensible à la casse) à une adresse de `mine`. Messages `t.filters.forward.*` (« Adresse invalide », « Une seule adresse complète », « C'est l'une de vos adresses : inutile et sans effet »). Résultat en minuscules.

- [ ] **Step 1: Write failing tests** :
  - **jeu d'essai = réponse serveur réelle** (copiée du journal de l'essai / Task 0 : clés réordonnées, `reply: null`, `stopProcessing: false`…) : `globalForward` la reconnaît, `ruleToForm` d'une règle sélective réelle donne `forward` ;
  - aller-retour `formToRule`→`ruleToForm` avec `forward` (copie gardée ; non gardée) == formulaire d'origine (autres actions vides dans le second cas) ;
  - `formToRule` avec `keepCopy:false` et `moveTo`/`labels`/`seen` remplis → `actions` == `{ redirect: {...} }` seul ;
  - `ruleToForm` → `null` : deux adresses ; sans garde ; garde sans `redirect` ; SpamScore 60 ; `keepCopy` absent ; `keepCopy:false` + `moveTo` ;
  - `ruleToForm` valide pour une règle dont la seule action est `redirect` ;
  - `globalForward` : plus petite `position` ; `null` si condition `matchAll`, 2ᵉ action, 2 adresses, ou pas de garde ;
  - `globalForwardRule` : positions [0, 20] → 0 ; [30] → 20 ; [] → 0 ;
  - `forwardCount` : actives [1 adresse, 2 adresses] + inactive à 1 → 3 ; `canAddForward(rules à 5, 1)` faux ; `(rules à 6, 0)` vrai ;
  - `parseForwardTarget` : `" Moi@Perso.FR "` → `moi@perso.fr` ; `@perso.fr`, `a@b.fr, c@d.fr`, `Nom <a@b.fr>`, `<a@b.fr>`, `a@b.fr;`, `a@b` → erreur ; `Alice@Example.test` avec `mine=['alice@example.test']` → « vos adresses » ;
  - `summarize` : « … alors transférer à a@b.fr » et « … sans garder de copie ».
- [ ] **Step 2: Run** `cd web && npx vitest run src/jmap/filters.test.ts` — FAIL.
- [ ] **Step 3: Implement**, et `forward: null` dans les trois littéraux.
- [ ] **Step 4: Run** `npm run typecheck && npm test` — PASS.
- [ ] **Step 5: Commit** (« Transfert : modèle des règles de transfert »).

### Task 3: Carte « Transfert », liste des règles, état dans `MailApp`

**Files:**
- Modify: `web/src/ui/Filters.tsx` (carte `ForwardCard` entre « Réponse automatique » et « Règles » ; `Rules`), `web/src/ui/Settings.tsx` (passe `mine` et `onForwardChange`), `web/src/app/MailApp.tsx` (état `forward: GlobalForward | null` lu comme `vacation` — démarrage du compte principal, retour d'onglet, `onReconnect` —, mis à jour par `onForwardChange` ; **pas encore de rappel**), `web/src/strings.ts`, styles (classes de la carte « Réponse automatique »)
- Modify: `web/e2e/helpers.ts` (`emailsBySubject(subject, as?)` ; `sendSpam(to, subject)` : message GTUBE envoyé sans authentification sur le port 25 de l'installation de test, comme l'essai)
- Test: `web/e2e/filters.spec.ts`

**Interfaces:**
- Consumes: Task 2 (`globalForward`, `globalForwardRule`, `parseForwardTarget`, `canAddForward`), `FiltersApi.rules/createRule/updateRule`, `foreignSieve` (déjà chargé par `FiltersPanel`), `JmapError`, `ConfirmModal` (`web/src/ui/Modal.tsx`).
- Produces: props `FiltersPanel` `mine: string[]`, `onForwardChange: (f: GlobalForward | null) => void` (après chaque enregistrement de la carte et chaque bascule de la règle globale) ; état `forward` dans `MailApp` (lu par Task 5).
- Comportement (spec §5.1, §5.3, §5.4) :
  - champs : interrupteur, « À », « Garder une copie » (cochée), deux phrases fixes (spam non transféré ; refus possibles et avis de non-remise), « Enregistrer » ;
  - **activer** (interrupteur allumé + Enregistrer) : impossible tant que `mine` est vide ; `parseForwardTarget` ; relire `api.rules()` ; si l'enregistrement ajoute un transfert actif (création, ou règle inactive activée) et `!canAddForward(rules sans la règle globale, 1)` → refus « Au plus 5 transferts actifs : au-delà, le serveur n'enverrait pas les suivants. » ; `ConfirmModal` « Tous vos messages seront transférés à <adresse>. » + « Ils ne seront plus gardés dans cette boîte, sauf ceux qu'une règle range. » si copie décochée + la phrase d'avertissement Sieve de la 1.5.0 si `foreignSieve` vrai ; puis `createRule(globalForwardRule(...))` ou `updateRule(id, { isEnabled: true, actions: { redirect } })` ;
  - **désactiver** : règle existante → `updateRule(id, { isEnabled: false })` seul, sans confirmation, sans contrôle de plafond, même si `mine` est vide ; pas de règle → rien ;
  - erreurs : Global Constraint « Erreurs » ; saisie gardée ;
  - `Rules` : n'affiche pas `globalForward(rules)?.rule` ; l'interrupteur d'une règle qui transfère, passé à actif, relit `api.rules()` et refuse au-delà du plafond ; désactiver jamais bloqué ; `toggle` affiche l'erreur selon la Global Constraint (plus de « saveFailed » générique pour un `JmapError`).

- [ ] **Step 1: Write failing e2e** (nettoyage `clean()` existant étendu à toutes les règles d'alice, avant et après chaque test) :
  - « transfert global vers bob, copie gardée » : alice active, confirme ; perf envoie un objet unique à alice → arrivé chez bob (`emailsBySubject(s, bob)`) **et** chez alice ; la règle n'apparaît pas dans « Règles » ;
  - « sans copie » : attendre l'arrivée chez bob, **puis** vérifier rien chez alice (hors Envoyés) ;
  - « désactiver » : interrupteur coupé + Enregistrer → perf envoie S1 ; attendre S1 chez alice, puis vérifier S1 absent chez bob ; la règle existe (`x:MailRule/get`), `isEnabled` faux, adresse inchangée ;
  - « spam jamais transféré » : transfert global vers bob actif ; `sendSpam(alice, S2)` puis un message normal S3 de perf ; attendre S3 chez bob et S2 dans Indésirables d'alice, **puis** vérifier S2 absent chez bob ;
  - « adresse refusée » : saisir l'adresse d'alice, puis `postmaster@example.test` (alias d'alice dans l'installation de test ; si ce n'est pas un alias d'alice, prendre un alias réel lu par `x:Account/get` dans `tests/e2e-web.sh` ou le créer) → message « vos adresses », rien créé ; si l'alias passe, compléter `mine` dans `MailApp` avec les alias du compte (source à trouver : identités ou `x:Account`), c'est un défaut à corriger dans cette tâche ;
  - « plafond » : créer par l'API 5 règles actives qui transfèrent à bob (conditions d'objet distinctes, avec `SPAM_GUARD`) ; activer le transfert global → refus « Au plus 5 » ; désactiver l'une d'elles depuis la liste → réussi ; ré-activer → refus ;
  - « forbidden » : `page.route` sur l'API JMAP renvoyant `notCreated: { n: { type: 'forbidden' } }` pour `x:MailRule/set` → message « administrateur », saisie gardée.
- [ ] **Step 2: Run** `bash tests/e2e-web.sh filters.spec.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `cd web && npm run typecheck && npm test` puis `bash tests/e2e-web.sh filters.spec.ts` — PASS.
- [ ] **Step 5: Commit** (« Transfert : carte « Transfert » dans Tri et alertes »).

### Task 4: Action « transférer à » dans l'éditeur de règle

**Files:**
- Modify: `web/src/ui/RuleEditor.tsx`, `web/src/ui/Filters.tsx` (`Rules` passe `mine`, relit les règles avant d'enregistrer), `web/src/strings.ts`
- Test: `web/e2e/filters.spec.ts`

**Interfaces:**
- Consumes: Task 2 (`RuleForm.forward`, `parseForwardTarget`, `canAddForward`, `formToRule`), Task 3 (`mine` dans `FiltersPanel`).
- Comportement (spec §5.2) :
  - case « transférer à » + adresse + « garder une copie » (cochée) ; peut être la seule action ; une condition reste obligatoire ;
  - copie décochée → ranger, étiquettes, lu, favori désactivés (non écrits, Task 2) ;
  - enregistrement d'une règle **active** qui ajoute un transfert (nouvelle règle avec transfert, ou transfert ajouté à une règle qui n'en avait pas) : relire `api.rules()`, `canAddForward(rules sans la règle éditée, 1)` sinon refus (même texte) ; changer seulement l'adresse ou la copie n'est pas un ajout ;
  - adresse de transfert demandée et `mine` vide → « Enregistrer » désactivé ;
  - le `catch` d'enregistrement suit la Global Constraint « Erreurs » (plus de « saveFailed » générique pour un `JmapError`).

- [ ] **Step 1: Write failing e2e** :
  - « règle transférer à » : alice crée « l'objet contient <X> → transférer à bob » (copie gardée) ; perf envoie `<X>` à alice → chez bob et chez alice ; résumé « … alors transférer à bob@example.test » ;
  - « plafond relevé côté serveur » : transfert global actif vers `E2E_PERF_EMAIL` + la règle ci-dessus vers bob ; l'expéditeur est `E2E_TOTP_EMAIL` (ni perf ni bob), il envoie `<X>` à alice → arrivé chez **perf et bob** (prouve `maxRedirects` relevé par `install.sh`) ;
  - « copie décochée » : cases ranger/étiquettes/lu/favori désactivées ; la règle relue (`x:MailRule/get`) n'a que `redirect` comme action non vide ;
  - « créée ailleurs » : deux règles créées par l'API — l'une à deux adresses, l'autre à une adresse **sans** exception spam — → badge « créée ailleurs », pas de modifier ; désactiver l'une depuis la liste → relue par l'API, `actions` et `conditions` inchangées.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run typecheck && npm test` et `bash tests/e2e-web.sh filters.spec.ts` — PASS.
- [ ] **Step 5: Commit** (« Transfert : action « transférer à » dans l'éditeur de règle »).

### Task 5: Rappels de transfert, aide, version 1.6.0

**Files:**
- Modify: `web/src/app/MailApp.tsx` (rappels à partir de l'état `forward` et du nombre de règles transférantes), `web/src/ui/MailList.tsx` si nécessaire (le `banner` existant reçoit les rappels empilés), `web/src/ui/Help.tsx`, `web/src/strings.ts`, `VERSION`, `web/package.json` + lock (`npm version 1.6.0 --no-git-tag-version`), `CHANGELOG.md`
- Test: `web/e2e/filters.spec.ts`

**Interfaces:**
- Consumes: état `forward` (Task 3), `forwardCount`, `globalForward` (Task 2), `FiltersApi.rules/updateRule`.
- Produces:
  - lecture : `MailApp` garde aussi `others = forwardCount(règles actives hors règle globale)` (relu avec `forward`, même moments) ;
  - rappel global : « Vos messages sont transférés à <adresse> » + « Désactiver » → `updateRule(id, { isEnabled: false })` seul, sans confirmation, toast `t.filters.forward.off` ; affiché si `forward?.rule.isEnabled` ;
  - rappel règles : si `others > 0`, « {N} règle(s) transfère(nt) certains de vos messages » + « Voir » → `/settings/filters` ;
  - chaque rappel est son propre élément `role="status"` ; ordre : réponse automatique, transfert global, règles ; compte partagé → aucun ; échec de lecture → aucun.

- [ ] **Step 1: Write failing e2e** : activer le transfert global → rappel « Vos messages sont transférés à bob@example.test » ; avec la réponse automatique active, les deux rappels visibles, et le test existant de la réponse automatique (« Désactiver » ciblé dans son rappel) passe toujours ; « Désactiver » du transfert → rappel disparu, règle `isEnabled` faux (API), adresse inchangée ; une règle sélective active → rappel « 1 règle transfère certains de vos messages », « Voir » ouvre « Tri et alertes ».
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** ; Help : « Tri et alertes » mentionne le transfert, le spam jamais transféré et les refus possibles à l'arrivée.
- [ ] **Step 4: Version** : `VERSION` = `1.6.0` ; `npm version 1.6.0 --no-git-tag-version` dans `web` ; `CHANGELOG.md` section `## [1.6.0] - <date du jour>` sous `[Unreleased]` : `### Ajouté` (transfert de tout le courrier depuis « Tri et alertes », avec rappel au-dessus de la liste ; action « transférer à » dans les règles ; le courrier classé indésirable n'est jamais transféré), `### Modifié` (`install.sh` relève le plafond de transferts du serveur : 5 adresses par message), `### Migration` (« Rien à faire : `./install.sh upgrade latest`. »).
- [ ] **Step 5: Run** `cd web && npm run build && npm test`, `bash tests/unit.sh`, puis la suite complète `bash tests/e2e-web.sh` — PASS.
- [ ] **Step 6: Commit** (« 1.6.0 : Transfert du courrier »).
