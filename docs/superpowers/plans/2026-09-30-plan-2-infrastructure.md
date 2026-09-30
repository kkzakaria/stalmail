# Plan 2 — Infrastructure et `install.sh` — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Une commande (`git clone … && cd stalmail && ./install.sh`) installe Stalwart + le frontal Caddy de stalmail-web, configure Stalwart par son API, affiche le DNS et diagnostique la délivrabilité ; `status`, `backup` et `upgrade` complètent l'exploitation.

**Architecture:** Un seul script bash `install.sh`, sourçable (fonctions pures testées par `tests/unit.sh`, sans framework), qui pilote `docker compose` (projet `stalmail` : `stalwart` + `stalmail-web` = Caddy + page provisoire) et l'API d'administration Stalwart (`POST /jmap/`, joignable sur `127.0.0.1` uniquement). Les secrets ne passent jamais en argument de processus (netrc temporaire, stdin, variables d'environnement de `jq`). Un test de bout en bout (`tests/e2e-install.sh`) installe réellement en mode `localhost`, dans une copie du dépôt et un projet compose isolé.

**Tech Stack:** bash 5, Docker Compose v2, Stalwart `v0.16.24`, Caddy `2.11.4`, alpine `3.22` (sauvegardes), curl, jq, openssl, awk (mawk/gawk), ShellCheck, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-09-30-stalmail-design.md` (rév. 3) — §3, §4, §8.4, §9, §10. Preuves : `spikes/FINDINGS.md`. Le plan 1 est historique : ne pas s'en servir comme référence.

## Écarts à la spec (à valider par l'utilisateur avant exécution ; la tâche 6 met la spec à jour)

1. **API Stalwart publiée sur `127.0.0.1:${STALWART_API_PORT:-18080}`** (loopback uniquement) pour qu'`install.sh` l'atteigne sans passer par Caddy ni par un conteneur jetable. La spec §4.1 dit « jamais publié » ; l'intention (rien d'exposé publiquement) est conservée.
2. **Port 587 non publié** : Stalwart n'a pas de listener 587 par défaut (constaté : 25, 465, 993, 995, 4190, 443, 8080). La soumission se fait en 465 (TLS implicite, RFC 8314), déjà annoncé par l'enregistrement SRV `_submissions._tcp`.
3. **`stalmail-web` construit localement** depuis le dépôt cloné (`build: .`), et `upgrade` = `git checkout v<version>` + rebuild. La publication GHCR (§4.1, §9.3) est reportée au plan 4 : le dépôt et donc l'image sont privés, un `docker pull` anonyme échouerait chez l'utilisateur.
4. **La sauvegarde inclut le volume de configuration** (`/etc/stalwart`, qui contient la config générée au bootstrap) en plus du volume de données et de `.env` (§10 ne cite que les données).
5. **Nouvelles clés `.env`** : `ADMIN_EMAIL_PASSWORD` (mot de passe du premier utilisateur, déjà prévu par §4.5.3 sans nom), `STALWART_API_PORT`, `TLS_MODE` (`auto` | `internal`), `ACME_DIRECTORY` (Let's Encrypt prod par défaut ; staging possible).
6. **Page provisoire** : le webmail n'existe pas encore (plans 3–4) ; Caddy sert `site/index.html`. Le plan 3 remplacera `site/` par le build Vite.

## Global Constraints

- Image Stalwart : `stalwartlabs/stalwart:v0.16.24@sha256:ec011be228596e37e65f41aab17deed573859614430472f7eeb42178c50d87b7`.
- Image Caddy : `caddy:2.11.4@sha256:0c994536bddb66445885237f1a5dcc1916bccea922661c76b4e9fc24061f9b52`.
- Image des sauvegardes : `alpine:3.22@sha256:5291449c3df73caf6ed85e649dec1b9e818b39a5d8c871e97afc13e9cd5e8fa8`.
- API d'administration : `POST /jmap/`, `using: ["urn:ietf:params:jmap:core","urn:stalwart:jmap"]` ; auth Basic via `--netrc-file` temporaire.
- `/api/auth` renvoie `client_code` (snake_case) ; échec = HTTP 200 `{"type":"failure"}`.
- Instance neuve = mode bootstrap : `x:Bootstrap/set` puis **recréation** du conteneur (`up -d --force-recreate`, jamais `restart`).
- Ordre imposé du bootstrap (§4.5.5) : réponse brute persistée (`0600`) → `STALWART_ADMIN` écrit (atomique) → `STALWART_RECOVERY_ADMIN` vidé → recréation → contrôle 200/401 → suppression de la réponse → affichage unique du secret.
- Aucun secret en argument de processus : netrc temporaire, `--data @-`, `env.X` dans `jq`.
- `.env` : `0600`, valeurs entre apostrophes (littérales pour Compose) ; l'apostrophe est refusée dans une valeur.
- `ADMIN_EMAIL` : domaine = `MAIL_DOMAIN`, partie locale ≠ `admin`.
- Ports publics : 25, 465, 993, 4190 (Stalwart), 80 + `WEBMAIL_PORT` (Caddy), `ADMIN_PORT` → 443 de Stalwart.
- DNS affiché : MX, SPF (×2), DKIM (×2), DMARC, A — rien d'autre.
- Tous les messages utilisateur en français.
- `shellcheck install.sh tests/*.sh` sans avertissement.
- Dépendance système nécessitant sudo : **ShellCheck** (`sudo apt install shellcheck`) — à demander à l'utilisateur, ne pas contourner.

## Review Focus

- **Relais avec mot de passe contenant `$`, `#`, espaces** : `.env` doit le conserver littéralement et Compose ne doit pas l'interpréter — test `env_set`/`env_get` dans la tâche 1.
- **Interruption juste après l'appel `x:Bootstrap/set`** : la relance reprend depuis `.bootstrap-response.json` et aboutit — test de reprise dans la tâche 3.
- **Relance d'`install.sh` sur une installation qui tourne** : pas d'échec « port déjà utilisé », aucune création en double — test d'idempotence dans la tâche 3.
- **Échec d'une mise à jour** : données, `.env`, version et commit reviennent à l'état d'avant — test de rollback dans la tâche 5.
- **`WEBMAIL_PORT` différent de 443** : redirections HTTP → HTTPS et origine OAuth portent le port — test de la pile sur le port 8444 (tâche 2) et test unitaire `webmail_origin` (tâche 1).

---

## Structure des fichiers

| Fichier | Rôle |
|---|---|
| `install.sh` | Point d'entrée unique : `install` (défaut), `status`, `backup`, `upgrade <version>` ; sourçable. |
| `docker-compose.yml` | Projet `stalmail` : `stalwart` + `stalmail-web`, volumes, healthchecks, logs. |
| `Dockerfile` | Image `stalmail-web` = Caddy + `Caddyfile` + `site/`. |
| `Caddyfile` | Port 80 (ACME relayé, redirection), `WEBMAIL_PORT` (proxy Stalwart, SPA, en-têtes). |
| `site/index.html`, `site/assets/app.css` | Page provisoire (remplacée au plan 3). |
| `VERSION` | Version du produit (`0.1.0`), lue par `install.sh`. |
| `CHANGELOG.md` | Notes de version, section « Migration » lue par `upgrade`. |
| `tests/unit.sh` | Tests des fonctions pures d'`install.sh`. |
| `tests/stack.sh` | Test de la pile compose (Caddy/Stalwart) sans `install.sh`. |
| `tests/e2e-install.sh` | Test de bout en bout d'`install.sh`. |
| `.github/workflows/install.yml` | CI : ShellCheck, unit, stack, e2e. |
| `README.md` | Installation, DNS, sauvegardes, récupération, RGPD. |

---

### Task 1: Squelette d'`install.sh` et fonctions pures

**Files:**
- Create: `install.sh`
- Create: `tests/unit.sh`

**Interfaces:**
- Produces (dans `install.sh`, utilisées par les tâches suivantes) :
  - `die MSG` (stderr, exit 1), `warn MSG` (stderr), `info MSG` (stdout)
  - `derive_domain HOST` → domaine (`mail.a.fr` → `a.fr` ; 2 labels ou moins : inchangé)
  - `validate_admin_email EMAIL DOMAIN` → 0, ou 1 avec le message d'erreur sur stdout
  - `webmail_origin HOST PORT` → `https://HOST` si `PORT=443`, sinon `https://HOST:PORT`
  - `env_get KEY [FILE]` → valeur sans apostrophes (vide si absente) ; `env_set KEY VALUE [FILE]` (atomique, `0600`)
  - `filter_dns_zone` (stdin zone BIND → stdout lignes `NOM TYPE VALEUR`)
  - `stalwart_version_in` (stdin compose → `vX.Y.Z`), `minor_of vX.Y.Z` → `X.Y`, `stalwart_upgrade_allowed CUR TGT` → 0 si même majeure et mineure `+0` ou `+1`
  - `changelog_between FILE FROM TO` → sections `## [X.Y.Z]` avec `FROM < X.Y.Z ≤ TO`
  - `deliverability_report PORT25(ok|closed) PUBLIC_IP A_IP PTR HOST` → messages ✓ / Attention
  - variables : `PROJECT` (`${COMPOSE_PROJECT_NAME:-stalmail}`), `ENV_FILE` (`${ENV_FILE:-.env}`), tableau `TMPFILES` nettoyé à la sortie

- [ ] **Step 1: Écrire les tests (`tests/unit.sh`)**

```bash
#!/usr/bin/env bash
# Tests des fonctions pures d'install.sh. Usage : bash tests/unit.sh
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
# shellcheck source=../install.sh
source "$ROOT/install.sh"
set +e

PASS=0 FAIL=0
t() {
  local name=$1; shift
  if "$@"; then echo "ok - $name"; PASS=$((PASS + 1)); else echo "not ok - $name"; FAIL=$((FAIL + 1)); fi
}
eq() { [[ $1 == "$2" ]] || { printf '    obtenu : %q\n    attendu : %q\n' "$1" "$2"; return 1; }; }

# derive_domain
t "derive_domain retire le premier label" eq "$(derive_domain mail.exemple.fr)" "exemple.fr"
t "derive_domain garde un domaine à 2 labels" eq "$(derive_domain exemple.fr)" "exemple.fr"
t "derive_domain garde localhost" eq "$(derive_domain localhost)" "localhost"

# validate_admin_email
t "email valide sur le domaine" validate_admin_email alice@exemple.fr exemple.fr
t "email refusé hors domaine" eq "$(validate_admin_email alice@autre.fr exemple.fr; echo "rc=$?")" \
  "ADMIN_EMAIL doit être sur le domaine exemple.fr (reçu : alice@autre.fr)
rc=1"
t "partie locale admin refusée" eq "$(validate_admin_email Admin@exemple.fr exemple.fr >/dev/null; echo $?)" "1"
t "email mal formé refusé" eq "$(validate_admin_email pas-un-email exemple.fr >/dev/null; echo $?)" "1"

# webmail_origin
t "origine sans :443" eq "$(webmail_origin mail.a.fr 443)" "https://mail.a.fr"
t "origine avec port non standard" eq "$(webmail_origin mail.a.fr 8444)" "https://mail.a.fr:8444"

# env_set / env_get (Review Focus : caractères spéciaux)
tmpd=$(mktemp -d); f="$tmpd/.env"
env_set RELAY_PASS 'p$a ss#1 "q"' "$f"
env_set B x "$f"
env_set RELAY_PASS 'nouveau $HOME' "$f"
t "env_get restitue la valeur littérale" eq "$(env_get RELAY_PASS "$f")" 'nouveau $HOME'
t "env_set remplace sans dupliquer" eq "$(grep -c '^RELAY_PASS=' "$f")" "1"
t "env_set conserve les autres clés" eq "$(env_get B "$f")" "x"
t "env_get d'une clé absente est vide" eq "$(env_get ABSENTE "$f")" ""
t ".env en 0600" eq "$(stat -c %a "$f")" "600"
t "apostrophe refusée" eq "$( (env_set X "l'eau" "$f") 2>&1; echo "rc=$?")" \
  "Erreur : valeur de X invalide : l'apostrophe n'est pas autorisée
rc=1"
t "Compose lit la valeur littéralement" eq \
  "$(printf 'services:\n  t:\n    image: alpine\n    environment:\n      P: ${RELAY_PASS}\n' >"$tmpd/c.yml"
     docker compose -f "$tmpd/c.yml" --env-file "$f" config --format json | jq -r '.services.t.environment.P')" \
  'nouveau $HOME'
rm -rf "$tmpd"

# filter_dns_zone (fixture réelle du spike)
zone=$(filter_dns_zone <"$ROOT/spikes/evidence/zone.txt")
t "DNS : 6 enregistrements retenus" eq "$(wc -l <<<"$zone")" "6"
t "DNS : MX" eq "$(awk '$2 == "MX" {print $3, $4}' <<<"$zone")" "10 mail.example.test."
t "DNS : 2 SPF" eq "$(grep -c '"v=spf1' <<<"$zone")" "2"
t "DNS : 2 DKIM" eq "$(grep -c '"v=DKIM1' <<<"$zone")" "2"
t "DNS : DMARC" eq "$(grep -c '"v=DMARC1' <<<"$zone")" "1"
t "DNS : DKIM RSA recollé sur une ligne sans espace parasite" \
  bash -c 'grep "k=rsa" <<<"$1" | grep -qE "p=[A-Za-z0-9+/=]{300,}\"$"' _ "$zone"
t "DNS : ni SRV, ni MTA-STS, ni CNAME" eq "$(grep -cE ' (SRV|CNAME) |STSv1|TLSRPT' <<<"$zone")" "0"

# versions
t "version Stalwart lue dans un compose" eq \
  "$(printf '    image: stalwartlabs/stalwart:v0.16.24@sha256:abc\n' | stalwart_version_in)" "v0.16.24"
t "minor_of" eq "$(minor_of v0.16.24)" "0.16"
t "upgrade Stalwart même mineure autorisé" stalwart_upgrade_allowed v0.16.24 v0.16.30
t "upgrade Stalwart +1 mineure autorisé" stalwart_upgrade_allowed v0.16.24 v0.17.0
t "upgrade Stalwart +2 mineures refusé" eq "$(stalwart_upgrade_allowed v0.16.24 v0.18.0; echo $?)" "1"
t "retour arrière de mineure refusé" eq "$(stalwart_upgrade_allowed v0.16.24 v0.15.9; echo $?)" "1"

cl=$(mktemp)
cat >"$cl" <<'MD'
# Changelog
## [Unreleased]
- en cours
## [0.3.0] - 2026-12-01
### Migration
- trois
## [0.2.0] - 2026-11-01
### Migration
- deux
## [0.1.0] - 2026-10-01
- un
MD
t "changelog_between exclut FROM, inclut TO" eq "$(changelog_between "$cl" 0.1.0 0.3.0 | grep -c '^## ')" "2"
t "changelog_between ignore Unreleased" eq "$(changelog_between "$cl" 0.1.0 0.3.0 | grep -c Unreleased)" "0"
t "changelog_between même version : vide" eq "$(changelog_between "$cl" 0.2.0 0.2.0)" ""
rm -f "$cl"

# deliverability_report
out=$(deliverability_report ok 1.2.3.4 1.2.3.4 mail.a.fr. mail.a.fr 2>&1)
t "délivrabilité OK : 3 coches" eq "$(grep -c '✓' <<<"$out")" "3"
out=$(deliverability_report closed 1.2.3.4 5.6.7.8 "" mail.a.fr 2>&1)
t "port 25 fermé signalé avec le relais" bash -c 'grep -q "Port 25 sortant bloqué" <<<"$1" && grep -q RELAY_HOST <<<"$1"' _ "$out"
t "A incohérent signalé" bash -c 'grep -q "5.6.7.8" <<<"$1"' _ "$out"
t "PTR absent signalé" bash -c 'grep -q "reverse DNS" <<<"$1"' _ "$out"

echo "# $PASS ok, $FAIL échec(s)"
((FAIL == 0))
```

- [ ] **Step 2: Lancer les tests — échec attendu**

Run: `bash tests/unit.sh`
Expected: FAIL — `install.sh: No such file or directory` (le script n'existe pas encore).

- [ ] **Step 3: Écrire `install.sh` (squelette + fonctions pures)**

```bash
#!/usr/bin/env bash
# stalmail — installe et exploite un serveur mail Stalwart + le webmail stalmail-web.
# Usage : ./install.sh [install|status|backup|upgrade <version>]
# shellcheck disable=SC2154  # variables de .env chargées dynamiquement par load_env
set -euo pipefail
umask 077

PROJECT=${COMPOSE_PROJECT_NAME:-stalmail}
ENV_FILE=${ENV_FILE:-.env}
TMPFILES=()
cleanup_tmp() { if ((${#TMPFILES[@]})); then rm -rf "${TMPFILES[@]}"; fi; }
trap cleanup_tmp EXIT

die() { printf 'Erreur : %s\n' "$*" >&2; exit 1; }
warn() { printf 'Attention : %s\n' "$*" >&2; }
info() { printf '%s\n' "$*"; }

# ---------- Fonctions pures (tests/unit.sh) ----------

derive_domain() {
  local host=$1
  if [[ $host == *.*.* ]]; then printf '%s\n' "${host#*.}"; else printf '%s\n' "$host"; fi
}

validate_admin_email() {
  local email=${1,,} domain=${2,,}
  if [[ ! $email =~ ^[^@[:space:]]+@[^@[:space:]]+$ ]]; then echo "adresse invalide : $1"; return 1; fi
  if [[ ${email#*@} != "$domain" ]]; then echo "ADMIN_EMAIL doit être sur le domaine $2 (reçu : $1)"; return 1; fi
  if [[ ${email%@*} == admin ]]; then
    echo "la partie locale « admin » est réservée à l'administrateur Stalwart"; return 1
  fi
}

webmail_origin() {
  if [[ $2 == 443 ]]; then printf 'https://%s\n' "$1"; else printf 'https://%s:%s\n' "$1" "$2"; fi
}

env_get() {
  local key=$1 file=${2:-$ENV_FILE} line
  [[ -f $file ]] || return 0
  line=$(grep -E "^${key}=" "$file" | tail -n 1) || true
  line=${line#*=}
  if [[ $line == \'*\' ]]; then line=${line:1:-1}; fi
  printf '%s\n' "$line"
}

# Écriture atomique ; valeur entre apostrophes (littérale pour Docker Compose).
env_set() {
  local key=$1 val=$2 file=${3:-$ENV_FILE} tmp
  [[ $val != *"'"* ]] || die "valeur de $key invalide : l'apostrophe n'est pas autorisée"
  tmp=$(mktemp "${file}.XXXXXX")
  if [[ -f $file ]]; then
    K=$key V="'$val'" awk 'BEGIN { k = ENVIRON["K"]; v = ENVIRON["V"] }
      index($0, k "=") == 1 { if (!done) print k "=" v; done = 1; next }
      { print }
      END { if (!done) print k "=" v }' "$file" >"$tmp"
  else
    printf "%s='%s'\n" "$key" "$val" >"$tmp"
  fi
  chmod 600 "$tmp"
  mv -f "$tmp" "$file"
}

# Zone BIND (dnsZoneFile de Stalwart) → MX, SPF, DKIM, DMARC ; recolle les TXT multi-lignes.
filter_dns_zone() {
  awk '
    function emit(r,   name, type, v) {
      gsub(/[()]/, " ", r); gsub(/[ \t]+/, " ", r); sub(/^ /, "", r)
      split(r, f, " "); name = f[1]; type = f[3]
      sub(/^[^ ]+ IN [^ ]+ /, "", r)
      if (type == "TXT") {
        v = ""
        while (match(r, /"[^"]*"/)) { v = v substr(r, RSTART + 1, RLENGTH - 2); r = substr(r, RSTART + RLENGTH) }
        if (v ~ /^v=(spf1|DKIM1|DMARC1)/) printf "%-42s TXT  \"%s\"\n", name, v
      } else if (type == "MX") {
        sub(/ +$/, "", r); printf "%-42s MX   %s\n", name, r
      }
    }
    inparen { buf = buf " " $0; if ($0 ~ /\)/) { inparen = 0; emit(buf) }; next }
    /\(/ && !/\)/ { inparen = 1; buf = $0; next }
    NF { emit($0) }'
}

stalwart_version_in() { grep -oE 'stalwartlabs/stalwart:v[0-9]+\.[0-9]+\.[0-9]+' | head -n 1 | cut -d: -f2; }

minor_of() { local v=${1#v}; printf '%s\n' "${v%.*}"; }

stalwart_upgrade_allowed() {
  local cur tgt
  cur=$(minor_of "$1"); tgt=$(minor_of "$2")
  [[ ${cur%.*} == "${tgt%.*}" ]] && ((${tgt#*.} >= ${cur#*.} && ${tgt#*.} - ${cur#*.} <= 1))
}

changelog_between() {
  awk -v from="$2" -v to="$3" '
    function vcmp(a, b,   x, y, i) {
      split(a, x, "."); split(b, y, ".")
      for (i = 1; i <= 3; i++) { if (x[i] + 0 < y[i] + 0) return -1; if (x[i] + 0 > y[i] + 0) return 1 }
      return 0
    }
    /^## \[/ { v = $2; gsub(/[][]/, "", v); show = (v != "Unreleased" && vcmp(v, from) > 0 && vcmp(v, to) <= 0) }
    show' "$1"
}

deliverability_report() {
  local port25=$1 public_ip=$2 a_ip=$3 ptr=$4 host=$5
  if [[ $port25 == ok ]]; then
    info "✓ Port 25 sortant ouvert"
  else
    warn "Port 25 sortant bloqué : votre hébergeur ou votre FAI empêche l'envoi direct. Configurez un relais SMTP (RELAY_HOST, RELAY_PORT, RELAY_USER, RELAY_PASS) puis relancez ./install.sh."
  fi
  if [[ -n $a_ip && $a_ip == "$public_ip" ]]; then
    info "✓ $host pointe vers $public_ip"
  else
    warn "L'enregistrement A de $host (${a_ip:-absent}) ne correspond pas à l'IP publique ${public_ip:-inconnue} (propagation DNS en cours ?)."
  fi
  if [[ ${ptr%.} == "$host" ]]; then
    info "✓ Reverse DNS (PTR) de $public_ip = $host"
  else
    warn "Le reverse DNS (PTR) de ${public_ip:-l'IP publique} est « ${ptr:-absent} » au lieu de $host : configurez-le chez votre hébergeur, sinon Gmail et Outlook rejetteront vos mails."
  fi
}

# ---------- Point d'entrée ----------

main() {
  STALMAIL_DIR=${STALMAIL_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}
  cd "$STALMAIL_DIR"
  case ${1:-install} in
    *) die "usage : $0 [install|status|backup|upgrade <version>]" ;;
  esac
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then main "$@"; fi
```

Rendre exécutable : `chmod +x install.sh`.

- [ ] **Step 4: Lancer les tests — succès attendu**

Run: `bash tests/unit.sh`
Expected: toutes les lignes `ok - …`, dernière ligne `# 36 ok, 0 échec(s)`.

- [ ] **Step 5: ShellCheck**

Demander à l'utilisateur d'installer ShellCheck s'il est absent (`sudo apt install shellcheck`), ne pas le contourner.
Run: `shellcheck install.sh tests/unit.sh`
Expected: aucune sortie, code 0. `tests/unit.sh` contient `'${RELAY_PASS}'` entre apostrophes volontairement : si ShellCheck signale SC2016 à cet endroit, ajouter `# shellcheck disable=SC2016` sur la ligne précédente.

- [ ] **Step 6: Commit**

```bash
git add install.sh tests/unit.sh
git commit -m "feat(install): squelette d'install.sh et fonctions pures testées"
```

---

### Task 2: Pile Docker (compose, Caddy, page provisoire)

**Files:**
- Create: `docker-compose.yml`
- Create: `Dockerfile`
- Create: `Caddyfile`
- Create: `site/index.html`
- Create: `site/assets/app.css`
- Create: `tests/stack.sh`

**Interfaces:**
- Produces : projet compose (nom par défaut `stalmail`, surchargé par `-p`), services `stalwart` et `stalmail-web`, volumes `stalwart-etc`, `stalwart-data`, `caddy-data`, `caddy-config`. Variables lues : `STALMAIL_VERSION`, `MAIL_HOSTNAME`, `WEBMAIL_PORT`, `ADMIN_PORT`, `STALWART_API_PORT`, `TLS_MODE`, `ADMIN_EMAIL`, `ACME_DIRECTORY`, `STALWART_RECOVERY_ADMIN`. API Stalwart sur `http://127.0.0.1:${STALWART_API_PORT}`.

- [ ] **Step 1: Écrire le test de la pile (`tests/stack.sh`)**

```bash
#!/usr/bin/env bash
# Test de la pile compose sans install.sh : routage Caddy, en-têtes, redirections, port non standard.
# Détruit le projet compose « stalmail-stack ».
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
P=stalmail-stack
ENVF=$(mktemp)
cat >"$ENVF" <<'ENV'
STALMAIL_VERSION='0.0.0-stack'
MAIL_HOSTNAME='localhost'
WEBMAIL_PORT='8444'
ADMIN_PORT='8445'
STALWART_API_PORT='18081'
TLS_MODE='internal'
ADMIN_EMAIL='alice@example.test'
ACME_DIRECTORY='https://acme-staging-v02.api.letsencrypt.org/directory'
STALWART_RECOVERY_ADMIN='admin:stack-test'
ENV
dc() { docker compose -p "$P" --env-file "$ENVF" "$@"; }
cleanup() { dc down -v --remove-orphans >/dev/null 2>&1 || true; rm -f "$ENVF"; }
trap cleanup EXIT

PASS=0 FAIL=0
t() { local name=$1; shift; if "$@"; then echo "ok - $name"; PASS=$((PASS + 1)); else echo "not ok - $name"; FAIL=$((FAIL + 1)); fi; }
hdr() { curl -sk -D - -o /dev/null "$1" | tr -d '\r'; }

dc config --quiet
dc up -d --build --wait >/dev/null

t "SPA : / en 200" test "$(curl -sk -o /dev/null -w '%{http_code}' https://localhost:8444/)" = 200
t "SPA : route profonde servie par index.html" \
  bash -c 'curl -sk https://localhost:8444/mail/inbox | grep -q "stalmail"'
t "CSP stricte" bash -c 'grep -qi "^content-security-policy: default-src .self.; script-src .self.;" <<<"$1"' _ "$(hdr https://localhost:8444/)"
t "Referrer-Policy no-referrer" bash -c 'grep -qi "^referrer-policy: no-referrer" <<<"$1"' _ "$(hdr https://localhost:8444/)"
t "index.html en no-cache (route profonde)" bash -c 'grep -qi "^cache-control: no-cache" <<<"$1"' _ "$(hdr https://localhost:8444/mail/inbox)"
t "assets en immutable" bash -c 'grep -qi "^cache-control: public, max-age=31536000, immutable" <<<"$1"' _ "$(hdr https://localhost:8444/assets/app.css)"
t "/.well-known/jmap relayé à Stalwart (307 vers /jmap/session)" \
  bash -c 'grep -qi "^location: /jmap/session" <<<"$1"' _ "$(hdr https://localhost:8444/.well-known/jmap)"
t "/api/auth relayé à Stalwart (pas le fallback SPA)" \
  bash -c 'c=$(curl -sk -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" -d "{}" https://localhost:8444/api/auth); [[ $c != 200 ]]'
t "HTTP → HTTPS avec le port 8444" \
  test "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' http://localhost/boite?x=1)" = "308 https://localhost:8444/boite?x=1"
t "challenge ACME relayé à Stalwart (pas de redirection)" \
  bash -c 'c=$(curl -s -o /dev/null -w "%{http_code}" http://localhost/.well-known/acme-challenge/test); [[ $c != 308 ]]'
t "API Stalwart sur 127.0.0.1:18081 seulement" \
  bash -c 'docker port '"$P"'-stalwart-1 8080/tcp | grep -qx "127.0.0.1:18081"'
t "port 8080 de Stalwart non publié publiquement" \
  bash -c '! docker port '"$P"'-stalwart-1 8080/tcp | grep -q "0.0.0.0"'

echo "# $PASS ok, $FAIL échec(s)"
((FAIL == 0))
```

- [ ] **Step 2: Lancer le test — échec attendu**

Run: `bash tests/stack.sh`
Expected: FAIL — `no configuration file provided: not found` (pas de `docker-compose.yml`).

- [ ] **Step 3: Écrire `docker-compose.yml`**

```yaml
# stalmail — Stalwart (serveur mail) + stalmail-web (Caddy : webmail et proxy JMAP).
# Les valeurs viennent de .env (généré par install.sh).
name: stalmail

x-logging: &logging
  driver: json-file
  options:
    max-size: "10m"
    max-file: "3"

services:
  stalwart:
    image: stalwartlabs/stalwart:v0.16.24@sha256:ec011be228596e37e65f41aab17deed573859614430472f7eeb42178c50d87b7
    restart: unless-stopped
    environment:
      # Vide hors bootstrap : l'admin de secours est alors désactivé (spec §4.5.5).
      STALWART_RECOVERY_ADMIN: ${STALWART_RECOVERY_ADMIN:-}
    ports:
      - "25:25"
      - "465:465"
      - "993:993"
      - "4190:4190"
      - "${ADMIN_PORT:-8443}:443"
      # API d'administration pour install.sh : boucle locale uniquement.
      - "127.0.0.1:${STALWART_API_PORT:-18080}:8080"
    volumes:
      - stalwart-etc:/etc/stalwart
      - stalwart-data:/var/lib/stalwart
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://localhost:8080/.well-known/jmap >/dev/null 2>&1 || curl -fsS -o /dev/null http://localhost:8080/.well-known/jmap || exit 1"]
      interval: 5s
      timeout: 3s
      retries: 30
    logging: *logging

  stalmail-web:
    build: .
    image: stalmail-web:${STALMAIL_VERSION:?STALMAIL_VERSION manquant dans .env}
    restart: unless-stopped
    depends_on:
      stalwart:
        condition: service_healthy
    environment:
      MAIL_HOSTNAME: ${MAIL_HOSTNAME:?MAIL_HOSTNAME manquant dans .env}
      WEBMAIL_PORT: ${WEBMAIL_PORT:-443}
      TLS_MODE: ${TLS_MODE:-auto}
      ACME_EMAIL: ${ADMIN_EMAIL:?ADMIN_EMAIL manquant dans .env}
      ACME_DIRECTORY: ${ACME_DIRECTORY:-https://acme-v02.api.letsencrypt.org/directory}
    ports:
      - "80:80"
      - "${WEBMAIL_PORT:-443}:${WEBMAIL_PORT:-443}"
    volumes:
      - caddy-data:/data
      - caddy-config:/config
    healthcheck:
      test: ["CMD", "wget", "-qO", "/dev/null", "http://127.0.0.1:2019/config/"]
      interval: 5s
      timeout: 3s
      retries: 30
    logging: *logging

volumes:
  stalwart-etc:
  stalwart-data:
  caddy-data:
  caddy-config:
```

- [ ] **Step 4: Écrire `Dockerfile`, `Caddyfile` et la page provisoire**

`Dockerfile` :

```dockerfile
# Frontal stalmail-web : Caddy + page provisoire (remplacée par le build Vite au plan 3).
FROM caddy:2.11.4@sha256:0c994536bddb66445885237f1a5dcc1916bccea922661c76b4e9fc24061f9b52
COPY Caddyfile /etc/caddy/Caddyfile
COPY site/ /srv/
```

`Caddyfile` :

```caddyfile
# Frontal stalmail-web (spec §4.3). Variables fournies par docker-compose.yml.
{
	email {$ACME_EMAIL}
	acme_ca {$ACME_DIRECTORY}
}

(tls-auto) {
}

(tls-internal) {
	tls internal
}

(security-headers) {
	header {
		Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
		Referrer-Policy "no-referrer"
		X-Content-Type-Options "nosniff"
		Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()"
		-Server
	}
}

http://{$MAIL_HOSTNAME} {
	# Caddy résout ses propres challenges avant ce bloc ; les autres (Stalwart) sont relayés.
	handle /.well-known/acme-challenge/* {
		reverse_proxy stalwart:8080
	}
	handle {
		redir https://{host}:{$WEBMAIL_PORT}{uri} permanent
	}
}

https://{$MAIL_HOSTNAME}:{$WEBMAIL_PORT} {
	import tls-{$TLS_MODE}

	@stalwart path /.well-known/jmap /.well-known/oauth-* /jmap/* /auth/* /api/*
	handle @stalwart {
		reverse_proxy stalwart:8080
	}

	handle /assets/* {
		root * /srv
		import security-headers
		header Cache-Control "public, max-age=31536000, immutable"
		file_server
	}

	handle {
		root * /srv
		import security-headers
		header Cache-Control "no-cache"
		try_files {path} /index.html
		file_server
	}
}
```

`site/index.html` :

```html
<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>stalmail</title>
  <link rel="stylesheet" href="/assets/app.css">
</head>
<body>
  <main>
    <h1>stalmail</h1>
    <p>Votre serveur mail est en place. Le webmail arrive bientôt.</p>
  </main>
</body>
</html>
```

`site/assets/app.css` :

```css
body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, sans-serif; background: #f6f6f4; color: #1b1c1e; }
main { text-align: center; padding: 2rem; }
```

- [ ] **Step 5: Lancer le test — succès attendu**

Run: `bash tests/stack.sh`
Expected: 12 lignes `ok - …`, dernière ligne `# 12 ok, 0 échec(s)`.
(L'admin sur `ADMIN_PORT` n'est pas testé ici : en mode bootstrap Stalwart n'écoute que sur 8080. Il est testé après installation dans `tests/e2e-install.sh`.)

- [ ] **Step 6: ShellCheck et commit**

Run: `shellcheck tests/stack.sh`
Expected: aucune sortie.

```bash
git add docker-compose.yml Dockerfile Caddyfile site tests/stack.sh
git commit -m "feat(infra): pile compose Stalwart + Caddy avec page provisoire"
```

---

### Task 3: `install.sh install` — préparation, bootstrap, provisionnement, DNS

**Files:**
- Modify: `install.sh`
- Create: `VERSION`
- Create: `tests/e2e-install.sh`
- Modify: `.gitignore`

**Interfaces:**
- Consumes : fonctions de la tâche 1 ; compose de la tâche 2.
- Produces (dans `install.sh`) :
  - `compose ARGS…` (`docker compose --project-directory "$STALMAIL_DIR" -p "$PROJECT"`, sans hériter de `STALWART_RECOVERY_ADMIN`)
  - `load_env` (charge les clés de `.env` en variables shell, définit `API_URL`)
  - `make_netrc USER:PASS` → chemin d'un netrc `0600` temporaire
  - `stalwart_api` (stdin : tableau `methodCalls` JSON ; auth `API_AUTH=user:pass`) → réponse JSON
  - `auth_status USER:PASS` → code HTTP de `/jmap/session`
  - `wait_http URL` → 0 quand l'URL répond, 1 après 120 s
  - `bootstrap_request`, `bootstrap_finalize`, `bootstrap_stalwart`
  - `ensure OBJET FILTRE_JSON` (stdin : objet à créer) → id ; `provision` ; `provision_acme DOMAIN_ID`
  - `oauth_login_ok` → 0 si `ADMIN_EMAIL`/`ADMIN_EMAIL_PASSWORD` obtiennent un token
  - `gen_secret`, `ask`, `set_default`, `confirm`
  - `cmd_install`
- Produces : fichier `VERSION` (`0.1.0`).

- [ ] **Step 1: Écrire le test de bout en bout (`tests/e2e-install.sh`)**

```bash
#!/usr/bin/env bash
# Test de bout en bout d'install.sh en mode localhost, dans une copie du dépôt.
# Détruit le projet compose « stalmail-e2e ». Ports utilisés : 25, 80, 443, 465, 993, 4190, 8443, 18080.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
W=$(mktemp -d)
export COMPOSE_PROJECT_NAME=stalmail-e2e
export MAIL_HOSTNAME=localhost MAIL_DOMAIN=example.test ADMIN_EMAIL=alice@example.test STALMAIL_ASSUME_YES=1
cleanup() { (cd "$W" && docker compose -p "$COMPOSE_PROJECT_NAME" down -v --remove-orphans >/dev/null 2>&1) || true; rm -rf "$W"; }
trap cleanup EXIT

cp -a "$ROOT/." "$W/"
cd "$W"
rm -rf .env .bootstrap-response.json backups
git add -A
git -c user.name=e2e -c user.email=e2e@example.test commit -qm "e2e : instantané" --allow-empty
docker compose -p "$COMPOSE_PROJECT_NAME" down -v >/dev/null 2>&1 || true

PASS=0 FAIL=0
t() { local name=$1; shift; if "$@"; then echo "ok - $name"; PASS=$((PASS + 1)); else echo "not ok - $name"; FAIL=$((FAIL + 1)); fi; }
envv() { bash -c 'source ./install.sh; env_get "$1"' _ "$1"; }
api() { bash -c 'source ./install.sh; load_env; API_AUTH=$STALWART_ADMIN stalwart_api'; }
run() { local log=$1; shift; if ! "$@" >"$log" 2>&1; then echo "--- $log"; cat "$log"; return 1; fi; }

# --- Installation initiale ---
run out-install.txt ./install.sh
t ".env en 0600" test "$(stat -c %a .env)" = 600
t "admin de secours vidé dans .env" test -z "$(envv STALWART_RECOVERY_ADMIN)"
t "admin permanent enregistré" test -n "$(envv STALWART_ADMIN)"
t "réponse de bootstrap supprimée" test ! -e .bootstrap-response.json
t "secret admin affiché une fois" test "$(grep -c '^Administrateur Stalwart' out-install.txt)" = 1
t "compte alice avec alias abuse, postmaster" test "$(
  echo '[["x:Account/query",{"filter":{"name":"alice"}},"q"],["x:Account/get",{"#ids":{"resultOf":"q","name":"x:Account/query","path":"/ids"},"properties":["aliases"]},"g"]]' \
    | api | jq -r '[.methodResponses[1][1].list[0].aliases[].name] | sort | join(",")')" = "abuse,postmaster"
t "client OAuth stalmail-web (origine https://localhost)" test "$(
  echo '[["x:OAuthClient/query",{"filter":{"clientId":"stalmail-web"}},"q"],["x:OAuthClient/get",{"#ids":{"resultOf":"q","name":"x:OAuthClient/query","path":"/ids"}},"g"]]' \
    | api | jq -r '.methodResponses[1][1].list[0].redirectUris | keys[0]')" = "https://localhost"
t "connexion OAuth d'alice" bash -c 'source ./install.sh; load_env; oauth_login_ok'
t "DNS : 6 enregistrements + A" test "$(grep -cE '^[^ ]+ +(MX|TXT|A) ' out-install.txt)" = 7
t "webmail servi avec CSP" bash -c 'curl -sk -D - -o /dev/null https://localhost/ | grep -qi "^content-security-policy:"'
t "admin Stalwart sur 8443" bash -c 'c=$(curl -sk -o /dev/null -w "%{http_code}" https://localhost:8443/admin); [[ $c =~ ^(200|30[0-9])$ ]]'

# --- Idempotence (Review Focus) ---
run out-rerun.txt ./install.sh
t "2e passage : aucune création" test "$(grep -c ': créé' out-rerun.txt)" = 0
t "2e passage : pas de reprise de bootstrap" test "$(grep -c 'Reprise' out-rerun.txt)" = 0

# --- Reprise d'un bootstrap interrompu (Review Focus) ---
docker compose -p "$COMPOSE_PROJECT_NAME" down -v >/dev/null 2>&1
bash -c 'source ./install.sh; env_set STALWART_ADMIN ""; env_set STALWART_RECOVERY_ADMIN "admin:$(gen_secret)"'
docker compose -p "$COMPOSE_PROJECT_NAME" up -d --wait >/dev/null 2>&1
bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; bootstrap_request'
t "réponse de bootstrap persistée en 0600" test "$(stat -c %a .bootstrap-response.json)" = 600
run out-resume.txt ./install.sh
t "reprise annoncée" grep -q "Reprise d'un bootstrap interrompu" out-resume.txt
t "admin permanent accepté après reprise" bash -c 'source ./install.sh; load_env; [[ $(auth_status "$STALWART_ADMIN") == 200 ]]'
t "réponse de bootstrap supprimée après reprise" test ! -e .bootstrap-response.json

echo "# $PASS ok, $FAIL échec(s)"
((FAIL == 0))
```

- [ ] **Step 2: Lancer le test — échec attendu**

Run: `bash tests/e2e-install.sh`
Expected: FAIL dès l'installation — `Erreur : usage : ./install.sh [install|status|backup|upgrade <version>]` (la commande `install` n'existe pas encore), affiché par `run`.

- [ ] **Step 3: Créer `VERSION` et compléter `.gitignore`**

`VERSION` : une ligne `0.1.0`.

Ajouter à `.gitignore` : `.bootstrap-response.json` et `.env.*` (fichiers temporaires d'`env_set`).

- [ ] **Step 4: Ajouter les fonctions d'installation à `install.sh`**

Insérer, entre la fin des fonctions pures (`deliverability_report`) et `# ---------- Point d'entrée ----------` :

```bash
# ---------- Environnement et Docker ----------

ENV_KEYS=(STALMAIL_VERSION MAIL_HOSTNAME MAIL_DOMAIN ADMIN_EMAIL ADMIN_EMAIL_PASSWORD WEBMAIL_PORT ADMIN_PORT
  STALWART_API_PORT TLS_MODE ACME_DIRECTORY RELAY_HOST RELAY_PORT RELAY_USER RELAY_PASS
  STALWART_ADMIN STALWART_RECOVERY_ADMIN)
BOOTSTRAP_RESPONSE=.bootstrap-response.json

compose() { env -u STALWART_RECOVERY_ADMIN docker compose --project-directory "$STALMAIL_DIR" -p "$PROJECT" "$@"; }

load_env() {
  local k
  for k in "${ENV_KEYS[@]}"; do printf -v "$k" '%s' "$(env_get "$k")"; done
  API_URL="http://127.0.0.1:${STALWART_API_PORT:-18080}"
}

gen_secret() { openssl rand -hex 16; }

# ask VAR "question" [défaut] : environnement, puis .env, puis question (ou défaut en non interactif).
ask() {
  local var=$1 question=$2 def=${3:-} val
  val=${!var:-$(env_get "$var")}
  if [[ -z $val ]]; then
    if [[ -t 0 ]]; then read -r -p "$question${def:+ [$def]} : " val; fi
    val=${val:-$def}
  fi
  [[ -n $val ]] || die "$var est requis (en mode non interactif, exportez $var)"
  printf -v "$var" '%s' "$val"
}

# N'écrit la clé que si elle est absente de .env ; la variable d'environnement du même nom a priorité.
set_default() {
  local key=$1 val=$2
  if ! grep -qE "^${key}=" "$ENV_FILE" 2>/dev/null; then env_set "$key" "${!key:-$val}"; fi
}

confirm() {
  [[ ${STALMAIL_ASSUME_YES:-} == 1 ]] && return 0
  [[ -t 0 ]] || die "confirmation requise (STALMAIL_ASSUME_YES=1 en mode non interactif)"
  local r
  read -r -p "$1 [o/N] " r
  [[ $r == [oOyY]* ]] || die "annulé"
}

check_deps() {
  local c
  for c in docker curl jq openssl awk; do
    command -v "$c" >/dev/null || die "commande manquante : $c (Debian/Ubuntu : sudo apt install $c)"
  done
  docker compose version >/dev/null 2>&1 || die "Docker Compose v2 est requis (commande « docker compose »)"
}

check_ports_disk() {
  local p free
  if [[ -z $(compose ps -q 2>/dev/null) ]] && command -v ss >/dev/null; then
    for p in 25 465 993 4190 80 "$WEBMAIL_PORT" "$ADMIN_PORT"; do
      if ss -Hltn "sport = :$p" | grep -q .; then die "le port $p est déjà utilisé sur cette machine"; fi
    done
  fi
  free=$(df -Pk . | awk 'NR == 2 { print $4 }')
  ((free > 2 * 1024 * 1024)) || warn "moins de 2 Go d'espace disque libre"
}

configure_env() {
  local k err
  ask MAIL_HOSTNAME "Nom d'hôte du serveur mail (ex. mail.exemple.fr)"
  ask MAIL_DOMAIN "Domaine des adresses e-mail" "$(derive_domain "$MAIL_HOSTNAME")"
  ask ADMIN_EMAIL "Adresse du premier utilisateur" "moi@$MAIL_DOMAIN"
  err=$(validate_admin_email "$ADMIN_EMAIL" "$MAIL_DOMAIN") || die "$err"
  for k in MAIL_HOSTNAME MAIL_DOMAIN ADMIN_EMAIL; do env_set "$k" "${!k}"; done
  set_default STALMAIL_VERSION "$(cat VERSION)"
  set_default WEBMAIL_PORT 443
  set_default ADMIN_PORT 8443
  set_default STALWART_API_PORT 18080
  if [[ $MAIL_HOSTNAME == localhost ]]; then set_default TLS_MODE internal; else set_default TLS_MODE auto; fi
  set_default ACME_DIRECTORY https://acme-v02.api.letsencrypt.org/directory
  set_default ADMIN_EMAIL_PASSWORD "$(gen_secret)"
  # Relais : une variable d'environnement non vide remplace la valeur de .env (ajout ou changement de relais).
  for k in RELAY_HOST RELAY_PORT RELAY_USER RELAY_PASS; do
    if [[ -n ${!k:-} ]]; then env_set "$k" "${!k}"; fi
  done
  set_default RELAY_HOST ""
  set_default RELAY_PORT 587
  set_default RELAY_USER ""
  set_default RELAY_PASS ""
  set_default STALWART_ADMIN ""
  if [[ -z $(env_get STALWART_ADMIN) ]]; then set_default STALWART_RECOVERY_ADMIN "admin:$(gen_secret)"; fi
  chmod 600 "$ENV_FILE"
}

wait_http() {
  for _ in $(seq 60); do
    if curl -s -o /dev/null "$1"; then return 0; fi
    sleep 2
  done
  return 1
}

# ---------- API Stalwart (secrets jamais en argument de processus) ----------

make_netrc() {
  local f
  f=$(mktemp); TMPFILES+=("$f")
  printf 'machine 127.0.0.1 login %s password %s\n' "${1%%:*}" "${1#*:}" >"$f"
  printf '%s\n' "$f"
}

stalwart_api() {
  local netrc resp code
  netrc=$(make_netrc "${API_AUTH:?API_AUTH non défini}")
  resp=$(jq -c '{using: ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"], methodCalls: .}' \
    | curl -sS --netrc-file "$netrc" -H 'Content-Type: application/json' --data @- \
      -w '\n%{http_code}' "$API_URL/jmap/") || return 1
  code=${resp##*$'\n'}
  resp=${resp%$'\n'*}
  [[ $code == 200 ]] || { warn "API Stalwart : HTTP $code"; return 1; }
  if jq -e 'any(.methodResponses[]; .[0] == "error")' <<<"$resp" >/dev/null; then
    warn "API Stalwart : $resp"; return 1
  fi
  printf '%s\n' "$resp"
}

auth_status() {
  curl -s -o /dev/null -w '%{http_code}' --netrc-file "$(make_netrc "$1")" "$API_URL/jmap/session"
}

# ---------- Bootstrap (spec §4.5.5, ordre imposé) ----------

bootstrap_request() {
  API_AUTH=$STALWART_RECOVERY_ADMIN
  : >"$BOOTSTRAP_RESPONSE" # umask 077 : 0600, créé avant l'appel
  HOST=$MAIL_HOSTNAME DOM=$MAIL_DOMAIN jq -cn '[["x:Bootstrap/set",
      {update: {singleton: {serverHostname: env.HOST, defaultDomain: env.DOM, requestTlsCertificate: false}}}, "b"]]' \
    | stalwart_api >"$BOOTSTRAP_RESPONSE"
}

bootstrap_finalize() {
  local admin old=$STALWART_RECOVERY_ADMIN
  admin=$(jq -re '.methodResponses[0][1].updated.singleton | select(.username and .secret)
      | "\(.username):\(.secret)"' "$BOOTSTRAP_RESPONSE") || die "réponse de bootstrap illisible : $BOOTSTRAP_RESPONSE"
  env_set STALWART_ADMIN "$admin"
  env_set STALWART_RECOVERY_ADMIN ""
  compose up -d --force-recreate --wait stalwart >/dev/null
  for _ in $(seq 30); do [[ $(auth_status "$admin") == 200 ]] && break; sleep 2; done
  [[ $(auth_status "$admin") == 200 ]] || die "l'administrateur permanent n'est pas accepté par Stalwart"
  if [[ -n $old && $(auth_status "$old") != 401 ]]; then die "l'administrateur de secours est toujours actif"; fi
  rm -f "$BOOTSTRAP_RESPONSE"
  info "Administrateur Stalwart : ${admin%%:*}"
  info "Mot de passe (affiché une seule fois, conservé dans .env) : ${admin#*:}"
}

bootstrap_stalwart() {
  if [[ -s $BOOTSTRAP_RESPONSE ]]; then
    info "Reprise d'un bootstrap interrompu…"
  elif [[ -n $STALWART_ADMIN ]]; then
    return 0
  else
    info "Initialisation de Stalwart…"
    bootstrap_request || die "le bootstrap de Stalwart a échoué"
  fi
  bootstrap_finalize
}

# ---------- Provisionnement idempotent ----------

# ensure OBJET FILTRE_JSON < objet_à_créer.json → id (message « OBJET : existe|créé » sur stderr)
ensure() {
  local obj=$1 filter=$2 create id
  create=$(cat)
  id=$(jq -cn --argjson f "$filter" --arg m "x:$obj/query" '[[$m, {filter: $f}, "q"]]' | stalwart_api \
    | jq -r '.methodResponses[0][1].ids[0] // empty')
  if [[ -n $id ]]; then info "  $obj : existe" >&2; printf '%s\n' "$id"; return 0; fi
  id=$(printf '%s' "$create" | jq -c --arg m "x:$obj/set" '[[$m, {create: {n: .}}, "s"]]' | stalwart_api \
    | jq -r '.methodResponses[0][1].created.n.id // empty')
  [[ -n $id ]] || die "création impossible : $obj"
  info "  $obj : créé" >&2
  printf '%s\n' "$id"
}

provision_acme() {
  local domain_id=$1 pid mode
  pid=$(jq -cn '[["x:AcmeProvider/get", {ids: null}, "g"]]' | stalwart_api \
    | jq -r --arg d "$ACME_DIRECTORY" '[.methodResponses[0][1].list[] | select(.directory == $d) | .id][0] // empty')
  if [[ -z $pid ]]; then
    pid=$(jq -cn --arg d "$ACME_DIRECTORY" --arg c "mailto:$ADMIN_EMAIL" \
      '[["x:AcmeProvider/set", {create: {a: {directory: $d, challengeType: "Http01", contact: {($c): true}}}}, "s"]]' \
      | stalwart_api | jq -r '.methodResponses[0][1].created.a.id // empty')
    [[ -n $pid ]] || die "création impossible : AcmeProvider"
    info "  AcmeProvider : créé" >&2
  else
    info "  AcmeProvider : existe" >&2
  fi
  mode=$(jq -cn --arg i "$domain_id" '[["x:Domain/get", {ids: [$i], properties: ["certificateManagement"]}, "g"]]' \
    | stalwart_api | jq -r '.methodResponses[0][1].list[0].certificateManagement["@type"]')
  if [[ $mode != Automatic ]]; then
    jq -cn --arg i "$domain_id" --arg p "$pid" --arg h "$MAIL_HOSTNAME" '[["x:Domain/set", {update: {($i):
        {certificateManagement: {"@type": "Automatic", acmeProviderId: $p, subjectAlternativeNames: {($h): true}}}}}, "s"]]' \
      | stalwart_api >/dev/null
    info "  Certificat de Stalwart : demandé à Let's Encrypt" >&2
  fi
}

provision() {
  local domain_id local_part=${ADMIN_EMAIL%@*} existed
  API_AUTH=$STALWART_ADMIN
  info "Configuration de Stalwart :"
  domain_id=$(jq -cn --arg n "$MAIL_DOMAIN" '{name: $n}' | ensure Domain "$(jq -cn --arg n "$MAIL_DOMAIN" '{name: $n}')")
  existed=$(jq -cn --arg n "$local_part" '[["x:Account/query", {filter: {name: $n}}, "q"]]' | stalwart_api \
    | jq -r '.methodResponses[0][1].ids | length')
  PASS=$ADMIN_EMAIL_PASSWORD jq -cn --arg n "$local_part" --arg d "$domain_id" '{"@type": "User", name: $n, domainId: $d,
      credentials: {"0": {"@type": "Password", secret: env.PASS}},
      aliases: {"0": {name: "postmaster", domainId: $d}, "1": {name: "abuse", domainId: $d}}}' \
    | ensure Account "$(jq -cn --arg n "$local_part" '{name: $n}')" >/dev/null
  [[ $existed == 0 ]] && USER_CREATED=1
  jq -cn --arg o "$(webmail_origin "$MAIL_HOSTNAME" "$WEBMAIL_PORT")" \
      '{clientId: "stalmail-web", redirectUris: {($o): true}, contacts: {}}' \
    | ensure OAuthClient '{"clientId":"stalmail-web"}' >/dev/null
  if [[ $TLS_MODE != internal ]]; then provision_acme "$domain_id"; fi
}

oauth_login_ok() {
  local verifier challenge redirect code
  verifier=$(openssl rand -hex 32)
  challenge=$(printf '%s' "$verifier" | openssl dgst -sha256 -binary | openssl base64 -A | tr '+/' '-_' | tr -d '=')
  redirect=$(webmail_origin "$MAIL_HOSTNAME" "$WEBMAIL_PORT")
  code=$(EMAIL=$ADMIN_EMAIL PASS=$ADMIN_EMAIL_PASSWORD R=$redirect C=$challenge jq -cn '{type: "authCode",
      accountName: env.EMAIL, accountSecret: env.PASS, clientId: "stalmail-web", redirectUri: env.R,
      codeChallenge: env.C, codeChallengeMethod: "S256"}' \
    | curl -sS -H 'Content-Type: application/json' --data @- "$API_URL/api/auth" | jq -r '.client_code // empty')
  [[ -n $code ]] || return 1
  [[ $(C=$code V=$verifier R=$redirect jq -rn '"grant_type=authorization_code&client_id=stalmail-web"
        + "&code=\(env.C | @uri)&code_verifier=\(env.V)&redirect_uri=\(env.R | @uri)"' \
      | curl -s -o /dev/null -w '%{http_code}' --data @- "$API_URL/auth/token") == 200 ]]
}

print_dns() {
  local ip=127.0.0.1
  [[ $MAIL_HOSTNAME == localhost ]] || ip=${PUBLIC_IP:-$(curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true)}
  info ""
  info "Enregistrements DNS à créer chez votre fournisseur de domaine :"
  jq -cn '[["x:Domain/get", {ids: null, properties: ["name", "dnsZoneFile"]}, "g"]]' | stalwart_api \
    | jq -r --arg d "$MAIL_DOMAIN" '.methodResponses[0][1].list[] | select(.name == $d) | .dnsZoneFile' | filter_dns_zone
  printf '%-42s A    %s\n' "$MAIL_HOSTNAME." "${ip:-<IP publique du serveur>}"
}

print_summary() {
  info ""
  info "Webmail : $(webmail_origin "$MAIL_HOSTNAME" "$WEBMAIL_PORT")"
  info "Administration Stalwart : https://$MAIL_HOSTNAME:$ADMIN_PORT/admin"
  if [[ ${USER_CREATED:-0} == 1 ]]; then
    info "Premier utilisateur : $ADMIN_EMAIL"
    info "Mot de passe (affiché une seule fois, conservé dans .env) : $ADMIN_EMAIL_PASSWORD"
  fi
}

cmd_install() {
  check_deps
  configure_env
  load_env
  check_ports_disk
  info "Construction et démarrage des conteneurs…"
  compose up -d --build --wait >/dev/null
  wait_http "$API_URL/.well-known/jmap" || die "Stalwart ne répond pas sur $API_URL"
  bootstrap_stalwart
  load_env
  provision
  print_dns
  print_summary
}
```

Puis, dans `main`, remplacer le `case` par :

```bash
  case ${1:-install} in
    install) cmd_install ;;
    *) die "usage : $0 [install|status|backup|upgrade <version>]" ;;
  esac
```

- [ ] **Step 5: Lancer le test — succès attendu**

Run: `bash tests/e2e-install.sh`
Expected: 17 lignes `ok - …`, dernière ligne `# 17 ok, 0 échec(s)`.

- [ ] **Step 6: Non-régression**

Run: `bash tests/unit.sh && shellcheck install.sh tests/*.sh`
Expected: `# 36 ok, 0 échec(s)` et aucune sortie de ShellCheck.

- [ ] **Step 7: Commit**

```bash
git add install.sh VERSION tests/e2e-install.sh .gitignore
git commit -m "feat(install): installation complète (bootstrap avec reprise, provisionnement, DNS)"
```

---

### Task 4: Relais SMTP, diagnostic de délivrabilité, `status`

**Files:**
- Modify: `install.sh`
- Modify: `tests/e2e-install.sh`

**Interfaces:**
- Consumes : `stalwart_api`, `load_env`, `ask`, `env_set`, `deliverability_report`, `provision`.
- Produces : `provision_relay` (appelée à la fin de `provision`), `probe_port25`, `public_ip`, `resolve_a`, `resolve_ptr`, `deliverability`, `cert_expiry`, `cmd_status`.

- [ ] **Step 1: Ajouter les tests (avant la ligne `echo "# $PASS ok…"` de `tests/e2e-install.sh`)**

```bash
# --- Relais SMTP (FINDINGS : x:MtaRoute Relay + x:MtaOutboundStrategy.route.else) ---
strategy_else() { echo '[["x:MtaOutboundStrategy/get",{"ids":["singleton"]},"g"]]' | api | jq -r '.methodResponses[0][1].list[0].route.else'; }
relay_routes() { echo '[["x:MtaRoute/get",{"ids":null,"properties":["name"]},"g"]]' | api | jq -r '[.methodResponses[0][1].list[] | select(.name == "relay")] | length'; }
run out-relay.txt env RELAY_HOST=smtp.relay.test RELAY_USER=u 'RELAY_PASS=s3cr$t #1' ./install.sh
t "relais : route créée" test "$(relay_routes)" = 1
t "relais : stratégie sortante → relay" test "$(strategy_else)" = "'relay'"
t "relais : mot de passe conservé littéralement" test "$(envv RELAY_PASS)" = 's3cr$t #1'
run out-relay2.txt env RELAY_HOST=smtp.relay.test RELAY_USER=u 'RELAY_PASS=s3cr$t #1' ./install.sh
t "relais : pas de doublon au 2e passage" test "$(relay_routes)" = 1
bash -c 'source ./install.sh; env_set RELAY_HOST ""; env_set RELAY_USER ""; env_set RELAY_PASS ""'
run out-norelay.txt ./install.sh
t "sans relais : stratégie sortante → mx" test "$(strategy_else)" = "'mx'"
t "sans relais : route supprimée" test "$(relay_routes)" = 0

# --- status ---
run out-status.txt ./install.sh status
t "status : conteneurs listés" grep -q "stalwart" out-status.txt
t "status : espace disque" grep -q "Espace disque libre" out-status.txt
t "status : certificat du webmail" grep -qE "Certificat du webmail : .+ GMT" out-status.txt
```

- [ ] **Step 2: Lancer le test — échec attendu**

Run: `bash tests/e2e-install.sh`
Expected: `not ok - relais : route créée` et `not ok - relais : stratégie sortante → relay` ; `status` échoue sur `Erreur : usage : …`.

- [ ] **Step 3: Implémenter dans `install.sh`**

Ajouter après `provision_acme` :

```bash
provision_relay() {
  local route_id route body target
  route_id=$(jq -cn '[["x:MtaRoute/get", {ids: null, properties: ["name"]}, "g"]]' | stalwart_api \
    | jq -r '[.methodResponses[0][1].list[] | select(.name == "relay") | .id][0] // empty')
  if [[ -n $route_id ]]; then
    jq -cn --arg i "$route_id" '[["x:MtaRoute/set", {destroy: [$i]}, "d"]]' | stalwart_api >/dev/null
  fi
  if [[ -n $RELAY_HOST ]]; then
    body=$(H=$RELAY_HOST P=$RELAY_PORT U=$RELAY_USER S=$RELAY_PASS jq -cn '{"@type": "Relay", name: "relay",
        address: env.H, port: (env.P | tonumber), protocol: "smtp", implicitTls: (env.P == "465"), allowInvalidCerts: false}
      + (if env.U == "" then {authSecret: {"@type": "None"}}
         else {authUsername: env.U, authSecret: {"@type": "Value", secret: env.S}} end)')
    printf '%s' "$body" | jq -c '[["x:MtaRoute/set", {create: {r: .}}, "c"]]' | stalwart_api >/dev/null
    target="'relay'"
    info "  Relais SMTP : $RELAY_HOST:$RELAY_PORT" >&2
  else
    target="'mx'"
  fi
  route=$(jq -cn '[["x:MtaOutboundStrategy/get", {ids: ["singleton"]}, "g"]]' | stalwart_api \
    | jq -c '.methodResponses[0][1].list[0].route')
  if [[ $(jq -r '.else' <<<"$route") != "$target" ]]; then
    jq -c --arg t "$target" '.else = $t | [["x:MtaOutboundStrategy/set", {update: {singleton: {route: .}}}, "u"]]' \
      <<<"$route" | stalwart_api >/dev/null
  fi
}
```

À la fin de `provision`, après la ligne `provision_acme`, ajouter : `provision_relay`.

Ajouter après `print_summary` :

```bash
probe_port25() {
  if timeout 5 bash -c '</dev/tcp/gmail-smtp-in.l.google.com/25' 2>/dev/null; then echo ok; else echo closed; fi
}
public_ip() { curl -fsS --max-time 5 https://api.ipify.org 2>/dev/null || true; }
resolve_a() { getent ahostsv4 "$1" 2>/dev/null | awk 'NR == 1 { print $1 }'; }
resolve_ptr() { getent hosts "$1" 2>/dev/null | awk 'NR == 1 { print $2 }'; }

deliverability() {
  local ip port25 ptr="" k
  ip=${PUBLIC_IP:-$(public_ip)}
  port25=$(probe_port25)
  [[ -z $ip ]] || ptr=$(resolve_ptr "$ip")
  info ""
  info "Diagnostic de délivrabilité :"
  deliverability_report "$port25" "$ip" "$(resolve_a "$MAIL_HOSTNAME")" "$ptr" "$MAIL_HOSTNAME"
  if [[ $port25 == closed && -z $RELAY_HOST && -t 0 ]]; then
    read -r -p "Hôte du relais SMTP (vide pour passer) : " RELAY_HOST
    [[ -n $RELAY_HOST ]] || return 0
    read -r -p "Port du relais [587] : " RELAY_PORT
    RELAY_PORT=${RELAY_PORT:-587}
    read -r -p "Identifiant du relais : " RELAY_USER
    read -r -s -p "Mot de passe du relais : " RELAY_PASS
    echo
    for k in RELAY_HOST RELAY_PORT RELAY_USER RELAY_PASS; do env_set "$k" "${!k}"; done
    API_AUTH=$STALWART_ADMIN provision_relay
  fi
}

cert_expiry() {
  local end
  end=$(openssl s_client -connect "127.0.0.1:$2" -servername "$MAIL_HOSTNAME" </dev/null 2>/dev/null \
    | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
  info "Certificat $1 : ${end:-indisponible}"
}

cmd_status() {
  load_env
  compose ps
  info ""
  df -h . | awk 'NR == 2 { print "Espace disque libre : " $4 " (" $5 " utilisé)" }'
  cert_expiry "du webmail" "$WEBMAIL_PORT"
  cert_expiry "de Stalwart (admin, IMAP, SMTP)" "$ADMIN_PORT"
  if [[ $MAIL_HOSTNAME != localhost ]]; then deliverability; fi
}
```

Dans `cmd_install`, après `print_dns`, ajouter : `if [[ $MAIL_HOSTNAME != localhost ]]; then deliverability; fi`.

Dans `main`, ajouter la ligne `status) cmd_status ;;` au `case`.

- [ ] **Step 4: Lancer le test — succès attendu**

Run: `bash tests/e2e-install.sh`
Expected: `# 26 ok, 0 échec(s)`.

- [ ] **Step 5: Non-régression et commit**

Run: `bash tests/unit.sh && shellcheck install.sh tests/*.sh`
Expected: `# 36 ok, 0 échec(s)`, ShellCheck muet.

```bash
git add install.sh tests/e2e-install.sh
git commit -m "feat(install): relais SMTP, diagnostic de délivrabilité et commande status"
```

---

### Task 5: `backup` et `upgrade` avec rollback

**Files:**
- Modify: `install.sh`
- Create: `CHANGELOG.md`
- Modify: `tests/e2e-install.sh`

**Interfaces:**
- Consumes : `compose`, `load_env`, `env_set`, `confirm`, `auth_status`, `oauth_login_ok`, `wait_http`, `stalwart_version_in`, `stalwart_upgrade_allowed`, `changelog_between`.
- Produces : `do_backup` (stdout : chemin de l'archive), `restore_backup ARCHIVE`, `health_check`, `cmd_backup`, `cmd_upgrade VERSION`.

- [ ] **Step 1: Ajouter les tests (avant la ligne `echo "# $PASS ok…"`)**

```bash
# --- backup ---
run out-backup.txt ./install.sh backup
archive=$(find backups -maxdepth 1 -name '*.tar.gz' | sort | tail -n 1)
t "backup : archive créée" test -f "$archive"
t "backup : archive en 0600" test "$(stat -c %a "$archive")" = 600
t "backup : contient volumes et .env" test "$(tar tzf "$archive" | sort | tr '\n' ' ')" = "env volumes.tar.gz "
t "backup : volumes etc et data" bash -c 'tar xzf "$1" -O volumes.tar.gz | tar tz | grep -qE "^(\./)?etc/" && tar xzf "$1" -O volumes.tar.gz | tar tz | grep -qE "^(\./)?data/"' _ "$archive"
t "backup : Stalwart redémarré" bash -c 'source ./install.sh; load_env; [[ $(auth_status "$STALWART_ADMIN") == 200 ]]'

# --- upgrade vers la même version (spec §8.4) ---
cur=$(cat VERSION)
run out-upgrade.txt ./install.sh upgrade "$cur"
t "upgrade même version : terminé" grep -q "Mise à jour vers $cur terminée" out-upgrade.txt
t "upgrade même version : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'

# --- upgrade en échec → rollback (Review Focus) ---
prev=$(git rev-parse HEAD)
echo 0.1.1 >VERSION
sed -i 's/## \[Unreleased\]/## [Unreleased]\n\n## [0.1.1] - 2026-10-02\n### Migration\n- Test de rollback./' CHANGELOG.md
sed -i -E 's#(stalwartlabs/stalwart:v0\.16\.24)@sha256:[0-9a-f]{64}#\1@sha256:0000000000000000000000000000000000000000000000000000000000000000#' docker-compose.yml
git -c user.name=e2e -c user.email=e2e@example.test commit -qam "e2e : version cassée"
git tag v0.1.1
git checkout -q "$prev"
if ./install.sh upgrade 0.1.1 >out-rollback.txt 2>&1; then rc=0; else rc=$?; fi
t "rollback : upgrade signalé en échec" test "$rc" != 0
t "rollback : annonce de restauration" grep -q "version $cur restaurée" out-rollback.txt
t "rollback : version restaurée dans .env" test "$(envv STALMAIL_VERSION)" = "$cur"
t "rollback : commit d'origine restauré" test "$(git rev-parse HEAD)" = "$prev"
t "rollback : données intactes (compte alice)" test "$(echo '[["x:Account/query",{"filter":{"name":"alice"}},"q"]]' | api | jq -r '.methodResponses[0][1].ids | length')" = 1
t "rollback : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'
t "upgrade : saut de 2 mineures Stalwart refusé" bash -c 'source ./install.sh; ! stalwart_upgrade_allowed v0.16.24 v0.18.0'
```

- [ ] **Step 2: Lancer le test — échec attendu**

Run: `bash tests/e2e-install.sh`
Expected: `out-backup.txt` contient `Erreur : usage : …` ; échec dès `backup`.

- [ ] **Step 3: Créer `CHANGELOG.md`**

```markdown
# Changelog

Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versions [SemVer](https://semver.org/lang/fr/).
Chaque version a une section « Migration », affichée par `./install.sh upgrade` avant la mise à jour.

## [Unreleased]

## [0.1.0] - 2026-10-01

### Ajouté
- `install.sh` : installation en une commande (Stalwart v0.16.24 + frontal Caddy), bootstrap par l'API avec reprise, compte utilisateur, alias `postmaster@`/`abuse@`, client OAuth, certificats Let's Encrypt, relais SMTP optionnel, DNS à créer, diagnostic de délivrabilité.
- `install.sh status`, `install.sh backup`, `install.sh upgrade <version>` avec retour arrière automatique.

### Migration
- Aucune (première version).
```

- [ ] **Step 4: Implémenter dans `install.sh`**

Ajouter après `cmd_status` :

```bash
# ---------- Sauvegarde, restauration, mise à jour ----------

ALPINE=alpine:3.22@sha256:5291449c3df73caf6ed85e649dec1b9e818b39a5d8c871e97afc13e9cd5e8fa8

do_backup() {
  local ts dir out
  ts=$(date -u +%Y%m%dT%H%M%SZ)
  mkdir -p backups
  dir=$(mktemp -d "backups/.$ts.XXXXXX"); TMPFILES+=("$dir")
  out="backups/$ts.tar.gz"
  info "Sauvegarde : arrêt de Stalwart…" >&2
  compose stop stalwart >/dev/null
  if ! docker run --rm -v "${PROJECT}_stalwart-etc:/v/etc:ro" -v "${PROJECT}_stalwart-data:/v/data:ro" "$ALPINE" \
      tar czf - -C /v etc data >"$dir/volumes.tar.gz"; then
    compose start stalwart >/dev/null
    die "sauvegarde des volumes impossible"
  fi
  compose start stalwart >/dev/null
  cp "$ENV_FILE" "$dir/env"
  tar czf "$out" -C "$dir" volumes.tar.gz env
  chmod 600 "$out"
  info "Sauvegarde : $out" >&2
  printf '%s\n' "$out"
}

restore_backup() {
  local archive=$1 dir
  dir=$(mktemp -d); TMPFILES+=("$dir")
  tar xzf "$archive" -C "$dir"
  compose stop stalwart >/dev/null 2>&1 || true
  docker run --rm -i -v "${PROJECT}_stalwart-etc:/v/etc" -v "${PROJECT}_stalwart-data:/v/data" "$ALPINE" \
    sh -c 'find /v/etc /v/data -mindepth 1 -delete && tar xzf - -C /v' <"$dir/volumes.tar.gz"
  cp "$dir/env" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
}

health_check() {
  load_env
  wait_http "$API_URL/.well-known/jmap" || { warn "santé : Stalwart ne répond pas"; return 1; }
  [[ $(auth_status "$STALWART_ADMIN") == 200 ]] || { warn "santé : administrateur refusé"; return 1; }
  oauth_login_ok || { warn "santé : connexion OAuth impossible"; return 1; }
  [[ $(curl -sk -o /dev/null -w '%{http_code}' --resolve "$MAIL_HOSTNAME:$WEBMAIL_PORT:127.0.0.1" \
    "https://$MAIL_HOSTNAME:$WEBMAIL_PORT/") == 200 ]] || { warn "santé : webmail injoignable"; return 1; }
}

cmd_backup() {
  load_env
  do_backup >/dev/null
}

cmd_upgrade() {
  local target=${1:-} self cur ref prev archive
  [[ -n $target ]] || die "usage : $0 upgrade <version>"
  # git checkout réécrit ce script : on s'exécute depuis une copie.
  if [[ -z ${STALMAIL_SELF_COPY:-} ]]; then
    self=$(mktemp)
    cp "$STALMAIL_DIR/install.sh" "$self"
    STALMAIL_SELF_COPY=$self STALMAIL_DIR=$STALMAIL_DIR exec bash "$self" upgrade "$target"
  fi
  TMPFILES+=("$STALMAIL_SELF_COPY")
  load_env
  cur=$STALMAIL_VERSION
  git rev-parse --git-dir >/dev/null 2>&1 || die "la mise à jour nécessite une installation par « git clone »"
  prev=$(git rev-parse HEAD)
  if [[ $target == "$cur" ]]; then
    ref=HEAD
  else
    git fetch --tags --quiet 2>/dev/null || warn "git fetch impossible : utilisation des versions locales"
    ref="v$target"
    git rev-parse -q --verify "refs/tags/$ref" >/dev/null || die "version inconnue : $target"
  fi
  stalwart_upgrade_allowed "$(stalwart_version_in <docker-compose.yml)" "$(git show "$ref:docker-compose.yml" | stalwart_version_in)" \
    || die "cette version fait sauter plus d'une version mineure de Stalwart : installez d'abord une version intermédiaire"
  info "Notes de migration $cur → $target :"
  git show "$ref:CHANGELOG.md" | changelog_between /dev/stdin "$cur" "$target"
  confirm "Poursuivre la mise à jour ?"
  archive=$(do_backup)
  [[ $ref == HEAD ]] || git checkout -q "$ref"
  env_set STALMAIL_VERSION "$target"
  if compose pull -q stalwart && compose up -d --build --force-recreate --wait >/dev/null && health_check; then
    info "Mise à jour vers $target terminée (sauvegarde : $archive)"
  else
    warn "échec de la mise à jour : restauration de $archive"
    compose down >/dev/null 2>&1 || true
    git checkout -q "$prev"
    restore_backup "$archive"
    compose up -d --build --force-recreate --wait >/dev/null
    health_check || die "la restauration a échoué : intervention manuelle nécessaire (sauvegarde : $archive)"
    die "mise à jour annulée, version $cur restaurée"
  fi
}
```

Dans `main`, compléter le `case` :

```bash
  case ${1:-install} in
    install) cmd_install ;;
    status) cmd_status ;;
    backup) cmd_backup ;;
    upgrade) shift; cmd_upgrade "$@" ;;
    *) die "usage : $0 [install|status|backup|upgrade <version>]" ;;
  esac
```

- [ ] **Step 5: Lancer le test — succès attendu**

Run: `bash tests/e2e-install.sh`
Expected: `# 40 ok, 0 échec(s)`.

- [ ] **Step 6: Non-régression et commit**

Run: `bash tests/unit.sh && shellcheck install.sh tests/*.sh`
Expected: `# 36 ok, 0 échec(s)`, ShellCheck muet.

```bash
git add install.sh CHANGELOG.md tests/e2e-install.sh
git commit -m "feat(install): sauvegarde et mise à jour avec retour arrière automatique"
```

---

### Task 6: CI, README et mise à jour de la spec

**Files:**
- Create: `.github/workflows/install.yml`
- Create: `README.md`
- Modify: `docs/superpowers/specs/2026-09-30-stalmail-design.md` (§3, §4.1, §4.2, §4.5, §9, §10)

**Interfaces:**
- Consumes : `tests/unit.sh`, `tests/stack.sh`, `tests/e2e-install.sh`, `install.sh`.

- [ ] **Step 1: Écrire le workflow CI**

`.github/workflows/install.yml` :

```yaml
name: install

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  install:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - name: Dépendances
        run: sudo apt-get update -q && sudo apt-get install -yq shellcheck jq
      - name: ShellCheck
        run: shellcheck install.sh tests/*.sh
      - name: Tests unitaires
        run: bash tests/unit.sh
      - name: Pile compose
        run: bash tests/stack.sh
      - name: Installation de bout en bout
        run: bash tests/e2e-install.sh
```

- [ ] **Step 2: Vérifier la syntaxe du workflow**

Run: `uv run -q --no-project --with pyyaml python -c "import yaml; d = yaml.safe_load(open('.github/workflows/install.yml')); print([s.get('name') for s in d['jobs']['install']['steps']])"`
Expected: `[None, 'Dépendances', 'ShellCheck', 'Tests unitaires', 'Pile compose', 'Installation de bout en bout']`.

- [ ] **Step 3: Écrire `README.md`**

```markdown
# stalmail

Un serveur mail complet en une commande : [Stalwart](https://stalw.art) (SMTP, IMAP, JMAP, administration) et le webmail stalmail-web, derrière Caddy (HTTPS automatique).

## Prérequis

- Un serveur Linux avec une IP publique fixe, Docker et Docker Compose v2, `curl`, `jq`, `openssl`.
- Un nom de domaine, et un nom d'hôte pour le serveur (ex. `mail.exemple.fr`) dont l'enregistrement A pointe vers le serveur.
- Ports ouverts : 25, 80, 443, 465, 993, 4190 et 8443 (administration, à réserver à votre IP ou à un VPN).
- Le reverse DNS (PTR) de l'IP réglé sur le nom d'hôte, chez votre hébergeur.
- Le port 25 **sortant** ouvert. Beaucoup d'hébergeurs (OVH, Hetzner, Scaleway…) et tous les FAI résidentiels le bloquent : `install.sh` le détecte et propose un relais SMTP.

## Installation

```bash
git clone https://github.com/kkzakaria/stalmail.git && cd stalmail && ./install.sh
```

Le script demande le nom d'hôte, le domaine et l'adresse du premier utilisateur, démarre les services, configure Stalwart, puis affiche :

- l'administrateur Stalwart et le mot de passe du premier utilisateur (**une seule fois** ; ils restent dans `.env`, lisible par vous seul) ;
- les enregistrements DNS à créer (MX, SPF, DKIM, DMARC, A) ;
- un diagnostic de délivrabilité.

Mode non interactif : exportez `MAIL_HOSTNAME`, `MAIL_DOMAIN`, `ADMIN_EMAIL` (et éventuellement `RELAY_HOST`, `RELAY_PORT`, `RELAY_USER`, `RELAY_PASS`).

`./install.sh` peut être relancé sans risque : il ne recrée rien qui existe déjà.

## Exploitation

| Commande | Effet |
|---|---|
| `./install.sh status` | État des services, espace disque, expiration des certificats, délivrabilité |
| `./install.sh backup` | Arrêt de Stalwart quelques secondes, archive `backups/<date>.tar.gz` (données, configuration, `.env`) |
| `./install.sh upgrade <version>` | Notes de migration, sauvegarde, mise à jour ; retour automatique à l'état précédent en cas d'échec |

### Sauvegardes hors du serveur

`backups/` reste sur le serveur : copiez les archives ailleurs, par exemple avec [restic](https://restic.net) ou [rclone](https://rclone.org). Elles contiennent `.env` (secrets) : chiffrez la destination.

### Corbeille et Indésirables

Stalwart vide automatiquement ces dossiers après 30 jours (`DataRetention.expungeTrashAfter`, réglable dans l'administration).

## Récupération

**Mot de passe administrateur perdu, ou installation interrompue pendant l'initialisation de Stalwart :**

1. Dans `.env`, renseignez `STALWART_RECOVERY_ADMIN='admin:<un mot de passe>'`.
2. `docker compose up -d --force-recreate stalwart`
3. Connectez-vous à `https://<nom d'hôte>:8443/admin` avec ce compte et réinitialisez le mot de passe de `admin@<domaine>` ; reportez-le dans `STALWART_ADMIN`.
4. Videz `STALWART_RECOVERY_ADMIN` et refaites l'étape 2.

## Données personnelles (RGPD)

Vous êtes responsable du traitement des données de votre serveur. stalmail-web ne charge aucune ressource externe et n'envoie aucune télémétrie.
```

- [ ] **Step 4: Mettre la spec à jour (écarts validés)**

Dans `docs/superpowers/specs/2026-09-30-stalmail-design.md` :

- §3 : ajouter `site/`, `VERSION`, `tests/` et `spikes/` à l'arborescence.
- §4.1 : ports Stalwart `25, 465, 993, 4190` (sans 587, avec la raison) ; API sur `127.0.0.1:${STALWART_API_PORT:-18080}` (loopback) ; `stalmail-web` construit localement (`build: .`) jusqu'à la publication GHCR (plan 4).
- §4.2 : ajouter `ADMIN_EMAIL_PASSWORD`, `STALWART_API_PORT`, `TLS_MODE`, `ACME_DIRECTORY` au gabarit ; valeurs entre apostrophes.
- §4.5.5 : relais = `x:MtaRoute` `Relay` nommé `relay` + `x:MtaOutboundStrategy.route.else = "'relay'"` (retour à `'mx'` sans relais) — retirer la mention « à établir au plan 2 ».
- §9 : ajouter le job `install` (ShellCheck, unit, stack, e2e).
- §10 : la sauvegarde inclut le volume de configuration ; `upgrade` = `git checkout v<version>` + rebuild ; l'installation se fait par `git clone`.
- §11 : retirer « rattachement d'un `x:MtaRoute` Relay » des vérifications restantes.

Run: `grep -nE '587|à établir au plan 2|Restent à vérifier' docs/superpowers/specs/2026-09-30-stalmail-design.md`
Expected: plus de mention de 587 comme port publié, plus de « à établir au plan 2 » ; « Restent à vérifier » ne cite que le renouvellement ACME en staging.

- [ ] **Step 5: Suite complète**

Run: `shellcheck install.sh tests/*.sh && bash tests/unit.sh && bash tests/stack.sh && bash tests/e2e-install.sh`
Expected: ShellCheck muet ; `# 36 ok`, `# 12 ok`, `# 40 ok`, 0 échec.

- [ ] **Step 6: Commit**

```bash
git add .github/workflows/install.yml README.md docs/superpowers/specs/2026-09-30-stalmail-design.md
git commit -m "ci(install): tests d'installation en CI ; README ; spec alignée sur le plan 2"
```
