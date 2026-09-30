# Plan 1 — Spikes de faisabilité — Implementation Plan

> **Document historique — exécuté le 2026-09-30.** Plusieurs hypothèses de ce plan se sont révélées
> fausses (API `POST /api` → `POST /jmap/`, admin de secours permanent → admin permanent issu du bootstrap,
> défaut `${VAR:-…}` → `${VAR-…}`, formes des objets). **`spikes/FINDINGS.md` et la spec rév. 3 font foi** ;
> ne pas réutiliser ce plan comme référence pour les plans 2 et suivants.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trancher les 4 inconnues de la spec §12 (ACME relayé, bootstrap par API, filtres `hasKeyword`, push via `fetch`) avant d'écrire le code produit, et reporter les résultats dans la spec.

**Architecture:** Un Stalwart local figé (`compose.dev.yml`) + des scripts jetables dans `spikes/` (bash + curl pour l'API d'administration, Node ≥ 22 `.mjs` sans dépendance pour OAuth/JMAP/push, Pebble pour simuler Let's Encrypt). Chaque spike produit une section dans `spikes/FINDINGS.md`. Seul `compose.dev.yml` survit au plan ; `spikes/` est conservé comme référence mais n'est jamais importé par le produit.

**Tech Stack:** Docker Compose, Stalwart `v0.16.24`, bash, curl, jq, Node 22 (fetch, ReadableStream, WebCrypto), Python 3 (smtplib), Pebble + pebble-challtestsrv, Caddy 2.

**Spec:** `docs/superpowers/specs/2026-09-30-stalmail-design.md` (rév. 2) — §4.4, §4.5, §5, §6, §12.

**Séquence des plans :**
1. **Ce plan** — spikes (bloque tout le reste).
2. Plan 2 — infrastructure : `docker-compose.yml`, `Caddyfile`, `Dockerfile`, `install.sh` (install/status/backup/upgrade), CI install.
3. Plan 3 — couche JMAP + authentification + écran de connexion (Vitest + e2e login/push).
4. Plan 4 — portage de l'UI (liste, lecture, rédaction, réglages, routes, a11y, PWA, perf) + release CI.

Les plans 2 à 4 sont écrits **après** la tâche 5 de ce plan, à partir de la spec mise à jour.

## Global Constraints

- Stalwart figé : `stalwartlabs/stalwart:v0.16.24` (dernière version au 2026-09-27). Si ce tag n'existe pas, `v0.16` et noter le digest dans FINDINGS.
- API d'administration : `POST /api`, JMAP, `using: ["urn:ietf:params:jmap:core","urn:stalwart:jmap"]`, méthodes `x:<Objet>/get|set|query`.
- Superadmin : `STALWART_RECOVERY_ADMIN=admin:<mot de passe>` (auth Basic sur `/api`).
- Client OAuth : `clientId = "stalmail-web"`, PKCE `S256`, jamais d'auth Basic pour JMAP.
- Domaines de test : `MAIL_DOMAIN=example.test`, `MAIL_HOSTNAME=mail.example.test`, premier utilisateur `alice@example.test`.
- Aucun code de `spikes/` n'est réutilisé tel quel par le produit ; les plans suivants réécrivent proprement ce qui a été validé.
- Rien n'est exposé hors de `127.0.0.1` pendant les spikes.

## Review Focus

- Relancer `bootstrap.sh` une seconde fois : aucune création en double, sortie identique (idempotence exigée par §4.5).
- Mot de passe erroné à `/api/auth` : réponse `failure` distinguable, pas d'exception du script (§5.4).
- Flux push coupé côté serveur (redémarrage Stalwart) : le script détecte la fin du flux au lieu de rester bloqué (§6).
- Évènement SSE découpé entre deux chunks réseau : le parseur le recolle (§8.1).
- Challenge ACME de Caddy et de Stalwart sur le même hôte : les deux certificats sont émis, aucun ne vole le challenge de l'autre (§4.4).

Chacun de ces points a son test dans la tâche qui le possède (tâches 2, 3 et 4).

---

### Task 1: Stalwart local figé + helper API

**Files:**
- Create: `compose.dev.yml`
- Create: `spikes/.env.example`
- Create: `spikes/lib.sh`
- Modify: `.gitignore`

**Interfaces:**
- Produces: `compose.dev.yml` (service `stalwart`, HTTP sur `127.0.0.1:8080`, SMTP sur `127.0.0.1:2525`) ; `spikes/lib.sh` exporte `api <json-method-calls>` → corps JSON de la réponse sur stdout, code de sortie ≠ 0 si HTTP ≠ 200 ou si une réponse est `error`.

- [ ] **Step 1: Écrire `compose.dev.yml`**

```yaml
services:
  stalwart:
    image: stalwartlabs/stalwart:v0.16.24
    restart: unless-stopped
    environment:
      STALWART_RECOVERY_ADMIN: ${STALWART_RECOVERY_ADMIN:-admin:devpassword}
    ports:
      - "127.0.0.1:8080:8080"
      - "127.0.0.1:2525:25"
    volumes:
      - stalwart-etc:/etc/stalwart
      - stalwart-data:/var/lib/stalwart
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://localhost:8080/.well-known/jmap >/dev/null 2>&1 || curl -fsS -o /dev/null http://localhost:8080/.well-known/jmap || exit 1"]
      interval: 5s
      timeout: 3s
      retries: 30
volumes:
  stalwart-etc:
  stalwart-data:
```

Note : `/.well-known/jmap` répond 401 sans auth ; si le healthcheck reste `unhealthy`, remplacer la cible par `http://localhost:8080/admin` et consigner le choix dans FINDINGS.

- [ ] **Step 2: Écrire `spikes/lib.sh`**

```bash
#!/usr/bin/env bash
# Helper jetable pour l'API d'administration Stalwart (spikes uniquement).
set -euo pipefail
: "${STALWART_URL:=http://127.0.0.1:8080}"
: "${STALWART_RECOVERY_ADMIN:=admin:devpassword}"

# api '<methodCalls JSON array>'  → réponse JSON complète sur stdout
api() {
  local body resp code
  body=$(jq -cn --argjson calls "$1" \
    '{using:["urn:ietf:params:jmap:core","urn:stalwart:jmap"], methodCalls:$calls}')
  resp=$(curl -sS -w '\n%{http_code}' -u "$STALWART_RECOVERY_ADMIN" \
    -H 'Content-Type: application/json' -d "$body" "$STALWART_URL/api")
  code=${resp##*$'\n'}; resp=${resp%$'\n'*}
  echo "$resp"
  [[ "$code" == 200 ]] || { echo "HTTP $code" >&2; return 1; }
  ! jq -e '.methodResponses[] | select(.[0]=="error")' <<<"$resp" >/dev/null
}
```

- [ ] **Step 3: `.env.example` et `.gitignore`**

`spikes/.env.example` :

```env
STALWART_URL=http://127.0.0.1:8080
STALWART_RECOVERY_ADMIN=admin:devpassword
```

Ajouter à `.gitignore` : `spikes/.env` et `spikes/out/`.

- [ ] **Step 4: Démarrer et vérifier**

Run:
```bash
docker compose -f compose.dev.yml up -d && docker compose -f compose.dev.yml ps
source spikes/lib.sh && api '[["x:Domain/query",{},"q"]]' | jq .
```
Expected: service `healthy` ; réponse contenant `"x:Domain/query"` avec un tableau `ids` (vide ou non). Si le tag `v0.16.24` n'existe pas : `docker pull` échoue → passer à `v0.16`, relancer, noter le digest (`docker image inspect --format '{{index .RepoDigests 0}}' stalwartlabs/stalwart:v0.16`).

- [ ] **Step 5: Vérifier l'échec d'auth du helper**

Run: `STALWART_RECOVERY_ADMIN=admin:faux bash -c 'source spikes/lib.sh; api "[[\"x:Domain/query\",{},\"q\"]]"'; echo "exit=$?"`
Expected: `HTTP 401` sur stderr, `exit=1`.

- [ ] **Step 6: Commit**

```bash
git add compose.dev.yml spikes/lib.sh spikes/.env.example .gitignore
git commit -m "chore: stalwart local figé et helper API pour les spikes"
```

---

### Task 2: Spike — bootstrap complet par l'API objets (§12.2)

**Files:**
- Create: `spikes/bootstrap.sh`
- Create: `spikes/FINDINGS.md`

**Interfaces:**
- Consumes: `api` de `spikes/lib.sh`.
- Produces: après exécution, dans Stalwart : domaine `example.test` (DKIM auto), utilisateur `alice@example.test` / mot de passe `ALICE_PASS`, alias `postmaster@`, `abuse@` → alice, client OAuth `stalmail-web` avec `redirectUris` `https://mail.example.test`. Ces objets sont utilisés par la tâche 3. FINDINGS §2 donne les noms d'objets et de champs exacts pour le plan 2.

- [ ] **Step 1: Relever les schémas réels**

Pour chaque objet, lire la page de référence et noter dans FINDINGS les champs obligatoires :
- https://stalw.art/docs/ref/object/domain
- https://stalw.art/docs/ref/object/o-auth-client
- https://stalw.art/docs/ref/object/acme-provider
- la page de l'objet compte utilisateur (partir de https://stalw.art/docs/ref/object/ et chercher « account » / « individual »)
- la page de l'objet de relais SMTP sortant (chercher « relay » / « route »)
- la page de l'objet de rétention/purge (chercher « retention » / « purge » / « expunge »)

Puis confirmer en live :
```bash
source spikes/lib.sh
api '[["x:Domain/get",{"ids":null},"a"],["x:OAuthClient/get",{"ids":null},"b"]]' | jq .
```
Expected: deux réponses `.../get` avec `list` (vide sur une instance neuve).

- [ ] **Step 2: Écrire `spikes/bootstrap.sh` (idempotent)**

Structure imposée — chaque objet suit « query, puis create seulement si absent ». Les noms de champs marqués `# ← FINDINGS` sont ceux relevés au step 1 ; remplacer la valeur si la doc diffère et consigner l'écart.

```bash
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"; source lib.sh
DOMAIN=${MAIL_DOMAIN:-example.test}
HOST=${MAIL_HOSTNAME:-mail.example.test}
ALICE=${ADMIN_EMAIL:-alice@$DOMAIN}
ALICE_PASS=${ALICE_PASS:-alice-dev-password}

# ensure <Objet> <filtre JSON> <objet à créer JSON> → affiche "exists <id>" ou "created <id>"
ensure() {
  local obj=$1 filter=$2 create=$3 id
  id=$(api "[[\"x:$obj/query\",{\"filter\":$filter},\"q\"]]" | jq -r '.methodResponses[0][1].ids[0] // empty')
  if [[ -n "$id" ]]; then echo "$obj exists $id"; return; fi
  id=$(api "[[\"x:$obj/set\",{\"create\":{\"n\":$create}},\"s\"]]" \
    | jq -r '.methodResponses[0][1].created.n.id // empty')
  [[ -n "$id" ]] || { echo "$obj create failed" >&2; exit 1; }
  echo "$obj created $id"
}

ensure Domain "{\"name\":\"$DOMAIN\"}" \
  "{\"name\":\"$DOMAIN\",\"dkimManagement\":{\"@type\":\"Automatic\"}}"          # ← FINDINGS
ensure Account "{\"name\":\"$ALICE\"}" \
  "{\"name\":\"$ALICE\",\"secrets\":[\"$ALICE_PASS\"],\"emails\":[\"$ALICE\",\"postmaster@$DOMAIN\",\"abuse@$DOMAIN\"]}"  # ← FINDINGS (objet + champs)
ensure OAuthClient "{\"clientId\":\"stalmail-web\"}" \
  "{\"clientId\":\"stalmail-web\",\"redirectUris\":[\"https://$HOST\"]}"      # ← FINDINGS (map vs tableau)
```

- [ ] **Step 3: Première exécution**

Run: `bash spikes/bootstrap.sh`
Expected: trois lignes `... created <id>`. Si une création échoue, lire `notCreated` (`api ... | jq '.methodResponses[0][1].notCreated'`), corriger les champs, consigner l'écart dans FINDINGS, relancer.

- [ ] **Step 4: Test d'idempotence (Review Focus)**

Run: `bash spikes/bootstrap.sh | tee spikes/out/run2.txt; grep -c created spikes/out/run2.txt`
Expected: trois lignes `... exists <id>`, `grep -c` affiche `0`.

- [ ] **Step 5: Vérifier le DNS généré**

Run:
```bash
source spikes/lib.sh
api '[["x:Domain/get",{"ids":null,"properties":["name","dnsZoneFile"]},"g"]]' \
  | jq -r '.methodResponses[0][1].list[0].dnsZoneFile' | tee spikes/out/zone.txt
grep -Ei '\b(MX|TXT)\b' spikes/out/zone.txt
```
Expected: un MX, un TXT SPF (`v=spf1`), un TXT DKIM (`v=DKIM1`), un TXT DMARC (`v=DMARC1`). Noter dans FINDINGS le format exact (une ligne par enregistrement ? nom relatif ou absolu ?) : le plan 2 en dépend pour le filtrage.

- [ ] **Step 6: Relais SMTP et purge (lecture seule)**

Sans rien créer, relever via `x:<Objet>/get` l'objet qui porte un relais sortant (hôte, port, identifiants) et celui qui porte la rétention Corbeille/Indésirables. Noter noms et champs dans FINDINGS. Si l'un n'existe pas via l'API, l'écrire en gras : la spec §4.5.5 devra être revue.

- [ ] **Step 7: Rédiger FINDINGS §2 et commit**

`spikes/FINDINGS.md` :

```markdown
# Résultats des spikes

## 1. Environnement
- Image Stalwart : <tag> — digest <sha256:…>
- Healthcheck retenu : <URL>

## 2. Bootstrap par l'API (§12.2) — VERDICT : OK | KO | PARTIEL
- Domain : champs utilisés … ; écarts avec la spec …
- Compte utilisateur : objet `x:…`, champs …
- Alias postmaster/abuse : mécanisme …
- OAuthClient : format de `redirectUris` …
- dnsZoneFile : format …
- Relais SMTP : objet `x:…`, champs … (ou « absent de l'API »)
- Purge Corbeille/Indésirables : objet `x:…`, champs … (ou « absent »)
- Idempotence : OK (2e exécution = 0 création)
```

```bash
git add spikes/bootstrap.sh spikes/FINDINGS.md
git commit -m "spike: bootstrap Stalwart par l'API objets"
```

---

### Task 3: Spike — OAuth PKCE, requêtes JMAP et push via `fetch` (§12.3, §12.4, §5)

**Files:**
- Create: `spikes/jmap-spike.mjs`
- Create: `spikes/send-mail.py`
- Modify: `spikes/FINDINGS.md`

**Interfaces:**
- Consumes: compte `alice@example.test` et client `stalmail-web` créés par la tâche 2.
- Produces: FINDINGS §3 (auth), §4 (hasKeyword + collapseThreads), §5 (push) ; la fonction `parseSSE` validée ici sert de référence au plan 3 (`web/src/jmap/push.ts`).

- [ ] **Step 1: Écrire le parseur SSE et son auto-test (Review Focus : chunk coupé)**

Début de `spikes/jmap-spike.mjs` :

```js
// Spike jetable. Node >= 22. Usage : node spikes/jmap-spike.mjs [selftest]
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';

const BASE = process.env.STALWART_URL ?? 'http://127.0.0.1:8080';
const USER = process.env.ALICE ?? 'alice@example.test';
const PASS = process.env.ALICE_PASS ?? 'alice-dev-password';
const REDIRECT = 'https://mail.example.test';

// parseSSE : accumule des chunks texte, renvoie les évènements complets.
export function createSSEParser(onEvent) {
  let buf = '';
  return (chunk) => {
    buf += chunk.replace(/\r\n/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = { event: 'message', data: '' };
      for (const line of block.split('\n')) {
        if (line.startsWith(':')) continue;
        const [k, ...rest] = line.split(':'); const v = rest.join(':').replace(/^ /, '');
        if (k === 'event') ev.event = v;
        else if (k === 'data') ev.data += (ev.data ? '\n' : '') + v;
      }
      onEvent(ev);
    }
  };
}

function selftest() {
  const got = [];
  const feed = createSSEParser((e) => got.push(e));
  feed('event: state\ndata: {"a"'); feed(':1}\n\nevent: ping\ndata: {}\n'); feed('\n');
  assert.deepEqual(got, [
    { event: 'state', data: '{"a":1}' },
    { event: 'ping', data: '{}' },
  ]);
  console.log('selftest OK');
}
if (process.argv[2] === 'selftest') { selftest(); process.exit(0); }
```

- [ ] **Step 2: Lancer l'auto-test**

Run: `node spikes/jmap-spike.mjs selftest`
Expected: `selftest OK`.

- [ ] **Step 3: Ajouter le flux OAuth (§5) avec la branche d'échec**

Ajouter à la fin de `spikes/jmap-spike.mjs` :

```js
const b64url = (b) => Buffer.from(b).toString('base64url');

async function login(user, pass) {
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash('sha256').update(verifier).digest());
  const r = await fetch(`${BASE}/api/auth`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'authCode', accountName: user, accountSecret: pass,
      clientId: 'stalmail-web', redirectUri: REDIRECT,
      codeChallenge: challenge, codeChallengeMethod: 'S256' }),
  });
  const auth = await r.json().catch(() => ({}));
  console.log('api/auth', r.status, auth.type);
  if (auth.type !== 'authenticated') return { ok: false, status: r.status, auth };
  const t = await fetch(`${BASE}/auth/token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: auth.clientCode,
      code_verifier: verifier, redirect_uri: REDIRECT, client_id: 'stalmail-web' }),
  });
  const tok = await t.json();
  console.log('auth/token', t.status, Object.keys(tok), 'expires_in', tok.expires_in);
  return { ok: t.ok, tok };
}
```

Note : si `redirectUri` en `https://` est refusé en local (§5 : https exigé hors mode dev/recovery), consigner le message exact dans FINDINGS et réessayer avec `http://127.0.0.1:8080` ajouté aux `redirectUris` du client (via `x:OAuthClient/set` update).

