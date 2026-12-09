import os
import stat
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "setup"))
import wizard  # noqa: E402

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


if __name__ == "__main__":
    unittest.main()
