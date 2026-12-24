# stalmail 1.7.0 : Stalwart v1.3.2 — conception courte

Date : 2026-12-24. Essai : `.superpowers/stalwart-1/spike4-stalwart-1.3.2.md` (non suivi par git). Notes de version : `.superpowers/stalwart-1/changelog-1.2.4-a-1.3.2.md`.

## Intention
Garder le serveur de courrier à jour (correctifs de sécurité Sieve, DMARC, partages, calendrier) sans changer ce que voient les utilisateurs. Cible : v1.3.2 (1.3.0 et 1.3.1 retirées par Stalwart).

## Objectifs
- Épingler `stalwartlabs/stalwart:v1.3.2@sha256:387e8b7a1ff8b51356c67b7f9df2e4832d6f9015ed17237324a5d0207619028a` (`docker-compose.yml`, `compose.dev.yml`).
- `install.sh` n'écrit plus `httpRsvpUrl` (réglage supprimé, valeur ignorée) : retirer `rsvp_url_ensure` et son appel. Les liens de réponse aux invitations restent sur le port d'administration via `STALWART_PUBLIC_URL` (déjà posé), forme `https://<hôte>:8443/rsvp#i=…` ; les anciens liens `/calendar/rsvp` redirigent jusqu'à expiration (90 jours).
- **Pages publiques de rendez-vous et de sondage désactivées** (décision de l'utilisateur, 2026-12-24 : rien d'exposé sur Internet sans l'avoir voulu) : `install.sh` pose `bookingEnable: false` et `pollEnable: false` dans `x:CalendarScheduling`, à l'installation et à chaque mise à jour, de façon idempotente (comme les autres réglages durcis ; échec = arrêt).
- Tests : `tests/unit.sh` (retrait des tests `rsvp_url_ensure`, ajout du réglage booking/poll), `tests/e2e-install.sh` (nouvelle forme du lien, `POST /api/rsvp`, `/book/…` et `/poll/…` refusés), `tests/e2e-migrate.sh` passé une fois.
- Documentation : README (forme des liens), CHANGELOG 1.7.0 (WebUI 2.3.1, permissions ajoutées aux rôles par défaut, pages publiques désactivées, retour arrière = restauration de la sauvegarde). Commentaire du Caddyfile mis à jour.

## Non-objectifs
- Proposer rendez-vous, sondages ou vidéo dans le webmail.
- Proxifier `/rsvp` par Caddy (l'essai montre que la page RSVP doit garder son origine séparée, 8443).
- Proposer d'un autre horaire (COUNTER) dans l'agenda du webmail.

## Approches
- **A. Interrupteurs du serveur `bookingEnable`/`pollEnable` à faux** (retenue, appel de Claude) : un réglage natif, global, qui coupe les pages publiques elles-mêmes ; rien à maintenir rôle par rôle.
- B. Mettre les permissions `calendarBookingPublish`, `calendarPollPublicLink`… dans `disabledPermissions` des rôles par défaut : même effet pour les comptes ordinaires, mais rôle par rôle, et sans couvrir les administrateurs ni les rôles personnalisés.
- C. Tout laisser actif (défaut Stalwart) : écarté par l'utilisateur.

## Ce qui ne change pas (vérifié par l'essai)
Données intactes ; `STALMAIL_ROLE_PERMS` le temps d'un démarrage ajoute les nouvelles permissions sans en retirer ; WebUI 2.2.0 → 2.3.1 par `upgrade_refresh` ; règles antispam mises à jour ; webmail : e2e 132/132 contre v1.3.2 ; `status` sain.

## Risques
- Pas de retour arrière vers 1.2.4 sur les données 1.3.2 (authentification en HTTP 500) : sauvegarde obligatoire avant la mise en production, déjà faite par `upgrade`.
- Stalwart retirera plus tard la redirection des anciens liens `/calendar/rsvp`.

## Laissé au réalisateur
Emplacement exact du réglage booking/poll dans `install.sh` (avec les autres réglages de `stalwart_hardening`), forme des tests.
