# Version 0.4.2 : mises à jour enchaînées et passage de main — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `./install.sh upgrade <version>|latest` enchaîne seule les versions obligatoires, et chaque étape est appliquée par le `install.sh` de sa propre version (passage de main dès le début), pour qu'une version future (1.0.0) puisse porter la migration de Stalwart.

**Architecture:** `cmd_upgrade` devient un orchestrateur : il résout la cible (`latest` → plus haute étiquette `vX.Y.Z`), calcule le chemin à partir du fichier `upgrade-stops` de la version cible, affiche les notes de tout le chemin, demande une seule confirmation, puis pour chaque étape extrait le `install.sh` de l'étape (`git show v<étape>:install.sh` vers une copie temporaire, sans toucher à l'arbre de travail) et le lance avec la sous-commande interne `apply-upgrade <cur> <étape>`. Le corps actuel de `cmd_upgrade` à partir du garde-fou Stalwart (checkout compris, sous ses traps actuels) devient `cmd_apply_upgrade`. Une étape sans `cmd_apply_upgrade` (version < 0.4.2) est appliquée par le `cmd_apply_upgrade` de l'orchestrateur. Après un échec, l'orchestrateur ne présume pas de l'état : il fait juger la santé par le `install.sh` de la version atteinte (sous-commande interne `health-check`) avant de conclure.

**Tech Stack:** bash (`install.sh`, `set -euo pipefail`), git, docker compose, `jq`, ShellCheck ; tests `tests/unit.sh` (fonction `t`, `eq`) et `tests/e2e-install.sh` (`make_tag`).

**Spec:** `docs/superpowers/specs/2026-11-01-upgrade-migration-stalwart-1-design.md` (§4.1, §4.2, §4.3 ; §4.4 et §4.5 relèvent du plan 1.0.0, hors de ce plan).

## Global Constraints

