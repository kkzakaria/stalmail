#!/usr/bin/env bash
# Tests de setup.sh (la ligne copiée-collée). Usage : bash tests/setup-unit.sh
# Fichier séparé de unit.sh : sourcer les deux scripts écraserait le main d'install.sh.
# shellcheck disable=SC2329,SC2317,SC2016  # faux gpg appelé indirectement par la fonction testée ; ligne de main attendue littérale
set -uo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
STALMAIL_SETUP_SOURCED=1
# shellcheck disable=SC1091  # source=../setup.sh : source suivi sans -x
source "$ROOT/setup.sh"
set +e

PASS=0 FAIL=0
t() {
  local name=$1; shift
  if "$@"; then echo "ok - $name"; PASS=$((PASS + 1)); else echo "not ok - $name"; FAIL=$((FAIL + 1)); fi
}
eq() { [[ $1 == "$2" ]] || { printf '    obtenu : %q\n    attendu : %q\n' "$1" "$2"; return 1; }; }
fails() { ! "$@"; }

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
# Dépôts de test isolés de la configuration git de l'utilisateur (signature des commits, etc.).
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.test GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.test

# os_supported
for v in "ubuntu 22.04" "ubuntu 24.04" "ubuntu 26.04" "debian 12" "debian 13"; do
  # shellcheck disable=SC2086  # découpage voulu : ID puis VERSION_ID
  t "os_supported $v" os_supported $v
done
for v in "ubuntu 20.04" "debian 11" "fedora 41" "ubuntu 24.10"; do
  # shellcheck disable=SC2086
  t "os_supported refuse $v" fails os_supported $v
done

# docker_repo_line
t "docker_repo_line debian" eq "$(docker_repo_line debian bookworm amd64)" \
  "deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian bookworm stable"

# compose_ok
t "compose 2.17.0 suffit" compose_ok 2.17.0
t "compose v2.29.1 suffit" compose_ok v2.29.1
t "compose v2.17.0 suffit" compose_ok v2.17.0
t "version_lt : même version, préfixes différents" fails version_lt v1.4.0 1.4.0
t "compose 2.16.9 trop ancien" fails compose_ok 2.16.9
t "compose absent" fails compose_ok ""

# SIGNERS : copie exacte de release-signers
t "SIGNERS == release-signers" eq "$SIGNERS" "$(cat "$ROOT/release-signers")"

# Script tronqué (curl | bash) : rien ne s'exécute avant la dernière ligne.
t "dernière ligne = appel de main" eq "$(grep -v '^[[:space:]]*$' "$ROOT/setup.sh" | tail -n 1)" \
  '[[ ${STALMAIL_SETUP_SOURCED:-} == 1 ]] || main "$@"'

# require_root
if ((EUID != 0)); then
  t "require_root : message avec sudo" eq "$( (require_root) 2>&1)" \
    "Erreur : lancez la ligne en root : curl -fsSL https://raw.githubusercontent.com/kkzakaria/stalmail/main/setup.sh | sudo bash"
fi

# docker_key_fingerprints : seules les clés principales comptent ; un trousseau à deux clés est refusé.
gpg() { cat "$TMP/gpg-out"; }
printf '%s\n' 'pub:-:4096:1:8D81803C0EBFCD88:1487788586:::-:::scESA::::::23::0:' \
  'fpr:::::::::9DC858229FC7DD38854AE2D88D81803C0EBFCD88:' \
  'sub:-:4096:1:7EA0A9C3F273FCD8:1487792064::::::s::::::23:' \
  'fpr:::::::::D3306A018370199E527AE7317EA0A9C3F273FCD8:' >"$TMP/gpg-out"
t "clé Docker reconnue" docker_key_ok "$TMP/k"
printf '%s\n' 'pub:-:255:22:AAAA:1::::::scESC::::::23::0:' 'fpr:::::::::0000000000000000000000000000000000000000:' >>"$TMP/gpg-out"
t "trousseau avec une clé de plus refusé" fails docker_key_ok "$TMP/k"
printf '%s\n' 'pub:-:255:22:AAAA:1::::::scESC::::::23::0:' 'fpr:::::::::0000000000000000000000000000000000000000:' >"$TMP/gpg-out"
t "autre clé refusée" fails docker_key_ok "$TMP/k"
unset -f gpg

