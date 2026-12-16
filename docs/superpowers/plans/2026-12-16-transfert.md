# Transfert du courrier (1.6.0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transférer tout le courrier (carte « Transfert ») ou certains messages (action « transférer à » de l'éditeur de règle) depuis « Tri et alertes », sans jamais transférer de spam ni perdre un transfert en silence.

**Architecture:** Tout passe par `x:MailRule` (action `redirect`), comme les règles de la 1.5.0. `web/src/jmap/filters.ts` (pur) apprend la forme « transfert » ; `Filters.tsx` gagne la carte ; `RuleEditor.tsx` l'action ; `MailApp` le rappel au-dessus de la liste. `install.sh` relève le plafond de transferts du serveur (`x:SieveUserInterpreter`).

**Tech Stack:** React 19 + TypeScript, Vitest, Playwright via `tests/e2e-web.sh`, bash (`tests/unit.sh`), Stalwart 1.2.4.

**Spec:** `docs/superpowers/specs/2026-12-16-transfert-design.md` (lire §2 et §5 avant chaque tâche ; la spec 1.5.0 `2026-12-15-tri-et-alertes-design.md` §5 décrit l'existant).

## Global Constraints

- Branche `feat/transfert` ; commits signés (`git commit -S`), messages en français, terminés par une ligne `Co-Authored-By: Claude <Modèle> <noreply@anthropic.com>` par modèle ayant contribué (Opus 5.5 toujours présent), puis `Claude-Session: https://claude.ai/code/session_01Nv4Gss9zTDYwPTG44ACsnB`.
- Jamais de push, PR, fusion, tag ni déploiement sans accord explicite de l'utilisateur.
- Ne jamais toucher aux projets docker compose `stalmail` et `stalmail-local` ; ne jamais afficher de secret ; ne jamais commiter `.superpowers/`.
- e2e : une seule exécution à la fois (attendre que `docker ps -a --filter name=stalmail-webe2e -q` soit vide) ; jamais de `pkill` ni de `docker compose down` à la main.
- Textes visibles en français dans `web/src/strings.ts`. Aucune nouvelle dépendance, aucune nouvelle portée OAuth.
- Exception spam, toujours écrite dans une règle qui transfère : `matchNone: { "0": { "@type": "SpamScore", "percent": 50 } }`.
- Action : `redirect: { addresses: { "<adresse>": true }, keepCopy: <bool> }`, **une** adresse, en minuscules. `stopProcessing` jamais envoyé.
- Plafond webmail : `FORWARD_MAX = 5` adresses de transfert actives. Serveur (`install.sh`) : `maxRedirects` ≥ 5, `maxOutMessages` ≥ 10, jamais abaissés.
- Une activation n'envoie que `isEnabled` ; une règle hors sous-ensemble n'est jamais réécrite.
- Compte partagé actif : carte, action et rappel masqués (comme la 1.5.0).
- Vérification : `cd web && npm run typecheck && npm test` ; `bash tests/unit.sh` pour `install.sh` ; e2e `bash tests/e2e-web.sh filters.spec.ts` (suite complète à la dernière tâche).

## Review Focus

1. **Adresse saisie avec majuscules, espaces ou nom affiché** (`" Moi@Perso.FR "`) — enregistrée `moi@perso.fr` ; `Nom <a@b.fr>`, `@domaine` ou deux adresses refusés avec un message (Task 2 : `parseForwardTarget`).
2. **Compte déjà au-dessus du plafond** (règles créées ailleurs, à plusieurs adresses) — désactiver ou supprimer reste possible ; seul un geste qui ajoute un transfert actif est refusé (Task 2 : `canAddForward` ; Task 3).
3. **Règle « globale » modifiée ailleurs** (2ᵉ adresse, autre action, sans exception spam) — n'est plus reconnue comme globale : la carte est vide et la règle apparaît en lecture seule dans la liste, jamais écrasée (Task 2 : `globalForward`).
4. **Droit de transférer retiré par l'administrateur** (`forbidden`) — message clair dans la carte ou l'éditeur, saisie gardée, désactivation toujours possible (Task 3, Task 4).
5. **Identités pas encore chargées** — « Enregistrer » désactivé dans la carte et l'éditeur tant que `mine` est vide (Task 3, Task 4).

---

### Task 1: `install.sh` relève le plafond de transferts

**Files:**
- Modify: `install.sh` (nouvelle `sieve_limits_ensure` près de `rsvp_url_ensure` ; appel dans `stalwart_hardening` après `rsvp_url_ensure`)
- Test: `tests/unit.sh` (à côté des tests `rsvp_url_ensure`, même style de mock `stalwart_api`)
- Doc: `README.md` (section administration : plafond posé, retrait du droit de transférer)

**Interfaces:**
- Produces: `sieve_limits_ensure` — lit `x:SieveUserInterpreter/get` `{ids:["singleton"]}` ; champ absent = défaut (`maxRedirects` 1, `maxOutMessages` 3) ; si l'un est sous le seuil (5 / 10), `x:SieveUserInterpreter/set` `update.singleton` avec **seulement** les champs à relever ; rc 0 rien à faire, 2 écrit, 1 échec (lecture ou écriture).
- Dans `stalwart_hardening` : rc 1 → `warn "réglage impossible : plafond de transferts"` **sans** `return 1` ; rc 2 → `reload=1`.

- [ ] **Step 1: Write failing tests** dans `tests/unit.sh` :
  - « sieve_limits_ensure : défauts (champs absents) → relevés, rc 2 » : requête écrite == `[["x:SieveUserInterpreter/set",{update:{singleton:{maxRedirects:5,maxOutMessages:10}}},…]]` ;
  - « valeurs 1 / 3 explicites → relevées, rc 2 » ;
  - « maxRedirects 8, maxOutMessages 3 → seul maxOutMessages écrit (10), rc 2 » ;
  - « 5 / 10 ou plus → aucune écriture, rc 0 » ;
  - « écriture refusée (`updated` sans singleton) → rc 1 » ; « lecture en erreur → rc 1 » ;
  - « stalwart_hardening : plafond impossible → avertissement, rc 0 ; relevé → ReloadSettings ».
- [ ] **Step 2: Run** `bash tests/unit.sh` — les nouveaux tests échouent.
- [ ] **Step 3: Implement** `sieve_limits_ensure` (jq comme `rsvp_url_ensure`) et l'appel.
- [ ] **Step 4: README** : sous l'administration, deux paragraphes : (1) `install.sh` relève le plafond de transferts (5 adresses par message, 10 messages sortants par règle exécutée) à l'installation et à chaque mise à jour, sans abaisser une valeur plus haute ; (2) pour retirer le droit de transférer à un compte, désactiver dans la console d'administration les trois permissions `jmapSieveScriptCreate`, `jmapSieveScriptUpdate`, `sievePutScript` du compte (une seule ne suffit pas). Chemin exact des écrans : le relever sur l'installation de test (`tests/e2e-web.sh` garde l'installation tant qu'il tourne) ; s'il n'est pas relevable, nommer les permissions seulement.
- [ ] **Step 5: Run** `bash tests/unit.sh` et `shellcheck install.sh` — PASS.
- [ ] **Step 6: Commit** (« install.sh : relever le plafond de transferts Sieve »).

### Task 2: Modèle du transfert (`filters.ts`, pur)

**Files:**
- Modify: `web/src/jmap/filters.ts`, `web/src/strings.ts` (`t.filters.forward.*`, `t.filters.summary.forward*`)
- Test: `web/src/jmap/filters.test.ts`

**Interfaces:**
- Consumes: `MailRule`, `RuleForm`, `ruleToForm`, `formToRule`, `summarize`, `normalizeEntry` (existants).
- Produces:
  - `RuleForm` gagne `forward: { to: string; keepCopy: boolean } | null` (null = pas de transfert ; tous les `RuleForm` existants, y compris « Filtrer les messages similaires », passent `forward: null`).
  - `export const SPAM_GUARD = { '0': { '@type': 'SpamScore', percent: 50 } }` ; `export const FORWARD_MAX = 5`.
  - `ruleToForm` : accepte `matchNone` deep-égal à `SPAM_GUARD` **seulement** si `actions.redirect` est présent ; `redirect` avec exactement une adresse et `keepCopy` booléen → `forward` ; avec `keepCopy: false`, toute autre action non vide → `null` ; une règle dont la seule action est `redirect` est valide. `redirect` à plusieurs adresses, `keepCopy` absent, `redirect` sans `SPAM_GUARD`, autre `matchNone` → `null`.
  - `formToRule` : si `forward`, écrit `actions.redirect` et `conditions.matchNone = SPAM_GUARD` ; si `forward.keepCopy === false`, n'écrit **aucune** autre action (ni `moveTo`, `copyTo`, `addKeywords`), quelles que soient les valeurs du formulaire.
  - `summarize` : ajoute « transférer à <adresse> » (+ « sans garder de copie » si `keepCopy` faux).
  - `export interface GlobalForward { rule: MailRule; to: string; keepCopy: boolean }` ; `export function globalForward(rules: MailRule[]): GlobalForward | null` — forme : `matchAll` et `matchAny` vides, `matchNone` deep-égal à `SPAM_GUARD`, seule action non vide `redirect` (une adresse, `keepCopy` booléen) ; parmi plusieurs, plus petite `position` (actives et inactives confondues).
  - `export function globalForwardRule(to: string, keepCopy: boolean, rules: MailRule[], name: string): Pick<MailRule, 'name' | 'conditions' | 'actions' | 'position'>` — `conditions: { matchAll: {}, matchNone: SPAM_GUARD }`, `position = max(0, min(positions) − 10)` (0 si aucune règle).
  - `export function forwardCount(rules: MailRule[]): number` — somme des adresses `redirect` des règles `isEnabled`.
  - `export function canAddForward(rules: MailRule[], added: number): boolean` — `forwardCount(rules) + added <= FORWARD_MAX`.
  - `export function parseForwardTarget(raw: string, mine: string[]): { to: string } | { error: string }` — `normalizeEntry` sur la saisie ; refus si invalide, `@domaine`, nom affiché, plusieurs adresses (virgule, point-virgule, espace), ou égale (insensible à la casse) à une adresse de `mine`. Messages dans `t.filters.forward.*` (« Adresse invalide », « Une seule adresse complète », « C'est l'une de vos adresses : inutile et sans effet »).

- [ ] **Step 1: Write failing tests** :
  - aller-retour `formToRule`→`ruleToForm` avec `forward` (copie gardée ; copie non gardée) == formulaire d'origine (autres actions vides dans le second cas) ;
  - `formToRule` avec `keepCopy:false` et `moveTo`/`labels`/`seen` remplis → `actions` == `{ redirect: {...} }` seul ;
  - `ruleToForm` → `null` pour : deux adresses ; `redirect` sans `SPAM_GUARD` ; `SPAM_GUARD` sans `redirect` ; `matchNone` SpamScore 60 ; `keepCopy` absent ; `keepCopy:false` + `moveTo` ;
  - `ruleToForm` valide pour une règle dont la seule action est `redirect` ;
  - `globalForward` : reconnaît la forme ; prend la plus petite `position` ; `null` si une condition `matchAll`, une 2ᵉ action, 2 adresses, ou pas de `SPAM_GUARD` ;
  - `globalForwardRule` : positions [0, 20] → 0 ; [30] → 20 ; [] → 0 ;
  - `forwardCount` : règles actives [1 adresse, 2 adresses] + une inactive à 1 → 3 ; `canAddForward(rules à 5, 1)` faux, `(rules à 6, 0)` vrai ;
  - `parseForwardTarget` : `" Moi@Perso.FR "` → `moi@perso.fr` ; `@perso.fr`, `a@b.fr, c@d.fr`, `Nom <a@b.fr>`, `a@b` → erreur ; `Alice@Example.test` avec `mine=['alice@example.test']` → erreur « vos adresses » ;
  - `summarize` : « … alors transférer à a@b.fr » et « … sans garder de copie ».
- [ ] **Step 2: Run** `cd web && npx vitest run src/jmap/filters.test.ts` — FAIL.
- [ ] **Step 3: Implement** (comparaison deep : `JSON.stringify` des objets normalisés, ou comparaison champ par champ).
- [ ] **Step 4: Run** `npm run typecheck && npm test` — PASS.
- [ ] **Step 5: Commit** (« Transfert : modèle des règles de transfert »).

### Task 3: Carte « Transfert » et liste des règles

**Files:**
- Modify: `web/src/ui/Filters.tsx` (carte `ForwardCard` entre « Réponse automatique » et « Règles » ; `Rules` masque la règle globale et contrôle le plafond à l'activation), `web/src/ui/Settings.tsx` (passe `mine` et `onForwardChange`), `web/src/app/MailApp.tsx` (fournit `mine` à `Settings`), `web/src/strings.ts`, `web/src/styles/*` si besoin (reprendre les classes de la carte « Réponse automatique »)
- Test: `web/e2e/filters.spec.ts`

**Interfaces:**
- Consumes: Task 2 (`globalForward`, `globalForwardRule`, `parseForwardTarget`, `canAddForward`, `forwardCount`), `FiltersApi.rules/createRule/updateRule`, `foreignSieve` déjà chargé par `FiltersPanel`, `JmapError` (`type === 'forbidden'`).
- Produces: props `FiltersPanel` `mine: string[]` et `onForwardChange: (f: GlobalForward | null) => void` (appelé après chaque enregistrement de la carte et chaque activation/désactivation de la règle globale).
- Comportement (spec §5.1, §5.3, §5.4) :
  - champs : interrupteur, « À », « Garder une copie » (cochée par défaut), deux phrases fixes (spam non transféré ; refus possibles et avis de non-remise), « Enregistrer » (désactivé si `mine` vide ou pendant l'envoi) ;
  - Enregistrer **activé** : `parseForwardTarget` ; relire `api.rules()` ; si l'enregistrement ajoute un transfert actif (création, ou règle inactive activée, ou nouvelle adresse sur règle inactive activée) et `!canAddForward(rules sans la règle globale, 1)` → refus `t.filters.forward.tooMany` (« Au plus 5 transferts actifs : au-delà, le serveur n'enverrait pas les suivants. ») ; confirmation (`ConfirmModal` existant ou équivalent) « Tous vos messages seront transférés à <adresse>. » + « Ils ne seront plus gardés dans cette boîte. » si copie décochée + la phrase de l'avertissement Sieve si `foreignSieve` vrai ; puis création (`globalForwardRule`) ou patch (`isEnabled`, `actions/redirect`) ;
  - Enregistrer **désactivé** : règle existante → `updateRule(id, { isEnabled: false })` seul, sans confirmation ni contrôle de plafond ; pas de règle → rien ;
  - erreur `forbidden` → `t.filters.forward.forbidden` (« Votre administrateur n'a pas autorisé le transfert pour ce compte. ») ; autre erreur → message du serveur ; la saisie est gardée ;
  - `Rules` : n'affiche pas `globalForward(rules)?.rule` ; l'interrupteur d'une règle qui transfère, passé à actif, relit `api.rules()` et refuse au-delà du plafond (même texte) ; désactiver jamais bloqué.

- [ ] **Step 1: Write failing e2e** (`filters.spec.ts`, nettoyage `clean()` existant étendu aux règles) :
  - « transfert global vers bob, copie gardée » : alice active, confirme ; `sendMail` (expéditeur bob) à alice avec objet unique → le message est chez alice (`emailsBySubject`) **et** chez bob (`jmap(..., bob)`) ; la règle n'apparaît pas dans la liste « Règles » ;
  - « sans copie » : idem, rien chez alice ;
  - « désactiver » : interrupteur coupé + Enregistrer → message suivant pas chez bob ; la règle existe toujours (`x:MailRule/get`), `isEnabled` faux, adresse inchangée ;
  - « adresse refusée » : saisir l'adresse d'alice → message « vos adresses », rien créé ;
  - « plafond » : créer par l'API 5 règles actives qui transfèrent à bob (conditions sur des objets distincts, `SPAM_GUARD`) ; activer le transfert global → refus « Au plus 5 » ; désactiver l'une d'elles depuis la liste → réussi ;
  - « forbidden » : `page.route` sur l'API JMAP qui renvoie `notCreated: { n: { type: 'forbidden' } }` pour `x:MailRule/set` → message de l'administrateur affiché, saisie gardée.
- [ ] **Step 2: Run** `bash tests/e2e-web.sh filters.spec.ts` — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `cd web && npm run typecheck && npm test` puis `bash tests/e2e-web.sh filters.spec.ts` — PASS.
- [ ] **Step 5: Commit** (« Transfert : carte « Transfert » dans Tri et alertes »).

### Task 4: Action « transférer à » dans l'éditeur de règle

**Files:**
- Modify: `web/src/ui/RuleEditor.tsx`, `web/src/ui/Filters.tsx` (`Rules` passe `mine` et relit les règles avant d'enregistrer), `web/src/strings.ts`
- Test: `web/e2e/filters.spec.ts`

**Interfaces:**
- Consumes: Task 2 (`RuleForm.forward`, `parseForwardTarget`, `canAddForward`, `formToRule`), Task 3 (`mine` dans `FiltersPanel`).
- Comportement (spec §5.2) :
  - case « transférer à » + champ adresse + « garder une copie » (cochée par défaut) ; peut être la seule action ;
  - copie décochée → « ranger dans », étiquettes, « marquer comme lu », « ajouter aux favoris » désactivés (valeurs non écrites, Task 2) ;
  - au moins une action (transfert compris) et toujours une condition (inchangé) ;
  - à l'enregistrement d'une règle **active** qui ajoute un transfert (nouvelle règle avec transfert, ou transfert ajouté à une règle qui n'en avait pas) : relire `api.rules()`, `canAddForward(rules sans la règle éditée, 1)` sinon refus `t.filters.forward.tooMany` ; changer seulement l'adresse ou la copie n'est pas un ajout ;
  - « Enregistrer » désactivé si une adresse de transfert est demandée et `mine` vide ; erreurs comme Task 3 (`forbidden`, message du serveur).

- [ ] **Step 1: Write failing e2e** :
  - « règle transférer à » : alice crée « l'objet contient <X> → transférer à bob » (copie gardée) → message `<X>` envoyé à alice arrive chez bob et chez alice ; résumé « … alors transférer à bob@example.test » dans la liste ;
  - « plafond relevé côté serveur » : transfert global actif vers `E2E_PERF_EMAIL` + la règle ci-dessus vers bob → un message `<X>` arrive chez **perf et bob** (prouve `maxRedirects` relevé par Task 1 via `install.sh`) ;
  - « copie décochée » : les cases ranger/étiquettes/lu/favori sont désactivées ; la règle enregistrée (`x:MailRule/get`) n'a que `redirect` ;
  - « règle de transfert créée ailleurs » : créée par l'API avec deux adresses → badge « créée ailleurs », pas de bouton modifier ; la désactiver depuis la liste → relue par l'API, `actions` inchangées.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run typecheck && npm test` et `bash tests/e2e-web.sh filters.spec.ts` — PASS.
- [ ] **Step 5: Commit** (« Transfert : action « transférer à » dans l'éditeur de règle »).

### Task 5: Rappel de transfert, aide, version 1.6.0

**Files:**
- Modify: `web/src/app/MailApp.tsx` (état `forward: GlobalForward | null`, lu comme `vacation` : démarrage du compte principal, `onForwardChange`, retour d'onglet et `onReconnect` via la même fonction que `readVacation`), `web/src/ui/MailList.tsx` si nécessaire (le `banner` existant reçoit les deux rappels empilés), `web/src/ui/Help.tsx` (entrée « Tri et alertes » : transfert, spam non transféré, refus possibles), `web/src/strings.ts`, `VERSION`, `web/package.json` + lock (`npm version 1.6.0 --no-git-tag-version`), `CHANGELOG.md`
- Test: `web/e2e/filters.spec.ts`

**Interfaces:**
- Consumes: `globalForward` (Task 2), `onForwardChange` (Task 3), `FiltersApi.rules/updateRule`.
- Produces: rappel `t.filters.forward.banner(adresse)` = « Vos messages sont transférés à <adresse> », bouton « Désactiver » → `updateRule(id, { isEnabled: false })` seul, sans confirmation, toast `t.filters.forward.off` ; affiché si `forward?.rule.isEnabled` et compte principal actif ; sous le rappel de réponse automatique quand les deux sont actifs. Échec de lecture : pas de rappel (comme la réponse automatique).

- [ ] **Step 1: Write failing e2e** : activer le transfert global → retour à la boîte de réception, rappel « Vos messages sont transférés à bob@example.test » ; avec la réponse automatique active, les deux rappels visibles ; « Désactiver » → rappel disparu, règle `isEnabled` faux (API), adresse inchangée.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** ; Help.
- [ ] **Step 4: Version** : `VERSION` = `1.6.0` ; `npm version 1.6.0 --no-git-tag-version` dans `web` ; `CHANGELOG.md` section `## [1.6.0] - <date du jour>` sous `[Unreleased]` : `### Ajouté` (transfert de tout le courrier depuis « Tri et alertes », avec rappel au-dessus de la liste ; action « transférer à » dans les règles ; le courrier classé indésirable n'est jamais transféré), `### Modifié` (`install.sh` relève le plafond de transferts du serveur : 5 adresses par message), `### Migration` (« Rien à faire : `./install.sh upgrade latest`. »).
- [ ] **Step 5: Run** `cd web && npm run build && npm test`, `bash tests/unit.sh`, puis la suite complète `bash tests/e2e-web.sh` — PASS.
- [ ] **Step 6: Commit** (« 1.6.0 : Transfert du courrier »).
