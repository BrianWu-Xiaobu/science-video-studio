"""Author-controlled workflow. Model output is never an authorization."""

from copy import deepcopy
from datetime import datetime
import re
from pydantic import BaseModel, Field
from .agents import Plan, ask
from .sources import verify


class Brief(BaseModel):
    title: str = Field(default="", max_length=300)
    angle: str = Field(default="", max_length=800)
    platform: str = Field(default="", max_length=100)
    audience: str = Field(default="", max_length=180)
    goal: str = Field(default="", max_length=400)
    seconds: int = Field(default=120, ge=10, le=1200)
    style: str = Field(default="", max_length=1200)
    speed: int = Field(default=250, ge=80, le=450)


def require(ok, msg="当前步骤不允许此操作，请刷新后继续。"):
    if not ok:
        raise ValueError(msg)


def supplied_title(text):
    # A clearly named episode takes precedence over generated alternatives.
    match = re.search(
        r"(?:^|(?:标题|片名|题目|题为|选题|视频|一期|大纲|主题|科普)(?:就叫|叫|定为|是|为)?[：:]?)\s*《([^《》\r\n]{1,300})》",
        text,
    )
    return match.group(1).strip() if match else ""


def initial(text):
    require(
        isinstance(text, str) and text.strip() and len(text) <= 30000,
        "请提供 1 到 30000 字的内容。",
    )
    return dict(
        text=text,
        stage="input",
        brief=Brief().model_dump(),
        mode="create",
        chapters=[],
        findings=[],
        lines=[],
        history=[],
        runs=[],
        error="",
        preview=[],
        review=None,
        locks={},
        ignored=[],
        pack=None,
    )


def snapshot(s, label):
    s["history"].append(
        dict(
            label=label,
            time=datetime.now().strftime("%m-%d %H:%M"),
            lines=deepcopy(s["lines"]),
        )
    )


def chosen(s):
    return [f for f in s["findings"] if f["adopt"] and valid(f)]


def valid(f):
    return (
        f["status"] == "支持"
        and not f.get("derived")
        and not f.get("stale")
        and bool(f["safe_claim"].strip())
        and bool(f["sources"])
        and all(a["verified"] for a in f["sources"])
    )


def set_plan(s, p):
    chapters = Plan.model_validate({"chapters": p["chapters"]}).model_dump()["chapters"]
    require(
        1 <= len(chapters) <= 20
        and all(
            c["title"] and c["content"] and 0 < c["seconds"] <= 1200 for c in chapters
        ),
        "请补齐每章标题、内容和秒数。",
    )
    s["chapters"] = chapters


def questions(s):
    return [
        dict(chapter=i + 1, question=q)
        for i, c in enumerate(s["chapters"])
        for q in c["questions"]
        if q.strip()
    ]


def selection(s, p):
    ids = p["ids"]
    require(
        isinstance(ids, list)
        and all(isinstance(i, int) and 1 <= i <= len(s["lines"]) for i in ids),
        "选段无效。",
    )
    return sorted(set(ids))


def remaining_comments(s, changed):
    """Keep annotations tied to unchanged quotes, including previously ignored ones."""
    if not s["review"]:
        return [], []
    kept, ignored = [], []
    for index, comment in enumerate(s["review"]["comments"]):
        if comment["line"] in changed:
            continue
        if index in s["ignored"]:
            ignored.append(len(kept))
        kept.append(comment)
    return kept, ignored


def invalidate_rechecks(s, i):
    for f in s["findings"]:
        if f.get("line") == i:
            f.update(stale=True, adopt=False)


