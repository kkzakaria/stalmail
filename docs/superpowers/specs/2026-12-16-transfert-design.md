# Transfert du courrier — conception (stalmail 1.6.0)

Date : 2026-12-16 · Statut : en revue · Suite de `2026-12-15-tri-et-alertes-design.md` (1.5.0, « 1.6.0 au plus tôt »)

## 1. Intention

La 1.5.0 a mis « Tri et alertes » dans le webmail : règles simples, expéditeurs bloqués et sûrs, réponse
automatique. Elle avait laissé pour la 1.6.0 les conditions avancées, les autres actions et le transfert.
Après la mise en production de la 1.5.0, l'utilisateur en retient **seulement le transfert**, sous ses deux formes :

1. **tout transférer** vers une autre adresse (par exemple une boîte personnelle) ;
2. **transférer certains messages** à une personne précise (par exemple les factures à la comptable), comme action
   d'une règle.

Tout se fait depuis le webmail, par l'utilisateur lui-même, sans passer par l'administrateur.

## 2. Ce que fait Stalwart (documentation et essai réel)

Documentation officielle (`sieve/mail-rules`, `ref/object/sieve-user-interpreter`, `sieve/examples`) et essai du
2026-12-16 sur l'installation de test 1.5.0 (rapport `.superpowers/tri-alertes-1-6/spike-transfert.md`, non commité) :

- **Action** `redirect: { addresses: { "<adresse>": true }, keepCopy }` de `x:MailRule`. `keepCopy: true` : le
  message est aussi gardé dans la boîte ; `false` : il n'est pas stocké. From, objet et Message-ID inchangés.
- **Permission** : Stalwart n'accepte une règle qui transfère que si le compte peut écrire des scripts Sieve
  (`jmapSieveScriptCreate`, `jmapSieveScriptUpdate` ou `sievePutScript`). **Le rôle par défaut (`User`) l'a** : essai
  réussi avec le jeton actuel du webmail, sans portée en plus ni reconnexion. Pour retirer le droit à un compte, il
  faut désactiver **les trois** permissions (une seule ne suffit pas) ; effet immédiat, erreur `forbidden`
  « Forwarding rules require permission to write Sieve scripts. » Une règle de transfert existante peut encore être
  renommée, désactivée ou supprimée ; changer son adresse est refusé.
- **Plafond** : `maxRedirects` (défaut **1**) et `maxOutMessages` (défaut 3, compte aussi la réponse automatique) de
  `x:SieveUserInterpreter`. Une règle à plus d'adresses que le plafond est refusée ; mais **deux règles d'une adresse
  qui visent le même message sont acceptées et le second transfert est perdu sans erreur**. Relevé à 5 / 10
  (`x:SieveUserInterpreter/set` puis `ReloadSettings`) : les deux transferts partent.
- **Sans condition** : `conditions` omis, `{}` ou `{matchAll:{}}` sont acceptés (le serveur renvoie les trois
  ensembles vides) et la règle s'applique à tout message.
- **Indésirables** : un expéditeur bloqué (`x:BlockedSender`) n'est pas transféré. **Un message classé spam par le
  filtre l'est**. L'exception `matchNone: { "0": { "@type": "SpamScore", "percent": 50 } }` l'empêche et laisse
  passer le courrier normal (vérifié avec GTUBE reçu sur le port 25).
- **Boucles** : la copie porte `X-Forwarded-By` ; alice → bob → alice ne boucle pas (une copie chacun).
- **Réponse automatique et transfert** ont lieu tous deux pour un même message.
- **En-têtes de la copie** : expéditeur d'enveloppe réécrit en l'adresse du compte (`Return-Path`), signatures DKIM
  du domaine du compte ajoutées, celles d'origine gardées. Résultat de l'essai : sur un échec de domaine, Stalwart ne
  génère aucun avis de non-remise ; les refus ne sont pas signalés (voir « Décisions de réalisation »).
  Pas de SRS : la copie passe DMARC chez le destinataire grâce à la signature DKIM d'origine ; un message sans
  signature valide d'un domaine à DMARC strict peut être refusé à l'arrivée (limite connue, documentée par Stalwart).
- **Avis de non-remise** : l'essai (Task 0) n'en a vu aucun sur un échec de domaine ; Stalwart n'en remet pas à
  l'utilisateur. Aucune boucle observée, donc pas de seconde exception ; un avis d'un serveur distant reste non vérifié.
- **Forme renvoyée** : le serveur réordonne les clés (`{"percent":50,"@type":"SpamScore"}`) et renvoie toutes les
  actions (`reply: null`, `stopProcessing: false`…) : la reconnaissance compare champ par champ, jamais par texte.