- [ ] **Step 4: Ajouter les requêtes JMAP (§12.3) et le push (§12.4)**

```js
async function jmap(token, calls) {
  const s = await (await fetch(`${BASE}/.well-known/jmap`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const accountId = s.primaryAccounts['urn:ietf:params:jmap:mail'];
  const withAcc = calls.map(([m, a, id]) => [m, { accountId, ...a }, id]);
  const r = await fetch(s.apiUrl.replace(/^https?:\/\/[^/]+/, BASE), {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'], methodCalls: withAcc }),
  });
  return { session: s, res: await r.json() };
}

async function push(token, url, ms) {
  const ctl = new AbortController(); const events = [];
  const timer = setTimeout(() => ctl.abort(), ms);
  const u = url.replace(/^https?:\/\/[^/]+/, BASE)
    .replace('{types}', 'Email,Mailbox').replace('{closeafter}', 'no').replace('{ping}', '5');
  try {
    const r = await fetch(u, { headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' }, signal: ctl.signal });
    console.log('eventsource', r.status, r.headers.get('content-type'));
    const feed = createSSEParser((e) => { events.push(e); console.log('SSE', e.event, e.data.slice(0, 120)); });
    const dec = new TextDecoder();
    for await (const chunk of r.body) feed(dec.decode(chunk, { stream: true }));
    console.log('stream ended by server');           // Review Focus : fin de flux détectée
  } catch (e) { if (e.name !== 'AbortError') throw e; }
  finally { clearTimeout(timer); }
  return events;
}

async function main() {
  const bad = await login(USER, 'mauvais-mot-de-passe');          // Review Focus : échec propre
  assert.equal(bad.ok, false);
  const { ok, tok } = await login(USER, PASS);
  assert.ok(ok, 'login réel échoué');

  const q = await jmap(tok.access_token, [
    ['Email/query', { filter: { hasKeyword: '$pinned' }, collapseThreads: true, limit: 50 }, 'p'],
    ['Email/query', { filter: { notKeyword: '$pinned' }, collapseThreads: true, limit: 50,
      sort: [{ property: 'receivedAt', isAscending: false }] }, 'r'],
    ['Email/query', { filter: { hasKeyword: '$flagged' }, collapseThreads: true }, 'f'],
  ]);
  console.log(JSON.stringify(q.res.methodResponses, null, 1));

  console.log('push: envoyer un mail maintenant (python3 spikes/send-mail.py) — écoute 20 s');
  const events = await push(tok.access_token, q.session.eventSourceUrl, 20000);
  console.log('events reçus', events.length, events.map((e) => e.event));
}
await main();
```

