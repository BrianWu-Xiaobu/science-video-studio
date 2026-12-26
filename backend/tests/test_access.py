"""Exercise the real HTTP provider boundary with a synthetic transport."""

import json
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

from fastapi.testclient import TestClient
import httpx
import pytest
from sqlalchemy.orm import Session

from app import agents, model
from app.access import MODEL, current, Access
from app.storage import Episode
from app.main import create_app
from app.workflow import initial

A = "sk-fixture-private-user-A"
B = "sk-fixture-private-user-B"
ROOT = "/api/v1/episodes"
LOGIN = "/api/v1/session"
OLD = "/api/v1/projects"
HEADERS = {"X-Studio": "local"}


def client(app):
    return TestClient(app, base_url="http://localhost", headers=HEADERS)


@pytest.fixture
def transport(monkeypatch):
    calls = []

    def serve(self, request):
        assert request.url.host == "api.openai.com"
        credential = request.headers["authorization"].split()[1]
        if request.method == "GET":
            assert request.url.path == "/v1/models/" + MODEL
            if credential not in (A, B):
                return httpx.Response(401, json={"message": credential})
            return httpx.Response(200, json={"id": MODEL})
        body = json.loads(request.content)
        assert request.url.path == "/v1/responses"
        assert body["store"] is False and body["model"] == MODEL
        assert credential not in request.content.decode()
        assert body["text"]["format"]["strict"]
        name = body["text"]["format"]["name"]
        calls.append((credential, name))
        if "NOQUOTA" in body["input"]:
            return httpx.Response(429, json={"message": credential})
        if "REVOKED" in body["input"]:
            return httpx.Response(401, json={"message": credential})
        if "concurrent" in body["input"]:
            barrier.wait(timeout=6)
        output = []
        if name == "Evidence":
            assert body["tools"] == [{"type": "web_search"}]
            output.append(
                dict(
                    type="web_search_call",
                    status="completed",
                    action=dict(type="search"),
                )
            )
        else:
            assert "tools" not in body
        result = {
            "Intent": dict(
                mode="create",
                summary="想法",
                question="",
                seconds=60,
                goal="",
                platform="",
                audience="",
                options=[],
            ),
            "Evidence": dict(findings=[]),
            "Script": dict(lines=[]),
            "Review": dict(summary="完成", comments=[]),
            "ModelText": dict(
                summary="测试", points=[dict(title="角度", detail="测试")], revision=""
            ),
        }[name]
        output.append(
            dict(
                type="message",
                role="assistant",
                content=[dict(type="output_text", text=json.dumps(result))],
            )
        )
        return httpx.Response(
            200,
            json=dict(
                output=output,
                status="completed",
                usage=dict(input_tokens=1, output_tokens=2),
            ),
        )

    barrier = Barrier(2)
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", serve)
    return calls


def login(c, key, migration=""):
    result = c.post(LOGIN, json={"key": key, "migration": migration})
    assert result.status_code == 200
    assert key not in result.text
    return {"Authorization": "Bearer " + result.json()["token"]}


def create(c, h, text="示例"):
    d = c.post(ROOT, headers=h, json=dict(id=str(uuid4()), text=text))
    assert d.status_code == 200
    return d.json()["id"]


def intent(c, h, pid, text="示例"):
    r = c.post(
        ROOT + "/" + pid,
        headers=h,
        json=dict(action="intent", text=text, consent=True, rev=1),
    )
    assert r.status_code == 200


def test_required_and_private(tmp_path, transport, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "unusable-fallback")
    with client(create_app(tmp_path)) as c:
        for path in (
            OLD,
            ROOT,
            ROOT + "/import/docx",
            ROOT + "/import/link",
            ROOT + "/any",
        ):
            assert c.get(path).status_code == 401
            assert c.post(path, json={}).status_code == 401
        assert c.post(LOGIN, json={"key": "wrong"}).status_code == 422
        key = "sk-invalid-fake-test-value"
        bad = c.post(LOGIN, json={"key": key})
        assert bad.status_code == 422 and key not in bad.text
        assert not transport
    with pytest.raises(model.ModelFailure):
        model.invoke(agents.Script, "anything", False)


