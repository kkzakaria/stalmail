#!/usr/bin/env bash
# stalmail — installation en une ligne, sur un serveur Ubuntu ou Debian vierge :
#   curl -fsSL https://raw.githubusercontent.com/kkzakaria/stalmail/main/setup.sh | sudo bash
# Installe les prérequis, clone stalmail dans /opt/stalmail, se place sur la dernière version signée, puis lance l'assistant web.
# Option : … | sudo bash -s -- --hostname mail.exemple.fr (nom déjà pointé sur ce serveur, si le certificat pour l'IP est impossible).
# Tout est dans des fonctions et main n'est appelé qu'à la dernière ligne : un téléchargement tronqué n'exécute rien.
# Lu sur main sans signature (l'ancre est GitHub + TLS) ; voie vérifiable : README, « Installation en une ligne ».
set -euo pipefail

REPO_URL=https://github.com/kkzakaria/stalmail.git
SETUP_LINE="curl -fsSL https://raw.githubusercontent.com/kkzakaria/stalmail/main/setup.sh | sudo bash"
MIN_VERSION=1.4.0
DOCKER_KEY_FPR=9DC858229FC7DD38854AE2D88D81803C0EBFCD88
# Copie exacte de release-signers (tests/setup-unit.sh le vérifie) : le dépôt n'est pas encore là pour le lire.
SIGNERS=$(cat <<'EOF'
# Clés autorisées à signer les versions de stalmail (format allowed_signers de ssh-keygen).
# upgrade n'exécute une version que signée par une clé de ce fichier, lu dans la version qui la précède.
kkzakaria@outlook.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHoFMmhcsgjk8D+/jag/sMJs9ib8xaX313TLUyJeA9+T
EOF
)

die() { printf 'Erreur : %s\n' "$*" >&2; exit 1; }
info() { printf '%s\n' "$*"; }

