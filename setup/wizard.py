"""Logique pure de l'assistant d'installation web : code d'accès, verrouillage
par client, jetons de session, état persisté, filtrage des secrets.
Aucune E/S réseau ici : le serveur HTTP (server.py) s'appuie dessus."""
import hmac
import ipaddress
import json
import os
import secrets
import threading
import time
from typing import Iterable
from dataclasses import asdict, dataclass, field

STEPS = ("welcome", "domain", "account", "checks", "install", "dns", "done")
ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789"
SECRET_KEYS = ("password", "relay_pass")  # jamais écrits sur disque
MAX_GROUPS = 10_000  # borne mémoire : un attaquant qui change d'adresse ne doit pas l'épuiser
MAX_LOG = 500
MAX_ATTEMPT = 64


def new_code() -> str:
    c = "".join(secrets.choice(ALPHABET) for _ in range(10))
    return f"{c[:5]}-{c[5:]}"


def client_group(ip: str) -> str:
    """/24 en IPv4, /64 en IPv6 ; tout le reste tombe dans un seul groupe."""
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return "unknown"
    a = getattr(a, "ipv4_mapped", None) or a  # ::ffff:1.2.3.4 compte comme 1.2.3.4
    bits = 24 if a.version == 4 else 64
    return str(ipaddress.ip_network(f"{a}/{bits}", strict=False))


def _norm(s: str) -> str:
    return s.upper().replace(" ", "").replace("-", "")


class Gate:
    def __init__(self, code, clock=time.monotonic):
        self._code = _norm(code)
        if len(self._code) < 10:  # un code vide ouvrirait la porte
            raise ValueError("code d'accès trop court")
        self._clock = clock
        self._lock = threading.Lock()  # serveur multi-threadé : login est un test-puis-écriture
        self._groups = {}  # groupe -> [échecs consécutifs, fin de blocage]
        self._token = None
        self._seen = clock()

    def _retry(self, client: str) -> int:
        g = self._groups.get(client_group(client))
        return max(0, int(-(-(g[1] - self._clock()) // 1))) if g else 0

    def retry_after(self, client: str) -> int:
        with self._lock:
            return self._retry(client)

    def login(self, attempt: str, client: str):
        key = client_group(client)
        with self._lock:
            if self._retry(client) > 0:
                return None
            # errors="replace" : une saisie avec surrogate isolé est un échec, pas une 500
            ok = len(attempt) <= MAX_ATTEMPT and hmac.compare_digest(
                _norm(attempt).encode("utf-8", "replace"), self._code.encode())
            if ok:
                self._groups.pop(key, None)
                self._token = secrets.token_urlsafe(32)  # révoque le précédent
                self._seen = self._clock()
                return self._token
            g = self._groups.pop(key, [0, 0.0])  # pop+réinsertion : le plus récent en fin
            g[0] += 1
            if g[0] >= 5:
                g[1] = self._clock() + min(30 * 2 ** min(g[0] - 5, 10), 3600)
            self._groups[key] = g
            self._evict()
            return None

    def _evict(self):
        now = self._clock()
        while len(self._groups) > MAX_GROUPS:
            # les plus anciens non bloqués d'abord ; si tout est bloqué, le plus ancien
            # ponytail: balayage O(n) seulement au-delà de la borne
            victim = next((k for k, v in self._groups.items() if v[1] <= now),
                          next(iter(self._groups)))
            del self._groups[victim]

    def check(self, token) -> bool:
        """Pure : ne compte pas comme activité (les GET de /state ne prolongent rien)."""
        with self._lock:
            return bool(token) and self._token is not None and hmac.compare_digest(
                str(token).encode("utf-8", "replace"), self._token.encode())

    def touch(self) -> None:
        with self._lock:
            self._seen = self._clock()

    def revoke(self) -> None:
        with self._lock:
            self._token = None

    def last_seen(self) -> float:
        with self._lock:
            return self._seen


@dataclass
class State:
    step: str = "welcome"
    answers: dict = field(default_factory=dict)
    log: list = field(default_factory=list)
    error: str = None
    running: bool = False
    switching: bool = False

    def _clean_answers(self) -> dict:
        return {k: v for k, v in self.answers.items() if k not in SECRET_KEYS}

    def public_view(self) -> dict:
        d = asdict(self)
        d["answers"] = self._clean_answers()
        return d

    def save(self, path) -> None:
        d = asdict(self)
        d["answers"] = self._clean_answers()
        d["log"] = self.log[-MAX_LOG:]
        tmp = f"{path}.{os.getpid()}.tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            with os.fdopen(fd, "w") as f:
                json.dump(d, f)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, path)
        except BaseException:
            if os.path.exists(tmp):
                os.unlink(tmp)
            raise

    @classmethod
    def load(cls, path) -> "State":
        try:
            with open(path) as f:
                d = json.load(f)
        except FileNotFoundError:
            return cls()
        s = cls(**{k: d[k] for k in cls.__dataclass_fields__ if k in d})
        # les mots de passe ne sont pas sur disque : à partir de `checks`, on les redemande
        if STEPS.index(s.step) < STEPS.index("install") and STEPS.index(s.step) > STEPS.index("account"):
            s.step = "account"
        return s


def advance(state: State, to: str) -> None:
    cur, dst = STEPS.index(state.step), STEPS.index(to)  # ValueError si inconnue
    back = to in ("domain", "account", "checks") and dst < cur < STEPS.index("install")
    if dst != cur + 1 and not back:
        raise ValueError(f"transition refusée : {state.step} -> {to}")
    state.step = to


def redact(line: str, secrets_: Iterable[str]):
    if line.startswith("Mot de passe"):
        return None
    for s in secrets_:
        if s and len(s) >= 4:
            line = line.replace(s, "••••")
    return line
