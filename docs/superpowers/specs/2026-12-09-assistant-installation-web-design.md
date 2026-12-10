# stalmail — assistant d'installation web : conception

Date : 2026-12-09 · Statut : relu (contrôle constructeur), réponses de l'utilisateur intégrées

## 1. Intention

Aujourd'hui, installer stalmail demande un terminal : cloner le dépôt, avoir Docker, répondre aux questions de `./install.sh`, recopier des enregistrements DNS. C'est trop pour la personne visée : **non technicienne, rebutée par le terminal, qui a déjà loué un serveur**. L'assistant lui fait installer stalmail depuis son navigateur, pas à pas, avec une seule ligne copiée-collée dans le terminal.

Réussite : sur un serveur Ubuntu ou Debian vierge (essai de référence : Hetzner CPX02, Ubuntu 26.04), une personne colle la ligne, ouvre l'adresse affichée, répond aux écrans et termine avec un webmail en service et un compte qui envoie et reçoit, sans jamais retaper de commande.

## 2. Objectifs, non-objectifs, anti-objectifs

**Objectifs**
- Une seule ligne à copier-coller ; elle installe ce qui manque et affiche une adresse `https://<IP>` et un code.
- Première page en HTTPS **sans alerte du navigateur**, avant tout nom de domaine.
- Parcours pas à pas, une question par écran, barre de progression, vérification avant de passer.
- Même résultat qu'une installation par `./install.sh` : l'installation réelle reste faite par `install.sh`.

**Non-objectifs (cette version)**
- La console d'entretien web (status, upgrade, backup, dns, mta-sts) : projet suivant.
- Systèmes autres qu'Ubuntu et Debian.
- Plusieurs domaines, reprise d'une installation existante, migration depuis un autre service.

**Anti-objectifs (échec même si « ça marche »)**
- Une page d'installation que n'importe qui sur Internet pourrait prendre en main.
- Deux logiques d'installation qui divergent (l'assistant ne réimplémente rien de `install.sh`).
- Un assistant qui reste ouvert après l'installation.
- Un secret (mot de passe, jeton) affiché, journalisé ou transmis ailleurs que là où il sert.

## 3. Décisions prises avec l'utilisateur

- **Public** : non technicien, serveur déjà loué. (2026-10-19)
- **Démarrage** : une ligne copiée-collée qui affiche une adresse à ouvrir. (2026-10-19)
- **Deux projets** : installation guidée d'abord, console d'entretien ensuite ; `./install.sh` reste disponible. (2026-10-19)
- **Forme** : pas à pas, une question par écran, barre de progression, vérification avant de passer. Étapes : bienvenue (code) → domaine et nom d'hôte → premier compte → vérifications (port 25, PTR, relais) → installation (progression) → DNS → terminé. (2026-10-19)
- **Premier accès HTTPS** : certificat Let's Encrypt **pour l'adresse IP** du serveur (profil `shortlived`, ~6,5 jours). Secours si l'émission échoue : nom d'hôte passé dans la ligne copiée-collée (certificat du nom tout de suite, enregistrement A exigé avant de commencer). (2026-12-09)
- **La ligne installe elle-même tout ce qui manque.** (2026-12-09)
- **Construction : option A**, une couche web au-dessus de `install.sh`. (2026-12-09)
- **Le dépôt et l'image `ghcr.io/kkzakaria/stalmail-web` deviennent publics** à la sortie de l'assistant (le paquet ghcr se rend public à part, sa visibilité ne suit pas celle du dépôt). (2026-12-09)
- **Port 25 fermé sans relais : on ne bloque pas.** L'écran explique les deux voies (demande d'ouverture à l'hébergeur, relais) et permet de continuer avec un avertissement clair : la réception marche, l'envoi attendra. (2026-12-09)
- **DNS : manuel vérifié seulement** dans cette version ; le DNS automatique (jeton du fournisseur) viendra ensuite. (2026-12-09)