# Mêmes règles qu'install.sh (version_lt, latest_version) : ce script tourne avant que le dépôt existe.
# version_lt A B : B est antérieure à A.
version_lt() { [[ ${1#v} != "${2#v}" && $(printf '%s\n' "${1#v}" "${2#v}" | sort -V | head -n 1) == "${2#v}" ]]; }

os_supported() {
  case "$1 $2" in
    "ubuntu 22.04" | "ubuntu 24.04" | "ubuntu 26.04" | "debian 12" | "debian 13") return 0 ;;
    *) return 1 ;;
  esac
}

docker_repo_line() {
  printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' "$3" "$1" "$2"
}

# Version de Compose ($1, « v2.29.1 » ou « 2.29.1 ») suffisante : 2.17 ou plus.
compose_ok() { [[ $1 =~ ^v?[0-9]+\.[0-9]+\.[0-9]+ ]] && ! version_lt 2.17.0 "${BASH_REMATCH[0]}"; }

# Dernière étiquette vX.Y.Z du dépôt $1 (pré-versions ignorées).
latest_tag() {
  git -C "${1:-.}" tag -l | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | sed 's/^v//' | sort -V | tail -n 1 | grep . | sed 's/^/v/'
}

# Le fichier $1 ne contient que la clé du dépôt Docker : empreinte de chaque clé principale (pas des sous-clés).
# Une clé de plus dans le fichier serait aussi crue par apt pour ce dépôt : refusée.
docker_key_ok() {
  [[ $(gpg --show-keys --with-colons "$1" 2>/dev/null | awk -F: '$1 == "pub" { p = 1; next } $1 == "fpr" && p { print $10 } { p = 0 }') == "$DOCKER_KEY_FPR" ]]
}

# Paquets Docker de la distribution : docker-ce les remplace (conflit apt), ce qui arrêterait les conteneurs en marche.
# Liste de la documentation officielle de Docker ; affiche ceux qui sont installés.
DISTRO_DOCKER_PKGS=(docker.io docker-compose docker-compose-v2 docker-doc podman-docker containerd runc)
distro_docker_pkgs() {
  # Paquet inconnu (serveur vierge) : dpkg-query sort en 1 ; absent : rien d'installé par apt. Aucun des deux n'est un conflit.
  { dpkg-query -W -f='${db:Status-Status} ${Package}\n' "${DISTRO_DOCKER_PKGS[@]}" 2>/dev/null || true; } | awk '$1 == "installed" { print $2 }'
}

docker_ready() { compose_ok "$(docker compose version --short 2>/dev/null)"; }

# Avant toute modification : Docker à installer, mais des paquets de la distribution seraient retirés.
check_docker_conflicts() {
  local pkgs
  pkgs=$(distro_docker_pkgs | tr '\n' ' ')
  [[ -z $pkgs ]] || die "Docker Compose 2.17 ou plus est absent, et des paquets Docker de la distribution sont installés (${pkgs% }) : les remplacer par Docker officiel arrêterait vos conteneurs. Rien n'a été modifié. Arrêtez vos conteneurs et retirez ces paquets (apt-get remove ${pkgs% }), ou installez vous-même Docker Compose 2.17 ou plus, puis relancez."
}

# Installation déjà commencée ou terminée dans $1 : setup.sh n'y touche pas (ni fetch ni checkout).
# Une mise à jour passe par ./install.sh upgrade (sauvegarde, migrations, chaîne de confiance) ;
# un relancement pendant l'assistant ne doit pas changer l'arbre sous install.sh en plein travail.
existing_install() { [[ -e $1/.env || -e $1/.setup ]]; }

# Même règle que cmd_setup_web d'install.sh.
install_finished() { [[ -e $1/.setup/done || (-e $1/.env && ! -e $1/.setup/state.json) ]]; }

# Arbre de travail prêt dans $2 : installation existante laissée telle quelle, sinon dernière version vérifiée du dépôt $1.
prepare_tree() {
  if existing_install "$2"; then
    info "stalmail est déjà présent dans $2 : sa version n'est pas modifiée ici."
    if install_finished "$2"; then info "Pour mettre à jour : cd $2 && ./install.sh upgrade latest"; fi
    return 0
  fi
  fetch_verified "$1" "$2"
}

# Lance l'assistant de $1 (nom de secours $2). Installation terminée : rien à lancer (prepare_tree a donné le conseil
# de mise à jour), et une version antérieure à 1.4.0 n'aurait pas « setup-web ».
launch_setup() {
  if install_finished "$1"; then exit 0; fi
  [[ -f $1/install.sh ]] || die "$1/install.sh introuvable : ce dossier n'est pas une installation complète de stalmail. Déplacez-le ou supprimez-le vous-même, puis relancez."
  cd "$1"
  STALMAIL_SETUP_HOSTNAME=$2 exec bash ./install.sh setup-web
}

require_root() { ((EUID == 0)) || die "lancez la ligne en root : $SETUP_LINE"; }

check_os() {
  local ID="" VERSION_ID=""
  [[ -r /etc/os-release ]] || die "système inconnu (/etc/os-release absent) : stalmail demande Ubuntu 22.04, 24.04, 26.04 ou Debian 12, 13"
  # shellcheck disable=SC1091
  ID=$(. /etc/os-release && printf '%s' "${ID:-}") VERSION_ID=$(. /etc/os-release && printf '%s' "${VERSION_ID:-}")
  os_supported "$ID" "$VERSION_ID" \
    || die "système non pris en charge ($ID $VERSION_ID) : stalmail demande Ubuntu 22.04, 24.04, 26.04 ou Debian 12, 13. Rien n'a été modifié."
}

apt_install() { DEBIAN_FRONTEND=noninteractive apt-get install -yq "$@" </dev/null; }

install_base() {
  info "Installation des prérequis (git, jq, curl, openssl, python3…)…"
  DEBIAN_FRONTEND=noninteractive apt-get update -q </dev/null
  apt_install ca-certificates curl gnupg jq git openssl python3 openssh-client
}

# Docker et Compose depuis le dépôt apt officiel de Docker (Debian 12 n'a pas de Compose ≥ 2.17) (main ne l'appelle que si docker_ready échoue).
install_docker() {
  local id codename key
  info "Installation de Docker et Docker Compose (dépôt officiel de Docker)…"
  # shellcheck disable=SC1091
  id=$(. /etc/os-release && printf '%s' "$ID") codename=$(. /etc/os-release && printf '%s' "$VERSION_CODENAME")
  key=$(mktemp)
  curl -fsSL "https://download.docker.com/linux/$id/gpg" -o "$key" || die "téléchargement de la clé du dépôt Docker impossible"
  docker_key_ok "$key" || die "la clé téléchargée du dépôt Docker n'a pas l'empreinte attendue ($DOCKER_KEY_FPR) : installation arrêtée"
  install -m 0755 -d /etc/apt/keyrings
  install -m 0644 "$key" /etc/apt/keyrings/docker.asc
  rm -f "$key"
  docker_repo_line "$id" "$codename" "$(dpkg --print-architecture)" >/etc/apt/sources.list.d/docker.list
  DEBIAN_FRONTEND=noninteractive apt-get update -q </dev/null
  # buildx : « compose build » l'exige, docker build l'emploie (paquets de la documentation officielle).
  apt_install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  docker_ready || die "Docker Compose 2.17 ou plus introuvable après installation"
}

# Clone (ou met à jour) le dépôt $1 dans $2 et extrait la dernière version, seulement si sa signature est valide.
# Jamais de checkout d'une référence non vérifiée ; jamais de suppression d'un dossier existant.
fetch_verified() {
  local repo=$1 dir=$2 tag signers ok=0
  command -v ssh-keygen >/dev/null || die "ssh-keygen introuvable : installez le paquet openssh-client"
  ! version_lt 2.34.0 "$(git version | awk '{print $3}')" || die "git 2.34 ou plus requis pour vérifier la signature des versions"
  if [[ -e $dir || -L $dir ]]; then
    [[ ! -L $dir && -d $dir && $(git -C "$dir" rev-parse --show-toplevel 2>/dev/null) == "$(cd "$dir" && pwd -P)" \
      && $(git -C "$dir" remote get-url origin 2>/dev/null) == "$repo" ]] \
      || die "$dir existe mais n'est pas un clone de $repo : déplacez-le ou supprimez-le vous-même, puis relancez"
    # Un fichier suivi modifié serait conservé par le checkout, donc exécuté sans avoir été vérifié.
    # Sans index, rien n'a encore été extrait (clone --no-checkout d'un essai refusé) : rien à comparer.
    [[ ! -e $dir/.git/index || -z $(git -C "$dir" status --porcelain --untracked-files=no) ]] \
      || die "$dir contient des modifications locales (git -C $dir status) : annulez-les, puis relancez"
    git -C "$dir" fetch -q --tags --force origin || die "mise à jour de $dir depuis $repo impossible"
  else
    git clone -q --no-checkout "$repo" "$dir" || die "clonage de $repo impossible"
  fi
  tag=$(latest_tag "$dir") || die "aucune version publiée trouvée dans $repo"
  ! version_lt "$MIN_VERSION" "${tag#v}" || die "la dernière version publiée ($tag) est antérieure à $MIN_VERSION : elle n'a pas d'assistant web"
  signers=$(mktemp)
  printf '%s\n' "$SIGNERS" >"$signers"
  # Même contrôle que verify_release_tag d'install.sh : signature, puis nom inscrit dans l'objet signé.
  git -C "$dir" -c gpg.format=ssh -c gpg.ssh.allowedSignersFile="$signers" verify-tag "refs/tags/$tag" >/dev/null 2>&1 \
    && [[ $(git -C "$dir" for-each-ref --format='%(tag)' "refs/tags/$tag") == "$tag" ]] && ok=1
  rm -f "$signers"
  ((ok)) || die "la version $tag n'est pas signée par une clé de confiance de stalmail : installation arrêtée"
  git -C "$dir" -c advice.detachedHead=false checkout -q --detach "refs/tags/$tag" || die "extraction de $tag impossible"
  info "Version $tag vérifiée (signature) et extraite dans $dir"
}

main() {
  local hostname=""
  while (($#)); do
    case $1 in
      --hostname) [[ $# -ge 2 ]] || die "--hostname demande un nom"; hostname=$2; shift 2 ;;
      *) die "option inconnue : $1 (seule option : --hostname NOM)" ;;
    esac
  done
  # PATH sûr : root via sudo ou une session minimale peut hériter d'un PATH réduit ou piégé.
  export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
  umask 022
  require_root
  check_os
  if ! docker_ready; then check_docker_conflicts; fi
  install_base
  if ! docker_ready; then install_docker; fi
  prepare_tree "${STALMAIL_SETUP_REPO:-$REPO_URL}" /opt/stalmail
  launch_setup /opt/stalmail "$hostname"
}

[[ ${STALMAIL_SETUP_SOURCED:-} == 1 ]] || main "$@"
