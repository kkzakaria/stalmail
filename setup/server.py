#!/usr/bin/env python3
"""Serveur de l'assistant d'installation web : API JSON sur socket Unix, relayée par Caddy,
qui pilote install.sh. Exposé à Internet et lancé en root : chaque requête passe hôte, origine,
session et étape avant le moindre effet ; aucun secret en argument, en journal ni sur disque."""
import argparse
import errno
import io
import json
import os
import shutil
import signal
import socket
import socketserver
import subprocess
import sys
import threading
import time
import unicodedata
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlsplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from wizard import MAX_LOG, SECRET_KEYS, STEPS, Gate, State, advance, redact  # noqa: E402

COOKIE = "__Host-stalmail-setup"
PREFIX = "/setup/api"
MAX_BODY = 16 * 1024
READ_DEADLINE = 15       # secondes pour en-têtes + corps, quel que soit le débit
MAX_CONN = 32            # connexions traitées en même temps
IDLE = 2 * 3600          # sans POST authentifié, et aussi après l'arrivée à `dns`
LIFETIME = 24 * 3600
DNS_CACHE = 15
SWITCH_WAIT = 10         # délai max pour que la page voie `switching` avant la coupure
DISK_MIN_KB = 2 * 1024 * 1024
SETUP_CADDY = "stalmail-setup-caddy"
SETUP_VOLUME = "stalmail-setup-caddy-data"
# Ligne d'install.sh (jamais journalisée) : stalmail-web ne sera plus recréé. La page de l'IP, qui ne voit plus l'API
# après la bascule, l'apprend par une image publique servie par stalmail-web (Caddyfile : /setup/ready.svg).
STABLE_MARK = "::stalmail-web-stable"
READY_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>\n'
# Valeurs de .env relues à chaque ligne de journal pour les masquer.
ENV_SECRETS = ("STALWART_ADMIN", "STALWART_RECOVERY_ADMIN", "ADMIN_EMAIL_PASSWORD", "RELAY_PASS")
# Réponse de l'assistant -> variable d'install.sh (toujours par l'environnement, jamais en argument).
ENV_OF = {"domain": "MAIL_DOMAIN", "hostname": "MAIL_HOSTNAME", "email": "ADMIN_EMAIL", "name": "ADMIN_NAME",
          "password": "ADMIN_EMAIL_PASSWORD", "relay_host": "RELAY_HOST", "relay_port": "RELAY_PORT",
          "relay_user": "RELAY_USER", "relay_pass": "RELAY_PASS"}
RELAY_KEYS = ("relay_host", "relay_port", "relay_user", "relay_pass")
# Champ refusé par `wizard validate` -> écran où le corriger.
SCREEN_OF = {"domain": "domain", "hostname": "domain", "email": "account", "name": "account",
             "password": "account", "relay": "checks"}
AFTER_DNS = ("dns", "done")
ROUTES = {
    ("POST", "/login"): ("login", None),
    ("GET", "/state"): ("state", STEPS),
    ("POST", "/domain"): ("domain", ("domain", "account", "checks")),
    ("POST", "/account"): ("account", ("account", "checks")),
    ("POST", "/checks"): ("checks", ("checks",)),
    ("POST", "/relay"): ("relay", ("checks",)),
    ("POST", "/install"): ("install", ("checks", "install")),
    ("GET", "/dns"): ("dns", AFTER_DNS),
    ("POST", "/dns/refresh"): ("dns_refresh", AFTER_DNS),
    ("GET", "/summary"): ("summary", ("done",)),
    ("POST", "/done"): ("done", ("dns",)),
    ("POST", "/finish"): ("finish", ("done",)),
}


class Refused(Exception):
    def __init__(self, code, error, **extra):
        super().__init__(error)
        self.code, self.body, self.headers = code, {"error": error, **extra}, []


def take_code() -> str:
    """Le code d'accès quitte l'environnement dès sa lecture : aucun sous-processus n'en hérite."""
    return os.environ.pop("STALMAIL_SETUP_CODE", "")