def change(s, edits, label):
    require(edits, "没有可应用的改动。")
    changed = set()
    for e in edits:
        i = e["line"]
        require(i not in changed and 1 <= i <= len(s["lines"]))
        changed.add(i)
        line = s["lines"][i - 1]
        t = e["text"]
        require(
            isinstance(t, str) and t.strip() and len(t) <= 6000 and t != line["text"],
            "请填写新的句子。",
        )
        require(s["locks"].get(str(i), "") in t, "请先解锁要修改的文字。")
        invalidate_rechecks(s, i)
        line.update(text=t, refs=[], pending=True)
    snapshot(s, label)
    comments, ignored = remaining_comments(s, changed)
    review = (
        dict(
            summary="保留了未改动句子的批注。修改过的句子尚未重新审阅。",
            comments=comments,
        )
        if comments
        else None
    )
    s.update(
        review=review,
        reviewScope=sorted({c["line"] for c in comments}),
        preview=[],
        ignored=ignored,
        pack=None,
    )


def batches(chapters, speed):
    """Keep whole chapters together. One isolated draft request per group."""
    groups = []
    seconds = 0
    for n, c in enumerate(chapters, 1):
        if not groups or (seconds + c["seconds"]) * speed > 1100 * 60:
            groups.append([])
            seconds = 0
        groups[-1].append(n)
        seconds += c["seconds"]
    return groups


def earlier_version(source, stage):
    """Start a new version from confirmed inputs, without touching the finished draft."""
    require(
        source["stage"] == "draft"
        and source["chapters"]
        and stage in ("choose", "outline", "evidence")
    )
    s = initial(source["text"] or source["brief"]["title"])
    for key in (
        "text",
        "brief",
        "intent",
        "mode",
        "direction",
        "positioned",
        "breakdown",
        "referenceOriginal",
    ):
        if key in source:
            s[key] = deepcopy(source[key])
    s["stage"] = stage
    if stage != "choose":
        s["chapters"] = deepcopy(source["chapters"])
        s["approved"] = deepcopy(source.get("approved", source["chapters"]))
        s["queries"] = questions(s)
        selected = source.get("final", {}).get("ids", [])
        s["findings"] = [deepcopy(f) for f in source["findings"] if not f.get("line")]
        for f in s["findings"]:
            f["adopt"] = f["id"] in selected if selected else f["adopt"]
    return s


