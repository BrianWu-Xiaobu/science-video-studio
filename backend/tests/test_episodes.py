from copy import deepcopy
import base64
from io import BytesIO
from uuid import uuid4
import zipfile
import pytest
from fastapi.testclient import TestClient
from app import sources, workflow
from app.main import create_app
from app.model import ModelFailure

ROOT = "/api/v1/episodes"
CH = dict(
    title="第一章",
    purpose="解释",
    content="解释原因",
    seconds=60,
    bridge="",
    questions=["为什么？"],
)
PLAN = dict(chapters=[CH])
BRIEF = dict(title="样本", platform="B站", audience="学生", goal="解释", seconds=60)
FINDING = dict(
    claim="结论",
    question_id=1,
    status="支持",
    boundary="边界",
    safe_claim="限定后结论",
    sources=[
        dict(
            title="文献",
            publisher="测试",
            locator="第1节",
            url="https://example.org",
            quote="abcdefghijklm",
            date="未标注",
        )
    ],
)
SCRIPT = dict(
    lines=[
        dict(chapter=1, text="第一句话。", kind="事实", refs=[1], visual="保留镜头"),
        dict(chapter=1, text="第二句。", kind="串联", refs=[], visual="镜头二"),
    ]
)
REVIEW = dict(
    summary="建议",
    comments=[
        dict(
            line=1,
            quote="第一句",
            priority="可选优化",
            issue="抽象",
            impact="不易懂",
            suggestion="具体",
            recheck=False,
        )
    ],
)


@pytest.fixture
def studio(tmp_path, monkeypatch):
    calls = []
    answers = dict(
        plan=PLAN,
        check=dict(findings=[FINDING]),
        write=SCRIPT,
        review=REVIEW,
        patch=dict(changes=[dict(line=1, text="第一句更好懂。")]),
    )

    def ask(task, payload, m):
        calls.append((task, payload))
        r = answers[task]
        if isinstance(r, Exception):
            raise r
        return deepcopy(r)

    monkeypatch.setattr(workflow, "ask", ask)
    monkeypatch.setattr(sources, "read_page", lambda u: "abcdefghijklmnop")
    with TestClient(
        create_app(tmp_path), base_url="http://localhost", headers={"X-Studio": "local"}
    ) as c:
        ident = str(uuid4())
        url = ROOT + "/" + ident
        text = "第一句话。第二句。"
        assert c.post(ROOT, json=dict(id=ident, text=text)).status_code == 200

        def get():
            return c.get(url).json()

        def act(action, code=200, **p):
            data = dict(action=action, rev=get()["rev"], consent=True, web=True)
            r = c.post(url, json={**data, **p})
            assert r.status_code == code, r.text
            return get()

        yield act, get, c, calls, answers


def evidence(act):
    act("plan", mode="create", brief=BRIEF)
    return act("check", **PLAN)


def draft(act):
    evidence(act)
    return act("write", ids=[1], **PLAN)


def test_gates(studio):
    act, get, c, calls, _ = studio
    act("write", 422, ids=[1], **PLAN)
    act("check", 422, **PLAN)
    act("plan", 403, mode="create", brief=BRIEF, consent=False)
    assert not calls
    v = get()["rev"]
    act("plan", mode="create", brief=BRIEF)
    act("plan", 409, rev=v, mode="create", brief=BRIEF)
    act("write", 422, ids=[1], **PLAN)
    act("check", 403, web=False, **PLAN)
    assert len(calls) == 1
    act("check", **PLAN)
    assert calls[-1] == ("check", [dict(id=1, question="为什么？")])
    act("write", 422, ids=[], **PLAN)
    act("write", 422, ids=[1], chapters=[{**CH, "questions": ["新问题"]}])
    assert not get()["lines"]
    s = act("write", ids=[1], **PLAN)
    assert s["review"] == REVIEW and s["history"][0]["lines"] == SCRIPT["lines"]
    assert list(c[0] for c in calls) == ["plan", "check", "write", "review"]
    assert set(calls[-1][1]) == {"audience", "style", "outline", "lines", "evidence"}
    act("write", 422, ids=[1], **PLAN)
    assert len(calls) == 4


