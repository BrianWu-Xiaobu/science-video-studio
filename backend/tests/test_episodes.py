from conftest import authorize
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
        authorize(c)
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
    assert [task for task, _ in calls] == ["plan", "check", "check"]
    assert calls[-1][1][0]["avoid_urls"] == ["https://example.org"]
    assert not s["findings"][0]["adopt"]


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


def test_research_only_changed_or_unverified_questions(studio):
    act, get, _, calls, answers = studio
    chapters = [dict(CH, questions=["甲", "乙", "丙"])]
    answers["check"] = dict(
        findings=[dict(FINDING, question_id=i) for i in (1, 2)]
        + [dict(FINDING, question_id=3, sources=[])]
    )
    act("plan", mode="create", brief=BRIEF)
    first = act("check", chapters=chapters)
    assert first["findings"][2]["status"] == "未能核实"
    act("back", ids=[2], chapters=chapters)
    chapters[0]["questions"][1] = "第二问改了"
    answers["check"] = dict(findings=[dict(FINDING, question_id=i) for i in (2, 1)])
    second = act("check", chapters=chapters, reuse=True)
    assert calls[-1] == (
        "check",
        [dict(id=1, question="第二问改了"), dict(id=2, question="丙")],
    )
    assert [f["id"] for f in second["findings"]] == [1, 2, 3]
    assert [f["adopt"] for f in second["findings"]] == [False, True, True]
    assert [f["question"] for f in second["findings"]] == ["甲", "第二问改了", "丙"]
    act("back", ids=[2, 3], chapters=chapters)
    n = len(calls)
    third = act("check", chapters=chapters, reuse=True, consent=False, web=False)
    assert third["stage"] == "evidence" and len(calls) == n
    act("back", ids=[2, 3], chapters=chapters)
    act("check", 403, chapters=chapters, reuse=False, consent=False, web=False)


def test_formatting_and_quote_anchors(studio):
    act, get, _, calls, answers = studio
    text = "  “真的吗？”他说。\r\n\r\n下一段。\n"
    act("manual", text=text, mode="review")
    s = act("import", mode="review", brief={})
    assert [l["text"].strip() for l in s["lines"]] == [
        "“真的吗？”",
        "他说。",
        "下一段。",
    ]
    assert "".join(l["text"] for l in s["lines"]) == text


def test_scoped_review_and_edits_retain_other_notes(studio):
    act, get, _, calls, answers = studio
    two = dict(REVIEW["comments"][0], line=2, quote="第二句")
    answers["review"] = dict(summary="概述", comments=[REVIEW["comments"][0], two])
    s = draft(act)
    act("ignore", ids=[1])
    answers["review"] = REVIEW
    s = act("review", ids=[1])
    assert s["review"]["comments"][1] == two and s["ignored"] == [1]
    s = act("edit", ids=[1], text="新第一句。")
    assert s["review"]["comments"] == [two] and s["ignored"] == [0]
    assert s["history"][0]["lines"] == SCRIPT["lines"]


def test_recheck_invalidates_old_support_even_after_revert(studio):
    act, get, _, calls, answers = studio
    answers["review"] = dict(
        summary="待复核", comments=[dict(REVIEW["comments"][0], recheck=True)]
    )
    evidence(act)
    act("write", ids=[1], web=False, **PLAN)
    act("recheck", ids=[1])
    s = act("cite", id=2)
    assert not s["review"]["comments"][0]["recheck"]
    act("cite", 422, id=2)
    answers["check"] = dict(findings=[dict(FINDING, status="与原文冲突")])
    s = act("recheck", ids=[1])
    assert s["review"]["comments"][0]["recheck"]
    assert s["lines"][0]["pending"] and not s["lines"][0]["refs"]
    assert s["findings"][1]["stale"] and not s["findings"][1]["adopt"]
    act("cite", 422, id=2)
    act("edit", ids=[1], text="改动。")
    act("edit", ids=[1], text="第一句话。")
    act("cite", 422, id=2)


def test_empty_reference_cannot_start_empty_review(studio):
    act, _, _, calls, answers = studio
    answers["reference"] = dict(technique="顺序", steps=["甲"], reusable="先提问")
    act("reference", mode="reference", brief={})
    s = act("reuse")
    assert s["referenceOriginal"] and not s["text"]
    act("import", 422, mode="review", brief={})
    assert len(calls) == 1


def test_plan_doesnt_lose_original_constraints(studio):
    act, _, _, calls, _ = studio
    act("manual", text="请用厨房里的道具，不要用人物开头", mode="create")
    act("plan", mode="create", brief=BRIEF)
    assert "厨房" in calls[0][1]["original"]


def test_public_article_by_default():
    parser = sources.Text()
    parser.feed(
        "<nav>登录</nav><main><article>"
        + "正文" * 70
        + "</article><aside>广告</aside></main><footer>推荐</footer>"
    )
    assert parser.body() == "正文" * 70