- **Ordre** : sans `stopProcessing`, les règles suivantes s'appliquent aussi, même avec `keepCopy: false`.
- **Adresse externe** : règle acceptée ; l'envoi passe par la file normale (vu dans les journaux du test : échec
  « No MX » attendu sur un domaine `.invalid`, avis de non-remise). La livraison réelle chez un fournisseur externe
  n'est pas vérifiée par l'essai.

## 3. Objectifs, non-objectifs

**Objectifs (1.6.0)**

- Carte **« Transfert »** dans « Tri et alertes » : tout transférer à une adresse, garder une copie ou non.
- Action **« transférer à »** dans l'éditeur de règle.
- Jamais de spam transféré ; jamais de transfert perdu sans le dire à cause du plafond.
- `install.sh` relève le plafond de transferts, à l'installation et à chaque mise à jour.

**Non-objectifs**

- Conditions avancées (taille, pièces jointes, horaires, en-têtes), plusieurs conditions par règle, réponse par
  modèle (`reply`), rejet, suppression silencieuse, réordonner les règles : non retenus par l'utilisateur.
- Réponses automatiques différentes selon l'adresse de réception : écartées de la V1 (décision de l'utilisateur).
- Vérifier l'adresse de destination par un code (comme Gmail) : Stalwart ne le prévoit pas ; non retenu (§5.1 :
  confirmation et rappel visible à la place).
- Régler le droit de transférer depuis le webmail ou par `install.sh` : décision de l'utilisateur, **autorisé pour
  tous** (défaut de Stalwart) ; le retrait pour un compte se fait dans la console d'administration (§5.5).
- Plusieurs adresses dans une même règle ou dans la carte : une adresse par règle (cas réels couverts, éditeur
  simple).
- Les mineurs 1.5.x reportés (liste en mémoire) : version de correctifs séparée.

**Anti-objectifs**

- Renvoyer du spam vers l'extérieur (réputation du serveur).
- Un transfert qui ne part pas sans que l'utilisateur le sache.
- Un transfert de tout le courrier actif sans que l'utilisateur le voie (oubli, ou compte piraté qui exfiltre).
- Abîmer une règle de transfert créée ailleurs (même principe qu'en 1.5.0 : lecture seule hors sous-ensemble).

## 4. Approches considérées

- **A. Tout par les règles de Stalwart** — **retenue par l'utilisateur** : « tout transférer » est une règle sans
  condition présentée comme une carte, le transfert sélectif une action de l'éditeur. Un seul mécanisme serveur,
  celui de la 1.5.0, avec protection contre les boucles.
- **B. « Tout transférer » réglé par l'administrateur, sélectif dans le webmail** : contrôlé, mais l'utilisateur ne
  peut pas le faire lui-même (contraire à la demande) et deux mécanismes à expliquer.
- Écarté : un script Sieve personnel pour « tout transférer » (conflit avec le script `managed`, §2 de la 1.5.0).

## 5. Conception

### 5.1 Carte « Transfert » (`Filters.tsx`)

Entre « Réponse automatique » et « Règles » :

```
┌ Transfert ───────────────────────────────────────────────┐
│ Transférer tous mes messages        [ interrupteur ]     │
│ À  [ moi@exemple-perso.fr                 ]              │
│ [✓] Garder une copie dans cette boîte                    │
│ Les messages classés indésirables ne sont pas transférés.│
│ Certains messages peuvent être refusés par la boîte de   │
│ destination, sans que vous en soyez averti.              │
│                                          [Enregistrer]   │
└──────────────────────────────────────────────────────────┘
```

- **Règle sous-jacente** (« règle de transfert global ») : nom fixe `Transfert` (texte dans `strings.ts`), aucune
  condition hormis l'exception spam (`matchAll` et `matchAny` vides, `matchNone` = exactement le test `SpamScore`
  50), une seule action `redirect` à une adresse, `stopProcessing` faux. Reconnue **par sa forme** (pas par son nom).
  Si plusieurs règles ont cette forme, la carte prend celle de plus petite `position` ; les autres restent dans la
  liste des règles, en lecture seule (« créée ailleurs » : sans condition, elles sortent du sous-ensemble de §5.2).
