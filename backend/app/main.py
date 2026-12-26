import asyncio
import logging
import os
import time
from contextlib import asynccontextmanager
from threading import Lock
from uuid import uuid4

from fastapi import FastAPI, BackgroundTasks, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from sqlalchemy import select, update
from sqlalchemy.orm import Session
from . import episodes, access
from .access import owner
from .storage import Draft, open_db
from .schemas import Input, Decision, Project, Summary, Structure, Research
from .model import ModelFailure, run_model


def now():
    return time.time_ns() // 1000000


def error(status, message):
    return JSONResponse(
        {"error": {"code": str(status), "message": message}}, status_code=status
    )


def create_app(folder=None, generate=run_model):
    @asynccontextmanager
    async def lifespan(app):
        app.state.db = open_db(folder)
        episodes.recover(app.state.db)
        app.state.sessions = access.Sessions(app.state.db)

        async def cleanup():
            while True:
                await asyncio.sleep(60)
                app.state.sessions.purge()

        cleaner = asyncio.create_task(cleanup())
        try:
            yield
        finally:
            cleaner.cancel()
            app.state.sessions.close()
            app.state.db.dispose()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    gate = Lock()
    port = os.getenv("STUDIO_PORT", "3000")
    origins = {f"http://127.0.0.1:{port}", f"http://localhost:{port}"}

    public = os.getenv("STUDIO_PUBLIC_ORIGIN")
    if public:
        from urllib.parse import urlsplit

        u = urlsplit(public)
        if not u.hostname or u.username is not None or public != "https://" + u.netloc:
            raise RuntimeError("Expected an HTTPS origin")
        origins = {public}

    @app.middleware("http")
    async def local_only(request: Request, call_next):
        h = request.headers
        host = h.get("host", "").split(":")[0]
        if (
            host not in {"localhost", "127.0.0.1"}
            or h.get("origin") not in {None, *origins}
            or (
                public
                and request.method not in {"GET", "HEAD"}
                and h.get("origin") != public
            )
            or h.get("sec-fetch-site") == "cross-site"
        ):
            return error(403, "请从工作台原网址打开。")
        if h.get("x-studio") != "local" or (
            request.method == "POST"
            and not h.get("content-type", "").startswith("application/json")
        ):
            return error(403, "请从工作台提交。")
        if int(h.get("content-length", "0")) > (
            4100000 if request.url.path == "/api/v1/episodes/import/docx" else 160000
        ):
            return error(413, "内容太长，请分段处理。")
        ctx = None
        if request.url.path != "/api/v1/session":
            a = app.state.sessions.get(access.bearer(request))
            if not a:
                return error(401, "请先连接自己的 API Key。")
            ctx = access.current.set(a)
        try:
            res = await call_next(request)
        except Exception as exc:
            logging.error("Request failed: %s", type(exc).__name__)
            return error(500, "暂时无法完成操作，请刷新重试。")
        finally:
            if ctx is not None:
                access.current.reset(ctx)
        res.headers["Cache-Control"] = "no-store"
        return res

    @app.exception_handler(StarletteHTTPException)
    async def handle(request, exc):
        return error(exc.status_code, str(exc.detail))

    @app.exception_handler(RequestValidationError)
    async def invalid(request, exc):
        return error(422, "请检查输入内容、段落选择和发送确认。")

    def process(pid, data):
        values = {}
        try:
            result = generate(data)
            if data.mode == "research":
                Research.model_validate(
                    {k: getattr(result, k) for k in Research.model_fields}
                )
                if result.scenes or result.revision or result.script_id:
                    raise ModelFailure("调研阶段不能提前写稿。")
            if data.mode == "script":
                plan = data._approved
                if not plan or len(result.scenes) != len(plan["outline"]):
                    raise ModelFailure("稿件与确认的结构不一致，已保留结构。")
                result.outline = plan["outline"]
                result.facts = plan["facts"]
                result = type(result).model_validate(vars(result))
            values.update(status="ready", result=result.model_dump())
            if data.mode == "script":
                values.update(title=result.summary)
        except ModelFailure as exc:
            values.update(status="failed", error=str(exc))
        except Exception as exc:
            logging.error("Generation failed: %s", type(exc).__name__)
            values.update(status="failed", error="模型服务暂不可用，原稿已保存。")
        with Session(app.state.db) as db:
            db.execute(
                update(Draft)
                .where(
                    Draft.id == pid,
                    Draft.owner_id == owner(),
                    Draft.status == "generating",
                )
                .values(updated=now(), **values)
            )
            db.commit()

    def fetch(db, pid):
        d = db.scalar(select(Draft).where(Draft.id == pid, Draft.owner_id == owner()))
        if d is None:
            raise HTTPException(404, "找不到这次创作。")
        return d

    @app.get("/api/v1/projects", response_model=list[Summary])
    def projects():
        with Session(app.state.db) as db:
            return [
                Summary.model_validate(row)
                for row in db.execute(
                    select(
                        Draft.id, Draft.title, Draft.status, Draft.mode, Draft.updated
                    )
                    .where(Draft.owner_id == owner())
                    .order_by(Draft.updated.desc())
                )
            ]

    @app.get("/api/v1/projects/{pid}", response_model=Project)
    def detail(pid: str):
        with Session(app.state.db) as db:
            return Project.model_validate(fetch(db, pid))

    @app.post("/api/v1/projects", status_code=201, response_model=Project)
    def submit(data: Input, tasks: BackgroundTasks):
        if data.mode == "script":
            raise HTTPException(409, "请先调研并确认分段结构。")
        save = data.mode == "save"
        with gate, Session(app.state.db) as db:
            if not save:
                # No extra model job on a double click, reload, or unchanged submission.
                # Match literal draft text for edits so paragraph offsets never shift.
                condition = [
                    Draft.owner_id == owner(),
                    Draft.mode == data.mode,
                    Draft.status.in_(["ready", "accepted", "generating"]),
                    Draft.line == data.line,
                    Draft.instruction == data.instruction,
                ]
                if data.mode != "rewrite":
                    from sqlalchemy import func

                    condition.append(
                        func.trim(Draft.text, " \r\n\t") == data.text.strip(" \r\n\t")
                    )
                else:
                    condition.append(Draft.text == data.text)
                existing = db.scalar(
                    select(Draft).where(*condition).order_by(Draft.updated.desc())
                )
                if existing:
                    return Project.model_validate(existing)
            if not save and db.scalar(
                select(Draft.id).where(
                    Draft.owner_id == owner(), Draft.status == "generating"
                )
            ):
                raise HTTPException(409, "还有一项正在生成，请稍后再试。可先仅保存。")
            d = Draft(
                id=uuid4().hex,
                owner_id=owner(),
                title=data.text.strip().splitlines()[0][:60],
                updated=now(),
                status="saved" if save else "generating",
                **data.model_dump(exclude={"web_consent"}),
            )
            db.add(d)
            db.commit()
            view = Project.model_validate(d)
            if not save:
                tasks.add_task(process, d.id, data)
            return view

    @app.post("/api/v1/projects/{pid}/decision", response_model=Project)
    def decision(pid: str, data: Decision):
        with gate, Session(app.state.db) as db:
            d = fetch(db, pid)
            if d.mode in {"research", "script"}:
                raise HTTPException(409, "请在本期结构页确认。")
            if d.status != "ready":
                raise HTTPException(409, "该版本已更新，请重新打开。")
            if data.accept and d.mode == "idea":
                if data.index is None or data.index >= len(d.result["points"]):
                    raise HTTPException(422, "请选择一个方向。")
                d.choice = data.index
            d.status = "accepted" if data.accept else "rejected"
            d.updated = now()
            db.commit()
            return Project.model_validate(d)

    @app.post("/api/v1/projects/{pid}/outline", response_model=Project)
    def outline(pid: str, change: Structure, tasks: BackgroundTasks):
        with gate, Session(app.state.db) as db:
            plan = fetch(db, pid)
            if plan.mode != "research" or plan.status not in ("ready", "accepted"):
                raise HTTPException(409, "请先完成选题调研。")
            if change.confirm != change.consent:
                raise HTTPException(422, "写稿需要确认结构和发送范围。")
            sections = [s.model_dump() for s in change.outline]
            material = plan.result
            if any(
                s.source > len(material["facts"]) for s in change.outline
            ) or not any(s.source for s in change.outline):
                raise HTTPException(422, "请在结构中关联本期调研依据。")
            previous = material.get("script_id")
            if previous:
                job = fetch(db, previous)
                if job.parent != plan.id:
                    raise HTTPException(409, "稿件与结构不匹配。")
                if job.status not in ("failed", "interrupted"):
                    if change.confirm and sections == material["outline"]:
                        return Project.model_validate(job)
                    raise HTTPException(409, "结构已确认，请重开本期查看。")
            if plan.updated != change.version:
                raise HTTPException(409, "其他页面已修改结构，请重新打开。")
            plan.updated = max(now(), plan.updated + 1)
            plan.result = {**material, "outline": sections, "script_id": None}
            if not change.confirm:
                plan.status = "ready"
                db.commit()
                return Project.model_validate(plan)
            if db.scalar(
                select(Draft.id).where(
                    Draft.owner_id == owner(), Draft.status == "generating"
                )
            ):
                raise HTTPException(409, "已有任务正在执行，请稍后确认。")
            data = Input(mode="script", text=plan.text, consent=True)
            data._approved = {
                "topic": plan.text,
                **{
                    key: plan.result[key]
                    for key in ("summary", "facts", "checks", "outline", "points")
                },
            }
            job = Draft(
                id=uuid4().hex,
                owner_id=owner(),
                parent=plan.id,
                title=plan.title,
                status="generating",
                updated=plan.updated + 1,
                **data.model_dump(exclude={"web_consent"}),
            )
            plan.status = "accepted"
            plan.result = {**plan.result, "script_id": job.id}
            db.add(job)
            db.commit()
            view = Project.model_validate(job)
            tasks.add_task(process, job.id, data)
            return view

    access.bind(app)
    episodes.bind(app)
    return app


app = create_app()