def test_no_matching_page(studio, monkeypatch):
    act, _, _, calls, _ = studio
    monkeypatch.setattr(sources, "read_page", lambda u: "无匹配")
    s = evidence(act)
    assert s["findings"][0]["status"] == "未能核实"
    act("write", 422, ids=[1], **PLAN)
    assert len(calls) == 2


def test_review_failure_preserves_text(studio):
    act, _, _, calls, answers = studio
    answers["review"] = ModelFailure("额度不足")
    s = draft(act)
    assert s["error"] == "额度不足" and s["lines"] == SCRIPT["lines"]
    assert len(calls) == 4 and not s["job"]


def test_protection_and_changes(studio):
    act, get, _, calls, answers = studio
    s = draft(act)
    act("lock", ids=[1], text="第一句话。")
    act("patch", 422, ids=[0])
    act("edit", 422, ids=[1], text="换一句")
    act("lock", ids=[1], text="第一句")
    assert act("patch", ids=[0])["preview"]
    assert get()["lines"] == s["lines"]
    v = act("accept")
    assert v["lines"][1] == s["lines"][1] and v["lines"][0]["visual"] == "保留镜头"
    assert v["lines"][0]["pending"] and not v["lines"][0]["refs"]
    assert v["history"][0]["lines"] == SCRIPT["lines"]
    v = act("recheck", ids=[1])
    assert calls[-1][1] == [dict(id=1, question="第一句更好懂。")]
    v = act("cite", id=2)
    assert v["lines"][0]["refs"] == [2]


def test_only_review_range(studio):
    act, _, _, calls, answers = studio
    s = act("import", mode="review", brief={})
    assert not calls and "".join(l["text"] for l in s["lines"]) == s["text"]
    s = act("review", ids=[2])
    assert s["error"] and not s["review"]
    assert [l["text"] for l in calls[-1][1]["lines"]] == ["第二句。"]
    answers["review"] = dict(summary="通过", comments=[])
    assert act("review", ids=[1])["review"]["comments"] == []


def test_reject_invalid_citations(studio):
    act, get, _, calls, answers = studio
    answers["write"] = deepcopy(SCRIPT)
    answers["write"]["lines"][0]["refs"] = [99]
    assert draft(act)["error"]
    assert get()["stage"] == "evidence" and not get()["lines"]
    assert len(calls) == 3


def test_docx(studio):
    _, _, c, calls, _ = studio
    b = BytesIO()
    with zipfile.ZipFile(b, "w") as f:
        f.writestr("word/document.xml", "<doc><p><t>你好</t></p></doc>")
    out = c.post(
        ROOT + "/import/docx",
        json=dict(content=base64.b64encode(b.getvalue()).decode()),
    )
    assert out.json() == {"text": "你好"} and not calls


def test_no_private_web():
    assert not sources.read_page("https://127.0.0.1/")
    assert not sources.read_page("https://server.local")
    assert not sources.read_page("file:///tmp/test")


def test_manual_and_refine(studio):
    act, _, _, calls, answers = studio
    act("manual", text="给学生讲一讲", mode="create")
    assert not calls
    evidence(act)
    answers["refine"] = dict(
        chapters=[dict(CH, content="修订说明", seconds=999, questions=["篡改问题"])]
    )
    s = act("refine", ids=[1], **PLAN)
    assert s["stage"] == "evidence" and not s["lines"]
    assert s["chapters"] == [dict(CH, content="修订说明")]
    assert s["beforeRefine"] == [CH]
    assert [t for t, _ in calls] == ["plan", "check", "refine"]


def test_reference_is_separate(studio):
    act, _, _, calls, answers = studio
    answers["reference"] = dict(technique="提问", steps=["引子"], reusable="递进式设问")
    act("reference", brief={}, mode="reference")
    s = act("reuse")
    assert not s["text"] and s["brief"]["angle"] == "递进式设问"
    act("plan", brief={**BRIEF, "angle": s["brief"]["angle"]}, mode="create")
    assert calls[-1][1]["original"] == ""


