#!/usr/bin/env bash
# CI : avant un test de bout en bout, attend que les ports de stalmail soient libres et dit qui les occupe.
# Usage : ci-wait-ports.sh [port…] (par défaut ceux d'une installation standard).
# Certains runners GitHub ont un service « outbound-proxy » sur 127.0.0.2:443 qui ne part jamais : un port 0.0.0.0:443
# ne peut alors pas être ouvert (install.sh le refuse, Docker aussi). Inutile d'attendre : échec immédiat, relancer le job.
set -euo pipefail
ports=("$@")
((${#ports[@]})) || ports=(25 80 443 465 993 4190 8443)
busy() {
  local p out=''
  for p in "${ports[@]}"; do
    if ss -Hltn "sport = :$p" | grep -q .; then out+="$p "; fi
  done
  printf '%s' "$out"
}
for i in $(seq 1 30); do
  b=$(busy)
  [[ -z $b ]] && { echo "ports libres"; exit 0; }
  if ((i == 1)) && sudo ss -Hltnp | grep -q '"outbound-proxy"' && [[ " $b " == *" 443 "* ]]; then
    sudo ss -Hltnp "sport = :443" || true
    echo "::error::runner GitHub avec « outbound-proxy » sur le port 443 (il ne le libère pas) : relancez le job (« Re-run failed jobs »)."
    exit 1
  fi
  sleep 2
done
echo "::warning::ports encore occupés après 60 s : $b"
for p in $b; do sudo ss -Hltnp "sport = :$p" || true; done
sudo docker ps --format '{{.Names}} {{.Ports}}' || true
exit 1