def command(s, action, p):
    stage = s["stage"]
    s["error"] = ""
    if s.get("auditLines"):
        require(stage == "draft" and action == "audit", "补证尚未完成，已保留初稿。")
        return "audit"
    if action == "supplement":
        require(stage == "evidence" and not s.get("writing"))
        require(any(not valid(f) for f in s["findings"]))
        return action
    if action == "resume":
        require(stage == "evidence" and s.get("writing") and s.get("final"))
        require(
            s["chapters"] == s["final"]["chapters"]
            and [f["id"] for f in chosen(s)] == s["final"]["ids"],
            "大纲或资料已改变，请重新确认。",
        )
        s["writing"]["web"] = p.get("web") is True
        return "write"
    if action == "store" and stage == "input":
        s["text"] = initial(p["text"])["text"]
        return
    if action == "manual" and stage == "input":
        s["text"] = initial(p["text"])["text"]
        require(p["mode"] in ("create", "review", "reference", "outline"))
        if p["mode"] in ("create", "outline"):
            s["brief"]["title"] = supplied_title(s["text"])
        s.update(mode=p["mode"], stage="choose")
        return
    if action == "intent" and stage in ("input", "choose"):
        s["text"] = initial(p["text"])["text"]
        s["brief"] = Brief(
            speed=s["brief"]["speed"], style=s["brief"]["style"]
        ).model_dump()
        s.update(chapters=[], findings=[], positioned=False, direction=None)
        return action
    if action in ("choose", "plan", "reference", "import", "critique") and stage in (
        "input",
        "choose",
    ):
        s["mode"] = p["mode"]
        require(s["mode"] in ("create", "outline", "reference", "improve", "review"))
        if s["mode"] != "create":
            require(
                s["text"].strip(),
                "只借用讲法后，请填写新选题。要处理其他原稿，请新建创作。",
            )
        s["brief"] = Brief.model_validate(p["brief"]).model_dump()
        s["stage"] = "choose"
        if action == "choose":
            s["positioned"] = p.get("positioned") is True
            return
        if action == "reference":
            require(s["mode"] == "reference")
            return action
        if action == "plan":
            s["positioned"] = True
            s["direction"] = (
                p.get("direction") if p.get("direction") in (0, 1, 2, 3) else None
            )
            require(
                s["mode"] in ("create", "outline")
                and all(
                    s["brief"][k].strip()
                    for k in ("title", "platform", "audience", "goal")
                ),
                "请填写标题、平台、受众和目标。",
            )
            return action
        require(s["mode"] in ("review", "improve"))
        s["stage"] = "draft"
        chunks = re.findall(
            r"[^。！？\r\n]+[。！？]*[”’」』]*|[。！？]+|[\r\n]+", s["text"]
        )
        parts = []
        leading = ""
        for part in chunks:
            if part.strip():
                parts.append(leading + part)
                leading = ""
            elif parts:
                parts[-1] += part
            else:
                leading += part
        require(parts and "".join(parts) == s["text"], "无法拆分原稿。")
        s["lines"] = [
            dict(chapter=1, text=t, kind="原稿", refs=[], visual="") for t in parts
        ]
        s.update(chapters=[], findings=[])
        require(len(s["lines"]) <= 800, "原稿过长，请分段审稿。")
        snapshot(s, "导入原稿")
        if action == "critique":
            s["scope"] = []
            return "review"
        return
    if action == "reuse" and stage == "reference":
        s.update(
            stage="choose",
            mode="create",
            referenceOriginal=s["text"],
            text="",
            intent=None,
            brief={**s["brief"], "angle": s["breakdown"]["reusable"][:800]},
        )
        return
    if action == "back" and stage in ("evidence", "outline", "reference"):
        if s.get("writing", {}).get("lines"):
            require(p.get("discard_partial") is True, "返回前请确认是否放弃已写章节。")
        s.pop("writing", None)
        s.pop("final", None)
        if "chapters" in p:
            set_plan(s, p)
        if stage == "evidence" and "ids" in p:
            for f in s["findings"]:
                f["adopt"] = bool(f["id"] in p["ids"] and valid(f))
        s["stage"] = "outline" if stage == "evidence" else "choose"
        return
    if action in ("save", "check", "write", "refine") and stage in (
        "outline",
        "evidence",
    ):
        set_plan(s, p)
        if stage == "outline":
            if action == "save":
                return
            require(action == "check")
            qs = questions(s)
            require(len(qs) <= 12, "每期最多核查 12 个事实。")
            s.update(queries=qs, approved=deepcopy(s["chapters"]))
            s.pop("reuse", None)
            if not qs:
                apply_findings(s, "check", [])
                return
            if p.get("reuse") is True and s["findings"]:
                # Only reuse confirmed matches from this episode for an exact
                # standalone question. Never reuse unverified or changed claims.
                old = {
                    (f["chapter"], f["question"]): f for f in s["findings"] if valid(f)
                }
                s["reuse"] = [
                    deepcopy(old.get((q["chapter"], q["question"]))) for q in qs
                ]
                if all(s["reuse"]):
                    apply_findings(s, "check", [])
                    return
            return action
        require(action in ("save", "write", "refine"))
        require(questions(s) == s["queries"], "核查问题有变化，请返回大纲重新核查。")
        for f in s["findings"]:
            f["adopt"] = f["id"] in p["ids"]
            require(not f["adopt"] or valid(f), "存在不可用的资料。")
        final = dict(chapters=deepcopy(s["chapters"]), ids=[f["id"] for f in chosen(s)])
        if s.get("writing") and (final != s.get("final") or action == "refine"):
            require(
                not s["writing"]["lines"] or p.get("discard_partial") is True,
                "修改写稿依据前请确认是否放弃已写章节。",
            )
            s.pop("writing")
            s.pop("final", None)
        if action == "save":
            return
        require(chosen(s) or not s["queries"], "没有可靠依据，暂不写入事实。")
        if action == "refine":
            return action
        s.pop("auditResult", None)
        s["final"] = final
        if not s.get("writing"):
            s["writing"] = dict(
                groups=batches(s["chapters"], s["brief"]["speed"]), done=0, lines=[]
            )
        s["writing"]["web"] = p.get("web") is True
        return action
    require(stage == "draft")
    if action == "review":
        s.pop("autoAudit", None)
        s["scope"] = selection(s, p)
        return action
    if action == "lock":
        (i,) = selection(s, p)
        t = p["text"]
        require(
            isinstance(t, str) and t in s["lines"][i - 1]["text"],
            "锁定内容需与原句一致。",
        )
        s["locks"][str(i)] = t
        s["preview"] = []
        return
    if action == "edit":
        (i,) = selection(s, p)
        return change(s, [dict(line=i, text=p["text"])], "手动修改")
    if action in ("patch", "ignore"):
        require(s["review"] and p["ids"])
        comments = s["review"]["comments"]
        require(all(i in range(len(comments)) for i in p["ids"]))
        if action == "ignore":
            s["ignored"] = list(set(s["ignored"] + p["ids"]))
            s["preview"] = []
            return
        require(not set(s["ignored"]).intersection(p["ids"]))
        for i in p["ids"]:
            n = comments[i]["line"]
            require(
                s["locks"].get(str(n)) != s["lines"][n - 1]["text"],
                "所选句子已整句锁定，请先解锁。",
            )
        s["picks"] = p["ids"]
        return action
    if action == "accept":
        return change(s, s["preview"], "采纳修改")
    if action == "discard":
        s["preview"] = []
        return
    if action == "recheck":
        ids = selection(s, p)
        require(1 <= len(ids) <= 8, "每次复核请选 1 到 8 句。")
        s["queries"] = [
            dict(
                line=i,
                chapter=s["lines"][i - 1]["chapter"],
                question=s["lines"][i - 1]["text"],
            )
            for i in ids
        ]
        return action
    if action == "cite":
        f = next(f for f in s["findings"] if f["id"] == p["id"])
        i = f["line"]
        line = s["lines"][i - 1]
        require(
            not f.get("stale")
            and not f["adopt"]
            and f["question"] == line["text"]
            and valid(f)
            and f["status"] == "支持",
            "只有支持当前原句的复核资料能够关联。",
        )
        f["adopt"] = True
        line.update(
            refs=list(set(line["refs"] + [f["id"]])), pending=False, kind="事实"
        )
        if s["review"]:
            for note in s["review"]["comments"]:
                if note["line"] == i and note["recheck"]:
                    note.update(recheck=False, checkedBy=f["id"])
        s["preview"] = []
        snapshot(s, "确认复核资料")
        return
    if action == "package":
        return action
    require(False)


