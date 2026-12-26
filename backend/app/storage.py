import os
from pathlib import Path
from sqlalchemy import create_engine, String, JSON, Integer, Text, update
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from alembic.config import Config
from alembic import command


class Base(DeclarativeBase):
    pass


class Draft(Base):
    __tablename__ = "drafts"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    owner_id: Mapped[str]
    parent: Mapped[str | None]
    title: Mapped[str]
    text: Mapped[str] = mapped_column(Text)
    mode: Mapped[str]
    instruction: Mapped[str]
    line: Mapped[int | None]
    consent: Mapped[bool]
    updated: Mapped[int]
    status: Mapped[str]
    error: Mapped[str | None]
    choice: Mapped[int | None]
    result: Mapped[dict | None] = mapped_column(JSON)


def open_db(folder=None):
    root = Path(
        folder
        or os.getenv("STUDIO_DIR")
        or Path(__file__).resolve().parents[2] / "data"
    ).resolve()
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = create_engine(
        "sqlite:///" + str(root / "studio.db"),
        connect_args={"check_same_thread": False, "timeout": 10},
    )
    cfg = Config()
    cfg.set_main_option(
        "script_location", str(Path(__file__).resolve().parents[1] / "alembic")
    )
    with db.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")
        conn.execute(
            update(Draft)
            .where(Draft.owner_id == "local", Draft.status == "generating")
            .values(
                status="interrupted", error="服务已重启，原文仍在。请确认后重新开始。"
            )
        )
    return db


class Episode(Base):
    __tablename__ = "episodes"
    id: Mapped[str] = mapped_column(String, primary_key=True)
    rev: Mapped[int]
    updated: Mapped[int]
    job: Mapped[str]
    state: Mapped[dict] = mapped_column(JSON)
