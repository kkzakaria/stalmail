# Tri et alertes — conception (stalmail 1.5.0)

Date : 2026-12-15 · Statut : en revue · Spec parente : `2026-09-30-stalmail-design.md` §7.4 (« Tri et alertes », V1.1)

## 1. Intention

Dernier point de la V1 encore absent du webmail. Aujourd'hui, bloquer un expéditeur, trier automatiquement ou
programmer une réponse d'absence oblige à passer par l'administration de Stalwart, pensée pour un administrateur.
L'utilisateur veut les trois usages, directement dans le webmail :

1. bloquer les expéditeurs indésirables (et, à l'inverse, protéger ceux qui tombent à tort en Indésirables) ;
2. ranger automatiquement les messages qu'il trie toujours à la main ;
3. prévenir ses correspondants pendant une absence.

Choix de l'utilisateur (approche B) : deux versions. **1.5.0** couvre l'usage courant (ce document) ; **1.6.0**,
si l'usage le demande, ajoutera conditions avancées et transfert.

## 2. Ce que fait Stalwart (vérifié)

Stalwart 1.2.4 (version de production) gère tout côté serveur, sans que le webmail écrive de Sieve :

- `x:BlockedSender` et `x:SafeSender` (capacité `urn:stalwart:jmap`) : une entrée = une adresse ou un domaine
  `@exemple.fr` (sous-domaines inclus). Pas de modification, seulement ajout et suppression ; 1 024 entrées par liste.
  Bloqué → classé en Indésirables avec `$junk`, aucune règle ne s'applique. Sûr → `$notjunk` (seulement si l'identité
  de l'expéditeur est établie : DMARC ou envoi authentifié). Sur les deux listes : la liste sûre gagne.
- `x:MailRule` : `name`, `isEnabled`, `position` (plus petit d'abord), `conditions` (`matchAll` / `matchAny` /
  `matchNone`, ≤ 32 tests chacun), `actions` (`addKeywords`, `removeKeywords`, `moveTo`, `copyTo` ≤ 16 boîtes par
  id, `redirect`, `reply`, `discard`, `reject`, `setImportance`, `stopProcessing`…). Méthodes get / set / query ;
  pas de `changes` documenté. Opérateurs : adresses `is` / `contains` / `domain` / `matches` ; texte `contains` /
  `is` / `matches`. Corbeille = id `b`, Indésirables = id `c` (documentation ; le webmail utilise les rôles).
- `VacationResponse` (JMAP standard, `urn:ietf:params:jmap:vacationresponse`) : `isEnabled`, `fromDate`, `toDate`,
  `subject`, `textBody`, `htmlBody`. Jamais envoyée en réponse à un message classé spam.
- Une condition porte **un ensemble de valeurs** (`values`, ≤ 64) : « l'une de ces valeurs » tient dans un seul test.
- Stalwart compile règles, listes et réponse d'absence dans un script Sieve en lecture seule nommé `managed`,
  régénéré à **chaque** changement (règle, entrée de liste ou réponse d'absence). Dès qu'il a quelque chose à faire,
  le serveur le rend actif, sauf si le script actif de l'utilisateur l'inclut (`include "managed";`) : un script Sieve
  personnel actif qui ne l'inclut pas **cesse de tourner** et n'est pas réactivé ensuite (documentation Stalwart,
  « Managed script › Activation »). Tant que `managed` n'est pas en vigueur, `VacationResponse/get` renvoie
  `isEnabled: false`.

**Essai réel du 2026-12-15** (installation de test 1.4.5, compte alice, journal dans
`.superpowers/tri-alertes/spike-stalwart-1.2.4.log`, non commité) :

- Le **jeton OAuth actuel du webmail** (portées `mail`, `contacts`, `calendars`) lit et crée `x:BlockedSender`,
  lit `x:MailRule` et `VacationResponse` en annonçant `urn:stalwart:jmap` dans `using`, bien que la session ne liste
  pas cette capacité. **Aucune portée en plus, aucune reconnexion.** (La page « scopes » de Stalwart dit le
  contraire ; la page « mail rules » et l'essai disent `mail` : on suit l'essai, et un test e2e le garde.)
- Expéditeur bloqué → message reçu dans Indésirables avec `$junk`. Retrait → effet immédiat.
- Règle « objet contient … » → appliquée au message suivant (`$flagged` ajouté).
- `SieveScript/get` passe aussi avec le jeton du webmail (liste : le seul script `managed`, actif).

## 3. Objectifs, non-objectifs

**Objectifs (1.5.0)**

- Rubrique de réglages « Tri et alertes » (compte), quatre cartes : Réponse automatique, Règles, Expéditeurs bloqués,
  Expéditeurs sûrs.
- Actions sur un message : « Bloquer l'expéditeur » et « Filtrer les messages similaires ».
- Règles simples lisibles par un non-technicien (une phrase « Si … alors … »).

**Non-objectifs (1.5.0)**

- Conditions avancées (taille, pièces jointes, horaires, en-têtes, score de spam…), transfert (`redirect`), réponse
  par modèle (`reply`), rejet, suppression silencieuse (`discard`) : 1.6.0 au plus tôt. Le transfert envoie du
  courrier hors du serveur et sera conçu à part.
- Réordonner les règles (glisser, flèches) : 1.6.0 si besoin ; en 1.5.0 une nouvelle règle va en dernier.
- « Me notifier pour : Tous / Importants / Aucun » et « Catégorisation automatique » de la maquette : écartés
  (sans support serveur ; décision de l'utilisateur).
- Éditer des scripts Sieve.
- Règles ou listes d'un compte partagé ou de groupe : la rubrique concerne le compte principal de l'utilisateur.
  Quand un compte partagé est actif, la rubrique et les actions de §5.4 sont masquées (pas d'action « à cheval » sur
  deux comptes).
- Changer l'action « Pas un spam » existante.

**Anti-objectifs**

- Abîmer une règle créée ailleurs (administration Stalwart, Outlook/Exchange, version future du webmail) en la
  réenregistrant avec moins de champs que ceux qu'elle porte.
- Un éditeur qui ressemble à l'outil d'administration (approche C écartée).
- Une action « Bloquer » qui laisse croire que les messages déjà reçus sont traités alors qu'elle ne vise que les
  prochains.

## 4. Approches considérées

- **A. Tout en une version, éditeur complet** : complet d'emblée, mais formulaire technique contraire à la simplicité
  et gros chantier essayé seulement à la fin.
- **B. Deux versions, usage courant d'abord** — **retenue par l'utilisateur** : chaque version utilisable seule,
  essai sur le vrai courrier avant de décider de la suite, transfert traité à part.
- **C. Éditeur généré depuis le modèle de Stalwart** : tout disponible vite, ergonomie d'administration.

## 5. Conception (1.5.0)

### 5.1 Accès aux données (`web/src/jmap/`)

- Nouveau module (ex. `rules.ts`) : lecture et écriture de `x:BlockedSender`, `x:SafeSender`, `x:MailRule`,
  `VacationResponse`, sur le compte principal (`primaryAccounts[mail]`), avec `urn:stalwart:jmap` (ou
  `urn:ietf:params:jmap:vacationresponse`) dans `using`.
- Chargement à l'ouverture de la rubrique (pas de push : pas de `changes` pour ces objets) ; erreurs affichées dans
  la carte concernée, sans bloquer les autres.
- Une erreur au chargement d'une carte (serveur plus ancien qui refuse la capacité, `forbidden`, réseau) remplace
  cette carte par une phrase d'explication ; les autres cartes et le reste du webmail ne sont pas touchés.
- `VacationResponse` est aussi lu au démarrage du compte principal et après chaque enregistrement, pour le rappel de
  la liste (§5.2) ; pas d'actualisation automatique au-delà (un changement fait ailleurs apparaît au prochain
  chargement).
- **Script personnel** : à l'ouverture de la rubrique, `SieveScript/get` ; s'il existe un script actif autre que
  `managed`, son contenu est lu (blob, sur le compte principal) et cherché pour `include "managed"`. S'il ne l'inclut
  pas, **ou si son contenu ne peut pas être lu**, un avertissement en tête de la rubrique dit que la première règle,
  entrée de liste ou réponse automatique enregistrée le remplacera (§2) ; la même phrase figure dans la confirmation
  de « Bloquer l'expéditeur » et de « Toujours accepter cet expéditeur ». Seul un échec de `SieveScript/get`
  lui-même supprime l'avertissement (serveur sans Sieve : rien à casser).

### 5.2 Rubrique « Tri et alertes » (`Settings.tsx`)

Nouvelle section `filters` dans le groupe « compte », icône `filter`, entre « Étiquettes » et « Confidentialité ».
Route `/settings/filters`.

```
Tri et alertes
┌ Réponse automatique ─────────────────────────────────────┐
│ Répondre automatiquement            [ interrupteur ]     │
│ Du [ 22/12/2026 ]  au [ 05/01/2027 ]   (facultatives)    │
│ Objet   [ Absent jusqu'au 5 janvier          ]           │
│ Message [ Je suis absent…                    ]           │
│                                          [Enregistrer]   │
└──────────────────────────────────────────────────────────┘
┌ Règles ──────────────────────────────────────────────────┐
│ ● Factures      Si l'expéditeur est …@fournisseur.fr     │
│                 alors ranger dans « Factures »   ✎  🗑  ⏻ │
│ ● Lettres       Si l'objet contient « newsletter »       │
│                 alors marquer comme lu, archiver  ✎ 🗑 ⏻ │
│ ○ (Outlook)     Règle créée ailleurs — non modifiable ici │
│ [ + Nouvelle règle ]                                     │
└──────────────────────────────────────────────────────────┘
┌ Expéditeurs bloqués ─────────────────────────────────────┐
│ promo@exemple.com                                   ✕    │
│ @spam.example                                       ✕    │
│ [ adresse ou @domaine          ] [Bloquer]               │
│ Leurs messages vont directement dans Indésirables.       │
└──────────────────────────────────────────────────────────┘
┌ Expéditeurs sûrs ────────────────────────────────────────┐
│ (même présentation)  Jamais classés en Indésirables.      │
└──────────────────────────────────────────────────────────┘
```

**Réponse automatique** : interrupteur, dates facultatives (début, fin), objet, message en texte simple
(`textBody` ; pas d'éditeur riche en 1.5.0). Si la réponse existante a un `htmlBody` (rédigée ailleurs), la carte le
dit (« Rédigée ailleurs avec mise en forme : l'enregistrer ici la remplacera par ce texte ») et l'enregistrement met
`htmlBody` à `null`, pour que le texte affiché soit bien celui envoyé.
« Désactiver » (bandeau) n'envoie que `isEnabled: false`, pour ne pas écraser une modification faite ailleurs.
Rappel en haut de la liste de messages, pour ne pas l'oublier : « Réponse automatique active — Désactiver » quand
`isEnabled` et que la date de fin n'est pas passée ; « Réponse automatique programmée à partir du … » si la date de
début est à venir.

**Règles** : liste dans l'ordre de `position`, avec phrase résumée, interrupteur actif/inactif, modifier, supprimer
(confirmation). Une règle dont les conditions ou actions sortent du sous-ensemble de §5.3 s'affiche en lecture
seule (« Règle créée ailleurs ») : on peut l'activer, la désactiver ou la supprimer, jamais la réécrire. Une
mise à jour d'activation n'envoie que `isEnabled` (patch JMAP), pour ne rien perdre.

**Expéditeurs bloqués / sûrs** : liste, champ d'ajout (adresse ou `@domaine`, validés comme dans les champs de
destinataires), retrait d'un clic. Entrée invalide ou en double : message sous le champ.
**Les deux listes s'excluent** (la liste sûre l'emporterait, §2, et « Bloquer » ne ferait rien) : ajouter une entrée
à une liste retire l'entrée identique de l'autre, et le message de confirmation le dit (« … retiré des expéditeurs
sûrs »). Bloquer une adresse seulement *couverte* par un domaine sûr (bloquer `a@x.fr` alors que `@x.fr` est
sûr) : ajout refusé avec l'explication et un lien pour retirer le domaine. L'inverse est accepté : une adresse sûre
dans un domaine bloqué est une exception valable, puisque la liste sûre l'emporte (et « Toujours accepter » fonctionne
pour un expéditeur dont le domaine est bloqué). « Annuler » restaure les deux listes.

### 5.3 Éditeur de règle (fenêtre)

Une phrase, deux parties :

- **Si** (une seule condition en 1.5.0) : `l'expéditeur` (`From`), `un destinataire` (`ToOrCc`) ou `l'objet`
  (`Subject`) ; opérateur : pour une adresse `est` (`is`), `contient` (`contains`), `est du domaine` (`domain`) ;
  pour l'objet `contient`, `est exactement`. Une ou plusieurs valeurs (≤ 64, séparées par des virgules) : une seule
  suffit (« l'une de »). Stockée dans `conditions.matchAll` avec un seul test.
- **Alors** (au moins une) :
  - `ranger dans` un dossier : Archivés, Corbeille, Indésirables (`moveTo`, par rôle) ou une étiquette comme dossier
    unique. **Corbeille seulement si l'essai préalable (§8) montre que le message y arrive** : la documentation dit
    « `moveTo` with `b` deletes a message », et une suppression définitive serait un `discard` déguisé ;
  - `ajouter l'étiquette` … (une ou plusieurs ; le message reste aussi dans la boîte de réception : `copyTo`, ou
    `moveTo` {boîte de réception, étiquette} selon l'essai préalable ; jamais un simple déplacement) ;
  - `marquer comme lu` (`addKeywords.$seen`) ;
  - `ajouter aux favoris` (`addKeywords.$flagged`).
- **Nom** : proposé depuis la phrase, modifiable.
- `stopProcessing` : non coché, non exposé ; les règles s'additionnent.
- Nouvelle règle : `position` = plus grande existante + 10.
- Créer « Archivés » si l'utilisateur la choisit et qu'elle n'existe pas encore (même logique que l'archivage).

**Sous-ensemble « modifiable dans le webmail »** : exactement une condition dans `matchAll`, `matchAny` et
`matchNone` vides, type `From` / `ToOrCc` / `Subject` avec les opérateurs ci-dessus ; actions limitées à `moveTo`
(une boîte), `copyTo`, `addKeywords` ⊆ {`$seen`, `$flagged`}, le reste vide ou à sa valeur par défaut.

### 5.4 Actions sur un message

Dans le menu « Plus » du lecteur et le menu contextuel d'une ligne :

- **Bloquer l'expéditeur** : l'expéditeur visé est celui du dernier message de la conversation qui n'est pas de
  l'utilisateur. Confirmation qui montre cette adresse et propose aussi « tout le domaine @… » (sauf domaines de
  messagerie grand public : gmail.com, outlook.*, hotmail.*, yahoo.*, icloud.com, orange.fr, free.fr, laposte.net…,
  **et sauf le domaine de l'une des adresses de l'utilisateur** — on ne bloque pas ses collègues d'un clic : seule
  l'adresse est alors proposée). Les messages de l'utilisateur ne sont jamais déplacés, quel que soit le choix. Effet : ajout à la liste **et** les messages **de cet expéditeur** dans la
  conversation sont déplacés vers Indésirables (les réponses de l'utilisateur et des autres participants restent en
  place). Toast « Expéditeur bloqué · Annuler » : Annuler retire l'entrée (et remet l'entrée sûre retirée, s'il y en
  avait une) et annule le déplacement. Absent dans Envoyés, Brouillons, quand tous les messages sont de
  l'utilisateur, et quand un compte partagé est actif.
- **Toujours accepter cet expéditeur** : seulement dans le dossier Indésirables ; ajoute l'adresse aux expéditeurs
  sûrs et ramène ses messages dans la boîte de réception (action « Pas un spam » existante), avec Annuler.
- **Filtrer les messages similaires** : ouvre l'éditeur de règle pré-rempli « Si l'expéditeur est <adresse> alors
  ranger dans … », action à choisir.

### 5.5 Textes, accessibilité, aide

Libellés dans `strings.ts` (français), fenêtres avec piège du focus existant, boutons d'icône avec `aria-label`,
cartes en `section` titrées. Aide : nouvelle entrée « Tri et alertes » dans la recherche de l'aide (pas de raccourci
clavier en 1.5.0).

