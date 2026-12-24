from contextlib import contextmanager
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from app.main import create_app
from app.model import ModelFailure, interpret, prompt, reason, run_model
from app.schemas import Input, Result
from app.storage import Draft

api = "/api/v1/projects"
valid = {"mode": "topic", "text": "为什么？", "consent": True}


def mock(x):
    if x.mode == "rewrite":
        return interpret(x, '{"summary":"改写","points":[],"revision":"新的开头"}')
    return Result(
        summary="要查证的事", points=[dict(title="角度一", detail="待查")], revision=""
    )


@contextmanager
def client(path, fn=mock):
    with TestClient(
        create_app(path, fn), base_url="http://127.0.0.1", headers={"X-Studio": "local"}
    ) as c:
        yield c


def test_only_save(tmp_path):
    calls = []
    with client(tmp_path, calls.append) as c:
        item = c.post(api, json={"text": "问问", "mode": "save"}).json()
        assert item["status"] == "saved" and not calls
    with client(tmp_path) as c:
        assert c.get(api + "/" + item["id"]).json()["text"] == "问问"
        assert c.get(api).json()[0]["title"] == "问问"


@pytest.mark.parametrize(
    "bad",
    [
        {"text": "  "},
        {"consent": False},
        {"line": 1},
        {"mode": "missing"},
        {"mode": "rewrite", "line": 30},
    ],
)
def test_inputs(tmp_path, bad):
    with client(tmp_path) as c:
        r = c.post(api, json={**valid, **bad})
        assert r.status_code == 422 and "error" in r.json()
        assert c.get(api).json() == []


def test_origin(tmp_path):
    with client(tmp_path) as c:
        for hdr in [
            {"origin": "https://elsewhere.invalid"},
            {"x-studio": ""},
            {"host": "outside.invalid"},
            {"sec-fetch-site": "cross-site"},
        ]:
            assert c.post(api, json=valid, headers=hdr).status_code == 403


def test_rewrite(tmp_path):
    with client(tmp_path) as c:
        body = {
            **valid,
            "mode": "rewrite",
            "text": "第一段\n\n此段不送出。\n",
            "line": 0,
        }
        assert "此段不送出" not in prompt(Input(**body))
        url = api + "/" + c.post(api, json=body).json()["id"]
        assert c.get(url).json()["result"]["revision"] == "新的开头\n\n此段不送出。\n"
        assert (
            c.post(url + "/decision", json=dict(accept=False)).json()["text"]
            == body["text"]
        )
        assert c.post(url + "/decision", json=dict(accept=True)).status_code == 409


def test_pick(tmp_path):
    with client(tmp_path) as c:
        url = api + "/" + c.post(api, json={**valid, "mode": "idea"}).json()["id"]
        assert (
            c.post(url + "/decision", json=dict(accept=True, index=2)).status_code
            == 422
        )
        assert (
            c.post(url + "/decision", json=dict(accept=True, index=0)).json()["status"]
            == "accepted"
        )
    with client(tmp_path) as c:
        assert c.get(url).json()["choice"] == 0


def test_ownership(tmp_path):
    with client(tmp_path) as c:
        pid = c.post(api, json=valid).json()["id"]
        with Session(c.app.state.db) as db:
            db.get(Draft, pid).owner_id = "other"
            db.commit()
        assert not c.get(api).json()
        assert c.get(api + "/" + pid).status_code == 404
        assert (
            c.post(api + "/" + pid + "/decision", json=dict(accept=True)).status_code
            == 404
        )


def test_interruption(tmp_path):
    with client(tmp_path) as c:
        pid = c.post(api, json=valid).json()["id"]
        with Session(c.app.state.db) as db:
            db.get(Draft, pid).status = "generating"
            db.commit()
        assert c.post(api, json=valid).json()["id"] == pid
        assert c.post(api, json={**valid, "text": "不同的任务"}).status_code == 409
    with client(tmp_path) as c:
        row = c.get(api + "/" + pid).json()
        assert row["status"] == "interrupted" and row["text"] == valid["text"]


@pytest.mark.parametrize(
    "failure", [TimeoutError("secret content"), ModelFailure(reason("quota exceeded"))]
)
def test_error(tmp_path, failure):
    def broken(_):
        raise failure

    with client(tmp_path, broken) as c:
        url = api + "/" + c.post(api, json=valid).json()["id"]
        data = c.get(url).json()
        assert data["status"] == "failed" and data["text"] == valid["text"]
        assert "secret" not in data["error"]
        if isinstance(failure, ModelFailure):
            assert "额度" in data["error"]


def test_provider():
    with pytest.raises(ModelFailure):
        run_model(Input(text="private", mode="save"))
    for response in ["invalid", "{}", '{"points":[],"summary":"x","revision":"x"}']:
        with pytest.raises(ModelFailure):
            interpret(Input(**valid), response)


