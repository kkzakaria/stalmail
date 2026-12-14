import http.client
import json
import os
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "setup"))
import wizard  # noqa: E402
import server  # noqa: E402

ALPHABET = set("ABCDEFGHJKMNPQRSTVWXYZ23456789")
CODE = "ABCDE-ABCDE"


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def fail(g, n, ip="1.2.3.4"):
    for _ in range(n):
        g.login("WRONG", ip)


class GateTest(unittest.TestCase):
    def setUp(self):
        self.clock = Clock()
        self.g = wizard.Gate(CODE, clock=self.clock)

    def test_code_alphabet_and_format(self):
        c = wizard.new_code()
        self.assertEqual(len(c), 11)
        self.assertEqual(c[5], "-")
        self.assertTrue(set(c.replace("-", "")) <= ALPHABET)

    def test_login_normalizes_input(self):
        self.assertIsNotNone(self.g.login("abcde abcde", "1.2.3.4"))

    def test_login_rejects_overlong(self):
        self.assertIsNone(self.g.login("A" * 65, "1.2.3.4"))

    def test_lockout_after_five_failures(self):
        fail(self.g, 5)
        self.assertEqual(self.g.retry_after("1.2.3.4"), 30)
        self.assertIsNone(self.g.login(CODE, "1.2.3.4"))
        self.clock.t += 31
        self.assertIsNotNone(self.g.login(CODE, "1.2.3.4"))

    def test_lockout_is_per_client(self):
        fail(self.g, 5)
        self.assertIsNotNone(self.g.login(CODE, "5.6.7.8"))
        self.assertIsNone(self.g.login(CODE, "1.2.3.99"))
        self.assertEqual(self.g.retry_after("5.6.7.8"), 0)

    def test_ipv6_group_and_garbage(self):
        self.assertEqual(wizard.client_group("2001:db8::1"), wizard.client_group("2001:db8::ffff"))
        self.assertEqual(wizard.client_group("nope"), "unknown")
        self.assertEqual(wizard.client_group(""), "unknown")

    def test_lockout_grows_and_caps(self):
        fail(self.g, 5)
        self.clock.t += 31
        fail(self.g, 1)
        self.assertEqual(self.g.retry_after("1.2.3.4"), 60)
        for _ in range(20):
            self.clock.t += 4000
            fail(self.g, 1)
        self.assertEqual(self.g.retry_after("1.2.3.4"), 3600)

    def test_success_resets_counter(self):
        fail(self.g, 4)
        self.g.login(CODE, "1.2.3.4")
        fail(self.g, 4)
        self.assertEqual(self.g.retry_after("1.2.3.4"), 0)

    def test_second_login_revokes_first(self):
        t1 = self.g.login(CODE, "1.2.3.4")
        t2 = self.g.login(CODE, "1.2.3.4")
        self.assertFalse(self.g.check(t1))
        self.assertTrue(self.g.check(t2))

    def test_check_rejects_none_and_garbage(self):
        self.g.login(CODE, "1.2.3.4")
        self.assertFalse(self.g.check(None))
        self.assertFalse(self.g.check(""))
        self.assertFalse(self.g.check("garbage"))

    def test_check_is_pure_touch_records_activity(self):
        t = self.g.login(CODE, "1.2.3.4")
        seen = self.g.last_seen()
        self.clock.t += 5
        self.assertTrue(self.g.check(t))
        self.assertEqual(self.g.last_seen(), seen)
        self.g.touch()
        self.assertEqual(self.g.last_seen(), self.clock.t)

    def test_revoke(self):
        t = self.g.login(CODE, "1.2.3.4")
        self.g.revoke()
        self.assertFalse(self.g.check(t))

    def test_empty_code_refused(self):
        for c in ("", "-", "ABC"):
            with self.assertRaises(ValueError):
                wizard.Gate(c)

    def test_ipv4_mapped_groups_with_ipv4(self):
        self.assertEqual(wizard.client_group("::ffff:1.2.3.4"), wizard.client_group("1.2.3.9"))
        fail(self.g, 5, "::ffff:1.2.3.4")
        self.assertIsNotNone(self.g.login(CODE, "::ffff:5.6.7.8"))
        self.assertGreater(self.g.retry_after("1.2.3.4"), 0)

    def test_lone_surrogate_is_counted_failure(self):
        self.assertIsNone(self.g.login("\ud800", "1.2.3.4"))
        self.assertEqual(self.g._groups[wizard.client_group("1.2.3.4")][0], 1)
        self.assertFalse(self.g.check("\ud800"))

    def test_concurrent_failures_stop_at_five(self):
        import threading
        errs = []

        def run():
            try:
                for _ in range(50):
                    self.g.login("WRONG", "1.2.3.4")
            except Exception as e:  # noqa: BLE001
                errs.append(e)
        ts = [threading.Thread(target=run) for _ in range(16)]
        for x in ts:
            x.start()
        for x in ts:
            x.join()
        self.assertEqual(errs, [])
        self.assertEqual(self.g._groups[wizard.client_group("1.2.3.4")][0], 5)

    def test_lockout_memory_bounded(self):
        for i in range(wizard.MAX_GROUPS + 500):
            self.g.login("WRONG", f"10.{i // 65536}.{(i // 256) % 256}.{i % 256}")
        self.assertLessEqual(len(self.g._groups), wizard.MAX_GROUPS)