## 4. Approches envisagées

- **A. Couche web au-dessus de `install.sh` (choisie).** Interface React (style du webmail) ; petit serveur local qui pilote `install.sh` sans questions (variables d'environnement, `STALMAIL_ASSUME_YES`) ; Caddy temporaire pour le HTTPS. Une seule logique d'installation, celle déjà testée et utilisée en production. Coût : découper `install.sh` en étapes appelables une à une, avec une sortie lisible par une machine.
- **B. Assistant autonome dans son propre conteneur.** Liberté d'interface, mais deux installations à maintenir, et la sûreté (garde-fous, sauvegarde, retour arrière) vit dans `install.sh`. Écartée.
- **C. Page fixe, `install.sh` répondant au navigateur.** Pas de programme en plus, mais un script bash exposé au réseau est fragile, difficile à sécuriser et à faire progresser en direct. Écartée.

## 5. Faits vérifiés (essai du 2026-12-09, serveur jetable 203.0.113.10)

- Ubuntu 26.04 vierge : `curl`, `openssl`, `git` présents ; `docker`, `jq` absents. Le paquet `docker.io` (29.1) **n'inclut pas** `docker compose` : il faut aussi `docker-compose-v2` (2.40). stalmail exige Compose ≥ 2.17.
- Caddy 2.11.4 (version de l'image `stalmail-web`) obtient un vrai certificat Let's Encrypt pour l'IP avec :
  ```
  { default_sni <IP> }
  https://<IP> { tls { issuer acme { profile shortlived } } … }
  ```
  Émetteur YE1, SAN = adresse IP, validité ~6,7 jours, vérifié de l'extérieur (code 0). **`default_sni` est indispensable** : un navigateur qui se connecte à une IP n'envoie pas de SNI, et sans ce réglage Caddy refuse la poignée de main (« tlsv1 alert internal error »). Le profil `shortlived` est marqué expérimental dans Caddy.
- Ports 80 et 443 entrants nécessaires (défi ACME) ; ils le sont de toute façon pour stalmail.
- Nouveau compte Hetzner : le port 25 sortant est souvent bloqué au début. `install.sh` le détecte (`probe_port25`) et propose un relais SMTP.

## 6. Conception

### 6.1 La ligne copiée-collée

- Forme : `curl -fsSL <URL>/setup.sh | sudo bash` (ou sans `sudo` en `root`). L'URL pointe vers un fichier `setup.sh` du dépôt.
- `setup.sh` :
  1. refuse tout autre système qu'Ubuntu ou Debian (message clair, rien modifié) ;
  2. installe ce qui manque : Docker et Docker Compose v2 depuis **le dépôt apt officiel de Docker** (Debian 12 ne fournit pas de Compose ≥ 2.17), le reste (`jq`, `git` ≥ 2.34, `curl`, `openssl`, Python 3) par les paquets du système. Systèmes pris en charge : **Ubuntu 22.04, 24.04, 26.04 ; Debian 12, 13** ; les autres sont refusés avant toute modification ;
  3. clone le dépôt (public) dans un dossier fixe, se place sur **la dernière étiquette publiée**, et vérifie sa signature contre `release-signers` (même mécanisme que `upgrade`) ;
  4. lance l'assistant (`./install.sh setup-web` ou équivalent) et affiche l'adresse `https://<IP>` et le code.
- Relancer la ligne est sans danger : ce qui est déjà installé n'est pas refait.
- **Reprise** : l'avancement du parcours est enregistré sur le serveur (fichier 0600 dans le dossier de stalmail). Relancer la ligne, y compris après un redémarrage du serveur ou un arrêt pour inactivité, rouvre l'assistant à l'écran où il s'était arrêté.
- Une installation n'est « terminée » qu'une fois l'écran 7 atteint (marqueur sur disque). Seulement alors, la ligne relancée dit que stalmail est déjà installé et n'ouvre pas l'assistant. Une installation faite par `./install.sh` en terminal (sans marqueur, `.env` présent) est aussi considérée comme terminée.
- L'image du Caddy temporaire est **construite sur place depuis la version vérifiée**, jamais tirée de ghcr par étiquette (relecture de sécurité du 2026-12-09 : une étiquette d'image mutable romprait la chaîne de signature). La ligne met donc quelques minutes de plus à afficher l'adresse ; la construction sert ensuite de cache à l'installation.

### 6.2 Accès à l'assistant

- Un **code** (court, lisible, sans caractères ambigus) est affiché dans le terminal. Le premier écran le demande ; une fois accepté, le navigateur reçoit un cookie de session (`Secure`, `HttpOnly`, `SameSite=Strict`).
- Le code reste **valable jusqu'à la fin de l'assistant** : il se ressaisit après le passage de l'IP au vrai nom (le cookie est lié à l'origine) ou si le navigateur a été fermé. Une nouvelle saisie réussie remplace la session précédente (une seule session active).
- Après quelques codes faux, l'accès est bloqué pour une durée croissante. Le code n'apparaît jamais dans une URL ni dans un journal.
- L'assistant s'arrête seul à la fin de l'installation, et après un long délai d'inactivité.