def test_busy_revision_consent_quota_and_recovery(tmp_path, monkeypatch):
    from app.storage import Episode
    from sqlalchemy.orm import Session
    from threading import Event, Thread
    from app.model import reason

    block = Event()
    entered = Event()
    calls = []

    def stalled(task, payload, m):
        calls.append(task)
        entered.set()
        block.wait(4)
        raise ModelFailure(reason("quota exceeded"))

    monkeypatch.setattr(workflow, "ask", stalled)
    url = lambda ident: ROOT + "/" + ident
    ident, other = map(str, [uuid4(), uuid4()])
    params = dict(base_url="http://localhost", headers={"X-Studio": "local"})
    app = create_app(tmp_path)
    with TestClient(app, **params) as c:
        authorize(c)
        for k in (ident, other):
            c.post(ROOT, json=dict(id=k, text="保留文本"))
        body = dict(rev=1, action="intent", text="用户的文本", consent=True)
        worker = Thread(target=c.post, args=(url(ident),), kwargs=dict(json=body))
        worker.start()
        try:
            assert entered.wait(3)
            assert c.get(url(ident)).json()["job"] == "intent"
            assert c.post(url(ident), json=body).status_code == 409
            assert c.post(url(other), json=body).status_code == 409
            assert (
                c.post(
                    url(other), json=dict(rev=1, action="store", text="允许仅保存")
                ).status_code
                == 200
            )
        finally:
            block.set()
            worker.join()
        s = c.get(url(ident)).json()
        assert "额度不足" in s["error"] and not s["job"] and s["text"] == "用户的文本"
        with Session(app.state.db) as db:
            e = db.get(Episode, ident)
            e.job = "write"
            e.state = {
                **e.state,
                "stage": "evidence",
                "writing": {"groups": [[1], [2]], "done": 1, "lines": SCRIPT["lines"]},
            }
            db.commit()
    with TestClient(create_app(tmp_path), **params) as c:
        authorize(c)
        recovered = c.get(url(ident)).json()
        assert not recovered["job"] and "中断" in recovered["error"]
        assert recovered["writing"]["lines"] == SCRIPT["lines"]
        assert c.get(url(other)).json()["text"] == "允许仅保存"
        assert calls == ["intent"]


@pytest.mark.parametrize(
    "options", [[], [dict(title="改写过的标题", angle="手影", hook="游戏")]]
)
def test_outline_keeps_explicit_title(studio, options):
    act, _, _, calls, answers = studio
    text = "按这个大纲做一期视频《为什么会有影子》。手影、纸板、手影。"
    answers["intent"] = dict(
        mode="outline",
        platform="B站",
        seconds=60,
        audience="学生",
        goal="解释",
        summary="",
        question="",
        options=options,
    )
    s = act("intent", text=text)
    assert s["brief"]["title"] == "为什么会有影子"
    assert act("plan", brief=s["brief"], mode="outline")["stage"] == "outline"
    assert text in str(calls[-1])
    assert not workflow.supplied_title("参考《十万个为什么》写一篇科普")


def test_v6_returns_to_confirmed_evidence_in_a_copy(studio):
    act, get, client, calls, _ = studio
    original = draft(act)
    assert original["stage"] == "draft"
    count = len(calls)
    source = ROOT + "/" + original["id"]
    r = client.post(
        source,
        json=dict(
            rev=original["rev"],
            action="save",
            branch="evidence",
            chapters=original["chapters"],
            ids=[],
        ),
    )
    assert r.status_code == 200, r.text
    copy = r.json()
    assert copy["id"] != original["id"]
    assert copy["stage"] == "evidence" and copy["lines"] == []
    assert not copy["findings"][0]["adopt"]
    assert get() == original
    assert len(calls) == count


def test_v6_direction_reaches_the_director(studio):
    act, _, _, calls, _ = studio
    s = act("choose", mode="create", brief=BRIEF, positioned=True)
    assert s["positioned"] and not calls
    b = {**BRIEF, "angle": "请观众先猜答案，再做实验", "platform": "B站、小红书"}
    result = act("plan", mode="create", direction=1, brief=b)
    assert result["direction"] == 1
    assert len(calls) == 1
    assert calls[0][1]["angle"] == b["angle"]
    assert calls[0][1]["platform"] == b["platform"]