def bounds(s):
    return [{k: f[k] for k in ("id", "safe_claim", "boundary")} for f in chosen(s)]


def material(s, task):
    b = s["brief"]
    if task in ("reference", "intent"):
        return {"text": s["text"]}
    if task == "plan":
        return {**b, "original": s["text"], "mode": s["mode"]}
    if task in ("check", "recheck"):
        return [
            dict(id=i + 1, question=q["question"])
            for i, q in enumerate(pending_queries(s, task))
        ]
    if task == "refine":
        return {
            "outline": s["chapters"],
            "evidence": [
                dict(
                    chapter=f["chapter"],
                    safe_claim=f["safe_claim"],
                    boundary=f["boundary"],
                )
                for f in chosen(s)
            ],
        }
    if task == "write":
        w = s["writing"]
        group = w["groups"][w["done"]]
        outline = s["final"]["chapters"]
        seconds = sum(outline[i - 1]["seconds"] for i in group)
        return {
            **b,
            "seconds": seconds,
            "target": round(seconds * b["speed"] / 60),
            "write_chapters": group,
            "outline": [
                dict(chapter=i, **{k: v for k, v in c.items() if k != "questions"})
                for i, c in enumerate(outline, 1)
            ],
            "previous_ending": [l["text"] for l in w["lines"][-4:]],
            "evidence": bounds(s),
        }
    if task == "package":
        return dict(platform=b["platform"], lines=[l["text"] for l in s["lines"]])
    if task == "review":
        ids = s["scope"]
        lines = [
            dict(line=i + 1, text=l["text"], refs=l["refs"])
            for i, l in enumerate(s["lines"])
            if not ids or i + 1 in ids
        ]
        refs = {ref for l in lines for ref in l["refs"]}
        return dict(
            audience=b["audience"],
            style=b["style"],
            outline=s["chapters"],
            lines=lines,
            evidence=[
                dict(
                    id=f["id"],
                    safe_claim=f["safe_claim"],
                    boundary=f["boundary"],
                    quotes=[a["quote"] for a in f["sources"] if a["verified"]],
                )
                for f in chosen(s)
                if f["id"] in refs
            ],
        )
    if task == "patch":
        notes = [s["review"]["comments"][i] for i in s["picks"]]
        return dict(
            style=b["style"],
            notes=notes,
            lines=[
                dict(
                    line=i,
                    text=s["lines"][i - 1]["text"],
                    protected=s["locks"].get(str(i), ""),
                )
                for i in sorted({n["line"] for n in notes})
            ],
            evidence=bounds(s),
        )
    raise ValueError()


