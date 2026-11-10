# stalmail — Agenda du webmail : spécification de conception

Date : 2026-11-06 · Statut : validée (2026-11-06)

## 1. Intention

Le webmail stalmail gère le courrier et les contacts. Il lui manque l'agenda, la fonction qui manque le plus face à
Gmail ou Outlook. L'utilisateur (d'abord le propriétaire de getstalmail.com, puis les auto-hébergeurs débutants
qui suivent le README) veut y trouver trois choses : **ses rendez-vous**, **ses réunions avec d'autres personnes**
et **ses « souvenirs »** (anniversaires et dates qui reviennent chaque année), avec des **rappels** qui le
préviennent à l'avance, sur l'ordinateur comme sur le téléphone. « Calendrier rime avec agenda » : en plus de la
grille, une liste de ce qui arrive.

Tout se passe dans le webmail, y compris sur le téléphone (webmail installé comme appli, PWA). La synchronisation
avec l'appli calendrier native du téléphone (CalDAV) viendra avec les applis natives, plus tard.

Réussite : sur getstalmail.com, l'utilisateur crée un rendez-vous avec un rappel, ferme le webmail, et le rappel
s'affiche sur son téléphone à l'heure dite ; il invite une adresse Gmail, qui reçoit une invitation lisible en
français et répond Oui ; il voit l'anniversaire d'un de ses contacts sans l'avoir saisi deux fois.

Faits vérifiés sur Stalwart 1.0.3 (documentation, code et essai jetable du 2026-11-06) :
`.superpowers/calendar/research-stalwart-calendar.md` (hors dépôt). Les points utiles sont repris ici.

## 2. Objectifs, non-objectifs, anti-objectifs

