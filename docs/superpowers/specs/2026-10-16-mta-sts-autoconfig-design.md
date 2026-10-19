# stalmail 0.3 — MTA-STS et autoconfiguration des clients : spécification de conception

Date : 2026-10-16 · Statut : validée (rév. 3 : cas « A vers ce serveur » ajouté après la relecture finale, 0.3.1)

## 1. Objectif

Rendre joignables les services que Stalwart sert déjà mais que personne n'atteint aujourd'hui :

- **MTA-STS** (RFC 8461) : les serveurs qui écrivent au domaine exigent un TLS valide ; démarrage en
  `testing` (rapports TLS-RPT, livraison maintenue), passage en `enforce` par une commande.
- **TLS-RPT** : rapports quotidiens des expéditeurs sur le chiffrement.
- **Autoconfiguration** : Thunderbird (`autoconfig.<domaine>`) et Outlook (`autodiscover.<domaine>`) se
  configurent avec l'adresse et le mot de passe seuls.

Réussite (getstalmail.com) : `https://mta-sts.getstalmail.com/.well-known/mta-sts.txt` sert la politique de
Stalwart avec un certificat Let's Encrypt, `_mta-sts` et `_smtp._tls` sont publiés, un testeur MTA-STS public la
valide ; Thunderbird configure un compte depuis l'adresse seule ; `./install.sh status` au vert.

## 2. Décisions

- MTA-STS démarre en `testing` ; `./install.sh mta-sts enforce|testing` bascule.
- Proposé en DNS automatique **et** manuel. Un nom (`mta-sts.`, `autoconfig.`, `autodiscover.`) n'est activé
  dans Caddy que lorsqu'il pointe vers le serveur (sinon échecs Let's Encrypt : 5 par nom et par heure).
- Activation par interrupteurs dans `.env` (`MTA_STS`, `AUTOCONFIG` = `on`|`off`) choisissant des snippets du
  `Caddyfile` ; changement → recréation du conteneur du webmail (quelques secondes).
- **Port 443 obligatoire** (RFC 8461 ; URL sans port des clients) : `WEBMAIL_PORT ≠ 443` → tout reste `off`,
  `mtaSts` jamais publié, explication une fois.
- **PACC (`ua-auto-config`, type `autoConfig`) hors portée** : brouillon IETF sans client grand public ; son TXT
  (empreinte du JSON) changerait à chaque changement de configuration ; il annonce `/dav/file`, volontairement non
  relayé (0.2.1).
- Le contenu (politique, XML) reste servi par Stalwart ; Caddy ne fait que relayer.

## 3. Ce que fait Stalwart (v0.16.24, vérifié en direct le 2026-10-16)

- Chemins : `GET /.well-known/mta-sts.txt` (404 si mode `disable`) ; Thunderbird `GET /mail/config-v1.1.xml`,
  `/.well-known/autoconfig/mail/config-v1.1.xml`, `/.well-known/mail-v1.xml` (`?emailaddress=`) ; Outlook
  `POST /autodiscover/autodiscover.xml` (GET → 404) et `/autodiscover/autodiscover.json`. Aucune dépendance au Host.
- Les XML recopient `emailaddress` sans échappement → réponses en `Content-Security-Policy: sandbox`.
- Mode : objet `x:MtaSts` (singleton), `mode` `enforce|testing|disable`, défaut `testing`, `maxAge` en ms,
  `mxHosts` vide = MX du système. Effet après `x:Action/set {"@type":"ReloadSettings"}`.
- TXT `_mta-sts` : `v=STSv1; id=<hash(mode, max_age, mx)>` ; l'id change avec le mode → republier au basculement.
- `dnsZoneFile` : `mtaSts` = CNAME `mta-sts.<d>` → MAIL_HOSTNAME + TXT `_mta-sts` ; `tlsRpt` = TXT `_smtp._tls`
  (si `reportAddressUri`) ; `autoConfigLegacy` = CNAME `autoconfig.<d>` ; `autoDiscover` = CNAME
  `autodiscover.<d>`. Pas de SRV `_autodiscover._tcp`.