def read_env(path) -> dict:
    """.env d'install.sh : KEY='valeur', la dernière occurrence l'emporte (comme env_get)."""
    out = {}
    try:
        with open(path, encoding="utf-8", errors="replace") as f:
            for line in f:
                k, sep, v = line.rstrip("\n").partition("=")
                if sep:
                    out[k] = v[1:-1] if len(v) >= 2 and v[0] == v[-1] == "'" else v
    except FileNotFoundError:
        pass
    return out


def port_busy(port: int) -> bool:
    with socket.socket() as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind(("0.0.0.0", port))
        except OSError as e:
            return e.errno == errno.EADDRINUSE
    return False


def text(body, key, maxlen=255):
    """Champ texte borné, sans caractère de contrôle (un saut de ligne injecterait une clé dans .env)."""
    v = body.get(key, "")
    if key == "port" and isinstance(v, int) and not isinstance(v, bool):
        v = str(v)
    if not isinstance(v, str) or len(v) > maxlen or any(unicodedata.category(c) in ("Cc", "Cs") for c in v):
        raise Refused(400, f"valeur invalide : {key}", field=key)
    return v


def touch(path):
    os.close(os.open(path, os.O_WRONLY | os.O_CREAT, 0o600))


class App:
    def __init__(self, root, public_ip, site, gate: Gate, clock=time.monotonic, sleep=time.sleep):
        self.root = os.path.abspath(root)
        self.setup = os.path.join(self.root, ".setup")
        os.makedirs(self.setup, 0o700, exist_ok=True)
        self.state_path = os.path.join(self.setup, "state.json")
        self.active = os.path.join(self.setup, "active")
        self.ready = os.path.join(self.setup, "run", "ready.svg")
        self.install_sh = os.path.join(self.root, "install.sh")
        self.ip, self.site, self.gate, self.clock, self.sleep = public_ip, site, gate, clock, sleep
        self.state_lock = threading.RLock()    # toute lecture-modification de l'état
        self.install_lock = threading.RLock()  # un seul install.sh à la fois
        self.state = self._load()
        self.started = self.dns_since = clock()
        self.checked = False                   # /checks passé (disque suffisant) depuis le dernier écran 3
        self.switch_seen = threading.Event()
        self.dns_cache = None
        self.services_for = set()
        self.proc = None
        self.closing = self.finished = False
        self.saved = float("-inf")
        self.httpd = None

    # ---------- état ----------

    def _load(self) -> State:
        try:
            s = State.load(self.state_path)
            if not isinstance(s.answers, dict) or not isinstance(s.log, list):
                raise ValueError("format inattendu")
        except (ValueError, TypeError, KeyError) as e:
            print(f"Attention : état illisible ({type(e).__name__}), mis de côté dans state.json.bad", file=sys.stderr)
            os.replace(self.state_path, self.state_path + ".bad")
            s = State()
        if s.running:
            s.error = "l'installation a été interrompue : relancez-la"
        s.running = s.switching = False
        s.answers = {k: v for k, v in s.answers.items()
                     if k in ENV_OF and k not in SECRET_KEYS and isinstance(v, str)}
        if STEPS.index(s.step) < STEPS.index("install"):
            for k in RELAY_KEYS:  # mot de passe du relais perdu au redémarrage : relais redemandé en entier
                s.answers.pop(k, None)
        return s

    def _save(self):
        with self.state_lock:
            if not self.finished:
                self.state.save(self.state_path)
                self.saved = self.clock()

    def require(self, steps):
        if self.state.step not in steps:
            raise Refused(409, "action impossible à cette étape", step=self.state.step)

    def hosts(self):
        with self.state_lock:
            return {h.lower() for h in (self.site, self.state.answers.get("hostname", "")) if h}

    # ---------- sous-processus ----------

    def _env(self, answers=None, **extra):
        env = dict(os.environ)
        env.pop("STALMAIL_SETUP_CODE", None)
        with self.state_lock:
            answers = dict(self.state.answers if answers is None else answers)
        for k, var in ENV_OF.items():
            if answers.get(k):
                env[var] = answers[k]
            else:
                env.pop(var, None)
        env.update(STALMAIL_WIZARD="1", STALMAIL_DIR=self.root, PUBLIC_IP=self.ip, **extra)
        return env

    def _run(self, args, env, timeout=180):
        with self.install_lock:
            return subprocess.run([self.install_sh, *args], env=env, cwd=self.root, stdin=subprocess.DEVNULL,
                                  capture_output=True, text=True, errors="replace", timeout=timeout)

    def _docker(self, *args) -> bool:
        try:
            if subprocess.run(["docker", *args], env=self._env({}), stdin=subprocess.DEVNULL,
                              capture_output=True, timeout=120).returncode == 0:
                return True
            print(f"Attention : docker {' '.join(args[:2])} a échoué", file=sys.stderr)
        except (OSError, subprocess.TimeoutExpired) as e:
            print(f"Attention : docker {args[0]} : {type(e).__name__}", file=sys.stderr)
        return False

    def _stream(self, args, env):
        """build et install : sortie lue ligne à ligne (progression en direct). Retourne (code, dernière erreur)."""
        with self.install_lock:
            if self.closing:
                return 1, "Erreur : assistant arrêté"
            p = subprocess.Popen([self.install_sh, *args], env=env, cwd=self.root, stdin=subprocess.DEVNULL,
                                 stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace",
                                 start_new_session=True)
            self.proc, last = p, None
            with p.stdout:
                for line in p.stdout:
                    if line.rstrip("\n") == STABLE_MARK:
                        self._mark_ready()
                        continue
                    line = self._log(line.rstrip("\n"))
                    if line and line.startswith("Erreur : "):
                        last = line
            rc = p.wait()
            self.proc = None
            return rc, last

    def _mark_ready(self):
        """Signal de bascule : un fichier, aucune donnée (le dossier du socket est déjà monté dans stalmail-web)."""
        try:
            os.makedirs(os.path.dirname(self.ready), 0o700, exist_ok=True)
            tmp = f"{self.ready}.{os.getpid()}.tmp"
            with open(tmp, "w") as f:
                f.write(READY_SVG)
            os.chmod(tmp, 0o644)
            os.replace(tmp, self.ready)
        except OSError as e:
            print(f"Attention : signal de bascule : {type(e).__name__}", file=sys.stderr)

    def _wizard_json(self, sub, env):
        try:
            r = self._run(["wizard", sub], env)
            out = json.loads(r.stdout.strip().splitlines()[-1])
            if r.returncode == 0 and isinstance(out, dict):
                return out
        except (OSError, subprocess.TimeoutExpired, ValueError, IndexError):
            pass
        raise Refused(502, f"vérification impossible (wizard {sub}), réessayez")

    def _validate(self, changes, fields):
        """`wizard validate` sur les réponses connues + les nouvelles ; seuls les champs de l'écran comptent."""
        with self.state_lock:
            answers = {**self.state.answers, **changes}
        out = self._wizard_json("validate", self._env(answers))
        if not out.get("ok") and out.get("field") in fields:
            raise Refused(400, str(out.get("error", "valeur invalide")), field=out["field"])

    def _secrets(self):
        env = read_env(os.path.join(self.root, ".env"))
        with self.state_lock:
            vals = [self.state.answers.get(k, "") for k in SECRET_KEYS]
        for k in ENV_SECRETS:
            v = env.get(k, "")
            vals += [v, v.partition(":")[2]]  # STALWART_*ADMIN = utilisateur:secret
        return sorted(vals, key=len, reverse=True)

    def _log(self, line):
        line = redact(line, self._secrets())
        if line is not None:
            with self.state_lock:
                self.state.log.append(line)
                del self.state.log[:-MAX_LOG]
                if self.clock() - self.saved >= 1:
                    self._save()
        return line

    # ---------- fil d'installation ----------

    def _fail(self, msg, step=None):
        with self.state_lock:
            s = self.state
            s.error, s.running, s.switching = msg, False, False
            if step:
                s.step = step
                self.checked = False
            self._save()

    def _install(self):
        with self.install_lock:
            try:
                self._install_steps()
            except Refused as r:
                self._fail(r.body["error"])
            except Exception as e:  # filet : running ne doit jamais rester bloqué à vrai
                print(f"Attention : installation : {type(e).__name__}", file=sys.stderr)
                self._fail("erreur interne de l'assistant : relancez l'installation")

    def _install_steps(self):
        env = self._env()
        if "ADMIN_EMAIL_PASSWORD" not in env:
            # Relance après redémarrage (mot de passe jamais écrit dans state.json) : s'il est déjà dans .env,
            # c'est lui qu'install.sh garde ; ne pas en redemander un autre, qui serait ignoré.
            env["ADMIN_EMAIL_PASSWORD"] = read_env(os.path.join(self.root, ".env")).get("ADMIN_EMAIL_PASSWORD", "")
        out = self._wizard_json("validate", env)
        if not out.get("ok"):
            return self._fail(str(out.get("error")), SCREEN_OF.get(out.get("field"), "account"))
        if not os.path.exists(self.active):  # phase « ip » : le Caddy temporaire sert encore la page
            rc, err = self._stream(["wizard", "build"], self._env())
            if rc:
                return self._fail_from(err, rc)
            err = self._preflight()  # avant `switching` : la page ne part pas vers un nom qui ne sera pas servi
            if err:
                return self._fail(err)
            if not self._switch():
                return
        # À chaque essai (idempotent) : un Caddy temporaire resté là garderait 80/443.
        if not self._docker("rm", "-f", SETUP_CADDY):
            return self._fail(f"impossible d'arrêter le Caddy temporaire ({SETUP_CADDY}) : réessayez")
        rc, err = self._stream(["install"], self._env(STALMAIL_ASSUME_YES="1"))
        self._mark_ready()  # fin, réussie ou non : rien ne bougera plus, la page doit pouvoir venir lire l'erreur
        if rc:
            return self._fail_from(err, rc)
        with self.state_lock:
            self.state.running, self.state.error = False, None
            advance(self.state, "dns")
            self.dns_since = self.clock()
            self._save()

    def _fail_from(self, err, rc):
        msg = err[len("Erreur : "):] if err else f"l'installation a échoué (code {rc})"
        if "mot de passe refusé par le serveur" in msg:
            with self.state_lock:  # install.sh l'a retiré de .env : un autre sera choisi
                self.state.answers.pop("password", None)
            return self._fail("Ce mot de passe a été refusé : il est trop facile à deviner. "
                              "Choisissez-en un plus long ou moins prévisible.", "account")
        self._fail(msg)

    def _switch(self) -> bool:
        """Bascule de l'IP vers le nom : la page doit avoir vu `switching` avant que son Caddy disparaisse."""
        try:  # signal d'un essai précédent : la page ne doit partir que sur celui de cette installation
            os.unlink(self.ready)
        except FileNotFoundError:
            pass
        t0 = self.clock()  # avant de publier `switching` : l'horloge ne peut pas avoir avancé avant
        with self.state_lock:
            self.switch_seen.clear()
            self.state.switching = True
            self._save()
        while not self.switch_seen.wait(0.05) and self.clock() - t0 < SWITCH_WAIT and not self.closing:
            pass
        err = self._preflight()
        if err or self.closing:
            self._fail(err or "assistant arrêté")
            return False
        touch(self.active)
        with self.state_lock:
            self.state.switching = False
            self._save()
        return True

    def _preflight(self):
        """Ce qu'install.sh vérifierait, avant de couper le Caddy temporaire (80/443 sont encore à lui)."""
        if shutil.disk_usage(self.root).free < DISK_MIN_KB * 1024:
            return "moins de 2 Go d'espace disque libre"
        env = read_env(os.path.join(self.root, ".env"))
        for p in (25, 465, 993, 4190, env.get("ADMIN_PORT") or 8443, env.get("STALWART_API_PORT") or 18080):
            if port_busy(int(p)):
                return f"le port {p} est déjà utilisé sur cette machine"
        return None

    # ---------- arrêt ----------

    def idle_check(self) -> bool:
        now = self.clock()
        with self.state_lock:
            full = self.state.step in AFTER_DNS
            due = (now - self.started >= LIFETIME
                   or (full and now - self.dns_since >= IDLE)
                   or (not self.state.running and now - self.gate.last_seen() >= IDLE))
        if due:
            self.stop(full)
        return due

    def watch(self, every=60):
        while not self.closing:
            self.sleep(every)
            if self.idle_check():
                return

    def stop(self, full):
        """Fin de l'assistant. `full` (étape ≥ dns) : terminé pour de bon ; sinon reprise possible."""
        with self.state_lock:
            if self.closing:
                return
            self.closing = True
            self.gate.revoke()
            if full:
                self.finished = True
        try:
            p = self.proc
            if p:
                try:
                    os.killpg(p.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
            try:  # signal de bascule : sans objet hors assistant
                os.unlink(self.ready)
            except FileNotFoundError:
                pass
            if full:
                touch(os.path.join(self.setup, "done"))
                try:
                    os.unlink(self.state_path)
                except FileNotFoundError:
                    pass
            self._teardown(full)
        finally:
            if self.httpd:
                self.httpd.shutdown()

    def _teardown(self, full):
        # Quelle que soit la phase : le Caddy temporaire (80/443) disparaît. Le certificat de l'IP (volume) ne part
        # qu'à la fin pour de bon : une relance le réutilise au lieu d'en redemander un (Let's Encrypt limite les
        # certificats d'une même IP à quelques-uns par semaine).
        self._docker("rm", "-f", SETUP_CADDY)
        if os.path.exists(self.active):  # phase « nom » : stalmail-web relaie /setup/, detach le retire
            try:
                r = self._run(["wizard", "detach"], self._env(), timeout=600)
                if r.returncode:
                    print("Attention : wizard detach a échoué", file=sys.stderr)
            except (OSError, subprocess.TimeoutExpired) as e:
                print(f"Attention : wizard detach : {type(e).__name__}", file=sys.stderr)
        if full:
            self._docker("volume", "rm", "-f", SETUP_VOLUME)

    # ---------- routes ----------

    def call(self, name, body, client):
        return getattr(self, "r_" + name)(body, client)

    def r_login(self, body, client):
        code = body.get("code")
        if not isinstance(code, str):
            raise Refused(400, "code manquant")
        tok = self.gate.login(code, client)
        if not tok:
            wait = self.gate.retry_after(client)
            if wait:
                r = Refused(429, "trop d'essais : patientez avant de réessayer", retryAfter=wait)
                r.headers = [("Retry-After", str(wait))]
                raise r
            raise Refused(401, "code incorrect")
        with self.state_lock:
            if self.state.step == "welcome":
                advance(self.state, "domain")
                self._save()
        return 204, None, [("Set-Cookie", f"{COOKIE}={tok}; Path=/; Secure; HttpOnly; SameSite=Strict")]

    def r_state(self, body, client):
        with self.state_lock:
            v = self.state.public_view()
            if v["switching"]:
                self.switch_seen.set()
        v.update(ip=self.ip, hostname=v["answers"].get("hostname", ""))
        return 200, v

    def r_domain(self, body, client):
        if os.path.exists(self.active):  # après la bascule, stalmail-web ne sert que ce nom : le changer enfermerait dehors
            raise Refused(409, "le nom du serveur ne peut plus changer : l'installation l'utilise déjà")
        d = {"domain": text(body, "domain"), "hostname": text(body, "hostname")}
        self._validate(d, ("domain", "hostname"))
        chk = self._wizard_json("check", self._env(d))
        if chk.get("a") != self.ip:
            raise Refused(409, "le nom du serveur ne pointe pas vers cette machine", a=str(chk.get("a") or ""), ip=self.ip)
        with self.state_lock:
            self.require(("domain", "account", "checks"))
            self.state.answers.update(d)
            if self.state.step != "domain":
                advance(self.state, "domain")
            advance(self.state, "account")
            self.checked, self.state.error = False, None
            self._save()
        return 204, None

    def r_account(self, body, client):
        pw = body.get("password")  # toujours choisi par la personne : l'assistant n'en génère pas
        if not isinstance(pw, str) or not 12 <= len(pw) <= 128:
            raise Refused(400, "choisissez un mot de passe de 12 à 128 caractères", field="password")
        pw = text(body, "password", 128)
        d = {"name": text(body, "name", 100), "email": text(body, "email"), "password": pw}
        self._validate(d, ("email", "name", "password"))
        with self.state_lock:
            self.require(("account", "checks"))
            self.state.answers.update(d)
            if self.state.step == "checks":
                advance(self.state, "account")
            advance(self.state, "checks")
            self.checked, self.state.error = False, None
            self._save()
        return 204, None

    def r_checks(self, body, client):
        chk = self._wizard_json("check", self._env())
        disk = chk.get("disk_free_kb")
        ok = isinstance(disk, int) and not isinstance(disk, bool) and disk >= DISK_MIN_KB
        out = {"port25": chk.get("port25"), "ptr": chk.get("ptr"), "a": chk.get("a"), "diskOk": ok}
        with self.state_lock:
            self.require(("checks",))
            self.checked = ok
        if not ok:
            raise Refused(409, "moins de 2 Go d'espace disque libre", **out)
        return 200, out

    def r_relay(self, body, client):
        d = {"relay_host": text(body, "host"), "relay_port": text(body, "port", 5),
             "relay_user": text(body, "user"), "relay_pass": text(body, "pass")}
        if d["relay_host"]:
            self._validate(d, ("relay",))
        with self.state_lock:
            self.require(("checks",))
            for k in RELAY_KEYS:
                self.state.answers.pop(k, None)
            if d["relay_host"]:  # vide = pas de relais
                self.state.answers.update(d)
            self._save()
        return 204, None

    def r_install(self, body, client):
        with self.state_lock:
            self.require(("checks", "install"))
            s = self.state
            if s.running:
                raise Refused(409, "installation déjà en cours")
            if s.step == "checks":
                if not self.checked:
                    raise Refused(409, "refaites les vérifications avant d'installer")
                advance(s, "install")
            s.running, s.error = True, None
            self._save()
        threading.Thread(target=self._install, daemon=True).start()
        return 202, {}

    def _dns(self, cached=True):
        c = self.dns_cache
        if cached and c and self.clock() - c[0] < DNS_CACHE:
            return c[1]
        out = self._wizard_json("dns", self._env())
        self.dns_cache = (self.clock(), out)
        return out

    def r_dns(self, body, client):
        return 200, self._dns()

    def r_dns_refresh(self, body, client):
        out = self._dns(cached=False)
        ready = {r.get("name") for r in out.get("records", []) if isinstance(r, dict) and r.get("ok")
                 and str(r.get("name", "")).startswith(("mta-sts.", "autoconfig."))}
        if ready - self.services_for:  # MTA-STS / autoconfiguration : enregistrement tout juste visible
            try:
                if self._run(["wizard", "services"], self._env(), timeout=600).returncode == 0:
                    self.services_for |= ready
            except (OSError, subprocess.TimeoutExpired) as e:
                print(f"Attention : wizard services : {type(e).__name__}", file=sys.stderr)
        return 200, out

    def r_summary(self, body, client):
        env = read_env(os.path.join(self.root, ".env"))
        chk = self._wizard_json("check", self._env())
        with self.state_lock:
            a = dict(self.state.answers)
        host = a.get("hostname") or env.get("MAIL_HOSTNAME", "")
        port = env.get("WEBMAIL_PORT", "443")
        return 200, {
            "webmail": f"https://{host}{'' if port in ('', '443') else ':' + port}/",
            "admin": f"https://{host}:{env.get('ADMIN_PORT') or '8443'}/admin",
            "email": env.get("ADMIN_EMAIL") or a.get("email", ""),
            "checks": {k: chk.get(k) for k in ("port25", "a", "ptr")},
            "dnsMissing": [r for r in self._dns().get("records", []) if isinstance(r, dict) and not r.get("ok")],
        }

    def r_done(self, body, client):
        with self.state_lock:
            self.require(("dns",))
            advance(self.state, "done")
            self._save()
        return 204, None

    def r_finish(self, body, client):
        # Réponse d'abord : le nettoyage recrée le Caddy qui la porte.
        expire = ("Set-Cookie", f"{COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict")
        return 204, None, [expire], lambda: threading.Thread(target=self.stop, args=(True,)).start()


class Handler(BaseHTTPRequestHandler):
    protocol_version = default_request_version = "HTTP/1.0"  # erreurs de syntaxe comprises
    server_version = "stalmail-setup"
    sys_version = ""
    timeout = 10

    def setup(self):
        super().setup()
        # Délai total (en-têtes + corps) : le délai par recv seul laisserait un octet toutes les 9 s tenir un fil.
        self.rfile = io.BufferedReader(Deadline(self.connection, time.monotonic() + READ_DEADLINE))

    def address_string(self):
        return "caddy"  # seul client du socket ; l'adresse réelle est dans X-Forwarded-For

    def log_request(self, code="-", size="-"):
        # Ni corps, ni cookie, ni chaîne de requête.
        path = urlsplit(getattr(self, "path", "") or "").path[:100]  # absent si la ligne de requête est invalide
        sys.stderr.write(f"setup: {self.command or '-'} {path!r} {int(code)}\n")

    def log_message(self, fmt, *args):
        msg = fmt % args
        sys.stderr.write("setup: " + "".join(c if c.isprintable() else "?" for c in msg)[:200] + "\n")

    def send_error(self, code, message=None, explain=None):
        self.close_connection = True
        self._reply(code, {"error": message or HTTPStatus(code).phrase})

    def _reply(self, code, body=None, headers=()):
        data = b"" if body is None else json.dumps(body).encode()
        self.connection.settimeout(self.timeout)  # le délai de lecture restant ne vaut pas pour l'écriture
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(data)))
        for k, v in headers:
            self.send_header(k, v)
        self.end_headers()
        if data:
            self.wfile.write(data)

    def do_GET(self):
        self._handle()

    def do_POST(self):
        self._handle()

    def _handle(self):
        app = self.server.app
        after = None
        try:
            res = self._dispatch(app)
            code, body = res[0], res[1]
            headers = res[2] if len(res) > 2 else []
            after = res[3] if len(res) > 3 else None
        except Refused as r:
            code, body, headers = r.code, r.body, r.headers
        except Exception as e:
            sys.stderr.write(f"setup: erreur interne {type(e).__name__}\n")
            code, body, headers = 500, {"error": "erreur interne"}, []
        try:
            self._reply(code, body, headers)
        finally:
            if after:  # /finish : nettoyage même si le client est déjà parti
                after()

    def _dispatch(self, app: App):
        h = self.headers
        if app.closing:
            raise Refused(503, "assistant arrêté")
        if "Transfer-Encoding" in h:
            raise Refused(400, "Transfer-Encoding refusé")
        for k in ("Host", "Origin", "Content-Length", "Content-Type", "Cookie", "Sec-Fetch-Site", "X-Forwarded-For"):
            if len(h.get_all(k) or []) > 1:
                raise Refused(400, f"en-tête {k} en double")
        host = h.get("Host", "")
        hn = host.lower()
        hn = hn[1:hn.find("]")] if hn.startswith("[") else hn.rsplit(":", 1)[0]
        if not hn or hn not in app.hosts():  # rebinding DNS, Host forgé
            raise Refused(421, "hôte inconnu")
        site = h.get("Sec-Fetch-Site")
        origin = h.get("Origin")
        if (site is not None and site != "same-origin") or (origin is not None and origin != f"https://{host}"):
            raise Refused(403, "origine refusée")
        if self.command == "POST" and origin is None:
            raise Refused(403, "origine absente")
        path = urlsplit(self.path).path
        route = ROUTES.get((self.command, path[len(PREFIX):])) if path.startswith(PREFIX + "/") else None
        if not route:
            raise Refused(404, "introuvable")
        name, steps = route
        if name != "login":  # session avant le corps : sans code, on ne lit rien de plus que les en-têtes
            cookie = ""
            for part in h.get("Cookie", "").split(";"):
                k, _, v = part.strip().partition("=")
                if k == COOKIE:
                    cookie = v
                    break
            if not app.gate.check(cookie):
                raise Refused(401, "session absente ou expirée : saisissez le code")
            with app.state_lock:
                app.require(steps)
        body = self._body() if self.command == "POST" else {}
        if self.command == "POST" and name != "login":
            app.gate.touch()  # l'interrogation de /state ne prolonge rien
        client = h.get("X-Forwarded-For", "").split(",")[0].strip()  # posé par Caddy, qui écrase celui du client
        return app.call(name, body, client)

    def _body(self):
        ctype = self.headers.get("Content-Type", "")
        if ctype.split(";")[0].strip().lower() != "application/json":
            raise Refused(415, "JSON attendu")
        n = self.headers.get("Content-Length")
        if n is None:
            raise Refused(411, "Content-Length requis")
        if not (n.isascii() and n.isdigit()):  # "²".isdigit() est vrai
            raise Refused(400, "Content-Length invalide")
        if int(n) > MAX_BODY:
            raise Refused(413, "requête trop grande")
        try:
            raw = self.rfile.read(int(n))
        except TimeoutError:
            raise Refused(408, "délai de lecture dépassé") from None
        if len(raw) != int(n):
            raise Refused(400, "corps incomplet")
        try:
            body = json.loads(raw.decode("utf-8")) if raw else {}
        except ValueError:
            raise Refused(400, "JSON invalide") from None
        if not isinstance(body, dict):
            raise Refused(400, "objet JSON attendu")
        return body