Objectifs :
- **Évènements** : créer, modifier, supprimer ; journée entière ou horaire ; lieu, description ; récurrence
  (au moins quotidienne, hebdomadaire, mensuelle, annuelle). Un évènement répété se modifie ou se supprime **en
  entier (toute la série)** dans cette version (décision de l'utilisateur, 2026-11-06).
- **Vues** : grille **mois** et **semaine**, et une liste **agenda** (aujourd'hui puis les jours suivants).
- **Rappels** avant l'évènement, qui arrivent **même webmail fermé**, sur l'ordinateur et sur le téléphone (PWA).
- **Réunions** : inviter par adresse e-mail (invité sur n'importe quel service) ; l'invité reçoit une invitation
  lisible, **en français**, avec Oui / Non / Peut-être ; voir les réponses des invités.
- **Invitations reçues** : dans le message, un encart « Invitation » avec Accepter / Peut-être / Refuser ; une
  invitation acceptée apparaît dans l'agenda, sans double ajout.
- **Souvenirs** : évènements annuels ; **anniversaires des contacts** visibles automatiquement dans l'agenda, avec
  rappel, sans les saisir deux fois.
- **Un seul agenda affiché maintenant**, conçu pour en accueillir plusieurs plus tard (couleur, afficher/masquer)
  sans tout refaire.

Non-objectifs (pour cette version) :
- CalDAV vers les applis natives du téléphone ou de l'ordinateur (reporté aux applis natives).
- Plusieurs agendas créés par l'utilisateur, partage d'agenda, disponibilités des autres (`getAvailability`).
- « Reporter » un message (reporté : Stalwart n'a pas l'extension JMAP snooze).
- Modifier ou supprimer **une seule date** d'un évènement répété (« cette date seulement ») : version suivante.
- Pièces jointes d'évènement, visio intégrée, salles de réunion.

Anti-objectifs (échec même si « ça marche ») :
- **Un rappel qui n'arrive pas** alors que l'utilisateur l'a demandé, ou qui arrive à la mauvaise heure (fuseau).
- Une invitation envoyée en anglais, ou illisible dans Gmail/Outlook, ou dont les boutons Oui/Non mènent ailleurs.
- Un évènement ajouté **deux fois** (invitation auto-ajoutée par le serveur puis acceptée depuis le message ;
  anniversaire synchronisé depuis deux appareils).
- Un anniversaire de contact qui disparaît, se duplique ou ne suit pas la modification du contact.
- Demander à l'utilisateur un réglage technique (serveur, fuseau, protocole).

## 3. Contraintes et existant

- Webmail React (`web/`), sans serveur à lui : JMAP direct vers Stalwart via Caddy (même origine). Routage maison
  (`web/src/app/route.ts`), magasins sur le modèle `createContactStore` (état immuable, `/changes`, écritures puis
  sync), textes en français dans `web/src/strings.ts`, CSP stricte (`script-src 'self'`, pas de CDN), peu de
  dépendances, tests Vitest (fonctions pures) et Playwright contre un Stalwart local (`scripts/dev-stalwart.sh`).
- Push aujourd'hui : EventSource (`web/src/jmap/push.ts`, types `Email,Mailbox,ContactCard`) et `new Notification`
  quand l'onglet est caché (`web/src/app/notify.ts`). **Aucun service worker** (la spec V1 prévoyait une « PWA
  légère sans service worker »).
- Stalwart 1.0.3 fournit, vérifié :
  - JMAP Calendars (draft -33) : `Calendar` (`color`, `isVisible`, `sortOrder`, `timeZone`), `CalendarEvent`
    (JSCalendar « bis »), `CalendarEventNotification`, `ParticipantIdentity`, `CalendarEvent/query` avec
    `expandRecurrences`, `CalendarEvent/parse`. Un agenda par défaut existe dès le premier accès.
  - **Pièges** : `recurrenceRule` (et non `recurrenceRules`, ignoré sans erreur) ; organisateur et invités en
    `organizerCalendarAddress` / `calendarAddress` (avec `sendTo`/`email`, aucune invitation ne part, sans erreur) ;
    l'agenda doit avoir un `timeZone`, sinon les rappels des journées entières arrivent une heure trop tôt.
  - **Invitations** : avec `sendSchedulingMessages:true`, Stalwart envoie lui-même l'iMIP (texte, HTML avec
    Oui/Non/Peut-être, `text/calendar` METHOD:REQUEST, `event.ics`) et les réponses (REPLY) et annulations. Langue :
    celle du compte organisateur, `x:Account.locale` ; `fr-FR` donne le français (défaut `en-US`).
  - Boutons Oui/Non pour les invités sans agenda compatible : liens `https://<MAIL_HOSTNAME>/calendar/rsvp…`, page
    servie par Stalwart. **Aujourd'hui cassés** : Caddy sert le webmail sur cette adresse et ne relaie pas
    `/calendar/*`.
  - Invitation reçue : ajoutée automatiquement si l'expéditeur est local, ou s'il est dans les contacts et passe
    DMARC ; sinon elle reste un simple courriel (`autoAddInvitations` false par défaut). Dans les deux cas le courriel
    arrive en boîte de réception. Accepter depuis le message : `CalendarEvent/parse` de la partie `text/calendar`,
    puis `CalendarEvent/set` avec `sendSchedulingMessages` (création, ou mise à jour du `participationStatus` si
    l'évènement existe déjà, trouvé par `uid`) ; Stalwart envoie la réponse à l'organisateur.
  - **Rappels exécutés par le serveur** : alerte `display` → objet push `CalendarAlert` sur EventSource et sur Web
    Push (souscription `PushSubscription` avec `CalendarAlert` dans `types`, chiffrée et signée VAPID, expiration
    7 jours, à renouveler) ; alerte `email` → courriel au compte. `x:CalendarAlarm.minTriggerInterval` = 1 h par
    défaut : un second rappel du même évènement à moins d'une heure du premier est ignoré.
  - **Aucun agenda d'anniversaires** : rien n'est dérivé des `ContactCard.anniversaries`.
- Scope OAuth du webmail aujourd'hui : `mail` et `contacts` ; il faut `calendars` (client `stalmail-web` via
  `provision` et `oauth_scopes_ensure`, `OAUTH_SCOPES`, `web/src/jmap/auth.ts`, `scripts/dev-stalwart.sh`).
- getstalmail.com est en stalmail 1.0.0 (Stalwart 1.0.3) ; son compte réel a 1 agenda et 0 évènement. Livraison par
  une version de stalmail (1.1.0) installée par `./install.sh upgrade latest`.

## 4. Décidé

### 4.1 Ce que voit l'utilisateur

- Un module **Agenda** dans la barre latérale, à côté de Courrier et Contacts, avec trois vues : **Mois**,
  **Semaine**, **Agenda** (liste). La vue par défaut à l'ouverture est l'Agenda (liste) sur téléphone, la Semaine
  sur ordinateur *(choix de l'assistant)*.
- Créer un évènement : titre, journée entière ou heures, date, lieu, description, répétition, rappel, invités.
- Un seul agenda affiché, nommé « Agenda ». Le modèle de données et l'interface portent déjà la couleur et
  l'affichage par agenda, pour en ajouter plus tard.

### 4.2 Rappels

- Rappel par défaut proposé : 15 minutes avant pour un évènement horaire, la veille à 9 h pour une journée entière
  *(choix de l'assistant)*. L'utilisateur peut choisir « aucun » ou une autre durée dans une liste courte ; **un seul
  rappel par évènement** dans cette version (évite le piège `minTriggerInterval`).
- Les rappels sont des alertes `display` exécutées par Stalwart et reçues par **Web Push** : le webmail ajoute un
  **service worker** (même origine, CSP inchangée), s'abonne au push avec la clé VAPID de Stalwart, enregistre une
  `PushSubscription` (types : `CalendarAlert` au moins), traite la vérification, et renouvelle l'abonnement à chaque
  ouverture. Webmail ouvert : le `CalendarAlert` arrive aussi par l'EventSource ; une seule notification par rappel.
- La notification affiche le titre et l'heure de l'évènement ; un clic ouvre l'évènement dans le webmail.
- L'autorisation des notifications est demandée au moment où l'utilisateur crée son premier rappel (geste explicite,
  exigé par iOS), avec une explication en une phrase.
- **Quand les notifications sont impossibles** (iPhone sans webmail ajouté à l'écran d'accueil, navigateur sans Web
  Push, autorisation refusée), le webmail le détecte et affiche un **écran d'aide** court : comment ajouter le webmail
  à l'écran d'accueil (iPhone, Android) et autoriser les notifications. Pas de rappel par courriel en double dans
  cette version (décision de l'utilisateur, 2026-11-06). L'état « rappels actifs sur cet appareil / non » est visible
  dans les réglages.

### 4.3 Réunions et invitations

- Inviter par adresse e-mail (auto-complétion depuis les contacts, comme la rédaction de messages). Stalwart envoie
  les invitations ; stalmail règle `x:Account.locale = fr-FR` pour qu'elles soient en français.
- Les boutons Oui/Non/Peut-être des invitations doivent fonctionner : **`install.sh` règle
  `x:CalendarScheduling.httpRsvpUrl` = `https://<MAIL_HOSTNAME>:<ADMIN_PORT>/calendar/rsvp`**, pages servies par
  Stalwart sur le port d'administration, sans relais Caddy : ces pages ne partagent pas l'origine du webmail (pas
  d'accès à son stockage ni à ses jetons). La route du webmail pour l'agenda est **`/agenda/…`**.
  *(décision prise pendant la réalisation, 2026-11-06/09 : remplace le relais `/calendar/*` par Caddy, retiré)*.
- Dans un message qui contient une invitation (`text/calendar` avec `method`), un encart Invitation : titre, date,
  organisateur, et Accepter / Peut-être / Refuser. Si l'évènement est déjà dans l'agenda (même `uid`), on met à jour
  la réponse ; sinon on le crée. Stalwart envoie la réponse.
- Annulation reçue : l'encart du message le dit ; l'évènement n'est jamais modifié automatiquement (l'expéditeur
  affiché se falsifie) : un bouton « Retirer de l'agenda » le marque annulé, seulement pour une annulation venue de
  l'organisateur et jamais dans les Indésirables ; Stalwart applique lui-même les annulations authentifiées
  *(décision prise pendant l'exécution, 2026-11-07, après une alerte de sécurité)*.
- Une invitation dont l'organisateur est une de mes adresses, ou qui ne vise qu'une occurrence, s'affiche en simple
  information ; ses alertes ne sont jamais reprises (rappel par défaut à l'acceptation, aucun au refus).
- `autoAddInvitations` reste à `false` (défaut) : seules les invitations des comptes locaux et des contacts
  authentifiés s'ajoutent seules ; les autres attendent la réponse de l'utilisateur.

### 4.4 Anniversaires des contacts

- Les anniversaires et dates des contacts (`ContactCard.anniversaries`) sont recopiés par le webmail dans un agenda
  dédié **« Anniversaires »**, géré par stalmail, en évènements annuels journée entière, pour bénéficier des rappels
  serveur. Identifiant d'évènement dérivé de celui du contact : pas de doublon entre appareils ; le contact modifié
  ou supprimé met à jour ou retire l'évènement.
- Cet agenda est le seul second agenda de cette version ; il est en lecture seule dans l'interface (on modifie le
  contact) et s'affiche comme l'agenda principal.
- Les autres dates qui reviennent chaque année (fête, date de mariage…) se créent comme un évènement normal répété
  chaque année.

### 4.5 Livraison (stalmail 1.1.0)

- `install.sh` : scope `calendars` pour le client `stalmail-web` (installations neuves et existantes, via
  `oauth_scopes_ensure`) ; `x:Account.locale = fr-FR` des comptes ; `x:CalendarScheduling.httpRsvpUrl` vers le port d'administration (aucun relais Caddy, décision du
  2026-11-06/09). Rien à
  régler pour l'iTIP et les alarmes (actifs par défaut).
- Fuseau horaire : pris dans le navigateur (`Intl`) et posé par le webmail sur l'agenda (`Calendar.timeZone`) s'il est
  vide ; `install.sh` ne règle pas de fuseau de compte *(choix de l'assistant)*.
- Webmail : la session d'un utilisateur déjà connecté n'a pas le scope `calendars` ; le webmail le détecte et
  demande une reconnexion avec un message clair, une seule fois.
- Note de version courte : nouvel agenda, se reconnecter une fois, autoriser les notifications pour les rappels.

## 5. Laissé au constructeur

- Mise en page des grilles et de la liste, composants, raccourcis clavier (cohérents avec le courrier).
- Découpage en magasins et modules JMAP (sur le modèle des contacts), expansion des récurrences par le serveur ou le
  client selon la plage affichée.
- Détails du service worker (cache ou non : par défaut aucun cache, il ne sert qu'au push), stockage minimal dont il
  a besoin pour afficher titre et heure, comportement de la vérification sur iOS (qui exige une notification
  visible par push).
- Choix des durées proposées pour le rappel, valeur de `minTriggerInterval` si besoin.
- Gestion des fuseaux (affichage dans le fuseau du navigateur, `timeZone` de l'agenda).
- Tests : unitaires sur les conversions (invitation → évènement, contact → anniversaire, récurrence), e2e Playwright
  sur création, invitation entre deux comptes locaux, réponse, rappel reçu par l'EventSource ; Web Push réel testé
  sur getstalmail.com (non testable hors ligne).

## 6. Choix faits par l'assistant

Validés par l'utilisateur le 2026-11-06 : service worker pour le push, agenda « Anniversaires » recopié, série
entière seulement, écran d'aide plutôt que rappel par courriel. Restent des choix de l'assistant :

- Vue par défaut : liste sur téléphone, semaine sur ordinateur.
- Un seul rappel par évènement, 15 min avant par défaut (veille 9 h pour une journée entière).
- Route webmail `/agenda/…`. Pages RSVP : servies par Stalwart sur le port d'administration (`httpRsvpUrl`),
  plus de relais `/calendar/*` par Caddy, pour isoler l'origine du webmail (décision prise pendant la réalisation,
  2026-11-06/09).
- Agenda « Anniversaires » dédié, recopié depuis les contacts, en lecture seule.
- Ajout d'un service worker, uniquement pour le push.
- Livraison en stalmail 1.1.0.
- Fuseau pris dans le navigateur et posé sur l'agenda, pas de fuseau de compte réglé par `install.sh`.