## 4. Caddy

Snippets dans le `Caddyfile` (motif déjà utilisé par `tls-{$TLS_MODE}`), validés en direct avec caddy 2.11.4 :

```
(mta-sts-on) {
	https://mta-sts.{$MAIL_DOMAIN} {
		import tls-{$TLS_MODE}
		header -Server
		handle /.well-known/mta-sts.txt {
			header Content-Security-Policy "sandbox; default-src 'none'"
			reverse_proxy stalwart:8080
		}
		respond 404
	}
}
(mta-sts-off) {
}
(autoconfig-on) {
	https://autoconfig.{$MAIL_DOMAIN}, https://autodiscover.{$MAIL_DOMAIN} {
		import tls-{$TLS_MODE}
		header -Server
		@auto path /mail/config-v1.1.xml /.well-known/autoconfig/mail/config-v1.1.xml /.well-known/mail-v1.xml /autodiscover/* /Autodiscover/* /AutoDiscover/*
		handle @auto {
			header Content-Security-Policy "sandbox; default-src 'none'"
			header X-Content-Type-Options "nosniff"
			reverse_proxy stalwart:8080
		}
		respond 404
	}
}
(autoconfig-off) {
}
import mta-sts-{$MTA_STS}
import autoconfig-{$AUTOCONFIG}
```

