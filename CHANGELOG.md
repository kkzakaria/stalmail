# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versions [SemVer](https://semver.org/lang/fr/).
Chaque version a une section « Migration », affichée par `./install.sh upgrade` avant la mise à jour.

## [Unreleased]

## [0.1.0] - 2026-10-06

Première version publiée.

### Ajouté
- `install.sh` : installation en une commande (Stalwart v0.16.24 + frontal Caddy), bootstrap par l'API avec reprise, compte utilisateur, alias `postmaster@`/`abuse@`, client OAuth, certificats Let's Encrypt, relais SMTP optionnel, DNS à créer, diagnostic de délivrabilité.
- `install.sh status`, `install.sh backup` (sûr face à Ctrl-C), `install.sh upgrade <version>` avec retour arrière automatique.
- Webmail : connexion par e-mail et mot de passe avec code TOTP (2FA), session conservée au rechargement et entre onglets, boîte de réception mise à jour en temps réel (vue provisoire).
- Webmail : lecture du courrier — dossiers (compteurs de non-lus, Indésirables visibles), étiquettes, recherche plein texte, filtres (non lus, favoris, période), tri, pagination ; lecteur de conversations (HTML assaini, images distantes bloquées, pièces jointes, source du message) ; archiver, supprimer, spam, restaurer, lu/non lu, favori, épingle avec « Annuler » ; sélection multiple, menu contextuel, gestes tactiles ; raccourcis clavier ; thème clair/sombre.
- Webmail : rédaction — éditeur (mise en forme, pièces jointes, images intégrées, signature), brouillons enregistrés automatiquement, envoi avec « Annuler » pendant 10 s (différé côté serveur : le message part même si l'onglet est fermé), réponse rapide, répondre à tous, transfert avec les pièces jointes, raccourcis `c` et Ctrl+Entrée.
- Webmail : Réglages — profil (nom affiché, adresse de réponse), signature (enregistrée en quittant les réglages, nouvel essai après un échec), délai d'annulation d'envoi, étiquettes (renommer, recolorer, supprimer sans perdre de message), images distantes, thème, couleur d'accent, densité, largeur de la liste, notifications ; lien vers l'espace compte Stalwart (mot de passe, 2FA).
- Webmail : Aide et raccourcis (touche `?`, version affichée), notification à l'arrivée d'un message (toast, notification système, son), sélecteur de comptes (comptes de groupe, boîtes partagées) ; au changement de compte, la sélection est vidée et brouillons et identité de l'ancien compte sont ignorés.
- Webmail : application installable (PWA : manifeste, icônes, couleur de barre selon le thème, sans service worker), polices auto-hébergées (Onest, Inter Tight, Newsreader, Geist Mono ; choix dans Apparence), liste virtualisée (milliers de conversations sans ralentissement).
- Image du webmail publiée sur `ghcr.io/kkzakaria/stalmail-web` à chaque version (l'installation la construit toujours sur le serveur).
- Environnement de développement : `scripts/dev-stalwart.sh`, `npm run dev`, tests Vitest et Playwright (dont le protocole de performance), CI `web`, `install` et `release`.

### Migration
- Aucune (première version).
