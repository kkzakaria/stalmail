# stalmail

Un serveur mail complet en une commande : [Stalwart](https://stalw.art) (SMTP, IMAP, JMAP, administration) et le webmail stalmail-web (courrier, contacts, agenda), derrière Caddy (HTTPS automatique).

## Installation en une ligne

Sur un serveur Ubuntu 22.04, 24.04, 26.04 ou Debian 12, 13 vierge, avec une IP publique :

```bash
curl -fsSL https://raw.githubusercontent.com/kkzakaria/stalmail/main/setup.sh | sudo bash
```

La ligne installe Docker et les outils nécessaires, clone stalmail dans `/opt/stalmail`, se place sur la dernière version dont elle vérifie la signature, puis affiche :

```
  Assistant d'installation : https://203.0.113.5/setup/
  Code d'accès             : K7M2P-QX9RT
```

Ouvrez cette adresse dans votre navigateur (le certificat est un vrai certificat Let's Encrypt pour l'IP, sans alerte) et saisissez le code. Gardez-le pour vous : il donne la main sur le serveur jusqu'à la fin de l'installation. L'assistant demande le domaine et le nom du serveur (son enregistrement A doit déjà pointer vers l'IP), le premier compte (mot de passe choisi, saisi deux fois), vérifie le port 25 sortant (et propose un relais SMTP s'il est bloqué), installe, puis bascule sur `https://<nom du serveur>/setup/` (même code) pour les enregistrements DNS à créer, vérifiés en direct. Il se termine sur le récapitulatif (adresse du webmail et du compte ; le mot de passe n'est jamais réaffiché) et s'arrête : `/setup/` n'existe plus ensuite.

- **Code perdu, page fermée, connexion coupée** : relancez `cd /opt/stalmail && sudo ./install.sh setup-web` ; un nouveau code est affiché et l'assistant reprend à l'écran où il était. Seule exception : pendant l'installation elle-même, attendez qu'elle se termine. Si vous l'aviez lancé avec `--hostname` et que stalmail n'est pas encore installé, relancez plutôt la ligne de secours complète (avec `--hostname`) : sinon l'assistant repart sur l'IP.
- **Inactivité** : avant la fin de l'installation, l'assistant s'arrête seul après 2 h sans action (au plus 24 h après son lancement) : relancez-le de la même façon. Une fois stalmail installé, il s'arrête pour de bon 2 h après l'arrivée sur l'écran des DNS, même si vous êtes encore dessus : `./install.sh status` et `./install.sh dns` prennent alors le relais.
- **Pas de certificat pour l'IP** après 90 s (ports 80/443 filtrés par un pare-feu de l'hébergeur, Let's Encrypt injoignable) : tout est arrêté et la ligne de secours est affichée. Créez d'abord l'enregistrement A du nom du serveur, puis :

  ```bash
  curl -fsSL https://raw.githubusercontent.com/kkzakaria/stalmail/main/setup.sh | sudo bash -s -- --hostname mail.votre-domaine.fr
  ```

Prérequis propres à cette voie (en plus de ceux ci-dessous) :

- ports **entrants** 80 et 443 (certificat et assistant), et 25 pour recevoir le courrier ;
- accès **sortant** à `github.com` et `raw.githubusercontent.com` (dépôt et versions), `download.docker.com` (Docker), `acme-v02.api.letsencrypt.org` (certificats), `api.ipify.org` (IP publique du serveur), au registre Docker Hub (`registry-1.docker.io`, images de base et de Stalwart) et à `registry.npmjs.org` (construction du webmail sur le serveur) ;
- 2 Go d'espace disque libre au moins.

`setup.sh` est lu sur la branche `main` sans signature (la confiance repose sur GitHub et HTTPS). Voie vérifiable : clonez le dépôt, vérifiez la signature de l'étiquette contre `release-signers` (obtenu par un autre canal que ce dépôt pour une vraie garantie) **et** le nom inscrit dans l'étiquette signée (une ancienne version signée republiée sous un autre nom passerait sinon), puis lancez le script de cette étiquette (`T` : dernière version, voir `git tag -l`) :

```bash
git clone https://github.com/kkzakaria/stalmail.git && cd stalmail
T=vX.Y.Z
git -c gpg.format=ssh -c gpg.ssh.allowedSignersFile=release-signers verify-tag "refs/tags/$T" \
  && [ "$(git for-each-ref --format='%(tag)' "refs/tags/$T")" = "$T" ] \
  && git checkout -q "refs/tags/$T" && sudo bash setup.sh
```