def test_replaces_only_unusable_evidence_and_preserves_ids(studio, monkeypatch):
    act, _, _, calls, answers = studio
    bad = dict(
        FINDING["sources"][0], url="https://bad.example", quote="wrong quote here"
    )
    chapters = [dict(CH, questions=["需要补查", "已找到"])]
    answers["check"] = dict(
        findings=[
            dict(FINDING, sources=[FINDING["sources"][0], bad]),
            dict(FINDING, question_id=2),
        ]
    )
    original = workflow.ask

    def answer(task, payload, metrics):
        if metrics["task"] == "supplement":
            assert [q["question"] for q in payload] == ["需要补查"]
            assert payload[0]["avoid_urls"] == [
                "https://example.org",
                "https://bad.example",
            ]
            return dict(
                findings=[
                    dict(
                        FINDING,
                        safe_claim="补查后的结论",
                        sources=[
                            dict(FINDING["sources"][0], url="https://alternate.example")
                        ],
                    )
                ]
            )
        return original(task, payload, metrics)

    monkeypatch.setattr(workflow, "ask", answer)
    act("plan", mode="create", brief=BRIEF)
    s = act("check", chapters=chapters)
    assert [r["task"] for r in s["runs"]] == ["plan", "check", "supplement"]
    assert [f["id"] for f in s["findings"]] == [1, 2]
    assert all(f["adopt"] for f in s["findings"])
    assert s["findings"][0]["safe_claim"] == "补查后的结论"
    assert s["findings"][1]["question"] == "已找到"
    assert not s["lines"] and s["stage"] == "evidence"


def test_no_forced_lookup_for_pure_narration(studio):
    act, _, _, calls, answers = studio
    chapters = [dict(CH, questions=[])]
    answers["write"] = dict(lines=[SCRIPT["lines"][1]])
    answers["review"] = dict(summary="通过", comments=[])
    act("plan", mode="create", brief=BRIEF)
    s = act("check", chapters=chapters, consent=False, web=False)
    assert s["stage"] == "evidence" and not s["findings"]
    s = act("write", ids=[], chapters=chapters)
    assert s["stage"] == "draft" and not s["lines"][0]["refs"]
    assert [task for task, _ in calls] == ["plan", "write", "review"]


def test_unsupported_fact_removed_and_other_notes_stay_aligned(studio):
    act, _, _, calls, answers = studio
    evidence(act)
    note = REVIEW["comments"][0]
    answers["review"] = dict(
        summary="问题",
        comments=[dict(note, recheck=True), dict(note, line=2, quote="第二句")],
    )
    answers["check"] = dict(findings=[dict(FINDING, sources=[])])
    s = act("write", ids=[1], **PLAN)
    assert s["lines"] == [SCRIPT["lines"][1]]
    assert s["history"][0]["lines"] == SCRIPT["lines"]
    assert s["review"]["comments"][0]["line"] == 1
    assert s["auditResult"] == dict(linked=0, removed=1)
    assert calls[-1][1][0]["question"] == "第一句话。"
    assert calls[-1][1][0]["exact_line"] is True


def test_reviewed_fact_gets_citation_without_author_review(studio):
    act, _, _, calls, answers = studio
    answers["review"] = dict(
        summary="待查", comments=[dict(REVIEW["comments"][0], recheck=True)]
    )
    s = draft(act)
    assert s["lines"][0]["refs"] == [2] and not s["lines"][1]["refs"]
    assert s["findings"][1]["line"] == 1 and s["findings"][1]["adopt"]
    assert not s["review"]["comments"] and s["auditResult"]["linked"] == 1
    assert [task for task, _ in calls] == ["plan", "check", "write", "review", "check"]


def test_no_paid_retry_on_failure_or_forged_adoption(studio, monkeypatch):
    act, _, _, calls, answers = studio
    answers["check"] = dict(findings=[dict(FINDING, status="部分支持")])
    original = workflow.ask

    def answer(task, payload, metrics):
        if metrics["task"] == "supplement":
            raise ModelFailure("额度不足")
        return original(task, payload, metrics)

    monkeypatch.setattr(workflow, "ask", answer)
    s = evidence(act)
    assert s["stage"] == "evidence" and s["error"] == "额度不足"
    assert len(s["runs"]) == 3 and not s["findings"][0]["adopt"]
    act("write", 422, ids=[1], **PLAN)
    act("supplement", 403, web=False)


def test_audit_interruption_only_resumes_verification(studio):
    act, _, _, calls, answers = studio
    evidence(act)
    answers["review"] = dict(
        summary="核实", comments=[dict(REVIEW["comments"][0], recheck=True)]
    )
    backup = answers["check"]
    answers["check"] = ModelFailure("额度不足")
    s = act("write", ids=[1], **PLAN)
    assert s["auditLines"] == [1] and s["error"] == "额度不足"
    assert s["lines"] == SCRIPT["lines"]
    act("package", 422)
    act("audit", 403, web=False)
    answers["check"] = backup
    resumed = act("audit")
    assert "auditLines" not in resumed and resumed["auditResult"]["linked"] == 1
    assert [task for task, _ in calls] == [
        "plan",
        "check",
        "write",
        "review",
        "check",
        "check",
    ]


def test_new_draft_fact_is_checked_even_when_reviewer_misses_it(studio):
    act, _, _, calls, answers = studio
    answers["write"] = deepcopy(SCRIPT)
    answers["write"]["lines"][0]["refs"] = []
    answers["review"] = dict(summary="通过", comments=[])
    s = draft(act)
    assert s["lines"][0]["refs"] == [2]
    assert calls[-1] == ("check", [dict(id=1, question="第一句话。", exact_line=True)])
    assert not s["lines"][1]["refs"]