def execute(s, task, metrics):
    if task == "audit":
        audit_draft(s, metrics)
        return
    if task == "supplement":
        missing = [f for f in s["findings"] if not valid(f)]
        replace_unusable(missing, metrics)
        return
    payload = material(s, task)
    if task == "write":
        metrics.update(target=payload["target"], chapters=payload["write_chapters"])
    r = ask("check" if task == "recheck" else task, payload, metrics)
    if task == "intent":
        b = s["brief"]
        for key in ("platform", "seconds", "audience", "goal"):
            if r[key]:
                b[key] = r[key]
        b["seconds"] = min(1200, max(10, b["seconds"]))
        if r["mode"] in ("create", "outline"):
            title = supplied_title(s["text"])
            if title:
                if r["options"]:
                    r["options"][0]["title"] = title
                b["title"] = title
        if r["options"]:
            b.update({k: r["options"][0][k] for k in ("title", "angle")})
        s.update(
            stage="choose", intent=r, mode=r["mode"], positioned=False, direction=None
        )
    if task == "reference":
        s.update(stage="reference", breakdown=r)
    if task == "plan":
        set_plan(s, r)
        s.update(stage="outline", findings=[])
    if task in ("check", "recheck"):
        apply_findings(s, task, r["findings"])
        if task == "check" and any(not valid(f) for f in s["findings"]):
            return "supplement"
    if task == "refine":
        require(
            len(r["chapters"]) == len(s["chapters"]), "返回章节缺失，已保留原大纲。"
        )
        for c, old in zip(r["chapters"], s["chapters"]):
            c.update(questions=old["questions"], seconds=old["seconds"])
        s["beforeRefine"] = s["chapters"]
        set_plan(s, r)
    if task == "write":
        lines = r["lines"]
        require(
            sorted(set(l["chapter"] for l in lines)) == payload["write_chapters"]
            and lines == sorted(lines, key=lambda l: l["chapter"]),
            "章节未完整覆盖，未采用本次写稿。",
        )
        for l in lines:
            require(
                l["text"]
                and set(l["refs"]) <= set(s["final"]["ids"])
                and (
                    l["kind"] not in ("事实", "推论")
                    or l["refs"]
                    or s["writing"].get("web")
                ),
                "发现无依据的事实或错误引用，已拦截本次写稿。",
            )
        w = s["writing"]
        w["lines"].extend(lines)
        w["done"] += 1
        if w["done"] < len(w["groups"]):
            return "write"
        missing = [
            i
            for i, line in enumerate(w["lines"], 1)
            if line["kind"] in ("事实", "推论") and not line["refs"]
        ]
        require(not missing or w.get("web"), "新增事实缺少引用，已停止。")
        if missing:
            s["auditLines"] = missing
        require(
            missing or not s["final"]["ids"] or any(l["refs"] for l in w["lines"]),
            "全文缺乏引用，已拦截。",
        )
        s.update(
            lines=w["lines"], stage="draft", scope=[], autoAudit=w.get("web", False)
        )
        s.pop("writing")
        snapshot(s, "初稿")
        return "review"
    if task == "review":
        for n in r["comments"]:
            i = n["line"]
            require(
                1 <= i <= len(s["lines"])
                and (not s["scope"] or i in s["scope"])
                and n["quote"]
                and n["quote"] in s["lines"][i - 1]["text"],
                "审稿批注无法定位到原文，未覆盖稿件。",
            )
        ignored = []
        if s["scope"]:
            kept, prior_ignored = remaining_comments(s, set(s["scope"]))
            if kept:
                ignored = [k + len(r["comments"]) for k in prior_ignored]
                r["comments"].extend(kept)
                r["summary"] += " 其他句子的旧批注仍保留。"
        s.update(review=r, ignored=ignored, preview=[], reviewScope=s["scope"])
        if s.pop("autoAudit", False):
            ids = sorted(
                set(s.get("auditLines", []))
                | {note["line"] for note in r["comments"] if note["recheck"]}
            )
            if ids:
                s["auditLines"] = ids
                return "audit"
    if task == "patch":
        require(
            sorted(e["line"] for e in r["changes"])
            == [l["line"] for l in payload["lines"]],
            "修改超出了选中范围，已拦截。",
        )
        change(deepcopy(s), r["changes"], "检查")
        s["preview"] = r["changes"]
    if task == "package":
        s["pack"] = r