- La règle de transfert global **n'apparaît pas** dans la liste « Règles » (la carte la représente).
- Création : `position` inférieure à toutes les autres (la plus petite moins 10, sans descendre sous 0 ; si la plus
  petite est déjà 0, 0 — l'ordre ne change rien sans `stopProcessing`, §2 ; limite acceptée : une règle « créée
  ailleurs » en position 0 avec `stopProcessing` peut empêcher le transfert global). Mise à jour : `isEnabled` et
  `actions` entier (`{ redirect }` : la forme reconnue n'a pas d'autre action, rien n'est écrasé). Interrupteur
  coupé sans règle existante : rien n'est créé. Interrupteur coupé avec une règle : elle est désactivée et gardée,
  l'adresse reste affichée.
- **Validation** : une seule adresse complète (pas de `@domaine`), même expression que les destinataires
  (`EMAIL_RE` de `compose.ts`) ; refus si
  c'est l'une des adresses de l'utilisateur (identités, la même liste que « Bloquer l'expéditeur » en 1.5.0) —
  « inutile et sans effet ». Tant que cette liste n'est pas chargée, **activer** est impossible (désactiver reste
  permis).
- **Confirmation** à l'activation (ou au changement d'adresse) : « Tous vos messages seront transférés à <adresse>. »
  Si « Garder une copie » est décoché : « Ils ne seront plus gardés dans cette boîte, sauf ceux qu'une règle range. »
  Réactiver avec la même
  adresse redemande la confirmation. Si un script Sieve personnel empêche les règles de s'appliquer (avertissement de
  la 1.5.0, `foreignSieve`), la confirmation reprend la même phrase : l'enregistrement remplacera ce script, et
  l'utilisateur doit le savoir avant.
- **Rappel** en haut de la liste des messages tant que le transfert global est actif, même emplacement que celui de
  la réponse automatique : « Vos messages sont transférés à <adresse> — Désactiver ». « Désactiver » n'envoie que
  `isEnabled: false`, sans confirmation (geste sans risque). Si d'autres règles actives transfèrent (une règle de
  l'éditeur peut tout attraper, par exemple « l'expéditeur contient @ »), un second rappel le dit : « N règles
  transfèrent certains de vos messages — Voir » (ouvre « Tri et alertes ») ; c'est ce qui tient l'anti-objectif
  « compte piraté qui exfiltre sans qu'on le voie ». Si la réponse automatique est aussi active, les deux rappels s'affichent l'un sous l'autre.
  Lu au démarrage du compte principal et après chaque enregistrement, comme la réponse automatique.

### 5.2 Action « transférer à » dans l'éditeur de règle (`RuleEditor.tsx`)

- Nouvelle action dans « Alors » : `transférer à [ adresse ]` avec `[✓] garder une copie`. Même validation qu'en
  §5.1. Cumulable avec les autres actions.
