# stalmail — Mises à jour enchaînées et migration vers Stalwart 1.0 : spécification de conception

Date : 2026-11-01 · Statut : validée

## 1. Intention

stalmail s'adresse à des **auto-hébergeurs débutants qui suivent le README**. Philosophie du projet :
**l'utilisateur ne se soucie pas de Stalwart**. Il connaît des versions de stalmail, jamais celles de Stalwart.
Tout ce qui concerne Stalwart (changement d'image, réglages, migration de données) est géré en arrière-plan par
la version de stalmail qui l'apporte. Une note de version courte suffit à l'utilisateur.

Stalwart 1.0 impose une vraie migration de données (outil `stalwart-migrate`, nouveaux volumes), là où les
mises à jour jusqu'ici n'étaient qu'un changement d'image. Le mécanisme actuel ne sait pas la faire, et refuse
même un changement de version majeure de Stalwart.

Réussite : sur getstalmail.com (banc d'essai en conditions réelles, un compte, webmail et appli Mail du
téléphone), un soir, après un `./install.sh upgrade 0.4.2` (§4.1), `./install.sh upgrade latest` amène l'installation en stalmail 1.0.0 (Stalwart 1.0) en
quelques minutes de coupure, sans perte de courrier, avec une seule confirmation. Le lendemain, tout marche ;
à la mise à jour suivante, l'ancienne copie des données disparaît d'elle-même.

## 2. Objectifs, non-objectifs, anti-objectifs

Objectifs :
- `./install.sh upgrade <version>` et `./install.sh upgrade latest` (dernière version publiée de stalmail).
- **Enchaînement automatique** des versions obligatoires dans une seule commande (§4.2).
- **stalmail 1.0.0** apporte Stalwart 1.0 et effectue la migration (§4.4).
- Une **version relais** (0.4.2) rend possible le passage de la main au script de la version cible (§4.3).
- Suppression automatique des anciennes données Stalwart 0.16 à la mise à jour suivante (§4.5).

Non-objectifs :
- Une commande `./install.sh migrate` visible dans le README (la migration est interne à `upgrade`).
- Choisir ou afficher une version de Stalwart à l'utilisateur.
- Retour arrière **après** la bascule sur Stalwart 1.0 : décision de l'utilisateur, on reste sur la 1.0 et on
  corrige (`stalwart-migrate rollback` n'est pas exposé).
- Planifier la migration (« ce soir à 22 h ») : l'utilisateur la lance lui-même quand il veut.
- Plusieurs serveurs, haute disponibilité.

Anti-objectifs (échec même si « ça marche ») :
- **Un courrier perdu**, entrant ou en file sortante.
- Une installation laissée **entre deux versions** (ni l'ancienne ni la nouvelle ne tourne) sans consigne.
- Demander à l'utilisateur un choix technique (volumes, outil, version de Stalwart).
- Effacer les anciennes données avant que la 1.0 ait tourné et qu'une mise à jour suivante ait réussi son
  contrôle de santé.
- Une coupure de plus de quelques minutes.

## 3. Contraintes et existant

- `install.sh` (bash, docker compose). `cmd_upgrade` : garde-fou de version Stalwart, notes du CHANGELOG,
  contrôle de santé, images préparées, sauvegarde, `compose up`, puis depuis 0.4.1 la fin de mise à jour
  exécutée par le script cible (`cmd_post_upgrade`, détecté par `grep '^cmd_post_upgrade()'`), retour arrière
  automatique (`rollback_upgrade`).
- **Le script 0.4.1 déployé refuse tout changement de majeure de Stalwart** et s'exécute jusqu'au
  `compose up` avec son propre code : il ne peut pas lancer la migration. D'où la version relais (§4.3).
- getstalmail.com est en 0.4.1 (Stalwart v0.16.27), seul point de départ admis par la migration.
- Versions publiées = étiquettes git signées `vX.Y.Z` ; `git fetch --tags` est déjà fait par `upgrade`.
- Faits sur Stalwart 1.0, à revérifier dans la documentation officielle avant le plan (règle du projet) :
  - Migration depuis **exactement 0.16.27**, vers un **stockage cible vide** (nouveaux volumes), en trois
    temps : `prepare`, `run` (à chaud), `run --final` (serveur 0.16 arrêté) ; image Docker
    `stalwartlabs/stalwart-migrate`, option `--target-path-map`. https://stalw.art/docs/migration/upgrade-0-16/
  - Avant mise en service de la 1.0, la 0.16 redémarre sur ses volumes intacts. Après, retour seulement via
    `stalwart-migrate rollback` (hors portée). https://stalw.art/docs/migration/upgrade-0-16/rollback/
  - Non migrés : jetons OAuth (reconnexion au webmail), index de recherche (reconstruit, recherches
    incomplètes un temps) ; clients DAV resynchronisés.
  - Espace disque libre pour une seconde copie des données.
  - Changements d'API qui touchent stalmail (SCHEMA_CHANGES de stalwart-migrate) : `serverHostname` →
    `defaultHostname`, `tlsImplicit` → `implicitTls`, relais `address` → `host`, `otpAuth` → `otpUrl`,
    `passwordMinStrength` → `minPasswordStrength`, `OAuthClient.scopes` ; nouveau contrat `/api/auth`
    (`query`, `consent`) → `web/src/jmap/auth.ts`. Ces adaptations sortent **dans la même version** que la
    migration.
  - Le schéma dépend de l'édition (AGPL seule ou AGPL/SEL) : vérifier celle de l'image Docker.
  - Dernières versions au 2026-11-01 : serveur 1.0.1, `stalwart-migrate` 1.0.3 (4 versions en 3 jours).
    Aucune durée de support publiée pour la 0.16.
- Appli Mail du téléphone : doit continuer sans intervention (mot de passe conservé) — à vérifier sur un essai.

## 4. Décidé

### 4.1 Entrée unique

- `./install.sh upgrade <version>` : version **de stalmail**. `./install.sh upgrade latest` : la plus haute
  version publiée.
- Une version explicite plus ancienne reste possible (retour arrière de stalmail, signé comme les autres), annoncée par un avertissement avant la confirmation ; le garde-fou de chaque version refuse ce qu'elle ne sait pas défaire (Stalwart).
- Le README ne parle que de ces deux formes. Stalwart n'y apparaît pas comme une chose à gérer.
- **Exception unique** (décision du 2026-11-01) : une installation en 0.4.1 ou plus ancienne ne comprend ni
  `latest` ni l'enchaînement (c'est son script qui démarre la mise à jour). Elle tape une fois
  `./install.sh upgrade 0.4.2` (toute version 0.x y passe directement, Stalwart restant en 0.16), puis
  `upgrade latest` pour toujours. Le README et la note de version de 0.4.2 le disent.

### 4.2 Enchaînement

- La commande calcule le chemin de la version installée à la cible, en passant par chaque **version
  obligatoire** (une version qu'on ne peut pas sauter, désignée par nous au moment de la publication).
- Avant de commencer : notes de version de **toutes** les étapes, puis **une seule confirmation**.
- Avant cette confirmation, chaque étape est **contrôlée par sa propre version** (version de Stalwart admise, prérequis qui lui sont propres) : un refus arrive avant le « oui », jamais après. Ce contrôle exécute le script de l'étape, d'où la vérification de signature qui le précède (§4.6).
- Chaque étape : contrôle de santé, sauvegarde, application, contrôle de santé.
- Échec d'une étape : arrêt sur la **dernière version qui marchait**, saine, avec un message qui dit quoi faire.
  Les étapes déjà passées restent acquises.
- Coupure totale = somme des étapes (secondes pour une mise à jour simple, minutes pour la migration).

### 4.3 Version relais 0.4.2

- `upgrade` y passe la main au script de la **version cible** dès le début de la mise à jour (et plus seulement
  à la fin), pour que toute version future puisse décider de sa propre façon de s'installer, migration comprise.
- Elle s'installe comme une mise à jour ordinaire (Stalwart reste en 0.16.27) ; elle est **obligatoire** sur le
  chemin vers 1.0.0.
- Elle apporte aussi l'enchaînement (§4.2) et `latest`.

### 4.6 Versions signées

Ajout du 2026-11-01, à la relecture de la PR #39 (issue #40).
- `upgrade` n'exécute le script d'une version que si son étiquette est **signée** par une clé listée dans le fichier
  `release-signers` de la **version qui la précède** (au départ : la version installée). Le nom inscrit dans
  l'étiquette signée doit être celui de la version. Sinon : refus avant tout changement.
- La confiance ne vient jamais de la version vérifiée elle-même. Changer de clé = publier une version signée par
  l'ancienne clé dont le fichier liste la nouvelle.
- Il faut `ssh-keygen` et git 2.34 ou plus ; sinon, message explicite (pas « non signée »).
- Limite assumée : la 0.4.2 elle-même est installée par le script 0.4.1, qui ne vérifie pas. La note de version le dit.

### 4.4 stalmail 1.0.0 : migration de Stalwart

- Prérequis vérifiés, avec refus explicite et consigne : Stalwart 0.16.27, installation saine, espace disque
  suffisant, sauvegarde réussie.
- Copie à chaud, coupure, fin de copie, démarrage de la 1.0 **sans ports publics** (SMTP, IMAP, webmail
  fermés au monde extérieur), contrôle de santé, puis ouverture des ports.
- **La bascule est définitive à l'ouverture des ports** : avant, la 1.0 n'a reçu aucun courrier.
- **Échec avant l'ouverture des ports** : l'ancienne version redémarre sur ses données intactes,
  automatiquement ; rien n'est perdu ; message de consigne.
- **Après l'ouverture des ports** : on reste sur la 1.0 (pas de retour arrière exposé) ; un échec à ce stade
  laisse la 1.0 en marche et affiche une consigne (relancer `./install.sh`, signaler le problème).
- Aucun courrier perdu : l'entrant est réessayé par les expéditeurs pendant la coupure ; la file sortante,
  les contacts, agendas et réglages sont migrés.
- Note de version : coupure de quelques minutes, reconnexion au webmail, recherche incomplète un moment.
- Une **nouvelle installation** de stalmail 1.0.0 démarre directement sur Stalwart 1.0.

### 4.5 Nettoyage

- Les anciens volumes de Stalwart 0.16 sont conservés après la migration, puis **supprimés
  automatiquement à la mise à jour suivante**, une fois son contrôle de santé de départ réussi. La note de
  version de 1.0.0 le dit.
- Les archives de sauvegarde ne sont jamais supprimées par stalmail (comme aujourd'hui), y compris celles
  d'avant la migration : elles restent la dernière issue de secours.
- Sans mise à jour suivante, les anciens volumes restent ; `./install.sh status` signale la place occupée.

## 5. Laissé au constructeur

- Façon de désigner les versions obligatoires (fichier dans le dépôt, champ du CHANGELOG…) et de résoudre
  `latest` (étiquettes signées, pré-versions exclues).
- Contrat exact entre versions pour le passage de main (§4.3) et sa compatibilité avec le repli de 0.4.1.
- Détail de la migration : noms des volumes, épinglage par empreinte de l'image `stalwart-migrate`,
  `verify`, mesure de l'espace disque, durée réelle de la coupure.
- Contrôles de santé propres à la 1.0 (nouvelle API d'administration, nouvelle connexion du webmail).
- Tests : enchaînement et arrêt sur échec en e2e ; migration testée sur une pile jetable, dont **une
  restauration d'une vraie sauvegarde de getstalmail.com** suivie de `stalwart-migrate verify --full`.
- Découpage en versions et PR ; moment de publication de 1.0.0 en fonction de la maturité de Stalwart 1.0
  (relecture Fable : attendre au moins une 1.0.2 du serveur, sans attendre indéfiniment).

## 6. Choix faits par l'assistant (à confirmer à la relecture)

- La version qui migre s'appelle **stalmail 1.0.0** ; la version relais **0.4.2**.
- Une sauvegarde par étape de l'enchaînement (deux sauvegardes rapprochées sur 0.4.1 → 0.4.2 → 1.0.0 :
  quelques secondes et quelques Mo de plus, acceptés pour la simplicité).
- Démarrage de la 1.0 ports fermés jusqu'au contrôle de santé (§4.4), pour tenir à la fois « aucun courrier
  perdu » et « jamais entre deux versions ».
- Archives de sauvegarde jamais supprimées ; seuls les anciens volumes le sont (§4.5).
- Les versions obligatoires sont désignées par nous dans le dépôt, invisibles pour l'utilisateur.
- Contrôle de chaque étape par sa propre version avant la confirmation, et vérification des signatures (§4.2, §4.6).
- `upgrade` n'accepte que `X.Y.Z` ou `latest` (les pré-versions sont mal ordonnées).