def audit_draft(s, metrics):
    """Check only new draft assertions flagged by the independent reviewer.
    Keep the original in history. Never rewrite an author edit or an imported draft.
    """
    ids = s.pop("auditLines")
    s.pop("autoAudit", None)
    if not s["review"]:
        s["review"] = dict(summary="独立审稿中断，已保留初稿。", comments=[])
    checks = []
    for start in range(0, len(ids), 8):
        group = ids[start : start + 8]
        payload = [
            dict(id=j, question=s["lines"][n - 1]["text"], exact_line=True)
            for j, n in enumerate(group, 1)
        ]
        batch = ask("check", payload, metrics)["findings"]
        require(
            sorted(f["question_id"] for f in batch) == list(range(1, len(group) + 1)),
            "补证结果不完整，已保留初稿。",
        )
        indexed = {f["question_id"]: f for f in verify(batch)}
        for q, n in zip(payload, group):
            f = indexed.get(q["id"])
            if f:
                f.update(
                    question=q["question"], line=n, chapter=s["lines"][n - 1]["chapter"]
                )
                checks.append(f)
    # The first search was for this exact sentence. A replacement must
    # support the same assertion, not a weaker or different conclusion.
    missing = [f for f in checks if not valid(f)]
    for start in range(0, len(missing), 8):
        replace_unusable(missing[start : start + 8], metrics, exact=True)
    supported = {f["line"]: f for f in checks if valid(f)}
    omitted = set(ids) - supported.keys()
    index = {}
    kept = []
    for n, line in enumerate(s["lines"], 1):
        if n in omitted:
            continue
        index[n] = len(kept) + 1
        if n in supported:
            f = supported[n]
            f.update(id=len(s["findings"]) + 1, line=index[n], adopt=True)
            s["findings"].append(f)
            line.update(refs=[f["id"]], pending=False)
        kept.append(line)
    # At this point all notes belong to the first full review.
    notes = []
    for note in s["review"]["comments"]:
        old = note["line"]
        if old in omitted or note["recheck"]:
            continue
        note["line"] = index[old]
        notes.append(note)
    s["review"].update(comments=notes)
    s["lines"] = kept
    s["auditResult"] = dict(linked=len(supported), removed=len(omitted))
    if (
        not notes
        and not omitted
        and not s["review"]["summary"].startswith("独立审稿中断")
    ):
        s["review"]["summary"] = "已为审稿提出的事实疑点补充出处。"
    if omitted:
        s["review"]["summary"] = (
            "没有充分依据的句子已移出正文。原始初稿保留在历史版本里。"
        )
    if not kept:
        s["stage"] = "evidence"
        s["review"] = None
        s["error"] = "本次初稿的结论均缺少直接依据，已停止出稿。可补充资料后再写。"
        return
    snapshot(s, "核查后稿件")


