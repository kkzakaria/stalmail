# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versions [SemVer](https://semver.org/lang/fr/).
Chaque version a une section « Migration », affichée par `./install.sh upgrade` avant la mise à jour.

## [Unreleased]

## [1.7.1] - 2026-12-29

### Corrigé
- Webmail : retirer un expéditeur déjà retiré ailleurs compte comme réussi.
- Webmail : une règle qui copie vers un dossier affiche le nom du dossier ; une étiquette supprimée est signalée comme telle.
- Webmail : « Arrêter le transfert » refusé faute de droit le dit clairement.
- Webmail : les cartes « Réponse automatique » et « Transfert » sont à jour après « Annuler » d'un rappel.
- Webmail : la confirmation du transfert reste affichée quand l'enregistrement relit une règle modifiée ailleurs.
- Webmail : la note « Modification non enregistrée » est annoncée aux lecteurs d'écran.

### Ajouté
- `./install.sh restore <archive>` : sauvegarde l'état actuel, bascule sur la version de l'archive puis restaure (journal : `backups/restore.log`). Voir le README, « Restaurer une sauvegarde ».

### Documentation
- Droit de transférer : chemin des trois permissions à désactiver dans la console d'administration.

### Migration
- Rien à faire : `./install.sh upgrade latest`.

## [1.7.0] - 2026-12-24

### Modifié
- Stalwart v1.3.2 : correctifs de sécurité (Sieve, DMARC, partages) ; un invité peut proposer un autre horaire depuis son propre agenda ; la proposition arrive par courriel à l'organisateur (le webmail ne la propose pas).
- Les liens de réponse des invitations passent en `/rsvp` ; les anciens liens `/calendar/rsvp` sont redirigés jusqu'à leur expiration (90 jours).
- Console d'administration : mise à jour demandée vers la 2.3.1 (téléchargement au mieux) ; règles antispam mises à jour.
- Nouvelles permissions ajoutées aux rôles par défaut (aucune retirée).

### Sécurité
- Les pages publiques de rendez-vous et de sondage de Stalwart sont désactivées.

### Migration
- `./install.sh upgrade latest` (sauvegarde automatique). Pas de retour arrière vers 1.6.x sans restaurer la sauvegarde : Stalwart 1.2.4 ne lit pas les données écrites par 1.3.2.

## [1.6.1] - 2026-12-17

### Corrigé
- Webmail : les rappels de « Tri et alertes » ont chacun leur bouton (« Désactiver la réponse automatique », « Arrêter le transfert ») et proposent « Annuler » après coup.
- Webmail : une modification non enregistrée est signalée (« Modification non enregistrée ») ; les erreurs d'enregistrement s'affichent en français, la saisie est conservée.
- Webmail : une étiquette supprimée peut être décochée dans l'éditeur de règle ; une règle modifiée ailleurs entre-temps est détectée au lieu d'être écrasée.
- Webmail : les messageries grand public étrangères sont reconnues pour les expéditeurs bloqués ou toujours acceptés ; l'échange bloqués ↔ sûrs est plus sûr et annulable ; l'avertissement Sieve est fiable.
- Tri et alertes : la carte « Transfert » et le rappel montrent la règle de transfert active, plutôt qu'une règle désactivée placée avant elle.
- Tri et alertes : la carte « Transfert » prévient de la perte possible quand « Garder une copie » est décoché.

### Migration
- Rien à faire : `./install.sh upgrade latest`.

## [1.6.0] - 2026-12-17

### Ajouté
- Webmail : transfert de tout le courrier depuis « Tri et alertes », avec un rappel au-dessus de la liste (et un bouton pour le désactiver) ; un second rappel signale les règles qui transfèrent certains messages.
- Webmail : action « transférer à » dans les règles de tri. Le courrier classé indésirable n'est jamais transféré ; certains messages peuvent être refusés par la boîte de destination.
- Aide : l'entrée « Tri et alertes » mentionne le transfert.

### Modifié
- `install.sh` relève le plafond de transferts du serveur : 5 adresses par message.

### Migration
- Rien à faire : `./install.sh upgrade latest`.

## [1.5.0] - 2026-12-16

### Ajouté
- Webmail : rubrique « Tri et alertes » dans les réglages : règles de tri (Sieve), expéditeurs bloqués ou toujours acceptés, réponse automatique avec dates facultatives.
- Webmail : actions de message « Bloquer l'expéditeur », « Toujours accepter cet expéditeur » et « Filtrer les messages similaires » ; bandeau « Réponse automatique active » (ou programmée) en haut de la liste, avec un bouton pour la désactiver.
- Aide : entrée « Tri et alertes ».

