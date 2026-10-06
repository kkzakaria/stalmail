# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versions [SemVer](https://semver.org/lang/fr/).
Chaque version a une section « Migration », affichée par `./install.sh upgrade` avant la mise à jour.

## [Unreleased]

### Ajouté
- Webmail : connexion par e-mail et mot de passe avec code TOTP (2FA), session conservée au rechargement et entre onglets, boîte de réception mise à jour en temps réel (vue provisoire).
- Webmail : lecture du courrier — dossiers (compteurs de non-lus, Indésirables visibles), étiquettes, recherche plein texte, filtres (non lus, favoris, période), tri, pagination ; lecteur de conversations (HTML assaini, images distantes bloquées, pièces jointes, source du message) ; archiver, supprimer, spam, restaurer, lu/non lu, favori, épingle avec « Annuler » ; sélection multiple, menu contextuel, gestes tactiles ; raccourcis clavier ; thème clair/sombre.
- Webmail : rédaction — éditeur (mise en forme, pièces jointes, images intégrées, signature), brouillons enregistrés automatiquement, envoi avec « Annuler » pendant 10 s (différé côté serveur : le message part même si l'onglet est fermé), réponse rapide, répondre à tous, transfert avec les pièces jointes, raccourcis `c` et Ctrl+Entrée.
- Webmail : Réglages — profil (nom affiché, adresse de réponse), signature (enregistrée en quittant les réglages, nouvel essai après un échec), délai d'annulation d'envoi, étiquettes (renommer, recolorer, supprimer sans perdre de message), images distantes, thème, couleur d'accent, densité, largeur de la liste, notifications ; lien vers l'espace compte Stalwart (mot de passe, 2FA).
- Webmail : Aide et raccourcis (touche `?`, version affichée), notification à l'arrivée d'un message (toast, notification système, son), sélecteur de comptes (comptes de groupe, boîtes partagées) ; au changement de compte, la sélection est vidée et brouillons et identité de l'ancien compte sont ignorés.
- Environnement de développement : `scripts/dev-stalwart.sh`, `npm run dev`, tests Vitest et Playwright, job CI `web`.

### Corrigé
- Webmail : « Annuler » ne défait que l'action annulée (une modification faite ailleurs entre-temps est conservée) ; réponses (soi-même, Reply-To, brouillons du fil, références) ; brouillon rouvert puis vidé supprimé ; confirmation avant de fermer l'onglet pendant une saisie.
- `install.sh backup` : sûr face à Ctrl-C (Stalwart redémarre), noms d'archive uniques.
- `install.sh upgrade` : le retour arrière rétablit la branche d'origine ; une `STALMAIL_VERSION` exportée est ignorée ; l'image précédente est supprimée après une mise à jour réussie.
- Administration Stalwart : la connexion ne renvoie plus vers la page de connexion du webmail (`STALWART_PUBLIC_URL` sur le port de l'admin).
- Relais SMTP mis à jour en place ; `install.sh status` ne demande plus rien ; consigne de re-bootstrap si les volumes ont été effacés ; `docker compose` reçoit `--env-file`.

### Migration
- Aucune : `./install.sh upgrade` reconstruit l'image du webmail (nouvelle variable transmise au frontal : `ADMIN_PORT`, déjà présente dans `.env`).

## [0.1.0] - 2026-10-01

### Ajouté
- `install.sh` : installation en une commande (Stalwart v0.16.24 + frontal Caddy), bootstrap par l'API avec reprise, compte utilisateur, alias `postmaster@`/`abuse@`, client OAuth, certificats Let's Encrypt, relais SMTP optionnel, DNS à créer, diagnostic de délivrabilité.
- `install.sh status`, `install.sh backup`, `install.sh upgrade <version>` avec retour arrière automatique.

### Migration
- Aucune (première version).
