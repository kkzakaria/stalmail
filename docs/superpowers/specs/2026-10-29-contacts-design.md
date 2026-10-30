# stalmail — Contacts du webmail : spécification de conception

Date : 2026-10-29 · Statut : validée

## 1. Intention

Aujourd'hui, pour écrire, il faut taper chaque adresse en entier, et le webmail n'a pas de carnet d'adresses.
Les contacts de l'utilisateur vivent surtout dans Gmail (et sur son téléphone).

But : un carnet d'adresses dans le webmail, **copie importée de Gmail**, qui sert d'abord à écrire vite
(auto-complétion des destinataires). La synchronisation avec le téléphone est **hors portée** : elle viendra
avec une future app mobile.

Réussite : après import du fichier exporté de Google Contacts, taper « am » dans « À » propose Amélie Roux,
Entrée la met en pastille ; un second import plus tard n'ajoute que les nouveaux et propose de valider les
contacts modifiés.

## 2. Objectifs, non-objectifs, anti-objectifs

Objectifs :
- Auto-complétion des destinataires (À, Cc, Cci) avec pastilles (§4).
- Carnet d'adresses complet **tel que le prototype** `design/mail-contacts.jsx` (§5) : tout est gardé.
- Import depuis Gmail avec validation des différences (§6).