## Prérequis

- Un serveur Linux avec une IP publique fixe, Docker et Docker Compose 2.17 ou plus récent, `curl`, `jq`, `openssl`.
- Un nom de domaine, et un nom d'hôte pour le serveur (ex. `mail.exemple.fr`) dont l'enregistrement A pointe vers le serveur.
- Ports ouverts : 25, 80, 443, 465, 993, 4190 et 8443 (administration, à réserver à votre IP ou à un VPN).
- Le reverse DNS (PTR) de l'IP réglé sur le nom d'hôte, chez votre hébergeur.
- Le port 25 **sortant** ouvert. Beaucoup d'hébergeurs (OVH, Hetzner, Scaleway…) et tous les FAI résidentiels le bloquent : `install.sh` le détecte et propose un relais SMTP.
- Accès HTTPS sortant vers `github.com` et `objects.githubusercontent.com` (console d'administration et règles antispam de Stalwart) ; non bloquant, `install.sh` continue sans.
- **IPv4 seulement** : stalmail n'écoute pas en IPv6. Ne publiez pas d'enregistrement AAAA pour le nom d'hôte (`./install.sh status` le signale).

## Installation

```bash
git clone https://github.com/kkzakaria/stalmail.git && cd stalmail && ./install.sh
```

Le script demande le nom d'hôte, le domaine et l'adresse du premier utilisateur, démarre les services, configure Stalwart, puis affiche :

- l'administrateur Stalwart et le mot de passe du premier utilisateur (**une seule fois** ; ils restent dans `.env`, lisible par vous seul) ;
- les enregistrements DNS à créer (MX, SPF, DKIM, DMARC, A) ;
- un diagnostic de délivrabilité.

Mode non interactif : exportez `MAIL_HOSTNAME`, `MAIL_DOMAIN`, `ADMIN_EMAIL` (et éventuellement `ADMIN_NAME`, le nom affiché du premier utilisateur, `RELAY_HOST`, `RELAY_PORT`, `RELAY_USER`, `RELAY_PASS`).

`./install.sh` peut être relancé sans risque : il ne recrée rien qui existe déjà.

## Exploitation

| Commande | Effet |
|---|---|
| `./install.sh status` | État des services, espace disque, expiration des certificats, délivrabilité |
| `./install.sh dns` | Publication automatique des enregistrements DNS par Stalwart chez votre fournisseur (voir ci-dessous) |
| `./install.sh mta-sts enforce` | MTA-STS en mode strict, après observation des rapports TLS-RPT (`testing` pour revenir) |
| `./install.sh backup` | Arrêt de Stalwart quelques secondes, archive `backups/<date>.tar.gz` (données, configuration, `.env`) |
| `./install.sh restore backups/<date>.tar.gz` | Remplace les données actuelles par celles d'une sauvegarde, sur la version de stalmail qui l'a écrite (voir ci-dessous) |
| `docker compose logs stalwart` | Journaux de Stalwart : connexions, remises, contrôles SPF/DKIM/DMARC |
| `./install.sh upgrade <version>` ou `upgrade latest` | Contrôle de santé, notes de migration, téléchargement des images, sauvegarde, mise à jour ; retour automatique à l'état précédent en cas d'échec. Les versions intermédiaires obligatoires sont passées automatiquement, avec une seule confirmation ; en cas d'échec, l'installation s'arrête sur la dernière version saine |

`upgrade` vérifie d'abord que l'installation actuelle est saine (Stalwart, connexion du premier utilisateur, webmail) et refuse sinon : corrigez d'abord le problème. Cette vérification se connecte avec `ADMIN_EMAIL_PASSWORD` : si le premier utilisateur change son mot de passe, reportez-le dans `.env`. **Installation en 0.4.1 ou avant : tapez d'abord `./install.sh upgrade 0.4.2`**, puis `./install.sh upgrade latest` (la 1.0.0 migre vers Stalwart 1.0 ; lisez ses notes dans `CHANGELOG.md`).

Depuis 0.4.2, `upgrade` n'installe que des versions signées par une clé listée dans le fichier `release-signers` de la version installée, et refuse les autres avant tout changement (il faut `ssh-keygen` et git 2.34 ou plus). La 0.4.2 elle-même est installée par l'ancien script, qui ne vérifie pas les signatures. Si vous suivez votre propre copie du dépôt et signez vos versions, mettez-y votre clé publique.

### Sauvegardes hors du serveur

`backups/` reste sur le serveur : copiez les archives ailleurs, par exemple avec [restic](https://restic.net) ou [rclone](https://rclone.org). Elles contiennent `.env` (secrets) : chiffrez la destination.

### Restaurer une sauvegarde

1. Copiez l'archive dans `backups/` si elle n'y est plus (par exemple depuis votre copie hors du serveur).
2. `./install.sh restore backups/<date>.tar.gz`, puis confirmez.

`restore` vérifie l'archive et refuse avant tout changement si elle est illisible, si elle vient d'une version d'avant la 1.0.0 (voir « Sauvegarde d'avant la 1.0.0 » plus bas), si l'assistant web est en cours ou si la version qui l'a écrite n'est pas une version antérieure de cette installation (étiquette absente : `git fetch --tags`, puis relancez). Ensuite il sauvegarde l'état actuel dans `backups/` (archive nommée à l'écran), arrête les services, repasse le dépôt sur la version qui a écrit l'archive si elle diffère de la version actuelle (`git checkout v<version>`), remplace les données et `.env`, redémarre et vérifie l'installation. Le courrier et le webmail sont arrêtés pendant l'opération (les serveurs expéditeurs réessaient plus tard). Comptes, mots de passe et réglages reviennent à la date de l'archive ; le courrier reçu depuis est remplacé : il reste dans la sauvegarde de l'état actuel.

- **Serveur neuf** : installez d'abord stalmail (`./install.sh`), puis restaurez.
- **Pas de sauvegarde planifiée pendant une restauration** : suspendez une éventuelle tâche cron de `./install.sh backup` le temps de l'opération.
- **En cas d'échec**, le message donne la commande à relancer et l'archive de l'état d'avant ; la restauration peut être relancée, même services arrêtés. Une coupure SSH n'interrompt pas la restauration : son résultat (ou la consigne de reprise) est aussi écrit dans `backups/restore.log`.
- **Archive de l'état d'origine** : chaque essai sauvegarde l'état du moment. Après une reprise, l'« état d'avant » annoncé est celui de l'essai interrompu ; l'archive de l'état d'origine est celle de la première ligne « inachevée » de `backups/restore.log`.
- **Après une restauration vers une version antérieure**, la commande `restore` n'existe plus sur le disque (versions avant la 1.7.1) : pour l'annuler ou restaurer une autre archive, `git checkout <référence affichée>` (aussi dans `backups/restore.log`), puis `./install.sh restore <archive>`.
- **Revenir ensuite à la dernière version** : `./install.sh upgrade latest` (le courrier reçu entre-temps est gardé).

### Clés DKIM

Les clés sont générées à l'installation. En DNS manuel, elles ne sont jamais renouvelées : `./install.sh status` vérifie qu'elles sont publiées. Pour les changer : générez de nouvelles clés dans l'administration de Stalwart (`https://<nom d'hôte>:8443/admin`, domaine, DKIM), publiez les nouveaux enregistrements, attendez la propagation, puis retirez les anciennes. En DNS automatique, Stalwart les renouvelle seul tous les 90 jours.

### DNS automatique

Stalwart peut publier lui-même les enregistrements DKIM, SRV, SPF et DMARC chez votre fournisseur DNS (Cloudflare, OVH, Hetzner, Gandi, Route53, RFC 2136… : 71 fournisseurs) et renouveler vos clés DKIM.

1. Dans l'administration (`https://<nom d'hôte>:8443/admin`), Settings › Network › DNS › DNS Providers : créez votre fournisseur avec un jeton aux droits minimaux (Cloudflare : « Zone : Read » et « DNS : Edit », limités à votre zone). Un seul fournisseur. Le jeton n'est vérifié qu'à la première publication ; il est stocké par Stalwart, donc présent dans vos sauvegardes.
2. `./install.sh dns`. Il vérifie que l'enregistrement A du nom d'hôte et le MX du domaine désignent ce serveur, montre ce qui sera publié, puis suit la publication.

- Jamais publiés : A, MX et CAA (ils restent chez vous). MTA-STS et l'autoconfiguration des clients viendront dans une version ultérieure.
- Un SPF ou un DMARC existant et différent est gardé, sauf si vous acceptez de le remplacer ; DMARC n'est publié que si SPF l'est.
- Les autres TXT du domaine (vérifications Google, etc.) sont conservés si votre fournisseur sait lister ses enregistrements ; sinon ils peuvent être écrasés.
- Domaine géré dans la zone d'un domaine parent : réglez « origin » du domaine dans l'administration (non pris en charge par `./install.sh dns`).
- **Ne repassez pas en DNS manuel** sans retirer l'échéance des clés DKIM dans l'administration : à la rotation, la nouvelle clé ne serait pas publiée et vos messages échoueraient au contrôle DKIM. `./install.sh status` le signale.

### MTA-STS et autoconfiguration

- **MTA-STS** : protège le courrier entrant contre l'interception. En `testing` (par défaut), les serveurs qui vous écrivent signalent les problèmes de chiffrement dans les rapports TLS-RPT reçus sur `postmaster@`, et le courrier est livré ; `./install.sh mta-sts enforce`, une fois les rapports propres, les oblige à livrer sur une connexion chiffrée valide.
- **Autoconfiguration** : Thunderbird et Outlook se configurent avec l'adresse et le mot de passe.
- Exige le webmail sur le port 443. Enregistrements : CNAME `mta-sts`, `autoconfig`, `autodiscover` vers le nom d'hôte, TXT `_mta-sts` et `_smtp._tls` (affichés par `./install.sh`, publiés par `./install.sh dns`). Chaque nom n'est activé (certificat Let's Encrypt) qu'une fois qu'il désigne ce serveur : en DNS manuel, relancez `./install.sh` après les avoir créés.
- Un nom déjà utilisé par autre chose n'est pas touché par `./install.sh dns`.
- `./install.sh mta-sts enforce` vérifie d'abord la politique servie et le certificat SMTP du port 25 : un certificat invalide en enforce bloquerait le courrier entrant.

### Espace compte des utilisateurs

Mot de passe et validation en deux étapes se gèrent dans l'espace compte de Stalwart, sur le port d'administration (`https://<nom d'hôte>:8443/account/`) ; le webmail y renvoie depuis Réglages → Confidentialité. Si ce port est réservé à votre IP, c'est vous qui changez les mots de passe depuis l'administration.

### Protection contre les abus

Stalwart bannit automatiquement une adresse IP qui enchaîne les mauvais mots de passe ou cherche des failles connues (par exemple des URL en `.php`), et limite les requêtes anonymes à 100 par minute et par adresse. Caddy lui transmet la vraie adresse de chaque visiteur (protocole PROXY sur un accès interne au réseau Docker, port 8081), si bien qu'un attaquant n'est banni que lui-même : le webmail reste servi aux autres. Les bannissements durent une journée (réglage `authBanPeriod`/`scanBanPeriod` de Stalwart, une durée déjà choisie dans l'administration est conservée ; « permanent » ne se distingue pas du réglage par défaut et devient une journée). Pour lever un bannissement : administration de Stalwart, adresses bloquées.

### Agenda

- Après avoir créé un compte dans la console de Stalwart, relancez `./install.sh` : ses invitations d'agenda partiront alors en français.
- Les boutons Oui/Non des invitations envoyées mènent à Stalwart sur le port d'administration (8443 par défaut, `https://<nom d'hôte>:<port>/rsvp`) ; les anciens liens `/calendar/rsvp` sont redirigés jusqu'à leur expiration. Si ce port est réservé à votre IP, vos correspondants répondent depuis leur propre agenda.
- Rappels de l'agenda : ils arrivent par notification, même webmail fermé, une fois les notifications autorisées (Réglages → Notifications). Sur iPhone, ajoutez d'abord le webmail à l'écran d'accueil (Partager → Sur l'écran d'accueil) et ouvrez-le depuis l'icône.

### Transfert du courrier

- `install.sh` relève le plafond de transferts du serveur à l'installation et à chaque mise à jour : au plus 5 adresses de transfert et 10 messages sortants (réponse automatique comprise) par message reçu. Une valeur déjà plus haute n'est jamais abaissée.
- Un transfert qui échoue (adresse erronée, boîte de destination qui refuse) n'est signalé à personne, ni à l'utilisateur ni à l'expéditeur : sans « Garder une copie », le message est perdu.
- Pour retirer à un compte le droit de transférer, dans la console d'administration (Directory → Accounts → le compte → Groups & Roles → Permissions), choisissez « Permissions are combined with inherited permissions » puis ajoutez ses trois permissions `jmapSieveScriptCreate`, `jmapSieveScriptUpdate` et `sievePutScript` à « Disabled Permissions » : une seule ne suffit pas. Un transfert déjà en place reste actif : l'utilisateur peut encore le désactiver, le renommer ou le supprimer, seul le changement d'adresse est refusé. Pour arrêter un transfert existant, désactivez-le aussi (ou demandez-le à l'utilisateur).

### Corbeille et Indésirables

Stalwart vide automatiquement ces dossiers après 30 jours (`DataRetention.expungeTrashAfter`, réglable dans l'administration).

## Développement

```bash
./scripts/dev-stalwart.sh              # Stalwart local (Docker) : comptes et client OAuth de dev
cd web && npm install && npm run dev   # http://localhost:5173
```

Comptes de dev : `alice@example.test` / `alice-dev-password` ; `totp@example.test` / `totp-dev-password` avec 2FA (secret TOTP `GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ`). Réservés au dev.

Raccourcis du webmail : `/` rechercher, `j`/`k` conversation suivante/précédente, `Entrée` ouvrir, `u` fermer, `e` archiver, `#` supprimer, `s` favori, `x` sélectionner, `g` puis `i`/`f`/`e`/`b`/`a`/`j`/`c` pour changer de dossier, `c` nouveau message, Ctrl+Entrée envoyer.

Performance (spec §8.3) : `tests/e2e-web.sh` charge 3 000 conversations dans le compte de test « perf » et vérifie la réactivité ; paliers plus lourds : `PERF_SEED=50000 PERF_ROWS=5000 bash tests/e2e-web.sh`.

Publier une version : mettre la même version dans `VERSION` et `web/package.json`, dater sa section dans `CHANGELOG.md` (avec « Migration »), fusionner, puis `git tag vX.Y.Z && git push origin vX.Y.Z`. Le workflow `release` vérifie la version (tag = `VERSION` = `package.json`, section datée dans `CHANGELOG.md`, commit sur `main`) et publie l'image `ghcr.io/kkzakaria/stalmail-web` (`X.Y.Z`, `X.Y`, `latest`) ; tant que le dépôt est privé, l'image l'est aussi ; si le dépôt devient public, rendre aussi le paquet public (Packages → stalmail-web → Package settings), sa visibilité ne suit pas.

Tests : `cd web && npm test` (Vitest) ; `bash tests/e2e-web.sh` (Playwright contre une vraie installation en localhost, plusieurs minutes) ; `bash tests/unit.sh`, `bash tests/stack.sh`, `bash tests/e2e-install.sh` pour `install.sh` et la pile ; `bash tests/setup-unit.sh` pour `setup.sh`, `python3 -m unittest discover -s tests -p 'test_*.py'` (dont `tests/test_setup.py`) et `bash tests/e2e-setup.sh` pour l'assistant web. Playwright demande les dépendances système de Chromium : `cd web && sudo npx playwright install-deps chromium`.

## Récupération

**Mot de passe administrateur perdu, ou installation interrompue pendant l'initialisation de Stalwart :**

1. Dans `.env`, renseignez `STALWART_RECOVERY_ADMIN='admin:<un mot de passe>'`.
2. `docker compose up -d --force-recreate stalwart`
3. Connectez-vous à `https://<nom d'hôte>:8443/admin` avec ce compte et réinitialisez le mot de passe de `admin@<domaine>` ; reportez-le dans `.env` au format `STALWART_ADMIN='admin@<domaine>:<mot de passe>'`.
4. Videz `STALWART_RECOVERY_ADMIN` et refaites l'étape 2.

**Volumes de Stalwart effacés** (`docker compose down -v`) alors que `.env` est encore rempli : `./install.sh` s'arrête en indiquant que Stalwart ne reconnaît plus l'administrateur. Videz `STALWART_ADMIN` dans `.env` et relancez `./install.sh` : un nouveau bootstrap est effectué (les anciennes données sont perdues ; restaurez une sauvegarde si besoin).

**Sauvegarde d'avant la 1.0.0** : elle se restaure avec la 0.4.2 (`git checkout v0.4.2`), jamais sur une installation déjà migrée. Si une mise à jour échoue après la bascule, ne restaurez rien : suivez le message affiché ; si votre connexion SSH est tombée, lisez `backups/migration.log` s'il existe (il n'existe que si la migration a échoué ou a été interrompue) ; sinon lancez `./install.sh status`.

## Données personnelles (RGPD)

Vous êtes responsable du traitement des données de votre serveur. stalmail-web ne charge aucune ressource externe et n'envoie aucune télémétrie ; ses polices sont servies par le serveur lui-même (licence SIL OFL 1.1).