- Versions de stalmail seulement ; l'utilisateur ne choisit ni ne voit de version de Stalwart (spec §1, §4.1).
- `latest` = plus haute étiquette `v[0-9]+.[0-9]+.[0-9]+` (pré-versions `-rc…` exclues), comparaison `sort -V`.
- Une seule confirmation pour tout le chemin, après les notes de toutes les étapes (spec §4.2).
- Chaque étape : contrôle de santé, sauvegarde, application, contrôle de santé (spec §4.2).
- Échec d'une étape : la santé est jugée par le `install.sh` de la **version atteinte** (`git show v<version atteinte>:install.sh` vers une copie neuve, puis `bash <copie> health-check` si elle contient `^cmd_health_check()`, sinon `load_env` puis `health_check` de l'orchestrateur). Version atteinte = la version de départ tant qu'aucune étape n'a réussi : c'est alors l'orchestrateur lui-même (script de la version de départ) qui juge, par `cmd_health_check` (révisé après la relecture de la PR #39, voir la dernière section). Sain → `mise à jour arrêtée en <version> (installation saine) : corrigez le problème affiché ci-dessus puis relancez ./install.sh upgrade <cible demandée>` ; non sain → `mise à jour arrêtée en <version> : l'installation ne répond pas, voir le message ci-dessus (sauvegardes dans backups/)`. Les étapes passées restent acquises. Le message de l'étape (« mise à jour annulée, version X restaurée ») précède : redondance assumée.
- `cmd_post_upgrade` et la sous-commande `post-upgrade` gardent **ce nom exact** : le script 0.4.1 déployé détecte `grep '^cmd_post_upgrade()'` puis lance `bash install.sh post-upgrade` (verrouillé par un test unitaire).
- `cmd_apply_upgrade` n'appelle jamais `confirm` : la seule confirmation est celle de l'orchestrateur (en e2e, `STALMAIL_ASSUME_YES=1` la rend muette, d'où une vérification à la relecture plutôt qu'un test).
- Contrat de passage de main (stable entre versions, la 1.0.0 en dépend) : sous-commande interne `apply-upgrade CUR STEP`, détectée par `grep -q '^cmd_apply_upgrade()'` sur la copie extraite ; lancée avec `STALMAIL_SELF_COPY=<copie> STALMAIL_DIR=<dépôt>` exportés ; elle refuse de s'exécuter sans `STALMAIL_SELF_COPY` (son `git checkout` réécrirait le script en cours). Code 0 : étape appliquée et saine ; autre code : message déjà affiché, état non présumé. Non listée dans l'usage.
- Contrat de bilan (stable entre versions) : sous-commande interne `health-check`, détectée par `grep -q '^cmd_health_check()'` sur la copie de la version atteinte ; lancée avec `STALMAIL_DIR=<dépôt>` ; elle fait `load_env` puis `health_check` ; code 0 = installation saine, autre code = installation qui ne répond pas. Une version dont le contrôle de santé change (Stalwart 1.0) le fournit ainsi à l'orchestrateur d'une autre version. Non listée dans l'usage.
- Les trois sous-commandes du contrat (`post-upgrade`, `apply-upgrade`, `health-check`) sont décrites dans un bloc de commentaire au-dessus de `cmd_apply_upgrade` et verrouillées par des tests unitaires de présence.
- Fichier `upgrade-stops` à la racine : une version obligatoire par ligne (`0.4.2`), lignes vides et `#` ignorées, espaces, tabulations et retours chariot retirés. Contenu livré : `0.4.2`.
- Exception (spec §4.1) : une installation ≤ 0.4.1 tape une fois `./install.sh upgrade 0.4.2` ; README et note de version 0.4.2 le disent.
- Messages en français, style des messages existants (`info`, `warn`, `die`).
- Commits signés, attribution de session en fin de message.

## Review Focus

- `upgrade latest` alors que l'installation est déjà à la dernière version, **ou en avance** sur la dernière étiquette (dépôt sur `main`) → message « déjà à jour (X) », code 0, aucune sauvegarde, aucun redémarrage (`latest ≤ cur`, jamais de rétrogradation silencieuse).
- `upgrade <version inférieure>` explicite (retour arrière de stalmail) → chemin direct d'une étape, sans passer par les arrêts ; le garde-fou Stalwart, désormais dans l'étape, décide **après** la confirmation (déplacé par rapport à 0.4.1, assumé).
- `git fetch --tags` impossible (hors ligne) → `latest` calculé sur les étiquettes locales, avertissement déjà existant conservé.
- Échec de la 2ᵉ étape d'un chemin à deux étapes → installation saine sur la 1ʳᵉ, `.env` `STALMAIL_VERSION` et `HEAD` sur la 1ʳᵉ, message d'arrêt.
- Étape cible antérieure à 0.4.2 (pas de `cmd_apply_upgrade`, seul cas réel : retour 0.4.2 → 0.4.1) → appliquée par le `cmd_apply_upgrade` de l'orchestrateur, qui exécute **son propre** `cmd_post_upgrade` (différence avec 0.4.1, assumée) ; testée en e2e.
- Pas de fichier `upgrade-stops` dans la version cible (`set -o pipefail`) → chemin direct, pas d'arrêt du script.

---

### Task 1: Résolution de `latest` et calcul du chemin

**Files:**
- Modify: `install.sh` (près de `version_lt`, l. ~109)
- Create: `upgrade-stops`
- Test: `tests/unit.sh` (section `# versions`)

**Interfaces:**
- Consumes: `version_lt A B` (vrai si B < A), existant.
- Produces:
  - `latest_version` : lit des étiquettes git sur stdin, imprime la plus haute version `X.Y.Z` sans `v` ; rien et code 1 s'il n'y en a pas.
  - `upgrade_path CUR TARGET` : lit le contenu de `upgrade-stops` sur stdin (`tr -d ' \t\r'` d'abord), imprime une version par ligne, dans l'ordre : les arrêts `s` tels que `CUR < s < TARGET`, puis `TARGET`. Si `TARGET` ≤ `CUR` (même version ou inférieure) : imprime seulement `TARGET`.

- [ ] **Step 1: Tests unitaires**

```bash
t "latest : plus haute étiquette" eq "$(printf 'v0.3.6\nv0.4.10\nv0.4.2\nv0.4.2-rc1\nfoo\n' | latest_version)" "0.4.10"
t "latest : aucune étiquette" eq "$(printf 'foo\n' | latest_version; echo $?)" "1"
t "chemin : arrêt intermédiaire" eq "$(printf '0.4.2\n' | upgrade_path 0.4.0 1.0.0 | paste -sd' ')" "0.4.2 1.0.0"
t "chemin : arrêts triés, hors bornes exclus" eq "$(printf '# c\n1.2.0\n\n0.4.2\n0.3.0\n' | upgrade_path 0.4.0 1.5.0 | paste -sd' ')" "0.4.2 1.2.0 1.5.0"
t "chemin : fichier livré, 0.4.1 → 1.0.0 par 0.4.2" eq "$(upgrade_path 0.4.1 1.0.0 <upgrade-stops | paste -sd' ')" "0.4.2 1.0.0"
t "chemin : CR ignoré" eq "$(printf '0.4.2\r\n' | upgrade_path 0.4.1 1.0.0 | paste -sd' ')" "0.4.2 1.0.0"
t "chemin : espaces ignorés" eq "$(printf '  0.4.2 \n' | upgrade_path 0.4.1 1.0.0 | paste -sd' ')" "0.4.2 1.0.0"
t "chemin : cible = arrêt" eq "$(printf '0.4.2\n' | upgrade_path 0.4.1 0.4.2 | paste -sd' ')" "0.4.2"
t "chemin : déjà au-delà de l'arrêt" eq "$(printf '0.4.2\n' | upgrade_path 0.4.2 1.0.0 | paste -sd' ')" "1.0.0"
t "chemin : même version" eq "$(printf '0.4.2\n' | upgrade_path 0.4.2 0.4.2 | paste -sd' ')" "0.4.2"
t "chemin : retour arrière direct" eq "$(printf '0.4.2\n' | upgrade_path 1.0.0 0.4.1 | paste -sd' ')" "0.4.1"
```

- [ ] **Step 2:** `bash tests/unit.sh` → les 11 nouveaux tests échouent (fonctions absentes).
- [ ] **Step 3:** Implémenter `latest_version` et `upgrade_path` dans `install.sh` (`grep -E`, `sort -V`, `version_lt`) ; créer `upgrade-stops` contenant `0.4.2` précédé d'un commentaire d'une ligne (« versions qu'on ne saute pas ; lu dans la version cible »).
- [ ] **Step 4:** `bash tests/unit.sh` → tout passe ; `shellcheck install.sh tests/*.sh scripts/*.sh` propre.
- [ ] **Step 5: Commit** `feat(upgrade) : latest et calcul du chemin de mise à jour`

### Task 2: Orchestrateur, passage de main et enchaînement

**Files:**
- Modify: `install.sh` (`cmd_upgrade` l. ~1300, `rollback_upgrade`, `main`)
- Test: `tests/e2e-install.sh` (`make_tag`, nouvelle section avant « restauration réelle »)

**Interfaces:**
- Consumes: `latest_version`, `upgrade_path` (Task 1) ; `version_lt`, `stalwart_upgrade_allowed`, `upgrade_refusal_msg`, `changelog_between`, `health_check`, `confirm`, `do_backup`, `rollback_upgrade`, `cmd_post_upgrade`, `env_set`, `load_env` (existants).
- Produces:
  - `cmd_upgrade TARGET_ARG` (`X.Y.Z` ou `latest`) : orchestrateur.
  - `cmd_apply_upgrade CUR STEP` : le corps actuel de `cmd_upgrade` à partir du garde-fou Stalwart (`stalwart_version_in <docker-compose.yml` contre `git show "v$STEP:docker-compose.yml"`), avec `target=$STEP` et `cur=$CUR` ; `health_check` d'entrée, `git checkout -q "v$STEP"` sous le trap INT/TERM existant, images, sauvegarde, `env_set STALMAIL_VERSION`, `compose up`, **`cmd_post_upgrade` appelé directement**, `rollback_upgrade`. Pas de `confirm`, pas de notes. `post_upgrade_target` supprimé.
  - `cmd_health_check` : `load_env` puis `health_check` ; sous-commande interne `health-check` dans `main` (contrat de bilan).
  - Sous-commande interne `apply-upgrade CUR STEP` dans `main` : `[[ -n ${STALMAIL_SELF_COPY:-} ]] || die "apply-upgrade : usage interne de ./install.sh upgrade"`, puis `TMPFILES+=("$STALMAIL_SELF_COPY")` et `cmd_apply_upgrade`.

Déroulé de `cmd_upgrade` (garder en tête la copie de soi existante, `load_env`, la vérification git et `git fetch --tags`) :
1. `latest` → `target=$(git tag -l | latest_version)` (aucune → `die "aucune version publiée trouvée : vérifiez l'accès au dépôt (git fetch --tags)"`) ; si `! version_lt "$target" "$cur"`, c.-à-d. `target ≤ cur` : `info "stalmail est déjà à jour ($cur)"`, retour 0. Version explicite : contrôle d'existence de l'étiquette existant ; égale à `$cur` → comportement actuel conservé (réapplication, chemin `[$cur]`, étape appliquée sur `HEAD` sans checkout).
2. Chemin : `steps=$({ git show "$ref:upgrade-stops" 2>/dev/null || :; } | upgrade_path "$cur" "$target")` (`ref` = `HEAD` si la cible est la version courante, sinon `v$target`). Chaque étape différente de `$cur` doit avoir son étiquette, **avant** notes et confirmation : sinon `die "version obligatoire <étape> introuvable : vérifiez l'accès au dépôt (git fetch --tags)"`, rien n'est appliqué.
3. Notes : `changelog_between` de `$cur` à `$target` sur le CHANGELOG de la cible ; plusieurs étapes → `info "Étapes : 0.4.2 → 1.0.0"` (séparateur ` → `).
4. `health_check` (refus existant), une seule `confirm "Poursuivre la mise à jour ?"`.
5. Pour chaque étape : `git show "<ref>:install.sh" >"$copy"` (`ref` = `HEAD` si l'étape est la version courante, sinon `v$step` ; fichier temporaire ajouté à `TMPFILES` ; échec → `die "extraction de install.sh de la version <étape> impossible"`) ; sous `set +e`, si `grep -q '^cmd_apply_upgrade()' "$copy"` → `STALMAIL_SELF_COPY=$copy STALMAIL_DIR=$STALMAIL_DIR bash "$copy" apply-upgrade "$cur" "$step"` ; sinon `(set -e; cmd_apply_upgrade "$cur" "$step")` (sous-shell : son `die` ne doit pas tuer l'orchestrateur avant le bilan). Succès → `cur=$step`. Échec → bilan de santé par la version atteinte (contrat de bilan ; copie neuve, le fils ayant supprimé la sienne), message de la contrainte globale, sortie code 1. (Vérifié par la relecture : un enfant qui sort sur Ctrl-C laisse le parent continuer jusqu'à ce bilan ; pas de trap dans l'orchestrateur.)
6. Plusieurs étapes → `info "Mise à jour vers $target terminée"` (chaque étape émet déjà « Mise à jour vers X terminée (sauvegarde : …) »).

- [ ] **Step 1: `make_tag` accepte un fichier d'arrêts.** Variable optionnelle `TAG_STOPS` : si non vide, `tr ' ' '\n' <<<"$TAG_STOPS" >upgrade-stops` avant le commit. L'instantané e2e vide `upgrade-stops` (`: >upgrade-stops`) : l'arrêt livré `0.4.2` n'a pas d'étiquette dans le dépôt de test (étiquettes supprimées) et bloquerait tout chemin ; chaque test fixe ses arrêts par `TAG_STOPS`. L'arrêt livré est couvert par le test unitaire « fichier livré ».
- [ ] **Step 2: Tests e2e** (nouvelle section, après le test « rollback » et avant « restauration réelle » ; `cur` vaut alors la version courante du test) :

```bash
# --- enchaînement : latest passe par l'arrêt obligatoire ---
make_tag 91.0.1
TAG_STOPS=91.0.1 make_tag 91.0.2
before=$(nb_archives)
run out-chain.txt ./install.sh upgrade latest
t "enchaînement : étapes annoncées" grep -q "Étapes : 91.0.1 → 91.0.2" out-chain.txt
t "enchaînement : arrêt appliqué" grep -q "Mise à jour vers 91.0.1 terminée" out-chain.txt
t "enchaînement : version finale" test "$(envv STALMAIL_VERSION)" = 91.0.2
t "enchaînement : une sauvegarde par étape" test "$(nb_archives)" = "$((before + 2))"
t "enchaînement : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'
run out-latest2.txt ./install.sh upgrade latest
t "latest : déjà à jour" grep -q "déjà à jour (91.0.2)" out-latest2.txt
t "latest : aucune sauvegarde de plus" test "$(nb_archives)" = "$((before + 2))"
cur=91.0.2

# --- enchaînement : échec de la 2ᵉ étape → arrêt sain sur la 1ʳᵉ ---
git checkout -q -B e2e-main
make_tag 92.0.1
TAG_STOPS=92.0.1 make_tag 92.0.2 -e 's#test: \["CMD-SHELL", "wget -qO- http://localhost:8080[^]]*\]#test: ["CMD-SHELL", "exit 1"]#' -e '0,/retries: 30/s//retries: 1/'
if ./install.sh upgrade 92.0.2 >out-chain-ko.txt 2>&1; then rc=0; else rc=$?; fi
t "enchaînement en échec : signalé" test "$rc" != 0
t "enchaînement en échec : arrêt annoncé" grep -q "mise à jour arrêtée en 92.0.1 (installation saine)" out-chain-ko.txt
t "enchaînement en échec : version 92.0.1 conservée" test "$(envv STALMAIL_VERSION)" = 92.0.1
t "enchaînement en échec : HEAD sur v92.0.1" test "$(git rev-parse HEAD)" = "$(git rev-parse 'v92.0.1^{commit}')"
t "enchaînement en échec : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'
git checkout -q -B e2e-main
cur=92.0.1

# --- étape sans cmd_apply_upgrade (version < 0.4.2) : appliquée par l'orchestrateur ---
TAG_INSTALL_SED='s/^cmd_apply_upgrade\(\)/cmd_ancien_apply()/' make_tag 93.0.1
run out-old-target.txt ./install.sh upgrade 93.0.1
t "cible ancienne : appliquée" test "$(envv STALMAIL_VERSION)" = 93.0.1
t "cible ancienne : santé OK" bash -c 'source ./install.sh; STALMAIL_DIR=$PWD; load_env; health_check'
git checkout -q -B e2e-main
cur=93.0.1
```

Ajouter `stalmail-web:91.0.1 91.0.2 92.0.1 92.0.2 93.0.1` à la liste `docker rmi` de `cleanup` et au commentaire d'en-tête.
- [ ] **Step 3: Tests unitaires.** Les deux tests « INT pendant la sauvegarde de upgrade » et « INT pendant le retour arrière » (`tests/unit.sh` l. ~302-325) ciblent désormais `cmd_apply_upgrade 1.0.0 2.0.0` (mêmes mocks, même assertion : dernier appel `git checkout -q main`). Ajouter :

```bash
t "contrat 0.4.1 : cmd_post_upgrade présent" grep -q '^cmd_post_upgrade()' install.sh
t "contrat 0.4.1 : sous-commande post-upgrade" grep -q '^    post-upgrade) cmd_post_upgrade' install.sh
t "contrat de bilan : cmd_health_check présent" grep -q '^cmd_health_check()' install.sh
t "contrat de bilan : sous-commande health-check" grep -q '^    health-check) cmd_health_check' install.sh
t "contrat de passage de main : cmd_apply_upgrade présent" grep -q '^cmd_apply_upgrade()' install.sh
t "apply-upgrade refusé hors copie" bash -c 'out=$(env -u STALMAIL_SELF_COPY bash ./install.sh apply-upgrade 1.0.0 2.0.0 2>&1); [[ $? != 0 && $out == *"usage interne"* ]]'
# shellcheck disable=SC2016
t "arrêt obligatoire introuvable : refusé sans rien appliquer" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; STALMAIL_DIR=$PWD STALMAIL_SELF_COPY=$(mktemp); flag=$(mktemp -u)
  load_env() { STALMAIL_VERSION=1.0.0; }; confirm() { :; }; changelog_between() { :; }; health_check() { :; }
  git() { case $1 in rev-parse) [[ $* != *v1.5.0* ]] && echo abc ;; show) [[ $2 == *upgrade-stops ]] && echo 1.5.0 ;; esac; }
  bash() { : >"$flag"; }; cmd_apply_upgrade() { : >"$flag"; }; do_backup() { : >"$flag"; }
  out=$( ( cmd_upgrade 2.0.0 ) 2>&1 ); [[ $out == *"version obligatoire 1.5.0 introuvable"* && ! -e $flag ]]'
# shellcheck disable=SC2016
t "échec d'étape : santé refaite, installation non saine signalée" bash -c '
  source ./install.sh; set +e
  cd "$(mktemp -d)"; STALMAIL_DIR=$PWD STALMAIL_SELF_COPY=$(mktemp)
  n=0; load_env() { STALMAIL_VERSION=1.0.0; }; confirm() { :; }; changelog_between() { :; }
  health_check() { n=$((n + 1)); ((n == 1)); }
  git() { case $1 in rev-parse) echo abc ;; tag) echo v2.0.0 ;; show) [[ $2 == *install.sh ]] && echo "cmd_apply_upgrade() { :; }" ;; esac; }
  bash() { return 1; }
  out=$( ( cmd_upgrade 2.0.0 ) 2>&1 ); [[ $out == *"arrêtée en 1.0.0 : l'"'"'installation ne répond pas"* ]]'
```
- [ ] **Step 4:** `bash tests/unit.sh` et `bash tests/e2e-install.sh` → les nouveaux tests échouent.
- [ ] **Step 5:** Implémenter l'orchestrateur, `cmd_apply_upgrade`, `cmd_health_check`, les sous-commandes `apply-upgrade` et `health-check`, le bloc de commentaire du contrat ; usage : `upgrade <version|latest>`.
- [ ] **Step 6:** `bash tests/unit.sh`, `shellcheck install.sh tests/*.sh scripts/*.sh`, `bash tests/e2e-install.sh` → tout passe, y compris les tests d'upgrade existants (upgrade réel, sans listener, pull en échec, rollback) ; le test « réglages appliqués par le install.sh de la version cible » passe toujours.
- [ ] **Step 7: Commit** `feat(upgrade) : enchaînement des versions obligatoires, chaque étape appliquée par son propre install.sh`

### Task 3: Version 0.4.2 (documentation)

**Files:**
- Modify: `README.md` (tableau des commandes l. ~39 et paragraphe suivant), `CHANGELOG.md`, `VERSION`, `web/package.json`, `web/package-lock.json`

- [ ] **Step 1:** README : la ligne du tableau devient `./install.sh upgrade <version>` / `./install.sh upgrade latest`, en précisant que les versions intermédiaires obligatoires sont passées automatiquement, une seule confirmation, arrêt sur la dernière version saine en cas d'échec ; une phrase pour l'exception : « Depuis une version antérieure à 0.4.2, tapez d'abord une fois `./install.sh upgrade 0.4.2`. »
- [ ] **Step 2:** CHANGELOG `## [0.4.2] - <date>` : `### Ajouté` (`upgrade latest`, enchaînement), `### Modifié` (chaque version s'applique avec son propre script dès le début), `### Migration` : « Tapez `./install.sh upgrade 0.4.2` (et non `latest`, que les versions antérieures ne connaissent pas). Ensuite, `./install.sh upgrade latest` suffit toujours. »
- [ ] **Step 3:** `echo 0.4.2 > VERSION` ; `cd web && npm version 0.4.2 --no-git-tag-version`.
- [ ] **Step 4:** `bash tests/unit.sh` passe.
- [ ] **Step 5: Commit** `0.4.2 : mises à jour enchaînées (upgrade latest)`

## Ajouts après la relecture de la PR #39

Décisions prises après la relecture automatique, livrées dans la même version :

- **Contrôle avant confirmation (`check-upgrade FROM_REF TO_REF`)** : pour chaque étape, avant les notes et la confirmation, l'orchestrateur extrait le `install.sh` de l'étape et, s'il contient `^cmd_check_upgrade()`, lance `STALMAIL_DIR=<dépôt> bash <copie> check-upgrade <ref précédente> <ref de l'étape>` (au départ `HEAD`). Code non nul = refus déjà affiché, sortie sans rien appliquer. Absente : `stalwart_guard` de l'orchestrateur. `stalwart_guard FROM_REF TO_REF` factorise le garde-fou ; `cmd_apply_upgrade` le garde (`stalwart_guard HEAD <ref>`) par sûreté. La 1.0.0 y mettra ses prérequis (version de Stalwart, espace disque). Copies extraites une fois, réutilisées pour l'application.
- **Santé de départ faite une fois** : l'orchestrateur passe `STALMAIL_HEALTH_CHECKED=1` à la première étape seulement ; `cmd_apply_upgrade` saute alors son contrôle d'entrée.
- **Bilan d'échec** : version atteinte = version de départ → `cmd_health_check` de l'orchestrateur (qui est le script de la version de départ) ; sinon le `health-check` de `v<version atteinte>` (déjà vérifiée). Plus de choix entre `HEAD` et étiquette.
- **Ctrl-C** : test unitaire qui envoie SIGINT au groupe de processus pendant une étape. L'étape annule et sort avec le code 1, l'orchestrateur va jusqu'au bilan.
- **Versions explicites** : `upgrade` refuse tout argument autre que `X.Y.Z` ou `latest` (`version invalide : <arg> (attendu X.Y.Z ou latest)`), car `sort -V` ordonne mal les pré-versions.
- **Signatures (issue #40)** : fichier `release-signers` à la racine (format `allowed_signers` de `ssh-keygen`). Chaque étape doit être signée par une clé du `release-signers` de la version qui la précède (au départ `HEAD`, la version installée), sinon `la version <étape> n'est pas signée par une clé de confiance (release-signers) : mise à jour refusée`, avant toute extraction (`verify_release_tag PREV_REF TAG` : `git -c gpg.format=ssh -c gpg.ssh.allowedSignersFile=<copie> verify-tag`). Une rotation de clé passe par une version signée par l'ancienne clé et dont le fichier liste la nouvelle. L'e2e signe ses étiquettes avec une clé jetable déclarée dans l'instantané, et vérifie qu'une étiquette légère (non signée) est refusée.
- **Nom de l'étiquette signé** : `verify_release_tag` exige aussi que le nom inscrit dans l'objet signé (`git for-each-ref --format='%(tag)'`) soit celui de l'étiquette (ancienne étiquette republiée sous un autre nom refusée).
- **Outils** : `signature_tools_ok` (appelée par `verify_release_tag`) refuse avec un message explicite si `ssh-keygen` manque ou si git < 2.34. L'e2e donne une identité git à `make_tag` (étiquettes signées : la CI n'en a pas).
- Spec mise à jour : §4.2 (contrôle avant confirmation), §4.6 (versions signées), §6.
