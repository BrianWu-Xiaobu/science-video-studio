"""Per-tab access. Provider keys stay in process memory, never in episode state."""

import hashlib
import hmac
import re
import os
import secrets
from contextvars import ContextVar
from dataclasses import dataclass, field
from threading import Lock
from time import monotonic
from pathlib import Path

from fastapi import HTTPException, Request
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .storage import Draft, Episode

MODEL = "gpt-5.4-mini"
MODELS = {"openai": MODEL, "deepseek": "deepseek-v4-pro"}
IDLE = 3600
MAX_AGE = 8 * 3600


@dataclass
class Access:
    owner: str
    secret: str = field(repr=False)
    provider: str = "openai"
    created: float = field(default_factory=monotonic)
    touched: float = field(default_factory=monotonic)

    def active(self):
        now = monotonic()
        return bool(
            self.secret and now - self.created < MAX_AGE and now - self.touched < IDLE
        )

    @property
    def model(self):
        return MODELS[self.provider]

    def public(self):
        return dict(
            workspace=self.owner[:20],
            suffix=self.secret[-4:],
            model=self.model,
            provider=self.provider,
        )


current: ContextVar[Access] = ContextVar("studio_access")


def owner():
    return current.get().owner


def private_file(path):
    if not path.exists():
        with path.open("x", encoding="ascii") as out:
            path.chmod(0o600)
            out.write(secrets.token_urlsafe(32))
    return path.read_text(encoding="ascii").strip()


class Sessions:
    def __init__(self, engine):
        self.engine = engine
        self.lock = Lock()
        self.items = {}
        folder = Path(engine.url.database).parent
        self.salt = private_file(folder / "workspace.secret").encode()
        self.claim = folder / "legacy-workspace.code"
        with Session(engine) as db:
            if any(
                db.scalar(select(t.id).where(t.owner_id == "local").limit(1))
                for t in [Episode, Draft]
            ):
                private_file(self.claim)

    def purge(self):
        with self.lock:
            for token, a in list(self.items.items()):
                if not a.active():
                    a.secret = ""
                    del self.items[token]

    def get(self, token, *, touch=True):
        with self.lock:
            a = self.items.get(token)
            if a and a.active():
                if touch:
                    a.touched = monotonic()
                return a
            if a:
                a.secret = ""
                del self.items[token]

    def forget(self, token):
        with self.lock:
            if a := self.items.pop(token, None):
                a.secret = ""

    def close(self):
        with self.lock:
            for a in self.items.values():
                a.secret = ""
            self.items.clear()

    def start(self, key, code="", provider="openai"):
        self.purge()
        scope = key if provider == "openai" else provider + ":" + key
        identity = hmac.digest(self.salt, scope.encode("ascii"), hashlib.sha256).hex()
        token = secrets.token_urlsafe(32)
        with self.lock:
            if len(self.items) >= 512:
                raise HTTPException(503, "会话已满，请稍后再试。")
            if code:
                if not self.claim.is_file() or not hmac.compare_digest(
                    code.encode(), self.claim.read_bytes().strip()
                ):
                    raise HTTPException(403, "本机迁移码有误或已经使用。")
                with Session(self.engine) as db:
                    for table in (Episode, Draft):
                        db.execute(
                            update(table)
                            .where(table.owner_id == "local")
                            .values(owner_id=identity)
                        )
                    db.commit()
                self.claim.unlink()
            self.items[token] = a = Access(identity, key, provider)
        return dict(token=token, **a.public())


def bearer(request):
    value = request.headers.get("authorization", "")
    return value[7:] if value.startswith("Bearer ") else ""


def bind(app):
    from .model import validate_key, ModelFailure

    invite_hash = os.getenv("STUDIO_INVITE_HASH", "")
    if os.getenv("STUDIO_PUBLIC_ORIGIN") and not re.fullmatch(
        "[a-f0-9]{64}", invite_hash
    ):
        raise RuntimeError("Hosted studio requires an invitation digest")

    @app.post("/api/v1/session")
    def connect(data: dict, request: Request):
        invite = data.get("invite", "")
        if invite_hash and (
            not isinstance(invite, str)
            or not hmac.compare_digest(
                hashlib.sha256(invite.strip().encode()).hexdigest(), invite_hash
            )
        ):
            raise HTTPException(403, "邀请码有误，请检查后重试。")
        provider = data.get("provider", "openai")
        if not isinstance(provider, str) or provider not in MODELS:
            raise HTTPException(422, "请选择支持的模型服务。")
        key = data.get("key")
        code = data.get("migration", "")
        if (
            not isinstance(key, str)
            or not re.fullmatch(r"sk-[a-zA-Z0-9_-]{16,512}", key)
            or (
                provider == "deepseek"
                and key.startswith(("sk-proj-", "sk-svcacct-", "sk-admin-"))
            )
            or not isinstance(code, str)
            or len(code) > 100
        ):
            raise HTTPException(
                422, "请检查所选服务，输入对应的完整 API Key，以 sk- 开头。"
            )
        try:
            validate_key(key, provider)
        except ModelFailure as exc:
            raise HTTPException(422, str(exc)) from None
        sessions = app.state.sessions
        result = sessions.start(key, code.strip(), provider)
        sessions.forget(bearer(request))
        return result

    @app.get("/api/v1/session")
    def status(request: Request):
        s = app.state.sessions
        a = s.get(bearer(request), touch=False)
        return dict(
            connected=bool(a),
            inviteRequired=bool(invite_hash),
            legacy=s.claim.is_file(),
            **(a.public() if a else {"model": MODEL}),
        )

    @app.delete("/api/v1/session")
    def disconnect(request: Request):
        app.state.sessions.forget(bearer(request))
        return dict(connected=False, legacy=app.state.sessions.claim.is_file())
