#!/usr/bin/env bash
# CI : avant un test de bout en bout, attend que les ports de stalmail soient libres et dit qui les occupe.
# Un runner GitHub a parfois déjà un service sur 443 (cause inconnue) : sans cette attente, install.sh
# refuse de démarrer (« le port 443 est déjà utilisé ») et le job échoue sans rien expliquer.
set -euo pipefail
ports=(25 80 443 465 993 4190 8443)
busy() {
  local p out=''
  for p in "${ports[@]}"; do
    if ss -Hltn "sport = :$p" | grep -q .; then out+="$p "; fi
  done
  printf '%s' "$out"
}
for _ in $(seq 1 30); do
  b=$(busy)
  [[ -z $b ]] && { echo "ports libres"; exit 0; }
  sleep 2
done
echo "::warning::ports encore occupés après 60 s : $b"
for p in $b; do sudo ss -Hltnp "sport = :$p" || true; done
sudo docker ps --format '{{.Names}} {{.Ports}}' || true
exit 1