### Migration
- Rien à faire : `./install.sh upgrade latest`. Si vous avez un script Sieve personnel actif, ajoutez `include "managed";` pour garder vos filtres en plus des règles.

## [1.4.5] - 2026-12-14

### Ajouté
- Webmail : Ctrl+clic (Cmd+clic sur Mac) ou clic molette sur une conversation, un dossier, une étiquette, l'agenda ou les contacts ouvre la vue dans un nouvel onglet, avec le même compte actif.
- Aide : les flèches ↑/↓ (parcourir la liste sans ouvrir) figurent dans les raccourcis.

### Migration
- Rien à faire : `./install.sh upgrade latest`.

## [1.4.4] - 2026-12-14

### Corrigé
- Éditeur : la carte d'une pièce jointe en cours d'ajout garde une largeur fixe ; elle ne s'allonge ni ne rétrécit plus avec le texte « 13,7 Mo sur 22,6 Mo », qui n'est plus coupé.

### Migration
- Rien à faire : `./install.sh upgrade latest`.

## [1.4.3] - 2026-12-12

### Modifié
- Bandeau « nouvelle version » : vérification toutes les 5 min (au lieu de 30), au retour du réseau et dès que la connexion en direct se rétablit après une mise à jour du serveur ; fermé, il revient pour une version plus récente.

### Migration
- Rien à faire : `./install.sh upgrade latest`. Les webmails ouverts en 1.4.2 ou avant affichent le bandeau au plus tard au retour au premier plan ou après 30 min.

## [1.4.2] - 2026-12-12

### Ajouté
- Éditeur : chaque pièce jointe en cours d’ajout apparaît aussitôt en carte, avec barre de progression (« 3,2 Mo sur 22 Mo »), « En attente » pour les suivantes et ✕ pour annuler ; en cas d'échec, la carte passe en rouge avec « Réessayer ».

### Modifié
- Éditeur : « Envoyer » reste désactivé tant qu’une pièce jointe est en cours d’ajout ou en échec, avec une infobulle qui explique pourquoi (remplace le texte « Envoi des fichiers… »).

### Migration
- Rien à faire : `./install.sh upgrade latest`.

## [1.4.1] - 2026-12-12

### Modifié
- Caddy 2.11.9 (correctifs de sécurité de 2.11.6 à 2.11.9 ; en-têtes de requête limités à 16 Kio), build du webmail sous Node 26, Alpine 3.25, dépendances du webmail à jour (DOMPurify 3.5.1).

### Corrigé
- Éditeur (message, signature) : le HTML collé ou cité garde `white-space` et les coins arrondis, que le navigateur déplie en propriétés que la liste blanche des styles retirait.
- Éditeur de signature : une signature collée ne peut plus déborder sur l'écran des Paramètres.

### Migration
- Rien à faire : `./install.sh upgrade latest`.

## [1.4.0] - 2026-12-10

### Ajouté
- Installation en une ligne (`curl … | sudo bash`) sur un serveur Ubuntu 22.04, 24.04, 26.04 ou Debian 12, 13 vierge : Docker installé, dernière version signée vérifiée, puis assistant d'installation dans le navigateur, sur l'IP du serveur (certificat Let's Encrypt pour l'IP) et protégé par un code affiché dans le terminal. Domaine, premier compte, vérifications (port 25, reverse DNS, espace disque), relais SMTP, installation, enregistrements DNS vérifiés en direct, récapitulatif ; l'assistant s'arrête ensuite et `/setup/` disparaît.
- `./install.sh setup-web` : (re)lance l'assistant avec un nouveau code ; il reprend à l'écran où il était. Option `--hostname` de la ligne d'installation si le certificat pour l'IP est impossible.