Non-objectifs :
- Synchronisation bidirectionnelle avec Gmail ou le téléphone (pas d'API Google, pas d'OAuth Google).
- Exposer/relayer CardDAV pour des clients tiers (non relayé aujourd'hui, inchangé).
- Création automatique de contacts à l'envoi d'un message.
- Plusieurs carnets d'adresses dans l'interface : un seul, le carnet par défaut du compte.

Anti-objectifs (échec même si « ça marche ») :
- Un import qui écrase ou duplique en silence des contacts existants.
- Un import qui supprime des contacts.
- Une auto-complétion qui ralentit la frappe ou vole le focus.
- Des contacts stockés dans le navigateur (`localStorage`) : ils doivent vivre dans Stalwart, sauvegardés
  avec le reste (volume `stalwart-data`).

## 3. Contraintes et existant

- Webmail React 19 + TypeScript + Vite (`web/src`), couche JMAP maison (`web/src/jmap/`), interface en
  français (`strings.ts`), clavier d'abord (spec V1 §7.5).
- Stockage : **JMAP for Contacts (RFC 9610)** de Stalwart v0.16.24. La session du serveur de production
  annonce `urn:ietf:params:jmap:contacts` et `urn:ietf:params:jmap:contacts:parse`. Les contacts sont des
  `ContactCard` (JSContact, RFC 9553) dans un `AddressBook`. Aucune modification de Caddy n'est attendue :
  `/jmap/*` est déjà relayé.
- Éléments JSContact utiles : `uid`, `kind` (`individual` / `group`), `name`, `emails`, `phones`,
  `organizations`, `titles`, `addresses`, `notes` (objets `Note`), `keywords` (`String[Boolean]`),
  `members` (ensemble d'`uid`, pour `kind: group`), `media` (photo, via upload JMAP).
- RFC 9610 ne définit ni favoris, ni import/export vCard ; `ContactCard/parse` est une extension
  (capacité `contacts:parse`) dont le comportement exact dans Stalwart reste **à vérifier en direct** avant de
  planifier (règle du projet : documentation officielle puis vérification sur le serveur/source).
- Composer actuel (`web/src/ui/Composer.tsx`, `web/src/jmap/compose.ts`) : champs texte libres découpés par
  `parseRecipients` ; adresses invalides bloquent l'envoi (spec V1 §7.3). Ces règles restent vraies.
- Prototype de référence visuelle et fonctionnelle : `design/mail-contacts.jsx` (+ `design/mail.css`).
  Ses données (`CT_SEED`, `localStorage`) sont fictives et ne sont pas reprises.

## 4. Auto-complétion des destinataires (décidé)

Pendant la frappe, dans À, Cc et Cci :
- Dès le premier caractère, une liste s'ouvre sous le champ. Recherche dans le **nom et l'adresse**,
  insensible à la casse et aux accents. Un contact à plusieurs adresses donne **une ligne par adresse**.
- Ordre : **contacts du carnet d'abord, favoris en tête**, puis les **adresses auxquelles l'utilisateur a
  déjà écrit** (hors carnet), marquées « déjà écrit ».
- Clavier : ↑ / ↓ pour choisir, **Entrée ou Tab** pour valider, **Échap** pour fermer.

Dans le champ, **pastilles** (choix B) :
- Chaque destinataire devient une pastille : avatar + nom (l'adresse seule si pas de nom), adresse complète
  au survol.
- Retrait par ✕ ou **Retour arrière** quand le curseur est juste après.
- Une adresse tapée à la main devient une pastille (virgule, point-virgule ou Entrée) ; **rouge si invalide**,
  et l'envoi reste bloqué tant qu'il en reste une.
- Coller « a@x.fr, b@y.fr » crée deux pastilles.
- Double-clic sur une pastille : elle redevient du texte modifiable.
- Répondre, Répondre à tous, Transférer et brouillon rouvert préremplissent avec des pastilles.

Source « déjà écrit » : destinataires (À, Cc, Cci) des messages du dossier **Envoyés**, sans stockage
supplémentaire.

## 5. Carnet d'adresses (décidé : le prototype, tout gardé)

Repris de `design/mail-contacts.jsx` :
- Vue « Contacts » : liste alphabétique, recherche, filtres (tous, favoris, groupes, **suggestions**), tris
  (nom A→Z / Z→A, création), sélection multiple et actions groupées (supprimer, ajouter à un groupe).
- Fiche : écrire (ouvre le Composer avec la pastille), favori, modifier, supprimer ; coordonnées (e-mail,
  téléphone, entreprise, fonction, adresse), groupes, **notes**, **conversations récentes** avec ce contact.
- **Plusieurs e-mails, téléphones et adresses par contact** (décidé ; écart volontaire avec le prototype,
  qui n'en a qu'un de chaque) : la fiche et le formulaire les listent tous, avec ajout et retrait d'une ligne.
- Formulaire : nom complet (requis), e-mails (facultatifs ; chacun validé, doublon signalé « Déjà enregistrée
  pour … »), téléphones, entreprise, fonction, adresses, groupes (création à la volée), couleur, notes.
  Enregistrer ne perd jamais une valeur existante non affichée.
- **Groupes** : onglet dédié, nom, couleur ou image, membres, tris et filtres du prototype (avec membres,
  vides, nombre de membres). Un groupe peut être choisi comme destinataire (déploie ses membres en pastilles :
  supposition, voir §8).
- **Suggestions** : correspondants absents du carnet avec qui l'utilisateur a échangé **au moins deux fois**
  dans les derniers messages reçus et envoyés (hors soi-même, hors adresses automatiques, hors spam),
  ajoutables en un clic. Le nombre de messages parcourus est au choix du constructeur.
- **Favoris** (étoile).
- Import et export **vCard (.vcf)** depuis le carnet.

## 6. Import depuis Gmail (décidé)

- L'utilisateur exporte depuis Google Contacts et dépose le fichier dans le webmail. Formats acceptés :
  **vCard (.vcf), CSV Google et CSV Outlook** (les trois exports proposés par Google Contacts).
- Rien n'est écrit avant un **écran de validation** en trois groupes :
  1. **Nouveaux** : ajoutés (cochés par défaut).
  2. **Déjà présents avec des informations différentes** : chaque champ modifié montre ancienne → nouvelle
     valeur ; validation **contact par contact** (case à cocher, cochée par défaut) ; décocher garde la
     version du carnet.
  3. **Identiques** : ignorés, seul leur nombre est affiché.
- Le bouton dit ce qui va se passer (« Importer 12 · mettre à jour 1 »).
- Un contact est reconnu comme déjà présent par son **adresse e-mail** (n'importe laquelle des siennes) ;
  sans adresse commune, par son **numéro de téléphone** (n'importe lequel, comparé chiffres seuls, `+33`/`0`).
  Révision du 2026-10-30, après lecture d'un vrai export : 5 contacts sur 1 263 avaient un e-mail.
- Une mise à jour validée **complète** le contact, sans rien remplacer : les valeurs nouvelles de Gmail
  s'ajoutent (e-mails, téléphones et adresses en plus ; champ vide du carnet rempli). Une valeur du carnet
  n'est jamais effacée ni écrasée. Un champ à valeur unique déjà rempli et différent dans Gmail (nom,
  entreprise, fonction) garde la valeur du carnet, et cette différence n'est pas comptée. Le groupe « à
  valider » ne contient donc que les contacts qui gagnent au moins une valeur ou un groupe.
- Notes, favoris, couleur et photo du webmail ne sont jamais touchés par l'import.
- **Libellés Gmail → groupes** (décidé) : chaque libellé (`CATEGORIES` en vCard, colonne « Labels » en CSV)
  devient un groupe du carnet, créé s'il n'existe pas. Les contacts y sont ajoutés, jamais retirés.
  Le récapitulatif indique les groupes créés et les appartenances ajoutées. Le libellé système de Google
  « * myContacts » (et tout libellé commençant par « * ») est ignoré, ainsi que les libellés automatiques
  « Importés le … » et « Copiés depuis l'appareil … » (et leurs équivalents anglais « Imported on … »,
  « Copied from device … »).
- **Cas ambigus**, à part sous « À traiter à la main » et non importés : un contact Gmail dont les adresses
  correspondent à plusieurs contacts du carnet, ou plusieurs contacts Gmail qui partagent une adresse (même règle
  pour les numéros de téléphone quand le rapprochement se fait par téléphone). Exception (décision du 2026-10-30) :
  des entrées qui partagent un numéro mais portent des **noms différents** (foyer, standard) sont importées
  séparément ; seules celles de **même nom** (doublons restés dans Google) sont mises à part. Au réimport,
  plusieurs contacts candidats par téléphone sont départagés par le nom ; sans départage possible, l'entrée
  est mise à part. Un numéro de moins de 6 chiffres ne sert au rapprochement que si le nom est identique.
- L'import **n'efface jamais** : un contact supprimé dans Gmail reste dans le carnet.
- Contacts Gmail **sans adresse e-mail : importés** (décision du 2026-10-30, remplace « ignorés ») ; ils
  n'apparaissent pas dans l'auto-complétion. Un contact sans e-mail ni téléphone est ignoré (compté).
- **Photos Gmail non importées** : l'export ne contient que des liens vers les serveurs de Google, que le
  navigateur ne peut pas télécharger.
- « Importer un .vcf dans… [groupe] » du prototype passe par le même écran de validation.
- Maquette : `.superpowers/brainstorm/…/import.html` (hors dépôt) ; à reproduire dans le style du prototype.

## 7. Laissé au constructeur

- Correspondance favoris / couleur / image de groupe ↔ JSContact (p. ex. `keywords`, propriétés
  vendeur) ; vérifier ce que Stalwart conserve.
- Parsing vCard : `ContactCard/parse` de Stalwart si conforme, sinon parseur côté client ; parsing CSV Google
  côté client (en-têtes de l'export Google à vérifier sur un vrai fichier).
- Définition exacte de « informations différentes » (champs comparés, normalisation des téléphones).
- Chargement et mise en cache des contacts et des adresses « déjà écrit » (taille attendue : quelques
  centaines à quelques milliers), mise à jour via push JMAP comme le courrier.
- Découpage en versions/PR, tests (unitaires Vitest + Playwright, cf. spec V1 §8), perf de la liste.

## 8. Choix faits par l'assistant (à confirmer à la relecture)

- Un seul carnet (le carnet par défaut du compte, créé s'il n'existe pas).
- Groupe choisi comme destinataire → ses membres deviennent des pastilles individuelles.
- Photos Gmail non importées ; cas ambigus mis à part ; libellés « * … » de Google ignorés.
- Suggestions : au moins deux échanges ; pas de valeur de nom unique écrasée par l'import.