- Si « garder une copie » est décoché, « ranger dans », les étiquettes, « marquer comme lu » et « ajouter aux
  favoris » n'ont pas d'objet (rien n'est gardé) : l'éditeur les désactive et ne les écrit pas.
- « transférer à » peut être la seule action d'une règle. L'éditeur exige toujours une condition : « tout
  transférer » passe par la carte (§5.1).
- Une règle qui transfère reçoit **toujours** l'exception spam dans `matchNone`.
- Résumé en phrase : « … alors transférer à <adresse> » (+ « sans garder de copie » le cas échéant).

**Sous-ensemble « modifiable dans le webmail »** (étend celui de la 1.5.0, `ruleToForm` / `formToRule`) :

- `matchNone` : vide, **ou** exactement le test `SpamScore` 50 **quand** la règle a une action `redirect` ;
- actions : celles de la 1.5.0, plus `redirect` à **une** adresse avec `keepCopy` booléen ; avec `keepCopy: false`,
  aucune autre action (sinon « créée ailleurs ») ; une règle dont la seule action est `redirect` est valide.
- Une règle avec plusieurs adresses de transfert, sans l'exception spam, ou avec un autre `matchNone` reste
  « créée ailleurs » (lecture seule), comme toute règle hors sous-ensemble.

### 5.3 Plafond et transferts perdus

- `install.sh` (nouvelle fonction `sieve_limits_ensure`, sur le modèle de `rsvp_url_ensure`, appelée au même
  endroit, rc 2 → `ReloadSettings`) : `maxRedirects` ≥ **5** et `maxOutMessages` ≥ **10**. Ne fait que relever :
  une valeur plus haute posée par l'administrateur est gardée ; un champ absent de la réponse vaut la valeur par
  défaut (1 et 3). Installation et mise à jour. Un échec (lecture ou écriture) **arrête** l'installation ou la mise à
  jour, comme les autres réglages de `stalwart_hardening` : sans plafond relevé, le serveur accepterait plusieurs
  règles mais perdrait les transferts au-delà du premier sans rien dire (§2).
- Le webmail compte les **adresses de transfert des règles actives**, toutes règles confondues (transfert global et
  règles « créées ailleurs » compris ; une règle à N adresses compte N), sur une liste **relue** (`x:MailRule/get`)
  juste avant chaque geste qui ajoute un transfert actif : création ou modification qui en ajoute un, activation
  (carte, éditeur, interrupteur de la liste). Désactiver, supprimer ou réduire n'est jamais bloqué, même au-dessus du
  plafond. Au-delà de 5, le geste est refusé avec une phrase : « Au plus 5 transferts actifs : au-delà, le serveur n'enverrait pas les
  suivants. » (Compte prudent : deux règles qui ne visent jamais le même message seraient sans risque, mais le webmail
  ne peut pas le savoir.)
- Si le serveur refuse quand même (plafond plus bas que prévu : `install.sh` pas encore passé, administrateur qui l'a
  baissé), son message d'erreur est affiché tel quel dans la carte ou l'éditeur.

### 5.4 Erreurs

- `forbidden` à l'enregistrement d'un transfert (droit retiré par l'administrateur) : « Votre administrateur n'a pas
  autorisé le transfert pour ce compte. » La carte reste affichée (lecture de l'état, désactivation et suppression
  restent possibles, §2).
- Compte partagé actif : carte, action et rappel masqués (règle de la 1.5.0).

### 5.5 Documentation

- Aide du webmail : « Tri et alertes » mentionne le transfert, le spam non transféré et les refus possibles à
  l'arrivée.
- README (administration) : retirer le droit de transférer à un compte = désactiver les trois permissions
  `jmapSieveScriptCreate`, `jmapSieveScriptUpdate`, `sievePutScript` dans la console d'administration (chemin exact
  à relever sur l'installation de test) ; et le plafond posé par `install.sh`.

## 6. Tests

- **Unitaires** (`filters.test.ts`, `tests/unit.sh`) :
  - aller-retour règle ↔ formulaire avec `redirect` (copie gardée ou non) et exception spam ;
  - « créée ailleurs » : deux adresses, sans exception spam, autre `matchNone`, `redirect` sans `keepCopy` ;
  - reconnaissance de la règle de transfert global (et départage par `position`) ;
  - refus d'une adresse de l'utilisateur, d'un `@domaine`, de plus de 5 transferts actifs ;
  - `sieve_limits_ensure` : valeurs par défaut (ou champs absents) → relevées (rc 2) ; déjà ≥ → rien (rc 0) ; plus
    hautes → gardées ; écriture refusée → rc 1, et l'appelant s'arrête ;
  - reconnaissance de la forme sur la réponse **réelle** du serveur (clés réordonnées, actions à `null`) ;
  - plafond : comptage des adresses (règle à 2 adresses « créée ailleurs » comprise), désactivation permise au-dessus ;
  - « garder une copie » décoché : les autres actions ne sont pas écrites.
- **Bout en bout** (`web/e2e/`, alice et bob ; `tests/e2e-web.sh` passe par `install.sh`, donc le plafond relevé
  est couvert) :
  - activer « tout transférer » à bob, garder une copie → bob et alice reçoivent ; rappel visible ; « Désactiver »
    → le message suivant n'est plus transféré ;
  - sans copie → rien chez alice ;
  - transfert global vers une adresse locale + règle « l'objet contient X → transférer à » une **autre** adresse
    locale → les deux reçoivent le même message (prouve le plafond relevé) ;
  - une règle de transfert créée par l'API sans exception spam s'affiche en lecture seule.
- Spam non transféré : e2e avec un message GTUBE envoyé sans authentification sur le port 25 de l'installation de test
  (comme l'essai) : il arrive dans Indésirables chez alice et pas chez la cible.
- Une règle de transfert créée par l'API **sans** exception spam s'affiche en lecture seule, comme une règle à deux
  adresses.

## 7. Version et livraison

- stalmail **1.6.0**. CHANGELOG : Ajouté (transfert global, action « transférer à ») ; Modifié (`install.sh` relève le
  plafond de transferts) ; Migration : « Rien à faire : `./install.sh upgrade latest` ».

## 8. Laissé au constructeur

- Découpage (carte dans `Filters.tsx` ou fichier à part), noms internes, styles (reprendre ceux de la carte
  « Réponse automatique » et du rappel `vac-banner`).
- Comment l'e2e obtient une seconde adresse de destination locale (alias de bob, troisième compte créé par
  `tests/e2e-web.sh`…).
- Chemin exact, dans la console d'administration, des permissions à désactiver (pour le README).

## 9. Décisions de réalisation

- Pas d'exception pour les avis de non-remise : aucune boucle observée ; un avis émis par un serveur distant reste
  non vérifié.
- La carte ne promet aucun avis : un transfert qui échoue n'est signalé à personne.
- Sans copie gardée, un échec fait perdre le message : la confirmation et l'éditeur de règle l'indiquent.
- L'e2e « plafond relevé » est envoyé par alice à elle-même.
