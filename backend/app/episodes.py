import time
import logging
from copy import deepcopy
from threading import Lock
from uuid import UUID, uuid4
from fastapi import HTTPException, BackgroundTasks
from sqlalchemy import select, update, func
from sqlalchemy.orm import Session
from pydantic import ValidationError
from .model import ModelFailure
from .access import owner
from .storage import Episode
from .workflow import initial, execute, command, earlier_version


def now():
    return time.time_ns() // 1000000


def view(e):
    return dict(id=e.id, rev=e.rev, job=e.job, updated=e.updated, **e.state)


def load(db, pid):
    e = db.get(Episode, pid)
    if not e or e.owner_id != owner():
        raise HTTPException(404, "找不到本期创作。")
    return e


def save(db, e, s, job=""):
    e.state = s
    e.job = job or ""
    e.updated = now()
    e.rev += 1
    db.commit()
    return view(e)


def recover(engine):
    with engine.begin() as db:
        db.execute(
            update(Episode)
            .where(Episode.job != "")
            .values(
                job="",
                rev=Episode.rev + 1,
                state=func.json_set(
                    Episode.state, "$.error", "任务因重启中断，已保留上一步。"
                ),
            )
        )


def bind(app):
    gate = Lock()
    root = "/api/v1/episodes"
    app.post(root + "/import/docx")(extract_docx)

    @app.post(root + "/import/link")
    def link(data: dict):
        from .sources import read_page

        url = data.get("url", "")
        text = (
            read_page(url, extract=True)
            if isinstance(url, str) and len(url) < 2048
            else ""
        )
        if not text:
            raise HTTPException(422, "无法读取该公开网页，请粘贴正文或字幕。")
        return {"text": text[:30000], "trimmed": len(text) > 30000}

    def work(pid, rev, job, s):
        while job:
            m = dict(task=job, at=now())
            result = deepcopy(s)
            following = None
            try:
                following = execute(result, job, m)
                m["ok"] = True
            except Exception as exc:
                logging.warning("Studio %s failure: %s", job, type(exc).__name__)
                result = s
                result["error"] = (
                    str(exc)
                    if type(exc) in (ModelFailure, ValueError) and str(exc)
                    else "这一步没有完成，上一版已保留。"
                )
                m["ok"] = False
            result["runs"].append(m)
            with gate, Session(app.state.db) as db:
                e = load(db, pid)
                if rev != e.rev or job != e.job:
                    return
                rev = save(db, e, result, following)["rev"]
            s = result
            job = following

    @app.get(root)
    def recent():
        with Session(app.state.db) as db:
            return [
                dict(
                    id=e.id,
                    updated=e.updated,
                    stage=e.state["stage"],
                    title=(
                        "补查副本 · "
                        if e.state.get("researchFrom")
                        else "长稿副本 · "
                        if e.state.get("recoveredFrom")
                        else ""
                    )
                    + (e.state["brief"]["title"] or e.state["text"][:50]),
                    recoveredFrom=e.state.get("recoveredFrom"),
                    job=e.job,
                )
                for e in db.scalars(
                    select(Episode)
                    .where(Episode.owner_id == owner())
                    .order_by(Episode.updated.desc())
                )
            ]

    @app.get(root + "/{pid}")
    def one(pid: str):
        with Session(app.state.db) as db:
            return view(load(db, pid))

    @app.post(root)
    def new(data: dict):
        try:
            pid = str(UUID(data["id"]))
            state = initial(data["text"])
        except (KeyError, ValueError, TypeError, AttributeError):
            raise HTTPException(422, "请填写内容，不超过三万字。") from None
        with gate, Session(app.state.db) as db:
            if old := db.get(Episode, pid):
                return view(load(db, pid))
            e = Episode(owner_id=owner(), id=pid, rev=0)
            db.add(e)
            return save(db, e, state)

    @app.post(root + "/{pid}")
    def act(pid: str, data: dict, tasks: BackgroundTasks):
        with gate, Session(app.state.db) as db:
            e = load(db, pid)
            if e.rev != data.get("rev") or e.job:
                raise HTTPException(409, "本期已更新或正在处理，请刷新读取最新版本。")
            s = deepcopy(e.state)
            try:
                if data.get("branch"):
                    if s["stage"] == "draft":
                        s = earlier_version(s, data["branch"])
                        e = Episode(owner_id=owner(), id=str(uuid4()), rev=0)
                        db.add(e)
                    else:
                        # Navigating is read-only until the user actually submits edits.
                        for _ in range(2):
                            if data["branch"] == s["stage"]:
                                break
                            command(s, "back", data)
                job = command(s, data["action"], data)
            except ValueError as exc:
                raise HTTPException(
                    422,
                    "请检查字数、时长和输入内容。"
                    if isinstance(exc, ValidationError)
                    else str(exc),
                ) from None
            except (KeyError, TypeError, IndexError, StopIteration, AttributeError):
                raise HTTPException(422, "请检查本次选择。") from None
            if job:
                if data.get("consent") is not True or (
                    job in ("check", "recheck", "supplement", "audit")
                    and data.get("web") is not True
                ):
                    raise HTTPException(403, "请确认本次模型调用或公开检索。")
                if db.scalar(
                    select(Episode.id)
                    .where(Episode.owner_id == owner(), Episode.job != "")
                    .limit(1)
                ):
                    raise HTTPException(409, "另一期正在处理，请等它完成后再发起调用。")
            result = save(db, e, s, job)
            if job:
                tasks.add_task(work, pid, e.rev, job, s)
            return result


def extract_docx(data: dict):
    import base64, io, zipfile
    from xml.etree import ElementTree

    try:
        raw = base64.b64decode(data["content"], validate=True)
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            if z.getinfo("word/document.xml").file_size > 6_000_000:
                raise ValueError()
            xml = z.read("word/document.xml")
            if b"<!DOCTYPE" in xml or b"<!ENTITY" in xml:
                raise ValueError()
            doc = ElementTree.fromstring(xml)
            return {
                "text": "\n".join(
                    "".join(t.text or "" for t in p.findall(".//{*}t"))
                    for p in doc.findall(".//{*}p")
                )
            }
    except Exception:
        raise HTTPException(422, "无法读取此 Word 文件，请粘贴正文。") from None