class Deadline(io.RawIOBase):
    """Lecture du socket bornée par une échéance absolue."""

    def __init__(self, sock, end):
        super().__init__()
        self.sock, self.end = sock, end

    def readable(self):
        return True

    def readinto(self, b):
        left = self.end - time.monotonic()
        if left <= 0:
            raise TimeoutError("délai de lecture dépassé")
        self.sock.settimeout(left)
        return self.sock.recv_into(b)


class Server(socketserver.ThreadingUnixStreamServer):
    daemon_threads = True

    def __init__(self, *a):
        super().__init__(*a)
        self.slots = threading.BoundedSemaphore(MAX_CONN)

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):  # au-delà : fermé sans réponse, pas de fil de plus
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()


def on_sigterm(app: App):
    """SIGTERM (relance de setup-web, kill) : arrêt normal, install.sh en cours compris (son groupe de processus est
    tué) ; sinon il survivrait au serveur, dans sa propre session, et une relance pourrait en démarrer un second.
    Dans un fil : stop() finit par httpd.shutdown(), qui attendrait sans fin depuis le fil de serve_forever."""
    threading.Thread(target=app.stop, args=(False,), daemon=True).start()


def make_server(path, app: App) -> Server:
    try:
        os.unlink(path)  # socket périmé d'un arrêt brutal
    except FileNotFoundError:
        pass
    old = os.umask(0o177)  # socket créé en 0600, sans fenêtre plus large
    try:
        srv = Server(path, Handler)
    finally:
        os.umask(old)
    srv.app, app.httpd = app, srv
    return srv