def manuscript_data():
    return {
        "title": "测试稿件",
        "scenes": [
            {"narration": t * 3, "visual": "画面仅供拍摄参考"}
            for t in [
                "一架纸飞机离开手掌以后，到底是什么托住了它？",
                "当机翼让气流向下偏转，空气也就给了机翼向上的力。",
            ]
        ],
        "checks": ["检查适用条件"],
    }


research = {"mode": "research", "text": "纸飞机", "consent": True, "web_consent": True}


def findings():
    return Result(
        summary="纸飞机调研",
        points=[
            dict(title="反差", detail="先设问"),
            dict(title="机制", detail="再举证"),
        ],
        facts=[
            dict(
                label="机构甲",
                claim="证据来自第一个材料",
                locator="第二段",
                url="https://a.example.org/",
            ),
            dict(
                label="机构乙",
                claim="证据来自第二个材料",
                locator="第三段",
                url="https://b.example.org/",
            ),
        ],
        checks=["适用范围"],
        outline=[
            dict(title="起点", detail="说明设定", seconds=10, source=1),
            dict(title="结论", detail="回扣问题", seconds=20, source=2),
        ],
        revision="",
    )


def plan(c, body=research):
    item = c.post(api, json=body).json()
    return c.get(api + "/" + item["id"]).json()


def confirm(c, p, **changes):
    return c.post(
        api + "/" + p["id"] + "/outline",
        json={
            "version": p["updated"],
            "outline": p["result"]["outline"],
            "confirm": True,
            "consent": True,
            **changes,
        },
    )


def test_script_reuse(tmp_path):
    import json

    calls = []

    def author(body):
        calls.append(body.mode)
        if body.mode == "research":
            return findings()
        assert "改成轨道对比" in prompt(body)
        return interpret(body, json.dumps(manuscript_data()))

    with client(tmp_path, author) as c:
        p = plan(c)
        assert p["status"] == "ready" and not p["result"]["revision"]
        assert plan(c, {**research, "text": "  纸飞机\n"})["id"] == p["id"]
        assert (
            c.post(api + "/" + p["id"] + "/decision", json={"accept": True}).status_code
            == 409
        )
        assert confirm(c, p, consent=False).status_code == 422
        assert confirm(c, p, outline=[]).status_code == 422
        assert (
            confirm(
                c, p, outline=[{**v, "source": 99} for v in p["result"]["outline"]]
            ).status_code
            == 422
        )
        p["result"]["outline"][1]["detail"] = "改成轨道对比"
        saved = confirm(c, p, confirm=False, consent=False).json()
        assert saved["status"] == "ready" and calls == ["research"]
        assert confirm(c, p).status_code == 409
    with client(tmp_path, author) as c:
        restored = plan(c)
        assert restored == saved
        item = confirm(c, saved).json()
        draft = c.get(api + "/" + item["id"]).json()
        assert draft["status"] == "ready" and draft["parent"] == saved["id"]
        r = draft["result"]
        assert len(r["scenes"]) == 2 and "画面仅供" not in r["revision"]
        assert "气流" in r["revision"] and len(r["facts"]) == 2
        assert confirm(c, saved).json()["id"] == item["id"]
        assert calls == ["research", "script"]
    with client(tmp_path, author) as c:
        assert confirm(c, saved).json()["result"] == r
        assert calls == ["research", "script"]
        assert (
            plan(c, {**research, "text": "纸飞机，讲给小学生听"})["id"] != saved["id"]
        )
        assert calls == ["research", "script", "research"]


def test_no_title_only_or_fabricated_references():
    import json

    args = Input(text="一个想法", mode="script", consent=True)
    for raw in [
        dict(summary="题目", points=[], revision=""),
        dict(**manuscript_data(), references=[{"url": "fake"}]),
        {
            **manuscript_data(),
            "scenes": [{"narration": "只有一个标题", "visual": "图"}] * 2,
        },
    ]:
        with pytest.raises(ModelFailure):
            interpret(args, json.dumps(raw))


def test_old_modes_kept_separate(tmp_path):
    calls = []

    def generate(x):
        calls.append(x.mode)
        return mock(x)

    with client(tmp_path, generate) as c:
        for mode in ["topic", "idea", "topic", "idea"]:
            c.post(api, json={**valid, "mode": mode})
        assert calls == ["topic", "idea"]
        assert len(c.get(api).json()) == 2


def test_denied_script(tmp_path):
    calls = []
    with client(tmp_path, calls.append) as c:
        assert (
            c.post(api, json={"mode": "script", "text": "先不发送"}).status_code == 422
        )
        assert not calls