- [ ] **Step 5: Écrire `spikes/send-mail.py`**

```python
#!/usr/bin/env python3
"""Spike jetable : dépose un mail pour alice via le SMTP local (port 2525)."""
import smtplib, sys, time
from email.message import EmailMessage

m = EmailMessage()
m["From"] = "bob@remote.test"
m["To"] = sys.argv[1] if len(sys.argv) > 1 else "alice@example.test"
m["Subject"] = f"spike push {time.strftime('%H:%M:%S')}"
m.set_content("Bonjour Alice, test de push.")
with smtplib.SMTP("127.0.0.1", 2525, timeout=10) as s:
    s.send_message(m)
print("sent", m["Subject"])
```

- [ ] **Step 6: Exécuter**

Run (deux terminaux) :
```bash
node spikes/jmap-spike.mjs | tee spikes/out/jmap.txt
# pendant l'écoute de 20 s :
python3 spikes/send-mail.py
```
Expected dans `spikes/out/jmap.txt` :
- `api/auth 200 failure` (ou 401) pour le mauvais mot de passe, sans exception ;
- `api/auth 200 authenticated` puis `auth/token 200 [ 'access_token', … ]` ;
- trois réponses `Email/query` sans `error` (sinon noter l'erreur exacte : `unsupportedFilter` ⇒ repli tri client, spec §6) ;
- `eventsource 200 text/event-stream`, au moins un `SSE state {...}` après l'envoi du mail.

- [ ] **Step 7: Test de coupure (Review Focus)**

Relancer `node spikes/jmap-spike.mjs`, et pendant l'écoute : `docker compose -f compose.dev.yml restart stalwart`.
Expected: `stream ended by server` (ou une erreur réseau explicite) avant la fin des 20 s, pas de blocage.

- [ ] **Step 8: FINDINGS §3–§5 et commit**

Ajouter à `spikes/FINDINGS.md` :

```markdown
## 3. Authentification (§5) — VERDICT : …
- /api/auth : statut et forme de `failure` ; redirectUri https accepté en local : oui/non (message)
- /auth/token : champs reçus, expires_in, refresh_token présent : oui/non

## 4. hasKeyword / notKeyword + collapseThreads (§12.3) — VERDICT : …
- Filtre $pinned : OK / erreur … ; tri receivedAt : OK
- Conséquence spec §6 : aucune | repli tri client

## 5. Push via fetch + Bearer (§12.4) — VERDICT : …
- Statut, content-type, format exact de l'évènement `state` (copier un exemple)
- Ping reçu : oui/non ; comportement à la coupure : …
```

```bash
git add spikes/jmap-spike.mjs spikes/send-mail.py spikes/FINDINGS.md
git commit -m "spike: OAuth PKCE, filtres JMAP et push via fetch"
```

---

### Task 4: Spike — ACME de Caddy et de Stalwart sur le même hôte (§12.1)

**Files:**
- Create: `spikes/acme/compose.yml`
- Create: `spikes/acme/Caddyfile`
- Create: `spikes/acme/configure-stalwart-acme.sh`
- Modify: `spikes/FINDINGS.md`

**Interfaces:**
- Consumes: `spikes/lib.sh` (pointé sur le Stalwart de ce compose via `STALWART_URL=http://127.0.0.1:18080`).
- Produces: FINDINGS §6 — verdict ACME relayé ; si OK, le `Caddyfile` port 80 de ce spike est la base du plan 2.

Principe : Pebble (ACME de test de Let's Encrypt) + `pebble-challtestsrv` comme DNS qui résout `mail.example.test` vers Caddy. Caddy et Stalwart demandent chacun un certificat à Pebble pour `mail.example.test` ; les challenges HTTP-01 arrivent tous sur Caddy :80.

- [ ] **Step 1: Écrire `spikes/acme/compose.yml`**

```yaml
networks:
  acme:
    ipam: { config: [{ subnet: 10.30.0.0/24 }] }
services:
  challtestsrv:
    image: ghcr.io/letsencrypt/pebble-challtestsrv:latest
    command: -defaultIPv6 "" -defaultIPv4 10.30.0.10
    networks: { acme: { ipv4_address: 10.30.0.3 } }
  pebble:
    image: ghcr.io/letsencrypt/pebble:latest
    command: -config test/config/pebble-config.json -dnsserver 10.30.0.3:8053
    environment: { PEBBLE_VA_NOSLEEP: "1" }
    networks: { acme: { ipv4_address: 10.30.0.2 } }
  caddy:
    image: caddy:2
    volumes: ["./Caddyfile:/etc/caddy/Caddyfile:ro"]
    networks: { acme: { ipv4_address: 10.30.0.10 } }
  stalwart:
    image: stalwartlabs/stalwart:v0.16.24
    environment:
      STALWART_RECOVERY_ADMIN: admin:devpassword
      SSL_CERT_FILE: /pebble/pebble.minica.pem   # à confirmer : confiance dans le CA de l'annuaire Pebble
    volumes: ["./pebble.minica.pem:/pebble/pebble.minica.pem:ro"]
    ports: ["127.0.0.1:18080:8080", "127.0.0.1:18443:443"]
    networks: { acme: { ipv4_address: 10.30.0.20 } }
```

Récupérer le CA de l'annuaire Pebble :
`curl -fsSL https://raw.githubusercontent.com/letsencrypt/pebble/main/test/certs/pebble.minica.pem -o spikes/acme/pebble.minica.pem`

- [ ] **Step 2: Écrire `spikes/acme/Caddyfile`**

```caddyfile
{
	acme_ca https://10.30.0.2:14000/dir
	acme_ca_root /etc/caddy/pebble.minica.pem
	email spike@example.test
}

http://mail.example.test {
	# Les challenges de Caddy sont résolus par Caddy avant ce handler ;
	# tout autre token est relayé à Stalwart.
	handle /.well-known/acme-challenge/* {
		reverse_proxy stalwart:8080
	}
	handle {
		redir https://{host}{uri}
	}
}

https://mail.example.test {
	respond "caddy ok"
}
```

Ajouter au service `caddy` le montage `./pebble.minica.pem:/etc/caddy/pebble.minica.pem:ro`, et désactiver le challenge TLS-ALPN de Caddy pour forcer HTTP-01 :

```caddyfile
	cert_issuer acme {
		disable_tlsalpn_challenge
	}
```
(dans le bloc global ; si la directive refuse, utiliser `tls { issuer acme { disable_tlsalpn_challenge } }` dans le site HTTPS et consigner la syntaxe retenue.)

- [ ] **Step 3: Configurer l'ACME de Stalwart**

`spikes/acme/configure-stalwart-acme.sh` : crée un `x:AcmeProvider` pointant sur `https://10.30.0.2:14000/dir`, challenge HTTP-01, domaine `mail.example.test`, puis l'associe au certificat par défaut. Champs exacts : https://stalw.art/docs/ref/object/acme-provider (les relever d'abord, les consigner dans FINDINGS).

```bash
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."; export STALWART_URL=http://127.0.0.1:18080; source lib.sh
api '[["x:AcmeProvider/set",{"create":{"a":{
  "directory":"https://10.30.0.2:14000/dir",
  "challengeType":"http-01",
  "domains":["mail.example.test"],
  "contact":["mailto:spike@example.test"]
}}},"s"]]' | jq '.methodResponses[0][1]'          # ← champs à ajuster selon la doc
```

- [ ] **Step 4: Exécuter**

Run:
```bash
cd spikes/acme && docker compose up -d
sleep 5
bash configure-stalwart-acme.sh
sleep 30
docker compose logs caddy | grep -Ei 'certificate obtained|error' | tail -5
docker compose logs stalwart | grep -Ei 'acme|certificate' | tail -10
```
Expected: Caddy `certificate obtained successfully` pour `mail.example.test` ; Stalwart indique un certificat émis pour `mail.example.test`.

- [ ] **Step 5: Vérifier les deux certificats (Review Focus : pas de vol de challenge)**

Run:
```bash
docker compose run --rm --entrypoint sh caddy -c \
  'apk add -q openssl >/dev/null; for p in 10.30.0.10:443 10.30.0.20:443; do echo | openssl s_client -connect $p -servername mail.example.test 2>/dev/null | openssl x509 -noout -issuer -subject; done'
```
Expected: deux certificats `subject=CN=mail.example.test`, émetteur Pebble, l'un servi par Caddy, l'autre par Stalwart.

- [ ] **Step 6: Si ça échoue — plan B de la spec §4.4**

Consigner la cause exacte (log). Tester alors en priorité : Caddy en TLS-ALPN (retirer `disable_tlsalpn_challenge`) pour libérer le port 80 aux seuls challenges de Stalwart (`handle /.well-known/acme-challenge/*` inconditionnel vers Stalwart). Si Stalwart ne fait pas confiance au CA Pebble (`SSL_CERT_FILE` ignoré), le noter : le spike devient non concluant en local, et le test doit être refait sur un hôte public avec Let's Encrypt **staging** (`https://acme-staging-v02.api.letsencrypt.org/directory`) — demander un hôte à l'utilisateur, ne pas l'inventer.

- [ ] **Step 7: FINDINGS §6, arrêt, commit**

```markdown
## 6. ACME relayé (§12.1) — VERDICT : OK | OK via TLS-ALPN pour Caddy | KO (plan B) | NON CONCLUANT (staging requis)
- Configuration Caddy retenue : …
- Objet/champs AcmeProvider : …
- Confiance CA en local : …
```

```bash
cd spikes/acme && docker compose down -v && cd ../..
git add spikes/acme spikes/FINDINGS.md
git commit -m "spike: ACME Caddy et Stalwart sur le même hôte"
```

---

### Task 5: Reporter les résultats dans la spec

**Files:**
- Modify: `docs/superpowers/specs/2026-09-30-stalmail-design.md` (§4.4, §4.5, §5, §6, §11, §12)
- Modify: `spikes/FINDINGS.md` (section « Impacts spec »)

**Interfaces:**
- Consumes: FINDINGS §1–§6.
- Produces: spec rév. 3, base des plans 2 à 4.

- [ ] **Step 1: Lister les impacts**

Ajouter à FINDINGS une section `## Impacts spec` : une ligne par écart, format `§x.y — avant → après — cause (FINDINGS §n)`. Aucun écart = l'écrire explicitement.

- [ ] **Step 2: Appliquer à la spec**

- §4.1/§4.2 : tag Stalwart exact et digest.
- §4.4 : verdict ACME ; si plan B, remplacer la section par le repli.
- §4.5.5 : noms d'objets/champs réels ; si relais ou purge absents de l'API, les retirer de l'étape 5 et les mettre en V1.1.
- §5 : contrainte `redirectUri` constatée en local.
- §6 : épinglés (deux requêtes ou tri client) ; format de l'évènement `state`.
- §12 : remplacer la liste par « Spikes menés le <date>, voir `spikes/FINDINGS.md` ».
- En-tête : `rév. 3`.

- [ ] **Step 3: Relecture et commit**

Run: `grep -nE 'TBD|TODO|à confirmer|à vérifier' docs/superpowers/specs/2026-09-30-stalmail-design.md`
Expected: aucune occurrence non justifiée.

```bash
git add docs/superpowers/specs/2026-09-30-stalmail-design.md spikes/FINDINGS.md
git commit -m "docs(spec): rév. 3 — résultats des spikes"
```

- [ ] **Step 4: Arrêt**

Présenter à l'utilisateur le tableau des verdicts et les impacts spec. Les plans 2 à 4 ne sont écrits qu'après son accord sur la spec rév. 3.
