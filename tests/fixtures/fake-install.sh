#!/usr/bin/env bash
# Faux install.sh pour tests/test_setup.py. Chaque appel est noté dans $FAKE_DIR/calls (arguments)
# et son environnement dans $FAKE_DIR/env.<sous-commande>. Sortie et code de retour pilotés par
# FAKE_<SOUS-COMMANDE>_OUT (lignes) et FAKE_<SOUS-COMMANDE>_RC ; FAKE_DETACH_WAIT : detach attend $FAKE_DIR/go.
set -euo pipefail
sub=${1:-install}
[[ $sub != wizard ]] || sub=${2:-}
printf '%s\n' "$*" >>"$FAKE_DIR/calls"
env >"$FAKE_DIR/env.$sub"
case $sub in
  validate) def='{"ok":true}' ;;
  check) def='{"ip":"1.2.3.4","a":"1.2.3.4","ptr":"mail.a.fr","port25":"ok","disk_free_kb":10485760}' ;;
  dns) def='{"records":[{"name":"a.fr","type":"MX","value":"10 mail.a.fr.","ok":true}],"readable":true}' ;;
  detach)
    def=''
    if [[ -n ${FAKE_DETACH_WAIT:-} ]]; then
      for _ in $(seq 100); do [[ -e $FAKE_DIR/go ]] && break; sleep 0.05; done
      [[ -e $FAKE_DIR/go ]] || echo timeout >"$FAKE_DIR/detach-timeout"
    fi ;;
  *) def='' ;;
esac
out=FAKE_${sub^^}_OUT rc=FAKE_${sub^^}_RC
if [[ -n ${!out-$def} ]]; then printf '%s\n' "${!out-$def}"; fi
exit "${!rc:-0}"