# Docker de la distribution : arrêt avant toute modification (docker-ce le retirerait).
dpkg-query() { printf '%s\n' "$FAKE_DPKG"; }
FAKE_DPKG=$'installed docker.io\nnot-installed docker-doc\ninstalled containerd'
t "paquets Docker de la distribution listés" eq "$(distro_docker_pkgs)" $'docker.io\ncontainerd'
t "conflit : arrêt avec la liste" eq "$( (check_docker_conflicts) 2>&1 | grep -o '(docker.io containerd)')" "(docker.io containerd)"
FAKE_DPKG='not-installed docker.io'
t "sans paquet de la distribution : on continue" eq "$( (check_docker_conflicts) 2>&1; echo "rc=$?")" "rc=0"
# Serveur vierge : dpkg-query ne connaît aucun des paquets (sortie 1, rien sur stdout) ; sous set -euo pipefail comme main.
dpkg-query() { echo "dpkg-query: no packages found matching docker.io" >&2; return 1; }
t "serveur vierge : pas de conflit, le script continue" eq "$( (set -euo pipefail; check_docker_conflicts; echo suite) 2>&1)" suite
dpkg-query() { printf 'installed docker.io\n'; echo "dpkg-query: no packages found matching docker-doc" >&2; return 1; }
t "paquet connu parmi des inconnus : conflit vu" eq "$( (set -euo pipefail; distro_docker_pkgs) 2>&1)" docker.io
unset -f dpkg-query
mkdir "$TMP/bin"; for c in awk tr; do ln -s "$(command -v "$c")" "$TMP/bin/$c"; done # PATH sans dpkg-query
t "dpkg-query absent : pas de conflit" eq "$( (set -euo pipefail; export PATH="$TMP/bin"; check_docker_conflicts; echo suite) 2>&1)" suite

# ---------- fetch_verified sur des dépôts locaux ----------
ssh-keygen -q -t ed25519 -N "" -f "$TMP/key" -C test
ssh-keygen -q -t ed25519 -N "" -f "$TMP/other" -C other
SIGNERS="t@example.test $(cut -d' ' -f1,2 "$TMP/key.pub")"
sign() { git -C "$1" -c gpg.format=ssh -c user.signingkey="$2" tag -s -m "$3" "$3"; }

new_origin() {
  rm -rf "$TMP/origin"
  git init -q -b main "$TMP/origin"
  echo v >"$TMP/origin/README"
  git -C "$TMP/origin" add README
  git -C "$TMP/origin" commit -q -m init
}
head_of() { git -C "$1" rev-parse -q --verify HEAD; }
fv() { (fetch_verified "$TMP/origin" "$1") >"$TMP/out" 2>&1; }

new_origin
git -C "$TMP/origin" tag v1.4.0-rc1
sign "$TMP/origin" "$TMP/key" v1.3.0
git -C "$TMP/origin" tag v1.10.0-rc1
sign "$TMP/origin" "$TMP/key" v1.4.0
t "latest_tag ignore les pré-versions" eq "$(latest_tag "$TMP/origin")" v1.4.0
t "latest_tag compare en version" eq "$(git -C "$TMP/origin" tag v1.10.0 && latest_tag "$TMP/origin"; git -C "$TMP/origin" tag -d v1.10.0 >/dev/null)" v1.10.0

t "étiquette signée : extraite" fv "$TMP/c1"
t "extraction détachée sur l'étiquette" eq "$(head_of "$TMP/c1")" "$(git -C "$TMP/origin" rev-parse 'v1.4.0^{commit}')"
t "HEAD détaché" fails git -C "$TMP/c1" symbolic-ref -q HEAD

# Nouvelle version signée : le clone existant est mis à jour.
echo w >"$TMP/origin/README"; git -C "$TMP/origin" commit -qam w
sign "$TMP/origin" "$TMP/key" v1.4.1
t "clone existant mis à jour" fv "$TMP/c1"
t "clone existant sur v1.4.1" eq "$(head_of "$TMP/c1")" "$(git -C "$TMP/origin" rev-parse 'v1.4.1^{commit}')"

# Dernière étiquette non signée : arrêt, rien d'extrait.
git -C "$TMP/origin" tag v1.5.0
t "non signée refusée" fails fv "$TMP/c2"
t "non signée : rien d'extrait" fails test -e "$TMP/c2/README"
t "essai refusé puis relancé : pas de fausse modification locale" eq "$(git -C "$TMP/c2" tag -d v1.5.0 >/dev/null; git -C "$TMP/origin" tag -d v1.5.0 >/dev/null; fv "$TMP/c2" && cat "$TMP/c2/README"; git -C "$TMP/origin" tag v1.5.0)" w
t "non signée : clone existant inchangé" eq "$(fv "$TMP/c1"; head_of "$TMP/c1")" "$(git -C "$TMP/origin" rev-parse 'v1.4.1^{commit}')"
git -C "$TMP/origin" tag -d v1.5.0 >/dev/null
rm -rf "$TMP/c1" # étiquette v1.5.0 gardée par le clone (pas de --prune-tags) : on repart d'un clone neuf

# Signée par une autre clé.
sign "$TMP/origin" "$TMP/other" v1.5.0
t "autre clé refusée" fails fv "$TMP/c3"
t "autre clé : rien d'extrait" fails test -e "$TMP/c3/README"
git -C "$TMP/origin" tag -d v1.5.0 >/dev/null

# Signée puis renommée : l'objet signé dit v1.4.1, la référence dit v1.5.0.
git -C "$TMP/origin" update-ref refs/tags/v1.5.0 "$(git -C "$TMP/origin" rev-parse refs/tags/v1.4.1)"
t "étiquette renommée refusée" fails fv "$TMP/c4"
t "renommée : rien d'extrait" fails test -e "$TMP/c4/README"
t "renommée : message" grep -q "v1.5.0" "$TMP/out"
git -C "$TMP/origin" tag -d v1.5.0 >/dev/null

