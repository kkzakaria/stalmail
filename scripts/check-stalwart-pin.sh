#!/usr/bin/env bash
# Vérifie que l'empreinte épinglée de Stalwart (et de stalwart-migrate) est bien celle de son étiquette (sur Docker Hub), et que
# compose.dev.yml épingle la même image que docker-compose.yml. Une PR qui ne changerait que l'étiquette
# ferait sinon tourner l'ancienne image en silence. Étiquettes flottantes (alpine:3.25…) non vérifiées : leur
# empreinte avance légitimement.
set -euo pipefail
cd "$(dirname "$0")/.."
pin=$(grep -oE 'stalwartlabs/stalwart:v[^ ]+' docker-compose.yml | head -n 1)
dev=$(grep -oE 'stalwartlabs/stalwart:v[^ ]+' compose.dev.yml | head -n 1)
[[ $pin == "$dev" ]] || { echo "compose.dev.yml ($dev) diffère de docker-compose.yml ($pin)" >&2; exit 1; }
# Outil de migration (service stalwart-migrate) : vérifié lui aussi quand le compose l'épingle.
migrate=$(grep -oE 'stalwartlabs/stalwart-migrate:[^ ]+' docker-compose.yml | head -n 1 || true)
for ref in "$pin" ${migrate:+"$migrate"}; do
  want=${ref#*@}
  [[ $want == sha256:* ]] || { echo "${ref%@*} n'est pas épinglé par empreinte" >&2; exit 1; }
  got=$(docker buildx imagetools inspect "${ref%@*}" --format '{{.Manifest.Digest}}')
  [[ $got == "$want" ]] || { echo "${ref%@*} a l'empreinte $got sur Docker Hub, pas $want" >&2; exit 1; }
  echo "ok - ${ref%@*} épinglé sur $want"
done