### 6.3 Architecture

- **Interface** : application React (dans `web/`, image séparée ou même image que le webmail : au choix du constructeur), construite comme le webmail, avec son style. Elle ne parle qu'au serveur local, par une petite API JSON.
- **Serveur local** : Python 3 (bibliothèque standard seulement), sur `127.0.0.1`. Il garde l'état du parcours, vérifie le code et la session, appelle `install.sh`, et transmet la progression au navigateur en direct.
- **`install.sh`** reste la seule logique d'installation. Il gagne les entrées non interactives qui manquent, avec une sortie lisible par une machine quand l'assistant l'appelle (par exemple, les enregistrements DNS en JSON).
- **HTTPS** : un Caddy temporaire (même image que `stalmail-web`), certificat pour l'IP, sert l'interface et relaie l'API vers le serveur local.

### 6.4 Les écrans

1. **Bienvenue** : saisie du code.
2. **Domaine** : nom de domaine des adresses et nom du serveur (proposé : `mail.<domaine>`). Vérification que l'enregistrement A du nom du serveur pointe vers ce serveur. Tant qu'il ne pointe pas ici, l'écran explique quoi créer chez le fournisseur de domaine, et vérifie à nouveau à la demande.
3. **Premier compte** : nom affiché ; adresse saisie par son début seulement, suivi de « @<domaine> » fixe (le serveur refuse toute adresse hors du domaine) ; mot de passe obligatoire, choisi par la personne (12 caractères au moins, règles de Stalwart zxcvbn ≥ 3), saisi deux fois (« Confirmez le mot de passe ») avec option « Afficher ». L'assistant n'en génère jamais.
4. **Vérifications** : port 25 sortant, reverse DNS, place disque. Seule la place disque insuffisante bloque. Port 25 fermé : deux voies expliquées, demander l'ouverture à l'hébergeur (lien d'aide) ou saisir un relais SMTP ; on peut continuer sans, avec un avertissement clair. Reverse DNS absent : avertissement et explication.
5. **Installation** : progression en direct (téléchargements, démarrage, configuration), puis passage sur le vrai nom (§ 6.5).
6. **DNS** : liste des enregistrements à créer (DNS manuel), chacun vérifié en direct (✓ ou à faire), avec copie en un clic. L'écran ne bloque pas : on peut passer à « Terminé » avant que tout soit ✓ (la propagation peut prendre des heures). Tant que l'assistant est ouvert, il active MTA-STS et l'autoconfiguration (comme une relance de `./install.sh`) dès que leurs enregistrements apparaissent ; sinon, la console d'entretien s'en chargera.
7. **Terminé** : lien du webmail, adresse du compte, « Votre mot de passe : celui que vous avez choisi » (jamais renvoyé ni affiché), état de la délivrabilité (comme `./install.sh status`), et ce qui reste à faire (enregistrements DNS manquants, port 25). « Fermer l'assistant » l'arrête puis, une fois le service web redémarré sans l'assistant, redirige vers le webmail (lien direct et lien vers l'administration toujours visibles).