`docker-compose.yml` passe à stalmail-web `MAIL_DOMAIN`, `MTA_STS: ${MTA_STS:-off}`, `AUTOCONFIG: ${AUTOCONFIG:-off}`
(une valeur vide casserait l'import). Port 80 : redirection 308 automatique de Caddy vers https (inchangé).

## 5. Activation (`services_sync`)

Fonction commune d'install.sh :

1. `WEBMAIL_PORT ≠ 443` → `MTA_STS=off`, `AUTOCONFIG=off`, message unique, fin.
2. Pour chaque service, le(s) nom(s) pointe(nt) vers le serveur ? (A ou CNAME résolu = IP publique ; lecture sur le
   serveur faisant autorité, sinon résolution du système, comme le prérequis A de 0.2.2). `AUTOCONFIG=on` si
   `autoconfig.` **et** `autodiscover.` pointent vers le serveur.
3. Écrit `.env` ; si une valeur a changé, `compose up -d stalmail-web` (recréation) et l'annonce.

Appelée par `./install.sh` (installation et relance) et par `./install.sh dns` (après publication, quand les
CNAME sont visibles sur le serveur faisant autorité ; attente bornée à 60 s, sinon « relancez ./install.sh »).
Jamais par `status` (lecture seule). Mode localhost (`TLS_MODE=internal`) : même logique ; les tests e2e
utilisent la zone BIND de 0.2.

## 6. `./install.sh dns` (extension de 0.2)

- Liste publiée : `dkim, srv` + `spf`/`dmarc` (règles 0.2) + `tlsRpt` + `autoConfigLegacy` + `autoDiscover` +
  `mtaSts`. `WEBMAIL_PORT ≠ 443` → ni `mtaSts`, ni `autoConfigLegacy`, ni `autoDiscover`.
- Garde-fous par nom (`service_name_state`) : absent ou CNAME vers MAIL_HOSTNAME → publié ; **A vers l'IP du serveur →
  conservé, non republié** (un CNAME au même nom serait refusé par le fournisseur ; le A suffit à l'activation ; pour
  `mta-sts.`, le TXT `_mta-sts` est alors à publier soi-même) ; autre chose → type exclu, avertissement (sinon la
  publication s'arrêterait à moitié). `services_sync` est appelé même quand rien n'est publié. `_smtp._tls` existant différent → gardé sauf accord (règle SPF/DMARC de 0.2).
- La confirmation annonce le court redémarrage du webmail quand des services seront activés.
- Une seule publication : en `testing`, une politique pas encore servie pendant les minutes du certificat est sans
  conséquence (l'expéditeur livre et le signale). Puis `services_sync`.

## 7. `./install.sh mta-sts enforce|testing`

1. Refuse si `MTA_STS` n'est pas `on`, ou si `https://mta-sts.<d>/.well-known/mta-sts.txt` ne répond pas 200 avec un
   certificat valide (sinon `enforce` bloquerait le courrier entrant).
   En `enforce`, refuse aussi si le certificat SMTP du port 25 (STARTTLS, `MAIL_HOSTNAME`) n'est pas valide.
   Attend que Stalwart expose le nouvel id (≤ 10 s) avant de republier.
2. `x:MtaSts/set {mode}` puis `ReloadSettings`.
3. DNS automatique : tâche `DnsManagement` `{mtaSts}` et suivi (fonctions de 0.2). Manuel : affiche le nouveau TXT
   `_mta-sts` à publier.
4. Idempotent (même mode → message, rien d'autre).

## 8. `./install.sh status`

Ajoute :
- `MTA-STS : <mode>` ; services : actif / inactif (raison : nom absent, pointe ailleurs, port ≠ 443) / « pointe vers
  ce serveur mais pas activé : relancez ./install.sh ».
- Service MTA-STS actif : politique servie en HTTPS (200, certificat valide) et TXT `_mta-sts` publié portant l'id
  de Stalwart (comparaison comme pour DKIM) ; écart → avertissement avec la commande à lancer.

## 9. Fin d'installation (DNS manuel)

`print_dns` ajoute, quand `WEBMAIL_PORT = 443` : CNAME `mta-sts.`, `autoconfig.`, `autodiscover.` → MAIL_HOSTNAME,
TXT `_mta-sts`, TXT `_smtp._tls` (lus dans `dnsZoneFile`), puis « relancez ./install.sh une fois ces noms
publiés ».

## 10. Tests

- `tests/unit.sh` : décision d'activation (port, résolutions), extraction des nouveaux enregistrements de la zone,
  lecture d'une politique MTA-STS, comparaison d'id, rendu `status`.
- `tests/stack.sh` : `caddy validate` pour les 4 combinaisons d'interrupteurs (+ valeur vide refusée par le compose
  grâce au défaut).
- `tests/e2e-install.sh` (BIND local de 0.2) : zone où `mta-sts.`, `autoconfig.`, `autodiscover.` pointent vers
  le serveur → `services_sync` active ; `https://mta-sts.example.test/.well-known/mta-sts.txt` (tls internal,
  `--resolve`) sert la politique avec `sandbox` ; POST autodiscover et GET config-v1.1 servis ; autre chemin → 404 ;
  `dns` publie `_mta-sts`, `_smtp._tls` et les CNAME ; `mta-sts enforce` change mode et id, republie ; un nom
  pointant ailleurs reste `off` ; webmail toujours servi.
- Acceptation manuelle sur getstalmail.com : Thunderbird, testeur MTA-STS public, `status`.

## 11. Documentation

- README, section « MTA-STS et autoconfiguration » : à quoi ça sert, port 443 requis, enregistrements en DNS manuel,
  `./install.sh mta-sts enforce` après observation des rapports TLS-RPT.
- CHANGELOG 0.3.0, Migration : DNS automatique → `./install.sh dns` ; manuel → créer les enregistrements affichés
  puis `./install.sh`.

## 12. Hors de portée

- PACC (`ua-auto-config`), SRV `_autodiscover._tcp`, autoconfig servi sur l'apex du domaine.
- `WEBMAIL_PORT ≠ 443`.
- Passage automatique en `enforce`.

## 13. À confirmer pendant le plan

- Limite anonyme de Stalwart par IP : derrière Caddy, toutes les requêtes viennent de Caddy (`is_http_anonymous_request_allowed`) ;
  risque de 429 sur autoconfig/MTA-STS sous charge — vérifier le réglage de proxy de confiance.
- Outlook et la redirection 308 de Caddy sur `http://autodiscover.` (Outlook attend 302) : non bloquant (POST https d'abord).