### Modifié
- HTTP/3 désactivé dans Caddy (HTTP/1.1 et HTTP/2 seulement) : le port UDP 443 n'a jamais été publié, et l'annonce de HTTP/3 pouvait bloquer un navigateur sur un réseau qui ignore l'UDP.
- `./install.sh status` explique en clair un certificat HTTPS impossible à obtenir (limite de Let's Encrypt, enregistrement CAA, nom qui ne mène pas au serveur).

### Corrigé
- Installation neuve avec certificat Let's Encrypt : elle échouait sur « création impossible : AcmeProvider » depuis Stalwart 1.2.4 (stalmail 1.3.0).

### Migration
- Rien à faire pour une installation existante : `./install.sh`, `upgrade` et `dns` ne changent pas (hors HTTP/3, désactivé), `status` donne en plus la cause d'un certificat manquant, et `setup-web` répond « déjà installé ».

## [1.3.0] - 2026-12-08

### Modifié
- Stalwart passe de la v1.0.3 à la v1.2.4, en une seule mise à jour directe : nombreux correctifs de sécurité (IMAP, JMAP, Sieve, rapports DMARC/TLS). Les nouveautés côté serveur (règles de courrier, accusés de lecture, clés d'accès, Exchange désactivé) ne sont pas encore dans le webmail.

### Corrigé
- Relais SMTP authentifié avec Stalwart 1.2.2 ou plus récent : les identifiants du relais étaient ignorés.

### Migration
- Les rôles par défaut reçoivent automatiquement les nouvelles permissions au premier démarrage. Pour refuser durablement une permission, ajoutez-la à `disabledPermissions` du rôle.
- Après la montée de Stalwart, la nouvelle console d'administration (WebUI 2.2.0) et les règles antispam sont téléchargées depuis GitHub. Sans accès Internet, l'ancienne console reste servie ; le téléchargement de la console se refait au redémarrage suivant de Stalwart, une fois le cache expiré.
- Un relais déjà configuré garde ses identifiants.
- Retour arrière seulement par la sauvegarde (faite automatiquement en cas d'échec) : ne relancez jamais l'ancienne version sur les données de la 1.2.
- À faire sans tarder si vous avez stalmail 1.0.0 à 1.1.2 (Stalwart 1.0.3) : la console d'administration disparaît au premier redémarrage après l'expiration de son cache (30 jours sur une installation migrée depuis stalmail 0.x), car la nouvelle console exige Stalwart 1.2.4. Mettez à jour avant ce délai. Le webmail n'est pas touché.

## [1.1.2] - 2026-11-18

### Ajouté
- Quand une nouvelle version de stalmail est installée sur le serveur, le webmail resté ouvert (onglet ou appli installée) l'annonce par un bandeau « Une nouvelle version de stalmail est disponible » avec un bouton Recharger. Il ne recharge jamais seul ; si un message est en cours d'écriture, il est enregistré en brouillon et le navigateur demande confirmation avant de recharger.

### Migration
- Rechargez une dernière fois le webmail à la main sur chaque appareil : les versions suivantes seront annoncées par le bandeau.

## [1.1.1] - 2026-11-18

### Ajouté
- Rappels manqués : à l'ouverture du webmail, au retour sur son onglet et au réveil de l'ordinateur, un bandeau « Rappel manqué » signale chaque rappel de la dernière heure que l'appareil n'a pas pu afficher (ordinateur en veille, webmail fermé, réseau coupé).

### Modifié
- Agenda : les évènements terminés sont grisés dans les vues Mois, Semaine et Agenda.
- Quand le webmail est à l'écran, un rappel s'affiche aussi en bandeau dans la page, en plus de la notification du système (que Windows ou le mode « Ne pas déranger » peuvent masquer).

### Migration
- Aucune action.

## [1.1.0] - 2026-11-09

### Ajouté
- Agenda dans le webmail : vues Mois, Semaine et Agenda ; évènements répétés ; rappels sur l'ordinateur et le téléphone, même webmail fermé ; anniversaires des contacts dans un agenda « Anniversaires ».
- Invitations : envoyées en français ; une invitation reçue se traite depuis le message (Accepter, Peut-être, Refuser), avec un rappel par défaut à l'acceptation. Une annulation s'affiche avec un bouton « Retirer de l'agenda » (jamais appliquée seule) ; une invitation dont l'organisateur est votre propre adresse est affichée pour information. Supprimer un évènement que vous aviez accepté prévient l'organisateur de votre absence.
- Réglages : ligne « Rappels de l'agenda » (actifs jusqu'au…, en attente de confirmation, ou inactifs avec la marche à suivre). Sans autorisation des notifications, le rappel s'affiche dans le webmail jusqu'à ce que vous le fermiez.
- Champ Anniversaire dans la fiche contact.

### Modifié
- `install.sh` donne au webmail l'accès aux agendas et passe en français les comptes restés en anglais (langue par défaut de Stalwart), à chaque `./install.sh` et mise à jour.
- Les boutons Oui/Non des invitations reçues par vos correspondants mènent aux pages de réponse de Stalwart sur le port d'administration (8443 par défaut, `https://<nom d'hôte>:<port>/calendar/rsvp`), séparées du webmail pour la sécurité. Un réseau qui bloque ce port empêche seulement ces boutons : le correspondant peut toujours répondre depuis son agenda.

### Migration
- Reconnectez-vous une fois au webmail.
- Autorisez les notifications quand le webmail le demande, au premier évènement avec rappel (une seule fois par appareil ; ensuite dans Réglages).
- Sur iPhone, ajoutez d'abord le webmail à l'écran d'accueil (Partager → Sur l’écran d’accueil) et ouvrez-le depuis l'icône.
- Sur un appareil où le webmail n'a pas été ouvert depuis 7 jours, les rappels s'arrêtent ; ils reprennent à l'ouverture suivante (une notification « Rappels de l’agenda activés sur cet appareil » le confirme).
- Une invitation reçue dans une boîte partagée se traite depuis son propre compte.

## [1.0.0] - 2026-11-05

### Modifié
- Stalwart 1.0 (depuis v0.16.27), version v1.0.3. Une installation neuve démarre directement dessus ; une installation existante est migrée par `./install.sh upgrade latest`, sans perte de courrier.
- Webmail : après la migration, reconnectez-vous une fois. Les messages d'erreur de connexion distinguent désormais un mot de passe expiré d'un refus du serveur.

### Retiré
- `./install.sh bans` et sa ligne de crontab : Stalwart 1.0.1 a corrigé le bogue des bannissements expirés. La ligne de crontab est retirée automatiquement.

### Migration
- Depuis la 0.4.1 ou avant : tapez d'abord `./install.sh upgrade 0.4.2`, puis `./install.sh upgrade latest`.
- Prévoyez une coupure de quelques minutes, de préférence le soir : les serveurs expéditeurs réessaient, aucun courrier entrant n'est perdu. Le disque doit avoir assez de place pour une seconde copie des données (le script vérifie avant la confirmation), et Docker Compose 2.17 ou plus récent est exigé (vérifié aussi avant la confirmation).
- Tant que la 1.0 n'a pas été ouverte au monde, un échec ramène automatiquement la 0.16.
- Si la connexion SSH tombe pendant la mise à jour, si la migration a échoué ou a été interrompue, le résultat est écrit dans `backups/migration.log` : lisez-le avant de faire quoi que ce soit. S'il n'existe pas, lancez `./install.sh status` (le courrier doit fonctionner).
- Si le serveur a perdu le courant pendant la mise à jour, relancez la même commande et suivez le message affiché. Si Stalwart 1.0 tourne mais que le courrier n'arrive pas, lancez `docker compose up -d` (dans le dossier stalmail) puis `./install.sh upgrade 1.0.0`.
- Si un échec survient juste après la bascule, ne restaurez jamais de sauvegarde : suivez le message affiché (`./install.sh upgrade 1.0.0`).
- Après la migration : la recherche est incomplète un moment (réindexation) ; les agendas et contacts se resynchronisent dans vos applis ; l'appli Mail du téléphone continue avec le même mot de passe ; la console d'administration se télécharge au premier démarrage et peut mettre une minute à apparaître.
- Les anciennes données de Stalwart 0.16 restent jusqu'à la mise à jour suivante, qui les supprime une fois la 1.0 en service ; `./install.sh status` en indique la taille en attendant.
- Ne restaurez jamais une sauvegarde d'avant la 1.0.0 sur une installation migrée : elle ne se restaure qu'avec la 0.4.2, et ce qui a été reçu depuis serait perdu.

## [0.4.2] - 2026-11-01

### Ajouté
- `./install.sh upgrade latest` : met à jour vers la dernière version publiée.
- Mises à jour enchaînées : les versions intermédiaires obligatoires sont passées automatiquement, avec une seule confirmation pour tout le chemin. En cas d'échec, l'installation reste sur la dernière version saine. Une version obligatoire introuvable est refusée avant tout changement.
- Versions signées : `upgrade` n'exécute une version que si son étiquette est signée par une clé du fichier `release-signers` de la version qui la précède. Sinon, il la refuse avant tout changement.

### Modifié
- `./install.sh upgrade` : chaque version s'applique avec son propre `install.sh` dès le début de la mise à jour.
- Chaque étape est contrôlée par sa propre version avant la confirmation (version de Stalwart admise). Un refus n'arrive donc plus après le « oui ».
- `./install.sh upgrade` refuse une version qui n'est pas de la forme `X.Y.Z` ou `latest`.

### Migration
- Tapez `./install.sh upgrade 0.4.2` (et non `latest`, que les versions antérieures ne connaissent pas). Ensuite, `./install.sh upgrade latest` suffit toujours. L'ancien script ne vérifie pas la signature de la 0.4.2 ; les versions suivantes sont vérifiées.

## [0.4.1] - 2026-11-01

### Modifié
- Stalwart v0.16.27 (depuis v0.16.24). Corrections notables : le journal interne de RocksDB (`LOG`) ne grossit plus sans limite ; IMAP répond correctement à un mot de passe d'application erroné au lieu de laisser le client attendre ; quota global de la file d'envoi appliqué ; filtre antispam (Pyzor, listes DNSBL). Notes complètes : [v0.16.25](https://github.com/stalwartlabs/stalwart/releases/tag/v0.16.25), [v0.16.26](https://github.com/stalwartlabs/stalwart/releases/tag/v0.16.26), [v0.16.27](https://github.com/stalwartlabs/stalwart/releases/tag/v0.16.27). C'est aussi la version de départ obligatoire de la future migration vers Stalwart 1.0.
- `./install.sh upgrade` : les réglages de Stalwart sont désormais appliqués par le `install.sh` de la version installée, et non plus par celui de la version de départ. À partir des mises à jour depuis 0.4.1, plus besoin de relancer `./install.sh` après `upgrade`.
- `./install.sh upgrade` refuse aussi un retour à un correctif antérieur de Stalwart (par exemple v0.16.27 → v0.16.24) et un changement de version majeure, qui demandera une migration dédiée.

### Migration
- Rien à faire. Stalwart redémarre deux fois (sauvegarde, puis mise à jour) : quelques dizaines de secondes de coupure ; les serveurs expéditeurs réessaient, aucun courrier entrant n'est perdu.

## [0.4.0] - 2026-10-30

### Ajouté
- Carnet d'adresses dans le webmail : les contacts sont stockés dans Stalwart (donc sauvegardés avec le reste), avec plusieurs adresses et téléphones par contact, favoris, couleurs, notes, conversations récentes et suggestions.
- Groupes de contacts.
- Auto-complétion des destinataires (À, Cc, Cci) en pastilles : contacts, groupes et adresses déjà écrites.
- Import Google Contacts (fichier vCard, CSV Google ou CSV Outlook) avec un écran de validation : l'import complète le carnet sans jamais effacer ce qui y est déjà.
  Les contacts sans adresse e-mail sont importés (ils n'apparaissent pas dans l'auto-complétion) ; un contact déjà présent est reconnu par son adresse e-mail, sinon par son numéro de téléphone.
  Limites : les photos de Google Contacts ne sont pas importées ; les notes, favoris et couleurs du carnet ne sont jamais modifiés par l'import ; les libellés Gmail deviennent des groupes, sauf les libellés automatiques de Google (« myContacts », « Importés le … », « Copiés depuis l'appareil … ») ; un contact sans e-mail ni téléphone est ignoré ; les fichiers vCard 2.1 encodés en quoted-printable ne sont pas pris en charge.
- Export des contacts en vCard.

### Migration
- Rien à faire. Si le webmail est déjà ouvert dans un onglet, rechargez la page pour obtenir la nouvelle version.

## [0.3.6] - 2026-10-28

### Corrigé
- Fichiers de journaux de Stalwart sans codes couleur ANSI (lisibles avec `less`, `grep`, `tail` sans `-R`). Le réglage est appliqué par `./install.sh` et `./install.sh upgrade` ; Stalwart redémarre quelques secondes.

### Migration
- Après `./install.sh upgrade 0.3.6`, relancez `./install.sh` : la mise à jour depuis une version antérieure s'exécute avec l'ancien script, qui ne connaît pas ce réglage. Les lignes déjà écrites gardent leurs couleurs.

## [0.3.5] - 2026-10-28

### Corrigé
- Journaux de Stalwart : le traceur « fichier » de Stalwart échouait au démarrage (`telemetry.log-error`, « Failed to create log file ») faute de dossier `/var/log/stalwart` dans l'image. Un volume `stalwart-logs` le fournit désormais : l'historique quotidien (`stalwart.AAAA-MM-JJ`) survit aux recréations du conteneur, alors que `docker compose logs` repart de zéro à chaque mise à jour. Le volume n'entre pas dans les sauvegardes et n'est pas purgé (environ 60 Mo par an).

### Migration
- Rien à faire : `./install.sh upgrade` crée le volume au redémarrage de Stalwart.

## [0.3.4] - 2026-10-20

### Sécurité
- Bannissements : contournement d'un bug de Stalwart v0.16 ([stalwart#3326](https://github.com/stalwartlabs/stalwart/issues/3326)) qui laissait passer une adresse récidiviste une fois son premier bannissement expiré. `./install.sh bans` recharge la liste des bannissements ; `./install.sh` le programme toutes les 5 minutes dans la crontab de l'utilisateur (sans sudo).
- `./install.sh status` : dernier rechargement des bannissements, adresses bannies en ce moment et adresses bannies plusieurs fois.

### Migration
- Après `./install.sh upgrade 0.3.4`, relancez `./install.sh` : il installe l'entrée de crontab (la mise à jour depuis une version antérieure s'exécute avec l'ancien script).

## [0.3.3] - 2026-10-20

### Sécurité
- Une seule requête anonyme (par exemple `/jmap/x.php`, typique des robots qui cherchent des failles) faisait bannir définitivement par Stalwart l'adresse de Caddy, coupant le webmail, l'agenda, l'autoconfiguration, MTA-STS et le renouvellement du certificat de Stalwart pour tous les utilisateurs. Caddy transmet désormais à Stalwart la vraie adresse de chaque visiteur (protocole PROXY, listener interne `http-proxy` sur le port 8081) : un abuseur n'est banni que lui-même.
- Bannissements d'une journée au lieu de permanents, pour les quatre motifs de Stalwart (une durée déjà réglée est conservée ; « permanent », indiscernable du défaut, devient une journée).
- **IPv4 seulement** : les ports ne sont plus publiés en IPv6. Docker relayait l'IPv6 en espace utilisateur et Stalwart voyait tous ces clients (et l'API locale d'`install.sh`) sous l'adresse de la passerelle Docker, qu'un seul abus aurait fait bannir. `./install.sh status` signale un AAAA restant sur le nom d'hôte.
- En-tête HSTS sur le webmail (avec un certificat public et sur le port 443 ; pas en mode `localhost`) : la redirection HTTP → HTTPS ne peut plus être supprimée par un attaquant sur le réseau.
- Webmail : deux expressions régulières pouvaient figer l'onglet sur un contenu choisi par un expéditeur (le filtre CSS des mails HTML à l'ouverture d'un message, et l'analyse des destinataires en réponse) ; elles sont désormais linéaires.
- `./install.sh upgrade` crée le listener s'il manque et vérifie, après la mise à jour, que le webmail atteint bien Stalwart (sinon retour arrière).

### Migration
- **Après `./install.sh upgrade 0.3.3`, relancez `./install.sh`** : la mise à jour depuis une version antérieure s'exécute avec l'ancien script, qui ne crée pas encore le listener `http-proxy`. Tant que ce n'est pas fait, le webmail ne peut pas joindre Stalwart (erreur 502). Stalwart redémarre quelques secondes.
- **Supprimez l'enregistrement AAAA** (IPv6) du nom d'hôte chez votre fournisseur DNS s'il en a un : le serveur n'écoute plus qu'en IPv4.
- Si une adresse « jamais bannie » a été ajoutée pour Caddy en mesure d'urgence (réseau Docker dans `x:AllowedIp`), retirez-la ensuite dans l'administration.

## [0.3.2] - 2026-10-19

### Corrigé
- `./install.sh` : si Docker ou l'image Alpine sont indisponibles, l'activation de MTA-STS et de l'autoconfiguration est ignorée avec un avertissement au lieu d'interrompre l'installation.
- `./install.sh status` : signale un service actif dont le nom ne désigne plus le serveur.
- Usage : `./install.sh mta-sts <enforce|testing>`.

### Migration
- Aucune.

## [0.3.1] - 2026-10-19

### Corrigé
- `./install.sh dns` / `./install.sh` : la recréation du webmail n'affiche plus la progression brute de Docker (seulement en cas d'échec).

### Documentation
- README : limite des requêtes anonymes de Stalwart partagée par le webmail et les nouveaux noms publics.

### Migration
- Aucune.

## [0.3.0] - 2026-10-16

MTA-STS et autoconfiguration des clients.

### Ajouté
- MTA-STS et TLS-RPT : en mode `testing` (par défaut), les serveurs qui vous écrivent signalent les problèmes de chiffrement dans des rapports quotidiens ; `./install.sh mta-sts enforce` les oblige ensuite à livrer sur une connexion chiffrée valide (`testing` pour revenir).
- Autoconfiguration des clients : Thunderbird (`autoconfig.`) et Outlook (`autodiscover.`).
- Ces noms sont servis par Caddy et activés dès qu'ils désignent le serveur ; `./install.sh dns` les publie ; `./install.sh status` en rend compte.

### Migration
- DNS automatique : relancez `./install.sh dns`.
- DNS manuel : créez les enregistrements affichés par `./install.sh` (CNAME `mta-sts`, `autoconfig`, `autodiscover`, TXT `_mta-sts`, `_smtp._tls`), puis relancez `./install.sh`.
- Webmail sur un autre port que 443 : rien ne change (services indisponibles).

## [0.2.2] - 2026-10-14

### Corrigé
- `./install.sh dns` : l'enregistrement A du nom d'hôte est lu sur le serveur DNS du domaine (une entrée de `/etc/hosts` ne suffit plus à valider le prérequis) ; un Docker injoignable est signalé comme tel, et non plus comme un serveur DNS injoignable.

### Migration
- Aucune.

## [0.2.1] - 2026-10-14

### Corrigé
- CalDAV et CardDAV passent par le port 443 : les enregistrements SRV `_caldavs`/`_carddavs` publiés par `./install.sh dns` menaient à la page du webmail au lieu de Stalwart (agenda et contacts injoignables depuis un téléphone ou Thunderbird). Seuls les agendas, contacts et principaux sont relayés ; le stockage de fichiers WebDAV reste hors de l'origine du webmail.
- `./install.sh dns` : MX comparé sans tenir compte de la casse.

### Migration
- Aucune : `./install.sh upgrade 0.2.1` met à jour la configuration de Caddy.

## [0.2.0] - 2026-10-14

DNS automatique.

### Ajouté
- `./install.sh dns` : Stalwart publie lui-même DKIM, SRV, SPF et DMARC chez votre fournisseur DNS (71 fournisseurs, configurés dans son administration) et renouvelle les clés DKIM tous les 90 jours. Jamais de MX ni de CAA ; un SPF ou un DMARC existant et différent est gardé sauf accord.
- `./install.sh status` : mode DNS, publications en échec, prochaine rotation DKIM ; alerte si le DNS repasse en manuel avec une rotation programmée.

### Migration
- Aucune obligatoire. Pour passer en DNS automatique : créez votre fournisseur DNS dans l'administration de Stalwart, puis `./install.sh dns`.

## [0.1.4] - 2026-10-13

Petites améliorations du webmail.

### Corrigé
- Suppression définitive : seuls les messages du dossier affiché sont détruits, plus tout le fil (un brouillon de réponse supprimé emportait le message reçu). Si rien n'est à détruire, ou si un message a changé entre-temps, l'action échoue sans rien détruire.
- Notification d'envoi : « Message envoyé », avec Annuler pendant le délai.
- Infobulles sur tous les boutons à icône.
- « Non-spam » au lieu de « Ce n'est pas un spam » ; suppression définitive en rouge.

### Ajouté
- Actions adaptées au dossier : restaurer depuis la corbeille, non-spam depuis les indésirables, déplacer vers la réception depuis les archives ; ni favori, ni épingle, ni étiquette dans les brouillons, les indésirables et la corbeille.
- Barre latérale : « + » pour créer une étiquette sur place ; clic droit (appui long au doigt) pour la supprimer.

### Migration
- Aucune : `./install.sh upgrade 0.1.4` reconstruit l'image du webmail.

## [0.1.3] - 2026-10-11

Retours du premier essai en production.

### Corrigé
- DKIM : `./install.sh status` signale une clé absente du DNS ou différente de celle de Stalwart (et prévient quand la vérification DNS est impossible).
- Journaux de Stalwart visibles avec `docker compose logs stalwart` (connexions, remises, SPF, DKIM, DMARC).
- Nom affiché du premier utilisateur demandé à l'installation (`ADMIN_NAME` en mode non interactif) : les messages ne partent plus avec l'adresse seule.
- Port 25 sortant : trois essais avant de conclure à un blocage.
- Compositeur : le champ des destinataires indique qu'on peut saisir plusieurs adresses.
- Téléphone : en-tête de message lisible (nom tronqué, date courte) ; l'ouverture d'une feuille par le bas ne fait plus sauter l'écran.

### Migration
- Après `./install.sh upgrade 0.1.3`, relancez `./install.sh` une fois. Il active les journaux. Stalwart redémarre quelques secondes.
- Le nom affiché d'un compte existant se règle dans Réglages → Profil.

## [0.1.2] - 2026-10-08

### Corrigé
- Téléphone : le menu du compte (autres comptes, thème, Réglages, Aide, déconnexion) était inaccessible ; l'avatar en haut de la liste l'ouvre désormais en feuille.

### Migration
- Aucune : `./install.sh upgrade 0.1.2` reconstruit l'image du webmail.

## [0.1.1] - 2026-10-08

Finitions (issue #13).

### Corrigé
- Accessibilité : sélecteurs des Réglages au clavier (flèches), titre de section focalisé à l'ouverture et au changement de section, focus rendu à la catégorie sur mobile, recherche focalisée à l'ouverture de l'Aide (titre unique) ; Échap ferme d'abord le menu ouvert ; `?` sur l'Aide n'empile plus l'historique ; dans la liste, le focus passe à la liste quand la ligne focalisée défile hors de l'écran (les flèches continuent).
- Réglages : préférences synchronisées entre onglets ; profil enregistré aussi en quittant les réglages, erreur d'enregistrement affichée dans le champ ; signature collée assainie à l'insertion, taille plafonnée, image illisible signalée ; couleurs d'étiquettes propres à chaque compte et oubliées à la suppression ; message précis pour un nom d'étiquette déjà pris.
- Notifications : arrivées d'une même synchronisation annoncées une seule fois, arrivées rapprochées cumulées dans le toast, son limité à un par rafale et débloqué au premier geste après un rechargement ; clic sur une notification d'avant un changement de compte sans effet sur l'autre compte ; relève des boîtes partagées suspendue onglet masqué.
- Réponses et éditeur : « Répondre à tous » proposé seulement s'il ajoute des destinataires ; expéditeurs « soi et un autre » ; sélecteur d'images limité aux formats gardés ; échec de suppression d'un brouillon signalé ; enregistrement automatique reprogrammé si l'on reste après la confirmation de fermeture ; message clair quand le compte n'a pas d'adresse d'envoi ; « Annuler » ne renvoie que les changements effectifs.
- PWA : couleur de la barre selon le système avant le chargement, puis selon le thème choisi ; italique réelle de Newsreader.
- CI : actions `checkout` v7 et `setup-node` v7 (Node 24) ; tests : scénario « annuler » sans attente fixe, injection de performance idempotente, adresse de l'API transmise aux tests.

### Migration
- Aucune : `./install.sh upgrade 0.1.1` reconstruit l'image du webmail.

## [0.1.0] - 2026-10-06

Première version publiée.

### Ajouté
- `install.sh` : installation en une commande (Stalwart v0.16.24 + frontal Caddy), bootstrap par l'API avec reprise, compte utilisateur, alias `postmaster@`/`abuse@`, client OAuth, certificats Let's Encrypt, relais SMTP optionnel, DNS à créer, diagnostic de délivrabilité.
- `install.sh status`, `install.sh backup` (sûr face à Ctrl-C), `install.sh upgrade <version>` avec retour arrière automatique.
- Webmail : connexion par e-mail et mot de passe avec code TOTP (2FA), session conservée au rechargement et entre onglets, boîte de réception mise à jour en temps réel.
- Webmail : lecture du courrier — dossiers (compteurs de non-lus, Indésirables visibles), étiquettes, recherche plein texte, filtres (non lus, favoris, période), tri, pagination ; lecteur de conversations (HTML assaini, images distantes bloquées, pièces jointes, source du message) ; archiver, supprimer, spam, restaurer, lu/non lu, favori, épingle avec « Annuler » ; sélection multiple, menu contextuel, gestes tactiles ; raccourcis clavier ; thème clair/sombre.
- Webmail : rédaction — éditeur (mise en forme, pièces jointes, images intégrées, signature), brouillons enregistrés automatiquement, envoi avec « Annuler » pendant 10 s (différé côté serveur : le message part même si l'onglet est fermé), réponse rapide, répondre à tous, transfert avec les pièces jointes, raccourcis `c` et Ctrl+Entrée.
- Webmail : Réglages — profil (nom affiché, adresse de réponse), signature (enregistrée en quittant les réglages, nouvel essai après un échec), délai d'annulation d'envoi, étiquettes (renommer, recolorer, supprimer sans perdre de message), images distantes, thème, couleur d'accent, densité, largeur de la liste, notifications ; lien vers l'espace compte Stalwart (mot de passe, 2FA).
- Webmail : Aide et raccourcis (touche `?`, version affichée), notification à l'arrivée d'un message (toast, notification système, son), sélecteur de comptes (comptes de groupe, boîtes partagées) ; au changement de compte, la sélection est vidée et brouillons et identité de l'ancien compte sont ignorés.
- Webmail : application installable (PWA : manifeste, icônes, couleur de barre selon le thème, sans service worker), polices auto-hébergées (Onest, Inter Tight, Newsreader, Geist Mono ; choix dans Apparence), liste virtualisée (milliers de conversations sans ralentissement).
- Image du webmail publiée sur `ghcr.io/kkzakaria/stalmail-web` à chaque version (l'installation la construit toujours sur le serveur).
- Environnement de développement : `scripts/dev-stalwart.sh`, `npm run dev`, tests Vitest et Playwright (dont le protocole de performance), CI `web`, `install` et `release`.

### Migration
- Aucune (première version).