Les écrans 3 et 4 ont un bouton « Retour » vers l'écran précédent ; plus de retour à partir de l'écran 5.

### 6.5 Passage de l'IP au vrai nom

Le Caddy temporaire (ports 80/443) et celui de stalmail ne peuvent pas tourner ensemble. Au début de l'écran 5 :
- le Caddy temporaire s'arrête et stalmail démarre ; l'enregistrement A ayant été vérifié à l'écran 2, Caddy obtient le certificat du nom ;
- la page bascule vers `https://<nom du serveur>/…` et le parcours continue sans rien perdre (écrans 5 à 7) : animation d'attente, puis décompte une fois que le service web signale qu'il ne redémarrera plus ; sur la nouvelle adresse, l'écran du code annonce la reprise (« Nouvelle adresse », étape 5 sur 7) ;
- pendant que l'assistant est actif, le Caddy de stalmail relaie ses pages et son API vers le serveur local ; ce relais disparaît à la fin.

Le mécanisme exact (bloc conditionnel du `Caddyfile`, fichier drapeau, etc.) est laissé au constructeur, avec ces exigences : rien de l'assistant n'est accessible une fois terminé, et une coupure du navigateur pendant la bascule se rattrape en rouvrant la page.

### 6.6 Échecs

- Chaque écran vérifie avant de laisser passer, et dit quoi faire en mots simples.
- Si l'installation échoue, l'assistant affiche l'étape et le message de `install.sh`, puis propose de réessayer. Rien n'est laissé à moitié sans le dire.
- Si le certificat du nom ne s'obtient pas (limite de Let's Encrypt, CAA, DNS), l'écran de bascule l'explique après 2 minutes, et la ligne relancée ou `./install.sh status` en donne la cause en clair.
- Si le certificat pour l'IP ne s'obtient pas, la ligne l'affiche dans le terminal et donne la commande de secours (nom d'hôte passé en paramètre).

## 7. Contraintes

- Ne jamais toucher au fonctionnement actuel de `./install.sh` en terminal, ni à `upgrade` ; les tests existants (`unit.sh`, `e2e-install.sh`, `e2e-migrate.sh`, `e2e-web.sh`) restent verts.
- Secrets : `.env` en 0600 ; aucun secret dans les journaux, les URL ni les réponses de l'API, sans exception : le mot de passe du premier compte, choisi par la personne, n'est jamais renvoyé ni affiché par l'assistant.
- Python : bibliothèque standard seulement (rien à installer avec `pip`).
- Textes en français, ton des messages de `install.sh`.
- Le DNS automatique (`./install.sh dns`) n'est pas dans l'assistant de cette version.
- Le serveur jetable 203.0.113.10 est gardé pour les essais complets de l'assistant (l'utilisateur ajoute un domaine de test quand il le faut).

## 8. Laissé au constructeur

- L'URL exacte de `setup.sh` et le dossier d'installation.
- Le format de l'API JSON entre l'interface et le serveur local, et le moyen de transmettre la progression (SSE ou interrogation régulière).
- Le découpage de `install.sh` en étapes non interactives et leur sortie machine.
- Le mécanisme de bascule de § 6.5, dans ses exigences.
- Les tests : unitaires pour le serveur local et les nouvelles entrées de `install.sh` ; en CI, un parcours complet avec TLS interne (pas de Let's Encrypt en CI) ; un essai réel sur le serveur jetable avant publication.