class StateTest(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.d.name, "state.json")

    def tearDown(self):
        self.d.cleanup()

    def mk(self, step="install"):
        return wizard.State(step=step, answers={"domain": "ex.org", "password": "s3cretpw", "relay_pass": "rp4ssword"})

    def test_state_roundtrip_mode_0600(self):
        self.mk().save(self.path)
        self.assertEqual(stat.S_IMODE(os.stat(self.path).st_mode), 0o600)
        s = wizard.State.load(self.path)
        self.assertEqual(s.step, "install")
        self.assertEqual(s.answers["domain"], "ex.org")

    def test_state_file_never_has_secrets(self):
        self.mk("checks").save(self.path)
        with open(self.path) as f:
            raw = f.read()
        self.assertNotIn("s3cretpw", raw)
        self.assertNotIn("rp4ssword", raw)
        self.assertEqual(wizard.State.load(self.path).step, "account")

    def test_load_keeps_early_steps(self):
        wizard.State(step="domain").save(self.path)
        self.assertEqual(wizard.State.load(self.path).step, "domain")

    def test_load_missing_is_fresh(self):
        s = wizard.State.load(self.path)
        self.assertEqual(s.step, "welcome")

    def test_log_capped(self):
        s = wizard.State(log=[str(i) for i in range(900)])
        s.save(self.path)
        self.assertEqual(len(wizard.State.load(self.path).log), 500)

    def test_public_view_hides_secrets(self):
        v = self.mk().public_view()
        self.assertNotIn("password", v["answers"])
        self.assertNotIn("relay_pass", v["answers"])
        self.assertEqual(v["answers"]["domain"], "ex.org")


class AdvanceTest(unittest.TestCase):
    def test_advance_next(self):
        s = wizard.State(step="welcome")
        wizard.advance(s, "domain")
        self.assertEqual(s.step, "domain")

    def test_advance_rejects_skipping(self):
        with self.assertRaises(ValueError):
            wizard.advance(wizard.State(step="welcome"), "checks")

    def test_advance_back_allowed_before_install(self):
        s = wizard.State(step="checks")
        wizard.advance(s, "domain")
        self.assertEqual(s.step, "domain")

    def test_advance_back_blocked_after_install(self):
        for st in ("install", "dns"):
            with self.assertRaises(ValueError):
                wizard.advance(wizard.State(step=st), "domain")

    def test_back_to_welcome_refused(self):
        with self.assertRaises(ValueError):
            wizard.advance(wizard.State(step="checks"), "welcome")

    def test_done_only_from_dns(self):
        with self.assertRaises(ValueError):
            wizard.advance(wizard.State(step="install"), "done")
        s = wizard.State(step="dns")
        wizard.advance(s, "done")
        self.assertEqual(s.step, "done")


class RedactTest(unittest.TestCase):
    def test_redact_password_line_dropped(self):
        self.assertIsNone(wizard.redact("Mot de passe (affiché une fois) : x", ["x"]))

    def test_redact_replaces_secret(self):
        self.assertEqual(wizard.redact("relay p4ssw0rd ok", ["p4ssw0rd", "", "ab"]), "relay •••• ok")

    def test_short_secret_ignored(self):
        self.assertEqual(wizard.redact("a abc b", ["abc"]), "a abc b")


# ---------- Serveur (server.py) : vrai serveur sur socket Unix, faux install.sh et faux docker ----------

FAKE = os.path.join(HERE, "fixtures", "fake-install.sh")
PW = "Ch0isi-Par-Marie-42"
RELAY_PW = "R3layS3cret!x"
ADMIN_SECRET = "Sup3rAdminS3cret"
IP = "1.2.3.4"


def gone(pid):
    """Processus disparu ou zombie (mort, en attente de son parent)."""
    try:
        with open(f"/proc/{pid}/stat") as f:
            return f.read().rsplit(")", 1)[1].split()[0] == "Z"
    except FileNotFoundError:
        return True


class UConn(http.client.HTTPConnection):
    def __init__(self, path):
        super().__init__("localhost", timeout=10)
        self.unix = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(10)
        self.sock.connect(self.unix)


class ServerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.d = self.tmp.name
        os.symlink(FAKE, os.path.join(self.d, "install.sh"))
        self.fake = os.path.join(self.d, "fake")
        bindir = os.path.join(self.fake, "bin")
        os.makedirs(bindir)
        docker = os.path.join(bindir, "docker")
        with open(docker, "w") as f:
            f.write('#!/bin/sh\necho "docker $*" >>"$FAKE_DIR/calls"\n'
                    '[ "$1" != rm ] || exit "${FAKE_DOCKER_RM_RC:-0}"\n')
        os.chmod(docker, 0o755)
        env = mock.patch.dict(os.environ, {"FAKE_DIR": self.fake, "PATH": bindir + ":" + os.environ["PATH"]})
        env.start()
        self.addCleanup(env.stop)
        busy = mock.patch.object(server, "port_busy", lambda p: False)
        busy.start()
        self.addCleanup(busy.stop)
        self.clock = Clock()
        self.sock = os.path.join(self.d, "s.sock")
        self.token = None
        self.th = None

    def start(self, site=IP):
        self.app = server.App(self.d, IP, site, wizard.Gate(CODE, clock=self.clock), clock=self.clock)
        self.httpd = server.make_server(self.sock, self.app)
        self.th = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.th.start()
        self.addCleanup(self._stop)

    def _stop(self):
        if self.th.is_alive():
            self.httpd.shutdown()
        self.httpd.server_close()

    def p(self, *parts):
        return os.path.join(self.d, *parts)

    def calls(self):
        try:
            with open(os.path.join(self.fake, "calls")) as f:
                return f.read()
        except FileNotFoundError:
            return ""

    def req(self, method, path, body=None, host=IP, headers=None, raw=None):
        h = {"Host": host, "Origin": f"https://{host}", "X-Forwarded-For": "203.0.113.5"}
        if self.token:
            h["Cookie"] = f"{server.COOKIE}={self.token}"
        data = raw
        if method == "POST":
            h["Content-Type"] = "application/json"
            if data is None:
                data = json.dumps(body or {}).encode()
        h.update(headers or {})
        h = {k: v for k, v in h.items() if v is not None}
        c = UConn(self.sock)
        try:
            c.request(method, "/setup/api" + path, data, h)
        except (BrokenPipeError, ConnectionResetError):
            # Refus sur les en-têtes (403, 401…) : le serveur répond sans lire le corps et ferme ; Python 3.14
            # envoie le corps à part, après les en-têtes. La réponse est déjà dans le tampon : on la lit.
            pass
        r = c.getresponse()
        out = r.read()
        c.close()
        return r.status, (json.loads(out) if out else None), r

    def raw(self, data):
        s = socket.socket(socket.AF_UNIX)
        s.settimeout(10)
        s.connect(self.sock)
        s.sendall(data)
        out = s.recv(4096).decode()
        s.close()
        return int(out.split()[1])

    def login(self, host=IP):
        st, _, r = self.req("POST", "/login", {"code": CODE}, host=host)
        self.assertEqual(st, 204)
        self.token = r.getheader("Set-Cookie").split(";")[0].split("=", 1)[1]
        return r

    def to_checks(self, password=PW):
        self.login()
        self.assertEqual(self.req("POST", "/domain", {"domain": "a.fr", "hostname": "mail.a.fr"})[0], 204)
        st, b, _ = self.req("POST", "/account", {"name": "Marie", "email": "moi@a.fr", "password": password})
        self.assertEqual(st, 204, b)
        self.assertEqual(self.app.state.step, "checks")

    def wait(self, cond, what):
        end = time.monotonic() + 5
        while not cond():
            if time.monotonic() > end:
                self.fail(f"délai dépassé : {what}")
            time.sleep(0.02)

    def wait_install(self):
        """Interroge /state (ce qui valide la bascule) jusqu'à la fin de l'installation."""
        self.wait(lambda: not self.req("GET", "/state")[1]["running"], "fin de l'installation")
        return self.req("GET", "/state")[1]

    def to_dns(self):
        self.to_checks()
        self.assertEqual(self.req("POST", "/checks")[0], 200)
        self.assertEqual(self.req("POST", "/install")[0], 202)
        st = self.wait_install()
        self.assertEqual(st["step"], "dns", st)

    def write_env(self):
        with open(self.p(".env"), "w") as f:
            f.write(f"MAIL_HOSTNAME='mail.a.fr'\nADMIN_EMAIL='moi@a.fr'\nADMIN_EMAIL_PASSWORD='{PW}'\n"
                    f"STALWART_RECOVERY_ADMIN='admin:{ADMIN_SECRET}'\nRELAY_PASS='{RELAY_PW}'\n")

    # --- accès ---

    def test_requires_session(self):
        self.start()
        self.assertEqual(self.req("GET", "/state")[0], 401)

    def test_post_without_origin_403(self):
        self.start()
        self.login()
        self.assertEqual(self.req("POST", "/domain", {}, headers={"Origin": None})[0], 403)

    def test_sec_fetch_site_cross_403(self):
        self.start()
        self.login()
        for v in ("cross-site", "same-site", "none"):
            self.assertEqual(self.req("GET", "/state", headers={"Sec-Fetch-Site": v})[0], 403, v)
        self.assertEqual(self.req("GET", "/state", headers={"Sec-Fetch-Site": "same-origin"})[0], 200)

    def test_login_checks_host(self):
        self.start()
        st, _, r = self.req("POST", "/login", {"code": CODE}, host="evil.example")
        self.assertEqual(st, 421)
        self.assertIsNone(r.getheader("Set-Cookie"))

    def test_fallback_site_host_allowed(self):
        self.start(site="mail.a.fr")
        self.login(host="mail.a.fr:443")
        self.assertEqual(self.req("GET", "/state", host="mail.a.fr:443")[0], 200)
        self.assertEqual(self.req("GET", "/state", host=IP)[0], 421)

    def test_login_sets_strict_cookie(self):
        self.start()
        c = self.login().getheader("Set-Cookie")
        for part in ("__Host-stalmail-setup=", "Secure", "HttpOnly", "SameSite=Strict", "Path=/"):
            self.assertIn(part, c)
        self.assertEqual(self.app.state.step, "domain")

    def test_login_wrong_code_and_lockout(self):
        self.start()
        for _ in range(4):
            self.assertEqual(self.req("POST", "/login", {"code": "WRONG"})[0], 401)
        st, b, r = self.req("POST", "/login", {"code": "WRONG"})
        self.assertEqual(st, 429)
        self.assertEqual(b["retryAfter"], 30)
        self.assertEqual(self.req("POST", "/login", {"code": CODE})[0], 429)

    def test_bad_host_421(self):
        self.start()
        self.login()
        for h in ("evil.example", "1.2.3.4.evil.example", ""):
            self.assertEqual(self.req("GET", "/state", host=h)[0], 421, h)

    def test_post_without_json_415(self):
        self.start()
        self.login()
        self.assertEqual(self.req("POST", "/domain", headers={"Content-Type": "text/plain"})[0], 415)

    def test_cross_origin_403(self):
        self.start()
        self.login()
        self.assertEqual(self.req("POST", "/domain", {}, headers={"Origin": "https://evil.example"})[0], 403)
        self.assertEqual(self.req("POST", "/domain", {}, headers={"Origin": "http://1.2.3.4"})[0], 403)

    def test_body_too_large_413(self):
        self.start()
        self.login()
        head = (f"POST /setup/api/domain HTTP/1.1\r\nHost: 1.2.3.4\r\nOrigin: https://1.2.3.4\r\n"
                f"Cookie: {server.COOKIE}={self.token}\r\nContent-Type: application/json\r\n")
        # le serveur répond sans lire le corps : en-têtes seuls
        self.assertEqual(self.raw((head + "Content-Length: 17000\r\n\r\n").encode()), 413)
        self.assertEqual(self.raw((head + "Content-Length: -1\r\n\r\n").encode()), 400)

    def test_missing_length_411_and_chunked_400(self):
        self.start()
        head = ("POST /setup/api/login HTTP/1.1\r\nHost: 1.2.3.4\r\nOrigin: https://1.2.3.4\r\n"
                "Content-Type: application/json\r\n")
        self.assertEqual(self.raw((head + "\r\n").encode()), 411)
        self.assertEqual(self.raw((head + "Transfer-Encoding: chunked\r\n\r\n0\r\n\r\n").encode()), 400)

    def test_malformed_requests(self):
        self.start()
        head = ("POST /setup/api/login HTTP/1.1\r\nHost: 1.2.3.4\r\nOrigin: https://1.2.3.4\r\n"
                "Content-Type: application/json\r\n")
        self.assertEqual(self.raw((head + "Content-Length: \u00b2\r\n\r\n").encode("latin-1")), 400)
        self.assertEqual(self.raw((head + "Host: 1.2.3.4\r\nContent-Length: 2\r\n\r\n{}").encode()), 400)
        self.assertEqual(self.raw(b"GET /x HTTP/2.0\r\n\r\n"), 505)
        self.assertEqual(self.raw(b"PUT /setup/api/state HTTP/1.1\r\nHost: 1.2.3.4\r\n\r\n"), 501)

    def test_unknown_path_404_and_headers(self):
        self.start()
        self.login()
        st, _, r = self.req("GET", "/nope")
        self.assertEqual(st, 404)
        st, _, r = self.req("GET", "/state")
        self.assertEqual(r.getheader("Cache-Control"), "no-store")
        self.assertEqual(r.getheader("X-Content-Type-Options"), "nosniff")
        self.assertTrue(r.getheader("Content-Type").startswith("application/json"))

    def test_control_chars_refused(self):
        self.start()
        self.login()
        st, b, _ = self.req("POST", "/domain", {"domain": "a.fr\nX=1", "hostname": "mail.a.fr"})
        self.assertEqual(st, 400)
        self.assertNotIn("validate", self.calls())

    # --- écrans ---

    def test_domain_a_mismatch_409(self):
        self.start()
        self.login()
        with mock.patch.dict(os.environ, {"FAKE_CHECK_OUT": '{"ip":"1.2.3.4","a":"9.9.9.9","ptr":"","port25":"ok",'
                                                            '"disk_free_kb":10485760}'}):
            st, b, _ = self.req("POST", "/domain", {"domain": "a.fr", "hostname": "mail.a.fr"})
        self.assertEqual(st, 409)
        self.assertEqual((b["a"], b["ip"]), ("9.9.9.9", IP))
        self.assertEqual(self.app.state.step, "domain")

    def test_domain_validation_error_400(self):
        self.start()
        self.login()
        with mock.patch.dict(os.environ, {"FAKE_VALIDATE_OUT": '{"ok":false,"field":"hostname","error":"nom invalide"}'}):
            st, b, _ = self.req("POST", "/domain", {"domain": "a.fr", "hostname": "x"})
        self.assertEqual((st, b["field"]), (400, "hostname"))

    def test_account_short_password_400(self):
        self.start()
        self.login()
        self.req("POST", "/domain", {"domain": "a.fr", "hostname": "mail.a.fr"})
        st, _, _ = self.req("POST", "/account", {"name": "M", "email": "moi@a.fr", "password": "court"})
        self.assertEqual(st, 400)
        for pw in (None, ""):  # mot de passe obligatoire : l'assistant n'en génère plus
            st, _, _ = self.req("POST", "/account", {"name": "M", "email": "moi@a.fr", "password": pw})
            self.assertEqual(st, 400)
        self.assertNotIn("password", self.app.state.answers)

    def test_checks_disk_409(self):
        self.start()
        self.to_checks()
        with mock.patch.dict(os.environ, {"FAKE_CHECK_OUT": '{"ip":"1.2.3.4","a":"1.2.3.4","ptr":"","port25":"closed",'
                                                            '"disk_free_kb":1000}'}):
            st, b, _ = self.req("POST", "/checks")
        self.assertEqual((st, b["diskOk"], b["port25"]), (409, False, "closed"))
        self.assertEqual(self.req("POST", "/install")[0], 409)

    def test_cannot_install_before_checks(self):
        self.start()
        self.login()
        self.assertEqual(self.req("POST", "/install")[0], 409)
        self.to_checks()
        self.assertEqual(self.req("POST", "/install")[0], 409)  # /checks pas encore passé

    # --- installation ---

    def test_switching_served_before_cut(self):
        self.start()
        self.to_checks()
        self.req("POST", "/checks")
        self.assertEqual(self.req("POST", "/install")[0], 202)
        self.wait(lambda: self.app.state.switching, "bascule annoncée")
        time.sleep(0.2)
        self.assertNotIn("docker rm", self.calls())
        self.assertFalse(os.path.exists(self.p(".setup", "active")))
        self.assertTrue(self.req("GET", "/state")[1]["switching"])
        self.wait_install()
        c = self.calls()
        self.assertIn("docker rm -f stalmail-setup-caddy", c)
        self.assertLess(c.index("wizard build"), c.index("docker rm"))
        self.assertLess(c.index("docker rm"), c.index("\ninstall\n"))
        self.assertTrue(os.path.exists(self.p(".setup", "active")))

    def test_switch_proceeds_after_timeout(self):
        self.start()
        self.to_checks()
        self.req("POST", "/checks")
        self.req("POST", "/install")
        self.wait(lambda: self.app.state.switching, "bascule annoncée")
        self.clock.t += 11
        self.wait(lambda: "docker rm" in self.calls(), "coupure après 10 s")
        self.wait(lambda: not self.app.state.running, "fin de l'installation")  # avant le nettoyage du dossier

    def test_concurrent_install_one_wins(self):
        self.start()
        self.to_checks()
        self.req("POST", "/checks")
        res, go = [], threading.Barrier(2)

        def post():
            go.wait()
            res.append(self.req("POST", "/install")[0])
        ts = [threading.Thread(target=post) for _ in range(2)]
        for t in ts:
            t.start()
        for t in ts:
            t.join()
        self.assertEqual(sorted(res), [202, 409])
        self.wait_install()

    def test_install_log_redacted(self):
        self.write_env()
        self.start()
        out = "\n".join(["Démarrage", f"mot de passe : {PW}", "Mot de passe (affiché une seule fois) : zzz",
                         f"admin {ADMIN_SECRET}", f"relais {RELAY_PW}", "Fin"])
        with mock.patch.dict(os.environ, {"FAKE_INSTALL_OUT": out}):
            self.to_dns()
        log = "\n".join(self.req("GET", "/state")[1]["log"])
        self.assertIn("Démarrage", log)
        self.assertIn("Fin", log)
        with open(self.p(".setup", "state.json")) as f:
            disk = f.read()
        for text in (log, disk):
            for secret in (PW, ADMIN_SECRET, RELAY_PW, "Mot de passe", "zzz"):
                self.assertNotIn(secret, text)

    def test_secrets_not_in_argv(self):
        self.start()
        self.to_checks()
        st, b, _ = self.req("POST", "/relay", {"host": "smtp.relais.fr", "port": "587", "user": "u", "pass": RELAY_PW})
        self.assertEqual(st, 204, b)
        self.req("POST", "/checks")
        self.req("POST", "/install")
        self.wait_install()
        c = self.calls()
        self.assertIn("install", c)
        self.assertNotIn(PW, c)
        self.assertNotIn(RELAY_PW, c)
        with open(os.path.join(self.fake, "env.install")) as f:
            env = f.read()
        self.assertIn(f"ADMIN_EMAIL_PASSWORD={PW}", env)
        self.assertIn(f"RELAY_PASS={RELAY_PW}", env)
        self.assertIn("STALMAIL_ASSUME_YES=1", env)
        self.assertIn("STALMAIL_WIZARD=1", env)
        with open(self.p(".setup", "state.json")) as f:
            self.assertNotIn(RELAY_PW, f.read())

    def test_code_not_in_child_env(self):
        with mock.patch.dict(os.environ, {"STALMAIL_SETUP_CODE": CODE}):
            self.assertEqual(server.take_code(), CODE)
            self.assertNotIn("STALMAIL_SETUP_CODE", os.environ)
            os.environ["STALMAIL_SETUP_CODE"] = CODE  # même s'il revenait : jamais transmis
            self.start()
            self.to_checks()
        with open(os.path.join(self.fake, "env.validate")) as f:
            env = f.read()
        self.assertNotIn("STALMAIL_SETUP_CODE", env)
        self.assertNotIn("ABCDE", env)

    def test_install_stable_mark_writes_ready_not_logged(self):
        self.start()
        ready = self.p(".setup", "run", "ready.svg")
        with mock.patch.dict(os.environ, {"FAKE_INSTALL_OUT": f"avant\n{server.STABLE_MARK}\naprès"}):
            self.to_dns()
        self.assertTrue(os.path.exists(ready))
        with open(ready) as f:
            self.assertTrue(f.read().startswith("<svg"))
        self.assertEqual(stat.S_IMODE(os.stat(ready).st_mode), 0o644)
        log = self.req("GET", "/state")[1]["log"]
        self.assertIn("avant", log)
        self.assertNotIn(server.STABLE_MARK, "\n".join(log))

    def test_stop_removes_ready(self):
        self.start()
        with mock.patch.dict(os.environ, {"FAKE_INSTALL_OUT": server.STABLE_MARK}):
            self.to_dns()
        self.assertTrue(os.path.exists(self.p(".setup", "run", "ready.svg")))
        self.app.stop(False)
        self.assertFalse(os.path.exists(self.p(".setup", "run", "ready.svg")))

    def test_install_failure_still_signals_ready(self):
        self.start()
        with mock.patch.dict(os.environ, {"FAKE_INSTALL_OUT": "Erreur : Stalwart ne répond pas", "FAKE_INSTALL_RC": "1"}):
            self.to_checks()
            self.req("POST", "/checks")
            self.req("POST", "/install")
            self.wait_install()
        self.assertTrue(os.path.exists(self.p(".setup", "run", "ready.svg")))

    def test_install_password_refused_returns_to_account(self):
        self.start()
        with mock.patch.dict(os.environ, {"FAKE_INSTALL_OUT": "Erreur : mot de passe refusé par le serveur (faible). "
                                                              "Relancez ./install.sh", "FAKE_INSTALL_RC": "1"}):
            self.to_checks()
            self.req("POST", "/checks")
            self.req("POST", "/install")
            st = self.wait_install()
        self.assertEqual(st["step"], "account")
        self.assertIn("trop facile à deviner", st["error"])
        self.assertNotIn("install.sh", st["error"])
        self.assertNotIn("password", self.app.state.answers)

    def test_install_failure_keeps_step(self):
        self.start()
        with mock.patch.dict(os.environ, {"FAKE_INSTALL_OUT": "étape\nErreur : Stalwart ne répond pas", "FAKE_INSTALL_RC": "1"}):
            self.to_checks()
            self.req("POST", "/checks")
            self.req("POST", "/install")
            st = self.wait_install()
        self.assertEqual((st["step"], st["error"]), ("install", "Stalwart ne répond pas"))
        self.assertEqual(self.req("POST", "/install")[0], 202)  # réessai, sans nouvelle bascule
        st = self.wait_install()
        self.assertEqual(self.calls().count("wizard build"), 1)

    def test_validate_failure_returns_to_screen(self):
        self.start()
        self.to_checks()
        self.req("POST", "/checks")
        with mock.patch.dict(os.environ, {"FAKE_VALIDATE_OUT": '{"ok":false,"field":"domain","error":"domaine refusé"}'}):
            self.req("POST", "/install")
            st = self.wait_install()
        self.assertEqual((st["step"], st["error"]), ("domain", "domaine refusé"))
        self.assertNotIn("wizard build", self.calls())

    def test_state_after_relogin_during_install(self):
        self.start()
        with mock.patch.dict(os.environ, {"FAKE_BUILD_OUT": "construction en cours"}):
            self.to_checks()
            self.req("POST", "/checks")
            self.req("POST", "/install")
            self.wait(lambda: self.app.state.switching, "bascule annoncée")
        self.token = None
        self.login()
        st = self.req("GET", "/state")[1]
        self.assertEqual((st["step"], st["running"]), ("install", True))
        self.assertIn("construction en cours", st["log"])
        self.wait_install()

    def test_routes_locked_after_dns(self):
        self.start()
        self.to_dns()
        for path in ("/relay", "/install", "/domain", "/account", "/checks", "/finish"):
            self.assertEqual(self.req("POST", path, {})[0], 409, path)
        self.assertEqual(self.req("GET", "/summary")[0], 409)
        self.assertEqual(self.req("GET", "/dns")[0], 200)

    def test_dns_cache_and_refresh_services(self):
        self.start()
        self.to_dns()
        dns = '{"records":[{"name":"mta-sts.a.fr","type":"CNAME","value":"mail.a.fr.","ok":true}],"readable":true}'
        with mock.patch.dict(os.environ, {"FAKE_DNS_OUT": dns}):
            self.assertEqual(self.req("GET", "/dns")[0], 200)
            self.req("GET", "/dns")
            self.assertEqual(self.calls().count("wizard dns"), 1)
            self.assertNotIn("wizard services", self.calls())
            st, b, _ = self.req("POST", "/dns/refresh")
            self.assertEqual((st, b["records"][0]["ok"]), (200, True))
            self.req("POST", "/dns/refresh")
        self.assertEqual(self.calls().count("wizard services"), 1)

    def test_summary_at_done(self):
        self.write_env()
        self.start()
        self.to_dns()
        self.assertEqual(self.req("POST", "/done")[0], 204)
        st, b, _ = self.req("GET", "/summary")
        self.assertEqual(st, 200)
        self.assertEqual((b["webmail"], b["email"]), ("https://mail.a.fr/", "moi@a.fr"))
        self.assertEqual(b["admin"], "https://mail.a.fr:8443/admin")
        self.assertNotIn("password", b)  # choisi par la personne : jamais renvoyé
        self.assertEqual(b["checks"]["port25"], "ok")
        self.assertEqual(b["dnsMissing"], [])

    # --- arrêt ---

    def test_finish_cleans_up(self):
        self.start()
        self.to_dns()
        self.req("POST", "/done")
        with mock.patch.dict(os.environ, {"FAKE_DETACH_WAIT": "1"}):
            st, _, r = self.req("POST", "/finish")
            self.assertEqual(st, 204)
            self.assertEqual(r.getheader("Set-Cookie"),
                             f"{server.COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict")
            open(os.path.join(self.fake, "go"), "w").close()
            self.th.join(5)
        self.assertFalse(self.th.is_alive())
        self.assertFalse(os.path.exists(os.path.join(self.fake, "detach-timeout")))
        self.assertIn("wizard detach", self.calls())
        self.assertFalse(os.path.exists(self.p(".setup", "state.json")))
        self.assertTrue(os.path.exists(self.p(".setup", "done")))

    def test_idle_shutdown_keeps_state(self):
        self.start()
        self.login()
        self.req("POST", "/domain", {"domain": "a.fr", "hostname": "mail.a.fr"})
        self.clock.t += 7199
        self.assertFalse(self.app.idle_check())
        self.clock.t += 1
        self.assertTrue(self.app.idle_check())
        self.th.join(5)
        self.assertFalse(self.th.is_alive())
        self.assertTrue(os.path.exists(self.p(".setup", "state.json")))
        self.assertFalse(os.path.exists(self.p(".setup", "done")))
        c = self.calls()
        self.assertIn("docker rm -f stalmail-setup-caddy", c)
        self.assertNotIn("docker volume rm", c)  # certificat de l'IP gardé pour la reprise
        self.assertNotIn("detach", c)

    def test_sigterm_at_dns_keeps_ip_certificate(self):
        # Relance de setup-web à l'écran 6 : reprise possible, sans redemander de certificat à Let's Encrypt.
        self.start()
        self.to_dns()
        server.on_sigterm(self.app)
        self.th.join(10)
        self.assertFalse(self.th.is_alive())
        c = self.calls()
        self.assertIn("wizard detach", c)
        self.assertNotIn("docker volume rm", c)
        self.assertTrue(os.path.exists(self.p(".setup", "state.json")))
        self.assertFalse(os.path.exists(self.p(".setup", "done")))

    def test_polling_does_not_extend_life(self):
        self.start()
        self.login()
        for _ in range(11):
            self.clock.t += 600
            self.assertEqual(self.req("GET", "/state")[0], 200)
            self.assertFalse(self.app.idle_check())
        self.clock.t += 600
        self.assertTrue(self.app.idle_check())

    def test_post_extends_life_but_not_past_24h(self):
        self.start()
        self.login()
        for _ in range(47):
            self.clock.t += 1800
            self.req("POST", "/domain", {"domain": "a.fr", "hostname": "mail.a.fr"})
            self.assertFalse(self.app.idle_check())
        self.clock.t += 1800
        self.assertTrue(self.app.idle_check())

    def test_auto_stop_after_dns_full_cleanup(self):
        self.start()
        self.to_dns()
        self.clock.t += 3600
        self.req("POST", "/dns/refresh")
        self.clock.t += 3600
        self.assertTrue(self.app.idle_check())
        self.th.join(5)
        self.assertFalse(self.th.is_alive())
        c = self.calls()
        self.assertIn("wizard detach", c)
        # phase « nom » aussi : Caddy temporaire et volume retirés
        self.assertEqual(c.count("docker rm -f stalmail-setup-caddy"), 2)
        self.assertIn("docker volume rm -f stalmail-setup-caddy-data", c)
        self.assertFalse(os.path.exists(self.p(".setup", "state.json")))
        self.assertTrue(os.path.exists(self.p(".setup", "done")))

    # --- relecture de la tâche 5 : SIGTERM pendant une installation, code hors du journal ---

    def test_sigterm_kills_install_process_group(self):
        self.start()
        self.to_checks()
        self.req("POST", "/checks")
        pids = os.path.join(self.fake, "pids")
        with mock.patch.dict(os.environ, {"FAKE_INSTALL_HANG": "1"}):
            self.assertEqual(self.req("POST", "/install")[0], 202)
            # /state interrogé : la page doit voir la bascule pour que l'installation commence
            self.wait(lambda: self.req("GET", "/state")[0] == 200 and os.path.exists(pids) and os.path.getsize(pids),
                      "install.sh lancé")
        child, grand = map(int, open(pids).read().split())
        server.on_sigterm(self.app)
        self.th.join(10)
        self.assertFalse(self.th.is_alive())
        self.wait(lambda: gone(child) and gone(grand), "groupe de processus d'install.sh tué")

    def test_code_never_in_server_log(self):
        log = self.p("server.log")
        env = dict(os.environ, STALMAIL_SETUP_CODE=CODE)
        with open(log, "w") as f:
            proc = subprocess.Popen([sys.executable, os.path.join(HERE, "..", "setup", "server.py"), "--dir", self.d,
                                     "--socket", self.sock, "--public-ip", IP], env=env, stdout=f, stderr=f)
        self.addCleanup(proc.kill)
        self.wait(lambda: os.path.exists(self.sock), "socket du serveur")
        self.assertEqual(self.req("POST", "/login", {"code": "ZZZZZ-ZZZZZ"})[0], 401)
        self.login()
        proc.terminate()
        self.assertEqual(proc.wait(10), 0)
        self.assertFalse(os.path.exists(self.p(".setup", "server.pid")))
        with open(log) as f:
            self.assertNotIn(CODE, f.read())

    # --- relecture : bascule et lecture bornée ---

    def test_domain_frozen_after_switch(self):
        self.start()
        with mock.patch.dict(os.environ, {"FAKE_INSTALL_OUT": "Erreur : mot de passe refusé par le serveur (faible)",
                                          "FAKE_INSTALL_RC": "1"}):
            self.to_checks()
            self.req("POST", "/checks")
            self.req("POST", "/install")
            self.assertEqual(self.wait_install()["step"], "account")
        st, b, _ = self.req("POST", "/domain", {"domain": "b.fr", "hostname": "mail.b.fr"})
        self.assertEqual(st, 409)
        self.assertIn("ne peut plus changer", b["error"])
        self.assertEqual(self.app.state.answers["hostname"], "mail.a.fr")
        self.token = None
        self.login(host="mail.a.fr")

    def test_caddy_rm_failure_stops_install(self):
        self.start()
        self.to_checks()
        self.req("POST", "/checks")
        with mock.patch.dict(os.environ, {"FAKE_DOCKER_RM_RC": "1"}):
            self.req("POST", "/install")
            st = self.wait_install()
        self.assertEqual(st["step"], "install")
        self.assertIn("Caddy temporaire", st["error"])
        self.assertNotIn("\ninstall\n", self.calls())
        self.assertEqual(self.req("POST", "/install")[0], 202)  # réessai : bascule faite, rm refait
        self.assertEqual(self.wait_install()["step"], "dns")
        c = self.calls()
        self.assertEqual(c.count("docker rm -f stalmail-setup-caddy"), 2)
        self.assertEqual(c.count("wizard build"), 1)

    def test_preflight_before_switching(self):
        self.start()
        self.to_checks()
        self.req("POST", "/checks")
        seen, save = [], self.app._save

        def spy():
            seen.append(self.app.state.switching)
            save()
        with mock.patch.object(self.app, "_save", spy), mock.patch.object(server, "port_busy", lambda p: True):
            self.req("POST", "/install")
            st = self.wait_install()
        self.assertIn("déjà utilisé", st["error"])
        self.assertNotIn(True, seen)
        self.assertNotIn("docker rm", self.calls())

    def test_body_not_read_without_session(self):
        self.start()
        head = ("POST /setup/api/domain HTTP/1.1\r\nHost: 1.2.3.4\r\nOrigin: https://1.2.3.4\r\n"
                "Content-Type: application/json\r\nContent-Length: 1000\r\n\r\n")
        self.assertEqual(self.raw(head.encode()), 401)  # sans corps envoyé : réponse immédiate

    def test_slow_sender_cut_by_deadline(self):
        with mock.patch.object(server, "READ_DEADLINE", 0.5):
            self.start()
            s = socket.socket(socket.AF_UNIX)
            s.settimeout(3)
            s.connect(self.sock)
            s.sendall(b"POST /setup/api/login HTTP/1.1\r\n")
            t0 = time.monotonic()
            try:
                for _ in range(10):  # un octet toutes les 0,1 s : jamais 10 s de silence
                    s.sendall(b"X")
                    time.sleep(0.1)
            except OSError:
                pass
            try:
                got = s.recv(100)
            except ConnectionResetError:  # octets non lus côté serveur à la fermeture : RST au lieu de FIN
                got = b""
            self.assertEqual(got, b"")  # coupé par le serveur, pas par le délai du test (timeout ≠ reset)
            self.assertLess(time.monotonic() - t0, 2)
            s.close()

    def test_connection_cap(self):
        with mock.patch.object(server, "MAX_CONN", 2):
            self.start()
        held = []
        for _ in range(2):
            s = socket.socket(socket.AF_UNIX)
            s.settimeout(3)
            s.connect(self.sock)
            s.sendall(b"GET /setup/api/state HTTP/1.1\r\n")
            held.append(s)
        time.sleep(0.1)
        s = socket.socket(socket.AF_UNIX)
        s.settimeout(3)
        s.connect(self.sock)
        self.assertEqual(s.recv(100), b"")  # refusée sans fil
        s.close()
        for s in held:
            s.close()
        time.sleep(0.1)
        self.assertEqual(self.req("GET", "/state")[0], 401)  # places rendues

    # --- reprise ---

    def test_restart_resets_running(self):
        os.makedirs(self.p(".setup"))
        wizard.State(step="install", running=True, switching=True,
                     answers={"hostname": "mail.a.fr", "password": "x" * 12}).save(self.p(".setup", "state.json"))
        self.start()
        s = self.app.state
        self.assertEqual((s.step, s.running, s.switching), ("install", False, False))
        self.assertIn("relancez", s.error)
        self.assertNotIn("password", s.answers)

    def test_restart_install_takes_password_from_env(self):
        # Mot de passe déjà écrit dans .env par un essai précédent : la relance ne le redemande pas.
        os.makedirs(self.p(".setup"))
        wizard.State(step="install", answers={"domain": "a.fr", "hostname": "mail.a.fr", "email": "moi@a.fr",
                                              "name": "M"}).save(self.p(".setup", "state.json"))
        self.write_env()
        self.start()
        self.login()
        self.assertEqual(self.req("POST", "/install")[0], 202)
        self.wait_install()
        with open(os.path.join(self.fake, "env.validate")) as f:
            self.assertIn(f"ADMIN_EMAIL_PASSWORD={PW}", f.read())

    def test_corrupt_state_set_aside(self):
        os.makedirs(self.p(".setup"))
        with open(self.p(".setup", "state.json"), "w") as f:
            f.write('{"step": "nimporte"')
        self.start()
        self.assertEqual(self.app.state.step, "welcome")
        self.assertTrue(os.path.exists(self.p(".setup", "state.json.bad")))


if __name__ == "__main__":
    unittest.main()