def test_retry_only_rechecks_and_waits_for_author(studio):
    act, get, _, calls, answers = studio
    real = answers["check"]
    answers["check"] = ModelFailure("未授权的工具记录")
    failed = evidence(act)
    assert (
        failed["stage"] == "outline" and failed["chapters"] == [CH] and failed["error"]
    )
    assert get()["rev"] == failed["rev"]
    answers["check"] = real
    successful = act("check", **PLAN)
    assert successful["stage"] == "evidence" and not successful["error"]
    assert [task for task, _ in calls] == ["plan", "check", "check"]
    assert not successful["lines"]
    act("check", 409, rev=failed["rev"], **PLAN)


def test_matching_a_formula_does_not_auto_adopt_derived_result(studio):
    act, _, _, _, answers = studio
    answers["check"] = dict(
        findings=[dict(FINDING, boundary="推算，原文只提供输入值。")]
    )
    f = evidence(act)["findings"][0]
    assert f["derived"] and not f["adopt"] and f["sources"][0]["verified"]


def test_long_draft_resume_preserves_approved_chapters(studio, monkeypatch):
    act, get, _, calls, answers = studio
    chapters = [
        dict(CH, seconds=n, questions=CH["questions"] if i == 0 else [])
        for i, n in enumerate([90, 110, 155, 105, 140])
    ]
    answers["plan"] = dict(chapters=chapters)
    act("plan", mode="create", brief=dict(BRIEF, seconds=600))
    act("check", chapters=chapters)
    writes = []

    def writer(task, payload, m):
        if task == "review":
            assert len(payload["lines"]) == 5
            return {"summary": "完成", "comments": []}
        assert task == "write"
        ids = payload["write_chapters"]
        writes.append(ids)
        if len(writes) == 2:
            raise ModelFailure("超时")
        if ids[0] > 1:
            assert payload["previous_ending"][-1] == f"第{ids[0] - 1}章"
        return dict(
            lines=[dict(SCRIPT["lines"][0], chapter=i, text=f"第{i}章") for i in ids]
        )

    monkeypatch.setattr(workflow, "ask", writer)
    failed = act("write", chapters=chapters, ids=[1])
    assert failed["error"] == "超时" and not failed["job"] and not failed["lines"]
    assert failed["writing"]["done"] == 1
    assert len(get()["writing"]["lines"]) == 2
    assert writes == [[1, 2], [3, 4]]
    changed = deepcopy(chapters)
    changed[0]["title"] = "新标题"
    act("write", 422, chapters=changed, ids=[1])
    act("back", 422, chapters=chapters)
    act("resume", 403, consent=False)
    assert get()["rev"] == failed["rev"]
    s = act("resume")
    assert writes == [[1, 2], [3, 4], [3, 4], [5]]
    assert (
        s["stage"] == "draft"
        and "writing" not in s
        and s["review"]["summary"] == "完成"
    )
    assert [l["chapter"] for l in s["lines"]] == [1, 2, 3, 4, 5]
    assert [r["task"] for r in s["runs"]] == [
        "plan",
        "check",
        "write",
        "write",
        "write",
        "write",
        "review",
    ]
    act("resume", 422)


def test_write_timeout_is_specific_and_has_no_automatic_retry(studio):
    act, get, _, calls, answers = studio
    act("resume", 422)
    evidence(act)
    answers["write"] = ModelFailure("本次调用超时")
    first = act("write", ids=[1], **PLAN)
    assert not first["writing"]["lines"] and not first["job"]
    assert first["final"]["ids"] == [1]
    assert len(calls) == 3 and get()["runs"][-1]["ok"] is False
    answers["write"] = SCRIPT
    assert act("resume")["review"] == REVIEW
    assert len(calls) == 5


def test_time_budget():
    from app.model import task_timeout

    assert task_timeout("write", 1083) > 100
    assert task_timeout("write", 2500) > task_timeout("write", 1083)
    assert task_timeout("review") >= 240