## 6. Tests

- **Unitaires** : conversion règle ↔ formulaire (aller-retour sans perte sur le sous-ensemble) ; détection « créée
  ailleurs » (condition en plus, action inconnue, `matchAny` non vide…) ; patch d'activation limité à `isEnabled` ;
  validation adresse / `@domaine` ; résumé en phrase ; liste des domaines grand public.
- **Bout en bout** (`web/e2e/`, via le jeton du webmail, donc la question des portées reste couverte) :
  - bloquer depuis un message → le message suivant de cet expéditeur arrive dans Indésirables ; Annuler retire le
    blocage ; bloquer une adresse de la liste sûre la retire de celle-ci ;
  - créer une règle « l'objet contient X → ajouter l'étiquette E + marquer comme lu » → message reçu étiqueté et lu ;
  - une règle créée par l'API avec une condition avancée s'affiche en lecture seule, et la désactiver ne la modifie
    pas (relue par l'API) ;
  - activer la réponse automatique → `VacationResponse/get` reflète dates et texte ; bandeau dans la liste.
- Unicité de domaine, 1 024 entrées : pas de test dédié (limite serveur, erreur affichée telle quelle).

## 7. Version et livraison

- stalmail **1.5.0** (nouvelle fonction ; aucune migration, aucune reconnexion). CHANGELOG : Ajouté ; Migration :
  « Rien à faire : `./install.sh upgrade latest` ».
- Spec parente : §7.4, retirer « V1.1 » et pointer vers ce document.

## 8. Laissé au constructeur

- Découpage des composants (une carte par fichier ou non), noms internes, styles (en reprenant `set-*` de la maquette
  `design/mail-settings.jsx`).
- **Essai préalable obligatoire**, sur l'installation de test, avant tout code (plan, tâche 0) :
  1. `moveTo` Corbeille → le message est-il dans la Corbeille ? Sinon, retirer Corbeille de l'éditeur ;
  2. `copyTo` étiquette → un seul message avec deux `mailboxIds` ? Sinon essayer `moveTo` {boîte de réception,
     étiquette} ; si aucun ne garde le message en boîte de réception, retirer « ajouter l'étiquette » et le dire ;
  3. étiquette citée par une règle puis supprimée → où arrive le message suivant ? S'il n'arrive pas en boîte de
     réception, la suppression d'une étiquette citée par une règle avertit et propose de désactiver la règle.
- Format des dates de `VacationResponse` (UTCDate) et fuseau : reprendre les utilitaires de l'agenda.
- Liste exacte des domaines grand public (courte, en dur).
