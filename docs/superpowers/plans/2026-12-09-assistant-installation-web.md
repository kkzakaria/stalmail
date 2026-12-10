# stalmail 1.4.0 — assistant d'installation web : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** une ligne copiée-collée sur un serveur Ubuntu/Debian vierge ouvre, en HTTPS sans alerte sur l'adresse IP, un assistant pas à pas qui installe stalmail par `install.sh` et s'éteint à la fin.

**Architecture :** `setup.sh` (bootstrap : paquets, clone vérifié) lance `./install.sh setup-web`, qui démarre un Caddy temporaire (certificat Let's Encrypt pour l'IP) et un serveur Python (bibliothèque standard) joignable **uniquement par un socket Unix**. Le serveur pilote `install.sh` par de nouvelles sous-commandes internes `wizard …` à sortie JSON. À l'installation, le Caddy temporaire s'arrête et le Caddy de stalmail relaie `/setup/` vers le même socket (fichier compose de surcharge) jusqu'à la fin.

**Tech Stack :** bash (`install.sh`, `setup.sh`), Python ≥ 3.10 stdlib (`setup/`), Caddy 2.11.4, React 19 + Vite (deuxième point d'entrée dans `web/`), docker compose.

**Spec :** `docs/superpowers/specs/2026-12-09-assistant-installation-web-design.md`

## Global Constraints

- Systèmes : Ubuntu 22.04, 24.04, 26.04 ; Debian 12, 13. Autres : refus avant toute modification.
- Docker et Compose v2 depuis le dépôt apt officiel de Docker ; `jq`, `git` (≥ 2.34), `curl`, `openssl`, `python3` par les paquets du système. Compose ≥ 2.17.
- Python : bibliothèque standard seulement, compatible 3.10.
- Caddy temporaire : `default_sni <IP>` obligatoire ; `tls { issuer acme { profile shortlived } }` pour l'IP.
- `./install.sh` en terminal, `upgrade`, `status`, `dns` : comportement inchangé. `unit.sh`, `stack.sh`, `e2e-install.sh`, `e2e-migrate.sh`, `e2e-web.sh` restent verts.
- Secrets (mot de passe du compte, `RELAY_PASS`, `STALWART_ADMIN`, `STALWART_RECOVERY_ADMIN`, code d'accès, jeton de session) : jamais dans une URL, un argument de processus, un journal, ni une réponse d'API — sauf le mot de passe du compte, renvoyé par `GET /setup/api/summary` à une session valide. Passés aux sous-processus par variables d'environnement.
- Fichiers de l'assistant dans `$STALMAIL_DIR/.setup/` (0700), fichiers 0600 ; dossier ignoré par git.
- Textes en français, ton des messages de `install.sh`. Version livrée : **1.4.0**.
- Port 25 fermé et reverse DNS absent : avertissements, jamais bloquants. Seule la place disque (< 2 Go libres) bloque l'écran 4.
- DNS : manuel vérifié seulement (pas de `./install.sh dns` dans l'assistant).

## Modèle de menace (pour la relecture et chaque tâche)

L'assistant est exposé sur Internet, sur l'IP du serveur, pendant toute l'installation, avec des droits root (il pilote Docker). Attaquant visé : n'importe qui qui scanne l'IP. Défenses, chacune testée par une tâche :

| Menace | Défense | Tâche |
|---|---|---|
| Prise en main de l'assistant | code de 10 caractères (~49 bits, `secrets`), verrou exponentiel **par adresse cliente** (/24 en IPv4, /64 en IPv6, lue dans `X-Forwarded-For` posé par Caddy) après 5 échecs, jamais global (sinon déni de service : l'IP est repérable par les journaux Certificate Transparency), comparaison `hmac.compare_digest` | 3 |
| Vol/réutilisation de session | jeton 256 bits, cookie `__Host-stalmail-setup; Path=/; Secure; HttpOnly; SameSite=Strict`, une seule session active | 3 |
| CSRF, sous-domaine « same-site » | tout effet de bord en `POST` JSON (`Content-Type: application/json`) ; `Origin` obligatoire et = `https://<Host>` ; `Sec-Fetch-Site` présent ≠ `same-origin` → 403 ; aucun `GET` à effet de bord ; routes liées à l'étape (à partir de `dns`, seules `/state`, `/dns`, `/summary`, `/done`, `/finish`) | 4 |
| Host/DNS rebinding | hôte (sans le port) ∈ {site de lancement `--site`, nom du serveur choisi} sinon 421, `/login` compris | 4 |
| Injection dans `install.sh` / `.env` | aucun `shell=True` ; valeurs passées par env ; validation par `install.sh wizard validate` (même code que le terminal : `env_check`, `validate_admin_email`, `validate_hostname`, `check_relay_port`) + refus de tout caractère de contrôle (`\n` injecterait une clé dans `.env`) et longueurs bornées, sur chaque champ | 1, 4 |
| Fuite de secret | `STALMAIL_WIZARD=1` tait à la source les lignes « Mot de passe » d'`install.sh` ; `redact` en filet (relit `.env` à chaque ligne) ; mot de passe et `relay_pass` **jamais sur disque** hors `.env` ; `STALMAIL_SETUP_CODE` retiré de l'environnement après lecture | 1, 3, 4 |
| Service resté ouvert | arrêt à la fin ; inactivité = 2 h sans `POST` (l'interrogation de `/state` ne compte pas) ; durée de vie max 24 h, et 2 h après l'arrivée à `dns` ; arrêt automatique à une étape ≥ `dns` = nettoyage complet ; surcharge compose ignorée et retirée si le serveur n'est plus vivant ; `/setup/` → 404 ensuite | 2, 4, 5 |
| Exposition du serveur Python | socket Unix seulement (aucun port TCP), dans `.setup/run/`, **seul** dossier monté dans les Caddy, en lecture seule | 2, 4, 5 |
| Image piégée | Caddy temporaire construit **depuis l'arbre vérifié** (`docker build`, bases épinglées par empreinte), jamais tiré de ghcr par étiquette ; `admin off` ; ports publiés `-p 80:80 -p 443:443` (pas `--network host`) | 5 |
| Script tronqué (`curl \| bash`) | tout `setup.sh` dans des fonctions, `main "$@"` en dernière ligne | 6 |
| Version piégée | étiquette vérifiée (`fetch_verified`) contre les clés de `setup.sh` (copie de `release-signers`, test d'égalité), nom de l'étiquette contrôlé, plancher 1.4.0. **Limite assumée** : `setup.sh` est lu sur `main` sans signature, l'ancre réelle est GitHub + TLS ; `main` protégée ; le README donne une voie vérifiable (clone puis `git verify-tag`) | 6 |
| IP publique fausse | adresse locale d'abord (`ip -4 route get 1.1.1.1`), api.ipify.org seulement si elle est privée ; arrêt si les deux diffèrent sans `PUBLIC_IP` ; IP retenue affichée | 1, 5 |
| Courses entre fils | un verrou pour les transitions d'état, un second qui sérialise tous les appels à `install.sh` | 4 |
| Requêtes malformées | corps ≤ 16 Kio sinon 413 ; `Content-Length` exigé (411) ; `Transfer-Encoding` refusé ; délai de lecture ; HTTP/1.0 | 4 |

Risque accepté : le cookie `__Host-` a `Path=/` et part aussi vers le webmail et Stalwart sur l'origine du nom ; une XSS du webmail pendant l'assistant donnerait la main sur lui (limité par les routes liées à l'étape et la durée de vie).

## Review Focus

1. Navigateur fermé pendant la bascule IP → nom : rouvrir `https://<nom>/setup/` et ressaisir le même code doit afficher la progression en cours, pas un écran vide. → test `test_state_after_relogin_during_install` (Tâche 4).
2. Serveur redémarré pendant l'écran 6 : relancer la ligne doit rouvrir l'assistant sur `https://<nom>/setup/` (pas le Caddy temporaire, ports pris par stalmail) avec un nouveau code. → `e2e-setup.sh` « reprise après arrêt » (Tâche 8).
3. Mot de passe choisi refusé par Stalwart (zxcvbn < 3) : retour à l'écran 3 avec le message, installation relançable. → `test_install_password_refused_returns_to_account` (Tâche 4).
4. Le certificat pour l'IP ne s'obtient pas (port 80 filtré par le pare-feu de l'hébergeur) : le terminal l'explique en 90 s au plus et donne la commande de secours. → test unitaire `setup_web_cert_timeout` (Tâche 5).
5. Deux onglets ou deux appareils : la seconde connexion remplace la première, qui reçoit 401 et revient à l'écran du code. → `test_second_login_revokes_first` (Tâche 3).

---

### Task 1 : `install.sh` — validation et vérifications pour l'assistant

**Files :**
- Modify : `install.sh` (fonctions pures près de `validate_admin_email` ; `main`)
- Test : `tests/unit.sh`

**Interfaces :**
- Produces :
  - `validate_hostname NOM` → code 0, ou message sur stdout et code 1. Accepte `localhost` ; sinon ≥ 2 labels LDH (`[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?`), ≤ 253 caractères, insensible à la casse.
  - `./install.sh wizard validate` : lit `MAIL_DOMAIN MAIL_HOSTNAME ADMIN_EMAIL ADMIN_NAME RELAY_HOST RELAY_PORT RELAY_USER RELAY_PASS` dans l'environnement, écrit une ligne JSON `{"ok":true}` ou `{"ok":false,"field":"<domain|hostname|email|name|relay>","error":"<message>"}`, code 0 dans les deux cas. N'écrit rien sur disque.
  - `./install.sh wizard check` : env `MAIL_HOSTNAME` (et `PUBLIC_IP` facultatif, déjà utilisé par `deliverability`) → `{"ip":"…","a":"…","ptr":"…","port25":"ok|closed","disk_free_kb":N}`. Réutilise `public_ip`, `resolve_a`, `resolve_ptr`, `probe_port25`.
  - `main` : nouvelle branche `wizard) shift; cmd_wizard "$@" ;; # interne`.

**Corrections de la relecture (à intégrer) :**
- `wizard validate` lit aussi `ADMIN_EMAIL_PASSWORD` (champ `password` : apostrophe refusée comme dans `env_check`, 12 à 128 caractères) ; tout caractère de contrôle (`[[:cntrl:]]`) dans n'importe quel champ → refus ; longueurs bornées (nom affiché ≤ 100, relais ≤ 255) ; `MAIL_DOMAIN` et `RELAY_HOST` validés par `validate_hostname`. Tests : un `$'\n'` par champ → refus du bon `field`.
- `wizard check` : IP = adresse locale (`ip -4 route get 1.1.1.1`) si publique, sinon `public_ip` ; `PUBLIC_IP` garde la priorité. Fonction pure `pick_public_ip LOCALE DISTANTE` testée (privée → distante ; publique → locale).
- `STALMAIL_WIZARD=1` : `print_summary` n'affiche pas les lignes « Mot de passe… » (test : aucune ligne `Mot de passe` avec `STALMAIL_WIZARD=1`, inchangé sinon).

- [ ] **Step 1 : tests qui échouent** dans `tests/unit.sh`
```bash
t "hostname valide" validate_hostname mail.exemple.fr
t "hostname localhost" validate_hostname localhost
t "hostname un seul label refusé" eq "$(validate_hostname mail >/dev/null; echo $?)" 1
t "hostname avec apostrophe refusé" eq "$(validate_hostname "mail.a'b.fr" >/dev/null; echo $?)" 1
t "hostname avec espace refusé" eq "$(validate_hostname "mail .a.fr" >/dev/null; echo $?)" 1
t "hostname label > 63 refusé" eq "$(validate_hostname "$(printf 'a%.0s' {1..64}).fr" >/dev/null; echo $?)" 1
t "wizard validate ok" eq "$(MAIL_DOMAIN=a.fr MAIL_HOSTNAME=mail.a.fr ADMIN_EMAIL=z@a.fr bash ./install.sh wizard validate)" '{"ok":true}'
t "wizard validate email hors domaine" eq "$(MAIL_DOMAIN=a.fr MAIL_HOSTNAME=mail.a.fr ADMIN_EMAIL=z@b.fr bash ./install.sh wizard validate | jq -r .field)" email
t "wizard validate nom avec apostrophe accepté (typographique)" eq "$(MAIL_DOMAIN=a.fr MAIL_HOSTNAME=mail.a.fr ADMIN_EMAIL=z@a.fr ADMIN_NAME="Zoé O'Brien" bash ./install.sh wizard validate | jq -r .ok)" true
t "wizard validate mot de passe relais avec apostrophe refusé" eq "$(MAIL_DOMAIN=a.fr MAIL_HOSTNAME=mail.a.fr ADMIN_EMAIL=z@a.fr RELAY_HOST=r.fr RELAY_PASS="a'b" bash ./install.sh wizard validate | jq -r .field)" relay
t "wizard validate port relais invalide" eq "$(MAIL_DOMAIN=a.fr MAIL_HOSTNAME=mail.a.fr ADMIN_EMAIL=z@a.fr RELAY_HOST=r.fr RELAY_PORT=x bash ./install.sh wizard validate | jq -r .field)" relay
```
Plus un test de `wizard check` avec `public_ip`, `resolve_a`, `resolve_ptr`, `probe_port25`, `df` remplacés par des fonctions factices (comme les autres tests de `unit.sh`) : JSON attendu `{"ip":"1.2.3.4","a":"1.2.3.4","ptr":"mail.a.fr","port25":"closed","disk_free_kb":5000000}`.

- [ ] **Step 2 :** `bash tests/unit.sh` → les nouveaux tests échouent.
- [ ] **Step 3 : implémenter** `validate_hostname`, `cmd_wizard` (`validate`, `check`) dans `install.sh`. `wizard validate` ne doit jamais appeler `die` pour une saisie invalide (un `die` sortirait sans JSON) : réutiliser les mêmes règles que `env_check`/`check_relay_port` sous forme de tests qui renvoient le message. L'apostrophe du nom affiché est rendue typographique comme dans `configure_env` (donc acceptée).
- [ ] **Step 4 :** `bash tests/unit.sh && shellcheck install.sh` → tout passe.
- [ ] **Step 5 : commit** `feat(install) : sous-commandes wizard validate et check`

### Task 2 : `install.sh` — DNS, construction, bascule ; Caddy de stalmail

**Files :**
- Modify : `install.sh` (`compose`, `cmd_wizard`), `Caddyfile`, `.gitignore`
- Create : `compose.setup.yml`
- Test : `tests/unit.sh`, `tests/stack.sh`

**Interfaces :**
- Consumes : `cmd_wizard` (Tâche 1).
- Produces :
  - `compose()` ajoute `-f docker-compose.yml -f compose.setup.yml` quand `$STALMAIL_DIR/.setup/active` existe (sinon inchangé).
  - `compose.setup.yml` : service `stalmail-web` avec `environment: SETUP_WIZARD: "on"` et le volume `./.setup:/run/stalmail-setup`.
  - `Caddyfile` : snippets `(setup-on)` / `(setup-off)` ; `import setup-{$SETUP_WIZARD:off}` dans le site `https://{$MAIL_HOSTNAME}:{$WEBMAIL_PORT}`, **avant** les autres `handle`. `setup-on` : `handle /setup/api/* { reverse_proxy unix//run/stalmail-setup/setup.sock }`, `handle /setup/* { root * /srv-setup ; uri strip_prefix /setup ; import security-headers ; header Cache-Control no-store ; try_files {path} /index.html ; file_server }`. `setup-off` : `handle /setup/* { respond 404 }`.
  - `dns_record_ok TYPE ATTENDU` (valeurs DNS lues sur stdin, une par ligne) → code 0 si présent : TXT égalité exacte d'une valeur ; MX : un hôte égal (point final ignoré, casse ignorée) ; CNAME : cible égale ou `points_here` vers ce serveur ; A : égal à l'IP.
  - `./install.sh wizard dns` → `{"records":[{"name":"…","type":"MX|TXT|CNAME|A","value":"…","ok":true|false}],"readable":true|false}` ; lit la zone comme `print_dns` (même filtre, même règle port ≠ 443), plus la ligne A du nom d'hôte ; `readable:false` (tous `ok:false`) si l'autorité DNS est illisible.
  - `./install.sh wizard build` : `configure_env` (non interactif, valeurs de l'environnement) puis `compose build stalmail-web` ; sortie texte ligne à ligne.
  - `./install.sh wizard services` : `load_env` puis `services_sync`.
  - `./install.sh wizard detach` : supprime `.setup/active` puis `compose up -d --no-deps --wait stalmail-web`.

**Corrections de la relecture (à intégrer) :**
- Socket dans `.setup/run/setup.sock` ; `compose.setup.yml` monte **seulement** `./.setup/run:/run/stalmail-setup:ro` (vérifier qu'une connexion à un socket sur un montage en lecture seule marche ; sinon `rw`, et le noter).
- `compose()` n'ajoute la surcharge que si `.setup/active` existe **et** que `.setup/server.pid` désigne un processus vivant dont `/proc/<pid>/cmdline` contient `setup/server.py` ; sinon il supprime `.setup/active`. Test unitaire avec un faux `/proc` (chemin injectable `STALMAIL_PROC`).
- `wizard build` reçoit toutes les réponses (dont `ADMIN_EMAIL_PASSWORD`) dans son environnement, comme `install` : sinon `set_default` écrirait un mot de passe généré.
- `wizard detach` supprime aussi le volume `stalmail-setup-caddy-data` (clé du certificat de l'IP).
- `setup-on` ajoute `Cross-Origin-Opener-Policy: same-origin` ; réponses de l'API avec `X-Content-Type-Options: nosniff`.

- [ ] **Step 1 : tests qui échouent.** `unit.sh` : `dns_record_ok` (TXT DKIM identique/différent ; MX avec et sans point final ; CNAME vers l'hôte ; A vers ce serveur) ; `compose` appelle `docker compose … -f compose.setup.yml` seulement si `.setup/active` existe (fausse commande `docker` qui écrit ses arguments). `stack.sh` : avec `SETUP_WIZARD` absent, `GET https://localhost:8444/setup/` → 404 ; avec la surcharge et un petit serveur Python sur le socket qui répond `{"ping":1}`, `GET /setup/api/state` → ce JSON et `GET /setup/` → la page (fichier `/srv-setup/index.html` factice monté pour le test) avec l'en-tête `Content-Security-Policy` du webmail.
- [ ] **Step 2 :** `bash tests/unit.sh` et `bash tests/stack.sh` → échecs attendus.
- [ ] **Step 3 : implémenter** ce qui précède ; `.gitignore` : `.setup/`, `web/dist-setup/`.
- [ ] **Step 4 :** `bash tests/unit.sh && bash tests/stack.sh && shellcheck install.sh` → tout passe ; `bash tests/e2e-install.sh` toujours vert (aucun fichier `.setup/active` → rien ne change).
- [ ] **Step 5 : commit** `feat(install) : wizard dns, build, services, detach ; relais /setup/ dans Caddy`

### Task 3 : `setup/wizard.py` — état, accès, filtrage (logique pure)

**Files :**
- Create : `setup/wizard.py`
- Test : `tests/test_setup.py` (`unittest`, lancé par `python3 -m unittest discover -s tests -p 'test_*.py'`)

**Interfaces :**
- Produces :
  - `STEPS = ("welcome", "domain", "account", "checks", "install", "dns", "done")`
  - `class Gate(code: str, clock=time.monotonic)` : `login(attempt: str, client: str) -> str | None` (jeton ou `None`), `retry_after(client: str) -> int` (secondes, 0 si libre), `check(token: str | None) -> bool`, `last_seen() -> float`. Normalise la saisie (majuscules, sans espaces ni tirets). 5 échecs consécutifs **d'un même groupe d'adresses** (`client_group(ip)` : /24 en IPv4, /64 en IPv6) → blocage de ce groupe seulement, `30 * 2**(n-5)` s, plafonné à 3600 s ; un succès remet son compteur à zéro. Aucun blocage global. Une nouvelle connexion réussie révoque le jeton précédent. Jeton : `secrets.token_urlsafe(32)`.
  - `new_code() -> str` : 10 caractères de `ABCDEFGHJKMNPQRSTVWXYZ23456789`, affiché `XXXXX-XXXXX`.
  - `class State` (dataclass) : `step: str`, `answers: dict`, `log: list[str]`, `error: str | None`, `running: bool`, `switching: bool`. La phase (IP ou nom) ne s'y trouve pas : elle se lit dans `.setup/active`. `State.load(path) -> State` (absent → état neuf), `state.save(path)` (écriture atomique, 0600). `public_view() -> dict` : sans `password` ni `relay_pass` dans `answers`.
  - `advance(state, to: str) -> None` : `ValueError` si `to` n'est pas l'étape suivante de `state.step` ou une étape déjà franchie (retour arrière permis jusqu'à `checks` tant que `install` n'a pas commencé).
  - `redact(line: str, secrets: Iterable[str]) -> str | None` : `None` si la ligne commence par `Mot de passe` ; sinon chaque secret non vide (longueur ≥ 4) remplacé par `••••`.
  - `State.save` n'écrit **jamais** `answers.password` ni `answers.relay_pass` : ils restent en mémoire jusqu'à `.env`. `State.load` d'un état sans ces champs à une étape < `install` revient à `account`.

- [ ] **Step 1 : tests qui échouent** (`tests/test_setup.py`) :
```python
def test_code_alphabet_and_format(self):  # 11 caractères avec le tiret, alphabet sans 0 O 1 I L U
def test_login_normalizes_input(self):    # g.login("abcde abcde") ok pour le code "ABCDE-ABCDE"
def test_lockout_after_five_failures(self):  # 5 échecs de 1.2.3.4 → retry_after == 30, login(bon code) → None pendant le blocage
def test_lockout_is_per_client(self)      # 1.2.3.4 bloqué ; 5.6.7.8 se connecte ; 1.2.3.99 (même /24) bloqué
def test_state_file_never_has_secrets(self)  # save avec password et relay_pass → absents du fichier ; load → étape account
def test_lockout_grows_and_caps(self):    # 6e échec → 60 ; … plafonné à 3600
def test_second_login_revokes_first(self): # t1, t2 = login, login → check(t1) False, check(t2) True
def test_check_rejects_none_and_garbage(self)
def test_state_roundtrip_mode_0600(self)  # save/load ; stat & 0o777 == 0o600
def test_public_view_hides_secrets(self)  # answers password et relay_pass absents
def test_advance_rejects_skipping(self)   # welcome → checks : ValueError
def test_advance_back_blocked_after_install(self)
def test_redact_password_line_dropped(self)  # "Mot de passe (affiché…) : x" → None
def test_redact_replaces_secret(self)     # "relay p4ssw0rd ok" → "relay •••• ok"
```
Le temps est injecté (`clock`) : aucun `sleep` dans les tests.
- [ ] **Step 2 :** `python3 -m unittest discover -s tests -p 'test_*.py'` → échecs.
- [ ] **Step 3 : implémenter** `setup/wizard.py`.
- [ ] **Step 4 :** la même commande → tout passe.
- [ ] **Step 5 : commit** `feat(setup) : état, code d'accès et filtrage des secrets`

### Task 4 : `setup/server.py` — API HTTP sur socket Unix

**Files :**
- Create : `setup/server.py`
- Test : `tests/test_setup.py`, `tests/fixtures/fake-install.sh` (faux `install.sh` scriptable par variables d'environnement)

**Interfaces :**
- Consumes : `Gate`, `State`, `advance`, `redact`, `new_code` (Tâche 3) ; `install.sh wizard validate|check|build|dns|services|detach` et `install.sh install` (Tâches 1-2).
- Produces : `python3 setup/server.py --dir STALMAIL_DIR --socket PATH --public-ip IP` ; code d'accès lu dans l'env `STALMAIL_SETUP_CODE` (jamais en argument) ; chemin de `install.sh` = `STALMAIL_DIR/install.sh` (les tests pointent `--dir` vers un dossier contenant le faux script). Serveur `socketserver.ThreadingUnixStreamServer` + `http.server.BaseHTTPRequestHandler`, socket créé en 0600.

API (préfixe `/setup/api`, réponses JSON, `Cache-Control: no-store`) :

| Méthode, chemin | Corps | Effet / réponse |
|---|---|---|
| `POST /login` | `{"code"}` | 204 + cookie ; 401 `{"error"}` ; 429 `{"error","retryAfter"}` |
| `GET /state` | — | `State.public_view()` + `{"ip","hostname"}` |
| `POST /domain` | `{"domain","hostname"}` | `wizard validate` puis `wizard check` ; A ≠ IP → 409 `{"error","a","ip"}` (l'écran explique quoi créer) ; sinon étape `account` |
| `POST /account` | `{"name","email","password"\|null}` | `password` null → généré (`secrets.token_urlsafe(18)`) ; choisi : ≥ 12 caractères sinon 400 ; étape `checks` |
| `POST /checks` | — | `wizard check` → `{"port25","ptr","a","diskOk"}` ; `diskOk` faux → 409 |
| `POST /relay` | `{"host","port","user","pass"}` | `wizard validate` ; mémorisé ; vide = pas de relais |
| `POST /install` | — | étape `install`, lance le fil d'installation (ci-dessous) ; 409 si déjà en cours |
| `GET /dns` | — | `wizard dns` ; puis `wizard services` si un enregistrement mta-sts/autoconfig vient de passer à `ok` |
| `GET /summary` | — | `{"webmail","email","password","checks","dnsMissing"}` ; mot de passe lu dans `.env` (`ADMIN_EMAIL_PASSWORD`) |
| `POST /finish` | — | étape `done` : écrit `.setup/done`, supprime `state.json`, `wizard detach` (ou suppression du Caddy temporaire en phase `ip`), puis arrêt du serveur |

Règles communes : toute route sauf `/login` exige une session (`401` sinon) ; `Host` ∉ {IP, `answers.hostname`} → 421 ; `POST` sans `Content-Type: application/json` → 415 ; `Origin` ≠ `https://<Host>` → 403 ; corps > 16 Kio → 413 ; chemin inconnu → 404. Sous-processus : `subprocess.run([...], env=…, stdin=DEVNULL, capture_output=True, timeout=…)`, jamais `shell=True`, secrets dans `env`.

Fil d'installation (un seul à la fois, `state.running`) : `wizard build` (phase `ip`, journal visible) → `touch .setup/active` → `docker rm -f stalmail-setup-caddy` → `phase = "name"` → `install.sh install` (env : réponses + `STALMAIL_ASSUME_YES=1`) → étape `dns`. Chaque ligne passe par `redact` (secrets = réponses + valeurs de `.env` relues) avant `state.log` (500 dernières lignes) et `state.save`. Échec : `state.error` = dernière ligne `Erreur : …`, `running=False`, étape inchangée ; si le message vient du refus du mot de passe (`mot de passe refusé par le serveur`) → étape `account` avec ce message.

Inactivité : 2 h sans `POST` authentifié et `running` faux, ou 24 h depuis le lancement, ou 2 h depuis l'arrivée à `dns` → arrêt. Étape < `dns` : nettoyage **sans** `.setup/done` ni suppression de `state.json` (reprise possible). Étape ≥ `dns` : nettoyage complet, comme `/finish`.

**Corrections de la relecture (à intégrer, priment sur le tableau ci-dessus en cas d'écart) :**
- **Bascule (C1)** : le fil pose `switching = True` et le sauve, attend qu'un `GET /state` l'ait servi (10 s au plus), vérifie ports et disque, **puis** `touch .setup/active` et `docker rm -f stalmail-setup-caddy`. `GET /state` expose `switching` et `hostname`.
- **Client** : `client` = première adresse de `X-Forwarded-For` (posé par Caddy, seul client du socket ; vérifier que Caddy écrase la valeur reçue du navigateur).
- **Hôte** : `--site HÔTE` (IP ou nom de secours) passé par `cmd_setup_web` ; hôtes permis = {site, `answers.hostname`}, comparés sans le port ; `Origin` = `https://` + `Host` exact ; mêmes contrôles sur `/login`.
- **CSRF** : `POST` sans `Origin` → 403 ; `Sec-Fetch-Site` présent ≠ `same-origin` → 403.
- **Routes liées à l'étape** : chaque route vérifie `state.step` (409 sinon) ; à partir de `dns`, seules `GET /state`, `GET /dns`, `POST /dns/refresh`, `GET /summary`, `POST /done`, `POST /finish` répondent. `GET /dns` ne fait que lire (cache 15 s) ; `POST /dns/refresh` relit le DNS et lance `wizard services` si mta-sts/autoconfig vient de passer à `ok`. `POST /done` : `dns → done`.
- **Verrous** : `state_lock` pour toute transition ; `install_lock` sérialise tous les appels à `install.sh`. Deux `POST /install` simultanés → un 202, un 409.
- **Sous-processus** : `build` et `install` par `Popen(stdout=PIPE, stderr=STDOUT)`, lus ligne à ligne (progression en direct) ; env avec `STALMAIL_WIZARD=1` et sans `STALMAIL_SETUP_CODE` (retiré d'`os.environ` à la lecture).
- **Échecs** : un échec de configuration (`wizard validate` ou message d'`install.sh` sur un champ) ramène à l'écran fautif, pas seulement le refus zxcvbn.
- **HTTP** : `address_string` et `log_message` redéfinis (ni corps ni cookie journalisés) ; `Content-Length` exigé (411) ; `Transfer-Encoding` → 400 ; délai de lecture 10 s ; socket périmé supprimé avant `bind`.
- **`/finish`** : répond 204 d'abord, nettoie ensuite (le nettoyage recrée le Caddy qui porte la réponse) ; supprime aussi le volume `stalmail-setup-caddy-data`.
- **`/summary`** : `checks` = `wizard check` (port 25, A, PTR).

- [ ] **Step 1 : tests qui échouent** — serveur démarré dans un fil sur un socket temporaire, client `http.client` sur socket Unix :
```python
def test_requires_session(self)            # GET /state sans cookie → 401
def test_post_without_origin_403(self)
def test_sec_fetch_site_cross_403(self)
def test_login_checks_host(self)           # 421
def test_fallback_site_host_allowed(self)  # --site mail.a.fr : Host mail.a.fr:443 accepté avant l'écran 2
def test_routes_locked_after_dns(self)     # /relay et /install → 409 à l'étape dns
def test_concurrent_install_one_wins(self) # 202 et 409
def test_switching_served_before_cut(self) # le faux docker rm n'est appelé qu'après un GET /state montrant switching
def test_polling_does_not_extend_life(self) # GET /state toutes les « 2 s » d'horloge injectée : arrêt à 2 h
def test_auto_stop_after_dns_full_cleanup(self)
def test_code_not_in_child_env(self)       # le faux install.sh écrit son env : pas de STALMAIL_SETUP_CODE
def test_login_sets_strict_cookie(self)    # Set-Cookie contient __Host-stalmail-setup, Secure, HttpOnly, SameSite=Strict, Path=/
def test_bad_host_421(self)
def test_post_without_json_415(self)
def test_cross_origin_403(self)            # Origin: https://evil.example
def test_body_too_large_413(self)
def test_domain_a_mismatch_409(self)       # faux check : a=9.9.9.9
def test_cannot_install_before_checks(self)  # 409
def test_install_log_redacted(self)        # le faux install.sh affiche le mot de passe et « Mot de passe … » → absents de /state et de state.json
def test_secrets_not_in_argv(self)         # le faux install.sh écrit "$@" : aucun secret
def test_install_password_refused_returns_to_account(self)
def test_state_after_relogin_during_install(self)  # nouvelle connexion pendant running → log et step intacts
def test_finish_cleans_up(self)            # 204 reçu avant le detach ; state.json supprimé, .setup/done présent, faux detach appelé, serveur arrêté
def test_idle_shutdown_keeps_state(self)   # horloge injectée : 2 h → nettoyage, state.json conservé
```
- [ ] **Step 2 :** `python3 -m unittest discover -s tests -p 'test_*.py'` → échecs.
- [ ] **Step 3 : implémenter** `setup/server.py`.
- [ ] **Step 4 :** tests verts.
- [ ] **Step 5 : commit** `feat(setup) : serveur de l'assistant (API, installation, arrêt)`

### Task 5 : `./install.sh setup-web` et le Caddy temporaire

**Files :**
- Create : `setup/Caddyfile`
- Modify : `install.sh` (`cmd_setup_web`, `main`, ligne d'usage)
- Test : `tests/unit.sh`

**Interfaces :**
- Consumes : `setup/server.py` (Tâche 4), `compose.setup.yml` (Tâche 2).
- Produces : `./install.sh setup-web` (commande publique, root). Env facultatifs : `STALMAIL_SETUP_HOSTNAME` (secours : nom à la place de l'IP), `STALMAIL_SETUP_IMAGE` (image du Caddy temporaire), `SETUP_TLS` (`ip` par défaut, `name` en secours, `internal` pour les tests), `PUBLIC_IP`.

`setup/Caddyfile` : global `{ default_sni {$SETUP_SITE} }` ; snippets `setup-tls-ip` (`tls { issuer acme { profile shortlived } }`), `setup-tls-name` (rien), `setup-tls-internal` (`tls internal`) ; `http://{$SETUP_SITE}` → redirection https ; `https://{$SETUP_SITE}` : `import setup-tls-{$SETUP_TLS}`, `header -Server`, mêmes en-têtes de sécurité que le webmail (CSP comprise), `/setup/api/*` → `reverse_proxy unix//run/stalmail-setup/setup.sock`, `/setup/*` → fichiers de `/srv-setup` (comme Tâche 2), `/` → `redir /setup/ 302`, le reste → 404. Pas de HSTS.

`cmd_setup_web` :
1. Déjà installé (`.setup/done`, ou `.env` présent sans `.setup/state.json`) → message « stalmail est déjà installé sur ce serveur : https://<nom>/ » et sortie 0.
2. `check_deps`. Crée `.setup/` (0700). Code = `python3 -c` de `wizard.new_code()`, passé au serveur par env.
3. Arrête un serveur précédent (fichier `.setup/server.pid`, seulement si `/proc/<pid>/cmdline` contient `setup/server.py`) et lance `setsid python3 setup/server.py … >>.setup/server.log 2>&1 &` (survit à la fermeture du terminal).
4. Phase `ip` (pas d'`.setup/active`) : `docker rm -f stalmail-setup-caddy`, puis `docker run -d --name stalmail-setup-caddy -p 80:80 -p 443:443 --restart no -v "$STALMAIL_DIR/.setup/run:/run/stalmail-setup:ro" -v "$STALMAIL_DIR/setup/Caddyfile:/etc/caddy/Caddyfile:ro" -v stalmail-setup-caddy-data:/data -e SETUP_SITE -e SETUP_TLS "$image"` ; image = `STALMAIL_SETUP_IMAGE` (tests), sinon **construite depuis l'arbre vérifié** : `docker build -t stalmail-web:$(cat VERSION) .` (progression affichée ; jamais de tirage ghcr par étiquette — écart assumé à la spec §6.1 pour la sécurité ; la construction sert ensuite au cache de `cmd_install`). `setup/Caddyfile` : `admin off` dans les options globales. IP : `wizard check`/`pick_public_ip`, affichée dans le terminal ; arrêt si adresse locale publique et ipify diffèrent sans `PUBLIC_IP`. Attend 90 s au plus `curl -fsS https://<site>/setup/` (CA du système ; `-k` seulement si `SETUP_TLS=internal`). Échec → arrête tout, affiche les dernières lignes d'erreur ACME du conteneur et la commande de secours `curl -fsSL https://raw.githubusercontent.com/kkzakaria/stalmail/main/setup.sh | bash -s -- --hostname mail.votre-domaine.fr`, code 1.
   Secours (`STALMAIL_SETUP_HOSTNAME`) : refus si `resolve_a` ≠ IP publique, en expliquant l'enregistrement A à créer.
   Serveur lancé avec `--site <IP ou nom de secours>` et `--socket .setup/run/setup.sock`.
5. Phase `name` (état existant après la bascule, stalmail en service) : `touch .setup/active`, `compose up -d --no-deps --wait stalmail-web`, adresse `https://<nom>/setup/`.
6. Affiche l'adresse et le code, encadrés, et « gardez ce code pour vous ».

- [ ] **Step 1 : tests qui échouent** (`unit.sh`, `docker`, `curl`, `python3`, `setsid` factices) : déjà installé → message et code 0 sans lancer docker ; phase `ip` → `docker build` puis `docker run` avec `-p 80:80 -p 443:443`, sans `--network host`, montage `.setup/run` en `:ro` ; phase `name` → pas de Caddy temporaire, `compose up` avec la surcharge ; `setup_web_cert_timeout` → code 1, commande de secours affichée, conteneur supprimé ; le code n'apparaît dans aucun argument de `docker` ni de `python3`.
- [ ] **Step 2 :** `bash tests/unit.sh` → échecs.
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 :** `bash tests/unit.sh && shellcheck install.sh` → vert.
- [ ] **Step 5 : commit** `feat(install) : setup-web et Caddy temporaire (certificat pour l'IP)`

### Task 6 : `setup.sh` — la ligne copiée-collée

**Files :**
- Create : `setup.sh`
- Test : `tests/unit.sh` (source `setup.sh` avec `STALMAIL_SETUP_SOURCED=1`)

**Interfaces :**
- Consumes : `./install.sh setup-web` (Tâche 5).
- Produces : `curl -fsSL https://raw.githubusercontent.com/kkzakaria/stalmail/main/setup.sh | bash` (option `-s -- --hostname NOM`). Variable de test unique : `STALMAIL_SETUP_REPO` (URL ou chemin du dépôt à cloner, défaut GitHub). Fonctions : `os_supported ID VERSION_ID` (code 0/1), `docker_repo_line ID CODENAME ARCH`, `latest_tag` (lit `git tag -l`, réutilise la règle de `latest_version`), `SIGNERS` (heredoc identique à `release-signers`).

**Corrections de la relecture (à intégrer) :** paquets + `openssh-client` ; `DEBIAN_FRONTEND=noninteractive` ; empreinte de la clé du dépôt Docker vérifiée (`9DC8 5822 9FC7 DD38 854A  E2D8 8D81 803C 0EBF CD88`) avant installation ; fonction `fetch_verified REPO DIR` (clone/fetch, `latest_tag`, refus < 1.4.0, `verify-tag` avec `SIGNERS`, contrôle `for-each-ref %(tag)` du nom, `checkout`) ; tests avec `STALMAIL_SETUP_REPO` local : étiquette non signée, signée par une autre clé, signée puis renommée, < 1.4.0 → arrêt **avant** `checkout`. README : voie vérifiable (clone, `git verify-tag`, puis `bash setup.sh`).

Déroulé de `main` : root exigé (sinon message avec la même ligne précédée de `sudo`) ; `/etc/os-release` → `os_supported` ; `apt-get install` de `ca-certificates curl gnupg jq git openssl python3 openssh-client` ; dépôt Docker officiel (clé dans `/etc/apt/keyrings/docker.asc`, `docker-ce docker-ce-cli containerd.io docker-compose-plugin`) si `docker compose version` absent ou < 2.17 ; clone de `https://github.com/kkzakaria/stalmail.git` dans `/opt/stalmail` (déjà là → `git fetch --tags`) ; `latest_tag` ; vérification de signature avec `SIGNERS` (même commande que `verify_release_tag`) sinon arrêt ; `git checkout -q <tag>` ; `STALMAIL_SETUP_HOSTNAME=… ./install.sh setup-web`. Tout le script est dans des fonctions ; dernière ligne `[[ ${STALMAIL_SETUP_SOURCED:-} == 1 ]] || main "$@"`.

- [ ] **Step 1 : tests qui échouent :** `os_supported` (ubuntu 22.04/24.04/26.04, debian 12/13 → 0 ; ubuntu 20.04, debian 11, fedora 41 → 1) ; `docker_repo_line debian bookworm amd64` exact ; `latest_tag` ignore `v1.4.0-rc1` ; **`SIGNERS` == contenu de `release-signers`** ; la dernière ligne non vide du fichier est l'appel de `main`.
- [ ] **Step 2 → 4 :** échec, implémentation, `bash tests/unit.sh && shellcheck setup.sh` vert ; ajouter `setup.sh` à la commande ShellCheck de `.github/workflows/install.yml`.
- [ ] **Step 5 : commit** `feat : setup.sh, installation en une ligne`

### Task 7 : interface web de l'assistant

**Files :**
- Create : `web/setup.html`, `web/vite.setup.config.ts` (base `/setup/`, sortie `dist-setup`, entrée `setup.html`), `web/src/setup/main.tsx`, `web/src/setup/SetupApp.tsx`, `web/src/setup/screens/*.tsx` (un fichier par écran), `web/src/setup/api.ts`, `web/src/setup/steps.ts`, `web/src/setup/setup.css`
- Modify : `web/package.json` (`build` : `… && vite build --config vite.setup.config.ts`), `Dockerfile` (copie de `/src/web/dist-setup/` vers `/srv-setup/`)
- Test : `web/src/setup/steps.test.ts`, `web/src/setup/api.test.ts`

**Interfaces :**
- Consumes : l'API de la Tâche 4 (chemins et corps exacts).
- Produces : `steps.ts` : `progress(step): number` (0-100), `nextLabel(step)`, `codeInput(raw): string` (met en forme `XXXXX-XXXXX` pendant la saisie) ; `api.ts` : `call<T>(method, path, body?) : Promise<T>`, toujours `credentials: 'same-origin'` et `Content-Type: application/json`, lève `ApiError {status, error, retryAfter?}` ; 401 → retour à l'écran du code.

Écrans (spec §6.4) : un titre, une question, un bouton « Continuer » désactivé tant que la vérification n'est pas passée, barre de progression. Écran 2 : 409 → encadré « Créez chez votre fournisseur de domaine : `<nom>` A `<ip>` » et bouton « Vérifier à nouveau ». Écran 4 : port 25 fermé → deux voies (lien d'aide Hetzner, formulaire de relais) et « Continuer sans relais ». Écran 5 : journal défilant (interrogation de `/state` toutes les 2 s) ; dès `switching`, la page affiche « Passage sur https://<nom>/setup/ — si rien ne change dans 5 minutes, relancez la ligne dans le terminal », sonde le nom par une image (`new Image().src = 'https://<nom>/setup/<fichier statique>?' + Date.now()`, permis par `img-src https:` ; pas de `fetch` : `connect-src 'self'`), puis `location.assign`. CSP inchangée. Écran 6 : « Rafraîchir » → `POST /dns/refresh`. Écran 6 → 7 : `POST /done`. Une coupure de connexion après `POST /finish` est traitée comme un succès. Écran 6 : liste avec ✓ / « à faire », bouton copier, « Terminer » toujours actif. Écran 7 : lien du webmail, adresse, mot de passe avec bouton copier, ce qui reste à faire, « Fermer l'assistant » (`POST /finish`). Pas de `localStorage` ni `sessionStorage` (rien de secret côté navigateur hors cookie). Polices et couleurs du webmail (`@fontsource-variable/onest`, variables CSS de `mail.css` recopiées dans `setup.css`, pas l'import de `mail.css`).

- [ ] **Step 1 : tests qui échouent** : `progress('welcome') == 0`, `progress('done') == 100`, croissant ; `codeInput('abcdeab') == 'ABCDE-AB'` (majuscules, tiret après 5 caractères, espaces retirés) ; `api.call` lève `ApiError` avec `retryAfter` sur 429 ; envoie `Content-Type: application/json`.
- [ ] **Step 2 :** `cd web && npx vitest run src/setup` → échecs.
- [ ] **Step 3 : implémenter.**
- [ ] **Step 4 :** `cd web && npm run build && npx vitest run` → vert ; `ls dist-setup/index.html` ; aucune chaîne `localStorage` dans `src/setup`.
- [ ] **Step 5 : commit** `feat(web) : interface de l'assistant d'installation`

### Task 8 : bout en bout, CI, documentation, version 1.4.0

**Files :**
- Create : `tests/e2e-setup.sh`
- Modify : `.github/workflows/install.yml` (job `setup` : `python3 -m unittest …` puis `bash tests/e2e-setup.sh`), `README.md` (section « Installation en une ligne » en tête, prérequis : serveur Ubuntu/Debian, ports 80/443/25 entrants, accès sortant à github.com, ghcr.io, download.docker.com, acme-v02.api.letsencrypt.org), `CHANGELOG.md` (`[1.4.0]`, non datée), `VERSION`, `web/package.json`, `web/package-lock.json` → 1.4.0

`tests/e2e-setup.sh` (copie du dépôt comme `e2e-install.sh`, projet `stalmail-e2e-setup`, image construite localement, `SETUP_TLS=internal`, `PUBLIC_IP=127.0.0.1`, hostname `localhost`, domaine `example.test`) — parcours entier par `curl -k` avec cookie :
- `setup-web` affiche une adresse et un code ; `GET /setup/api/state` sans cookie → 401 ; 5 mauvais codes → 429, puis attente de 30 s avant le bon code ;
- connexion, domaine, compte (mot de passe généré), vérifications, installation ; attente de `step == "dns"` (10 min max) ; après la bascule, même parcours sur `https://localhost/setup/` avec le même code ;
- « reprise après arrêt » : `kill` du serveur à l'écran 6, `./install.sh setup-web` → nouvelle adresse `https://localhost/setup/`, nouveau code, `step == "dns"` conservé ;
- `/summary` contient le mot de passe de `.env` ; connexion OAuth du compte réussie (`oauth_login_ok`) ;
- `/finish` → `stalmail-setup-caddy` absent, `.setup/state.json` absent, `.setup/done` présent, `GET https://localhost/setup/` → 404, aucun processus `server.py` ;
- `grep -r` du mot de passe, de `STALWART_ADMIN`, d'un `RELAY_PASS` de test, du code et du jeton dans `.setup/` → rien ; `GET https://localhost/setup/api/state` → 404 ; volume `stalmail-setup-caddy-data` absent ; `./install.sh setup-web` → « déjà installé » ;
- `./install.sh status` sans erreur.

- [ ] **Step 1 :** écrire `tests/e2e-setup.sh` ; le lancer → doit passer sur la branche (sinon corriger la tâche fautive).
- [ ] **Step 2 :** CI, README, CHANGELOG, versions ; `bash tests/unit.sh`, `bash tests/stack.sh`, `bash tests/e2e-install.sh`, `bash tests/e2e-migrate.sh`, `bash tests/e2e-web.sh`, `bash tests/e2e-setup.sh`, `cd web && npm run build && npx vitest run` → tout vert.
- [ ] **Step 3 : commit** `feat : assistant d'installation web (1.4.0)`

### Task 9 : essai réel sur le serveur jetable (contrôleur, avec l'utilisateur)

Pas de code. Sur `root@203.0.113.10` (Hetzner, Ubuntu 26.04), après accord de l'utilisateur et avec un sous-domaine de test qu'il fournit :
- [ ] Réinstaller le système du serveur (console Hetzner, par l'utilisateur) pour repartir d'un serveur vierge.
- [ ] Copier la branche sur le serveur (le dépôt est encore privé) et lancer `bash setup.sh` avec `STALMAIL_SETUP_REPO` pointant vers cette copie (la signature de l'étiquette de test se fait avec une clé jetable ajoutée à `SIGNERS` dans la copie seulement).
- [ ] Parcourir les 7 écrans dans un vrai navigateur : aucune alerte de certificat sur l'IP, bascule vers le nom, envoi et réception d'un message.
- [ ] Noter les écarts ; les corriger avant la PR.

- [ ] Vérifier sur le vrai navigateur que la sonde par image fonctionne sous la CSP, et que Caddy écrase un `X-Forwarded-For` envoyé par le client.
- [ ] La clé jetable de test n'est jamais commitée.

Publication (hors plan, accord explicite requis à chaque fois) : PR, fusion et étiquette `v1.4.0` **dans la foulée** (sinon `setup.sh` sur `main` viserait 1.3.0, refusée par le plancher), protection de `main`, **passage du dépôt en public** (le paquet ghcr n'est plus nécessaire à l'assistant).