def test_distinct_users_and_background_continuations(tmp_path, transport):
    with client(create_app(tmp_path)) as c:
        a, b = login(c, A), login(c, B)
        pid, pid2 = create(c, a, "第一个"), create(c, b, "第二个")
        url = ROOT + "/" + pid
        assert c.get(url, headers=b).status_code == 404
        assert (
            c.post(url, headers=b, json={"rev": 1, "action": "intent"}).status_code
            == 404
        )
        assert (
            c.post(ROOT, headers=b, json={"id": pid, "text": "test"}).status_code == 404
        )
        assert [x["id"] for x in c.get(ROOT, headers=b).json()] == [pid2]
        with ThreadPoolExecutor(max_workers=2) as pool:
            one = pool.submit(intent, c, a, pid, "concurrent A")
            two = pool.submit(intent, c, b, pid2, "concurrent B")
            one.result()
            two.result()
        assert sorted(transport) == [(A, "Intent"), (B, "Intent")]
        for h, i in [(a, pid), (b, pid2)]:
            d = c.get(ROOT + "/" + i, headers=h).json()
            assert d["stage"] == "choose" and not d["error"]
        old = c.post(
            OLD, headers=a, json=dict(mode="topic", text="旧接口", consent=True)
        ).json()
        assert transport[-1] == (A, "ModelText")
        assert c.get(OLD + "/" + old["id"], headers=b).status_code == 404
        assert c.get(OLD, headers=b).json() == []
        c.delete(LOGIN, headers=a)
        assert c.get(ROOT, headers=a).status_code == 401
        assert c.get(ROOT, headers=b).status_code == 200
        assert c.get(url, headers=login(c, A)).status_code == 200
    for path in tmp_path.iterdir():
        if path.is_file():
            assert (
                A.encode() not in path.read_bytes()
                and B.encode() not in path.read_bytes()
            )
    with client(create_app(tmp_path)) as c:
        assert c.get(ROOT, headers=b).status_code == 401
        assert c.get(url, headers=login(c, A)).status_code == 200


def test_quota_revocation_timeout_and_privacy(tmp_path, transport):
    with client(create_app(tmp_path)) as c:
        a = login(c, A)
        pid = create(c, a)
        intent(c, a, pid, "NOQUOTA")
        r = c.get(ROOT + "/" + pid, headers=a)
        assert "额度不足" in r.json()["error"] and A not in r.text
        pid = create(c, a)
        intent(c, a, pid, "REVOKED")
        assert c.get(ROOT, headers=a).status_code == 401
        assert transport == [(A, "Intent"), (A, "Intent")]
        b = login(c, B)
        c.app.state.sessions.get(b["Authorization"].split()[1]).touched -= 3601
        assert c.get(ROOT, headers=b).status_code == 401


def test_three_agents_and_no_fallback(transport):
    access = Access("test", B)
    ctx = current.set(access)
    try:
        for role in ("check", "write", "review"):
            agents.ask(role, {}, {"task": role})
        access.secret = ""
        with pytest.raises(model.ModelFailure):
            agents.ask("write", {}, {"task": "write"})
        assert transport == [(B, "Evidence"), (B, "Script"), (B, "Review")]
    finally:
        current.reset(ctx)


def test_old_projects_require_physical_claim_code(tmp_path, transport):
    pid = str(uuid4())
    with client(create_app(tmp_path)) as c, Session(c.app.state.db) as db:
        db.add(
            Episode(
                id=pid,
                owner_id="local",
                state=initial("旧项目"),
                rev=1,
                job="",
                updated=1,
            )
        )
        db.commit()
    with client(create_app(tmp_path)) as c:
        a = login(c, A)
        assert not c.get(ROOT, headers=a).json()
        code = tmp_path / "legacy-workspace.code"
        secret = code.read_text()
        assert c.post(LOGIN, json=dict(key=A, migration="invalid")).status_code == 403
        b = login(c, B, secret)
        assert not code.exists()
        assert c.get(ROOT + "/" + pid, headers=b).status_code == 200
        assert c.post(LOGIN, json=dict(key=A, migration=secret)).status_code == 403
        assert c.get(ROOT + "/" + pid, headers=a).status_code == 404