def main(argv=None):
    ap = argparse.ArgumentParser(description="Serveur de l'assistant d'installation web de stalmail")
    ap.add_argument("--dir", required=True)
    ap.add_argument("--socket", required=True)
    ap.add_argument("--public-ip", required=True)
    ap.add_argument("--site", help="hôte de lancement (IP ou nom de secours) ; IP publique par défaut")
    a = ap.parse_args(argv)
    try:
        gate = Gate(take_code())
    except ValueError as e:
        sys.exit(f"Erreur : {e} (STALMAIL_SETUP_CODE)")
    root = os.path.abspath(a.dir)
    os.makedirs(os.path.join(root, ".setup"), 0o700, exist_ok=True)
    # Avant tout .setup/active : install.sh n'honore la surcharge que si ce pid est vivant.
    pidfile = os.path.join(root, ".setup", "server.pid")
    tmp = pidfile + ".tmp"
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        f.write(f"{os.getpid()}\n")
    os.replace(tmp, pidfile)
    try:
        app = App(root, a.public_ip, a.site or a.public_ip, gate)
        httpd = make_server(a.socket, app)
        signal.signal(signal.SIGTERM, lambda *_: on_sigterm(app))
        threading.Thread(target=app.watch, daemon=True).start()
        try:
            httpd.serve_forever()
        finally:
            httpd.server_close()
            try:
                os.unlink(a.socket)
            except FileNotFoundError:
                pass
    finally:
        os.unlink(pidfile)


if __name__ == "__main__":
    main()