def test_existing_selection_requires_review(tmp_path):
    calls = []

    def generate(x):
        calls.append(x.mode)
        return findings() if x.mode == "research" else mock(x)

    with client(tmp_path, generate) as c:
        original = {**valid, "mode": "idea"}
        pid = c.post(api, json=original).json()["id"]
        c.post(api + "/" + pid + "/decision", json={"accept": True, "index": 0})
        for title in ("角度一", original["text"]):
            assert (
                c.post(api, json={**valid, "mode": "script", "text": title}).status_code
                == 409
            )
        p = plan(c, {**research, "text": "角度一"})
        assert p["status"] == "ready" and not p["result"]["script_id"]
        assert calls == ["idea", "research"]


def test_web_consent_and_missing_evidence(tmp_path):
    with client(tmp_path) as c:
        assert c.post(api, json={**research, "web_consent": False}).status_code == 422
        assert plan(c)["status"] == "failed"
    with pytest.raises(ModelFailure):
        prompt(Input(**{**valid, "mode": "script"}))
    bad = findings().model_dump(
        include={"summary", "facts", "points", "checks", "outline"}
    )
    bad["facts"][0]["url"] = "javascript:unsafe"
    import json

    with pytest.raises(ModelFailure):
        interpret(Input(**research), json.dumps(bad))


def test_failed_script_preserves_plan(tmp_path):
    calls = []

    def fail(x):
        calls.append(x.mode)
        if x.mode == "research":
            return findings()
        raise ModelFailure(reason("quota exceeded"))

    with client(tmp_path, fail) as c:
        p = plan(c)
        job = confirm(c, p).json()
        assert c.get(api + "/" + job["id"]).json()["status"] == "failed"
        assert confirm(c, p).status_code == 409
        updated = plan(c)
        assert updated["result"]["outline"] == p["result"]["outline"]
        assert calls == ["research", "script"]
        assert confirm(c, updated).json()["id"] != job["id"]
        assert calls == ["research", "script", "script"]


def test_no_web_activity_no_plan(monkeypatch):
    from types import SimpleNamespace

    monkeypatch.setattr("app.model.shutil.which", lambda _: "codex")

    def invoke(args, **kw):
        if "login" in args:
            return SimpleNamespace(
                returncode=0, stdout="Logged in using ChatGPT", stderr=""
            )
        assert "live" in args
        return SimpleNamespace(
            returncode=0,
            stdout='{"type":"item.completed","item":{"type":"agent_message","text":"{}"}}',
            stderr="",
        )

    monkeypatch.setattr("app.model.subprocess.run", invoke)
    with pytest.raises(ModelFailure, match="网页检索"):
        run_model(Input(**research))


@pytest.mark.parametrize("tool,success", [("web_search", True), ("other", False)])
def test_web_metadata_requires_positive_evidence(monkeypatch, tool, success):
    from types import SimpleNamespace
    import json

    monkeypatch.setattr("app.model.shutil.which", lambda _: "codex")

    def invoke(args, **kw):
        if "login" in args:
            return SimpleNamespace(
                returncode=0, stdout="Logged in using ChatGPT", stderr=""
            )
        text = findings().model_dump_json(
            include={"summary", "facts", "points", "checks", "outline"}
        )
        items = [
            dict(type="tool_call", tool=tool),
            dict(type="web_search", query="test"),
            dict(type="function_call_output", name=tool),
            dict(type="agent_message", text=text),
        ]
        return SimpleNamespace(
            returncode=0,
            stdout="\n".join(
                json.dumps({"type": "item.completed", "item": i}) for i in items
            ),
            stderr="",
        )

    monkeypatch.setattr("app.model.subprocess.run", invoke)
    if success:
        assert len(run_model(Input(**research)).facts) == 2
    else:
        with pytest.raises(ModelFailure, match="未授权"):
            run_model(Input(**research))


@pytest.mark.parametrize(
    "events,success",
    [
        (["web_search", "exec"] * 3, True),
        (["exec", "web_search"], False),
        (["web_search", "exec", "exec"], False),
        (["web_search", "command_execution"], False),
    ],
)
def test_search_pair(monkeypatch, events, success):
    from types import SimpleNamespace
    import json

    monkeypatch.setattr("app.model.shutil.which", lambda _: "codex")

    def invoke(args, **kw):
        if "login" in args:
            return SimpleNamespace(
                returncode=0, stdout="Logged in using ChatGPT", stderr=""
            )
        text = findings().model_dump_json(
            include={"summary", "facts", "points", "checks", "outline"}
        )
        items = [
            dict(type="tool_call", tool="exec") if x == "exec" else dict(type=x)
            for x in events
        ]
        items.append(dict(type="agent_message", text=text))
        return SimpleNamespace(
            returncode=0,
            stdout="\n".join(
                json.dumps({"type": "item.completed", "item": i}) for i in items
            ),
            stderr="",
        )

    monkeypatch.setattr("app.model.subprocess.run", invoke)
    if success:
        assert len(run_model(Input(**research)).outline) == 2
    else:
        with pytest.raises(ModelFailure, match="未授权"):
            run_model(Input(**research))