def source_key(url):
    from urllib.parse import urlsplit

    try:
        u = urlsplit(url)
    except ValueError:
        return url
    return (u.hostname or "").removeprefix("www."), u.path.rstrip("/"), u.query


def replace_unusable(missing, metrics, *, exact=False):
    """One bounded search for alternative originals, preserving stable citation IDs."""
    if not missing:
        return
    metrics["questions"] = len(missing)
    payload = [
        dict(
            id=i,
            question=f["question"],
            exact_line=exact,
            avoid_urls=[a["url"] for a in f["sources"]],
        )
        for i, f in enumerate(missing, 1)
    ]
    response = ask("check", payload, metrics)["findings"]
    if sorted(f["question_id"] for f in response) != list(range(1, len(payload) + 1)):
        return
    alternatives = {f["question_id"]: f for f in verify(response)}
    replaced = 0
    for query, prior in zip(payload, missing):
        prior["supplemented"] = True
        new = alternatives.get(query["id"])
        if not new or not valid(new) or prior["status"] == "与原文冲突":
            continue
        old_urls = {source_key(url) for url in query["avoid_urls"]}
        if any(source_key(a["url"]) in old_urls for a in new["sources"]):
            continue
        prior.update(new, question_id=prior["question_id"], adopt=True)
        replaced += 1
    metrics["replaced"] = replaced


def pending_queries(s, task):
    if task == "check" and s.get("reuse"):
        return [
            q
            for q, retained in zip(s["queries"], s["reuse"], strict=True)
            if not retained
        ]
    return s["queries"]


def apply_findings(s, task, fs):
    require(task in ("check", "recheck"))
    require(
        sorted(f["question_id"] for f in fs)
        == list(range(1, len(pending_queries(s, task)) + 1)),
        "核查结果缺项，已保留问题。",
    )
    fs.sort(key=lambda f: f["question_id"])
    if task == "check":
        s.pop("beforeRefine", None)
        s.update(findings=[], stage="evidence")
    results = iter(verify(fs) if fs else [])
    retained = s.pop("reuse", None) if task == "check" else None
    for i, q in enumerate(s["queries"]):
        f = (retained and retained[i]) or next(results)
        f.update(q, id=len(s["findings"]) + 1, question_id=i + 1)
        if not valid(f):
            f["adopt"] = False
        if task == "recheck":
            f["adopt"] = False
            line = s["lines"][q["line"] - 1]
            if not valid(f):
                invalidate_rechecks(s, q["line"])
                if s["review"]:
                    for note in s["review"]["comments"]:
                        if note["line"] == q["line"] and note.pop("checkedBy", None):
                            note.update(recheck=True)
                line.update(pending=True, refs=[])
            else:
                for prior in s["findings"]:
                    if prior.get("line") == q["line"] and not prior["adopt"]:
                        prior["stale"] = True
            s["preview"] = []
        s["findings"].append(f)