# Plancher 1.4.0 : une vieille version, même signée, est refusée.
new_origin
sign "$TMP/origin" "$TMP/key" v1.3.9
t "version < 1.4.0 refusée" fails fv "$TMP/c5"
t "< 1.4.0 : rien d'extrait" fails test -e "$TMP/c5/README"
t "< 1.4.0 : message" grep -q "1.4.0" "$TMP/out"

# Aucune étiquette.
new_origin
t "aucune version refusée" fails fv "$TMP/c6"

# Dossier existant qui n'est pas un clone du dépôt : arrêt, contenu intact.
sign "$TMP/origin" "$TMP/key" v1.4.0
mkdir "$TMP/c7"; echo donnée >"$TMP/c7/fichier"
t "dossier étranger refusé" fails fv "$TMP/c7"
t "dossier étranger intact" eq "$(cat "$TMP/c7/fichier")" donnée
git init -q "$TMP/c8"; git -C "$TMP/c8" remote add origin https://example.test/autre.git
t "clone d'un autre dépôt refusé" fails fv "$TMP/c8"
mkdir "$TMP/c9-real"; ln -s "$TMP/c9-real" "$TMP/c9"
t "lien symbolique refusé" fails fv "$TMP/c9"
mkdir -p "$TMP/c10/sous"; git init -q "$TMP/c10"; git -C "$TMP/c10" remote add origin "$TMP/origin"
t "sous-dossier d'un clone refusé" fails fv "$TMP/c10/sous"

# Clone modifié localement : la modification serait exécutée sans être vérifiée.
fv "$TMP/c11"; echo piège >>"$TMP/c11/README"
t "modification locale refusée" fails fv "$TMP/c11"

# Installation existante (.env ou .setup/) : ni fetch ni checkout, même si une version plus récente existe.
for marker in .env .setup; do
  rm -rf "$TMP/c12"
  fv "$TMP/c12"
  if [[ $marker == .env ]]; then : >"$TMP/c12/.env"; else mkdir "$TMP/c12/.setup"; fi
  before=$(head_of "$TMP/c12")
  newer=v1.4.9$([[ $marker == .env ]] && echo 0 || echo 1)
  echo "$newer" >"$TMP/origin/README"; git -C "$TMP/origin" commit -qam "$newer"
  sign "$TMP/origin" "$TMP/key" "$newer"
  t "existante ($marker) : laissée telle quelle" prepare_tree "$TMP/origin" "$TMP/c12" >"$TMP/out"
  t "existante ($marker) : HEAD inchangé" eq "$(head_of "$TMP/c12")" "$before"
  t "existante ($marker) : aucun fetch" eq "$(git -C "$TMP/c12" tag -l "$newer")" ""
done
rm -rf "$TMP/c12/.setup"; : >"$TMP/c12/.env"
t "terminée : conseil upgrade" eq "$(prepare_tree "$TMP/origin" "$TMP/c12" | tail -n 1)" "Pour mettre à jour : cd $TMP/c12 && ./install.sh upgrade latest"
mkdir -p "$TMP/c12/.setup"; : >"$TMP/c12/.setup/state.json"
t "assistant en cours : pas de conseil upgrade" eq "$(prepare_tree "$TMP/origin" "$TMP/c12" | grep -c upgrade)" 0
rm -rf "$TMP/c13"
t "sans installation : version vérifiée extraite" prepare_tree "$TMP/origin" "$TMP/c13" >"$TMP/out"
t "sans installation : dernière version" eq "$(head_of "$TMP/c13")" "$(git -C "$TMP/origin" rev-parse 'v1.4.91^{commit}')"

# launch_setup : installation terminée (même antérieure à 1.4.0, sans setup-web) → sortie 0 sans lancer install.sh.
mkdir -p "$TMP/l1"; : >"$TMP/l1/.env"; printf 'echo "Erreur : usage"; exit 1\n' >"$TMP/l1/install.sh"
out=$( (launch_setup "$TMP/l1" "") 2>&1); rc=$?
t "launch_setup : terminée → code 0, install.sh non lancé" eq "$rc:$out" "0:"
mkdir -p "$TMP/l2/.setup"; : >"$TMP/l2/.setup/state.json"; : >"$TMP/l2/.env"
printf 'echo "$PWD $* $STALMAIL_SETUP_HOSTNAME"\n' >"$TMP/l2/install.sh"
t "launch_setup : en cours → setup-web avec le nom" eq "$( (launch_setup "$TMP/l2" mail.a.fr) 2>&1)" "$TMP/l2 setup-web mail.a.fr"
mkdir -p "$TMP/l3/.setup"
out=$( (launch_setup "$TMP/l3" "") 2>&1); rc=$?
t "launch_setup : install.sh absent → message clair" eq "$rc:$out" \
  "1:Erreur : $TMP/l3/install.sh introuvable : ce dossier n'est pas une installation complète de stalmail. Déplacez-le ou supprimez-le vous-même, puis relancez."

echo "$PASS ok, $FAIL échec(s)"
((FAIL == 0))
