# Résultats des spikes

## 1. Environnement
- Image Stalwart : `stalwartlabs/stalwart:v0.16.24` — digest `sha256:ec011be228596e37e65f41aab17deed573859614430472f7eeb42178c50d87b7`
- Healthcheck retenu : `/.well-known/jmap` (répond 307 → `/jmap/session`, suffisant pour « HTTP vivant »).
- **API d'administration = `POST /jmap/`** (l'`apiUrl` de la session JMAP), avec `using: [core, urn:stalwart:jmap]`.
  `/api` répond 404 : les exemples `curl …/api` de la doc de référence sont faux pour 0.16.24.
- Auth Basic `STALWART_RECOVERY_ADMIN` acceptée sur `/jmap/`, y compris après bootstrap.
- La session JMAP annonce aussi `urn:ietf:params:jmap:websocket` (non utilisé en V1).

## 2. Bootstrap par l'API (§12.2) — VERDICT : OK
- **Instance neuve = mode bootstrap** : seul `x:Bootstrap` est accessible (`forbidden` sinon).
  `x:Bootstrap/set` update `singleton` `{serverHostname, defaultDomain, requestTlsCertificate}` →
  renvoie un admin permanent `admin@<domaine>` + mot de passe généré, puis **redémarrage du conteneur requis**
  (l'API reste en mode bootstrap tant qu'on ne redémarre pas).
- `x:Bootstrap` : `requestTlsCertificate` (défaut `true`) = Stalwart demande lui-même son certificat ACME
  pour `serverHostname`. `generateDkimKeys` défaut `true`.
- Domain : créé par le bootstrap (`defaultDomain`) ; DKIM `Automatic` (Ed25519 + RSA) par défaut ;
  champ `certificateManagement` par domaine (`Manual` par défaut). `x:Domain/query` filtre `name` OK.
- Compte : objet **`x:Account`**, `@type: "User"`, `name` = partie locale, `domainId`,
  `credentials: {"0": {"@type":"Password","secret":…}}`, `aliases: {"0": {"name":"postmaster","domainId":…}}`.
  Adresse résultante `alice@example.test`. `x:Account/query` filtre `name` OK. Basic auth alice sur JMAP : 200.
- Alias postmaster/abuse : champ `aliases` du compte (pas d'objet séparé).
- OAuthClient : `redirectUris` et `contacts` sont des **maps** `{"https://…": true}` (pas des tableaux).
  `x:OAuthClient/query` filtre `clientId` OK.
- dnsZoneFile : **format zone BIND**, noms absolus avec point final, DKIM RSA **multi-lignes entre parenthèses**
  → le filtrage doit parser les parenthèses, pas grep ligne à ligne. Contient MX, SPF (domaine + hôte),
  DKIM ×2, DMARC (`p=reject`), SRV (caldavs, carddavs, imaps, jmap, pop3s, submissions), MTA-STS (CNAME + TXT),
  TLS-RPT, `ua-auto-config`, autoconfig, autodiscover (CNAME vers l'hôte).
- Relais SMTP : objet **`x:MtaRoute`**, variante `@type: "Relay"` (`address`, `port`, `protocol`, `implicitTls`,
  `authUsername`, `authSecret` {`None`|`Value`|`EnvironmentVariable`|`File`}). Existants : `mx` (Mx), `local` (Local).
  Le rattachement d'une route à la stratégie sortante n'a pas été testé (plan 2).
- Purge Corbeille/Indésirables : objet **`x:DataRetention`**, `expungeTrashAfter` — **30 jours par défaut** :
  rien à configurer à l'installation.
- Idempotence : OK (2e exécution = 0 création).
