"""Local UI regression. Disposable storage, no Codex process or credentials."""

import json, sys, tempfile
from pathlib import Path
import uvicorn

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))
from app.main import create_app
from app.schemas import Result

calls = []


def replay(data):
    calls.append(data.mode)
    if data.mode == "idea":
        return Result(
            summary="选一个角度",
            points=[
                dict(title="纸飞机能飞多高？", detail="对比"),
                dict(
                    title="把纸飞机带到太空扔出去，它能一路滑翔到月球吗？",
                    detail="区分滑翔和绕行",
                ),
            ],
            revision="",
        )
    if data.mode == "research":
        file = root / "data/research-trial.json"
        if file.exists():
            return Result.model_validate(json.loads(file.read_text())["result"])
        return Result(
            summary="测试用调研",
            facts=[
                dict(
                    label="来源甲",
                    claim="测试材料之一",
                    locator="第1段",
                    url="https://a.example.org/",
                ),
                dict(
                    label="来源乙",
                    claim="测试材料之二",
                    locator="第2段",
                    url="https://b.example.org/",
                ),
            ],
            points=[
                dict(title="设问", detail="抛出问题"),
                dict(title="收尾", detail="回答设问"),
            ],
            revision="",
            checks=["测试资料"],
            outline=[
                dict(
                    title="测试段落",
                    detail="比较轨道差异",
                    seconds=15,
                    source=1 + i % 2,
                )
                for i in range(4)
            ],
        )
    assert data.mode == "script" and data._approved
    assert "只做隔离测试" in data._approved["outline"][0]["detail"]
    return Result(
        summary="离线界面验证",
        points=[],
        checks=["请核对"],
        revision="\n\n".join(s["detail"] for s in data._approved["outline"]),
        scenes=[
            dict(visual="测试画面", narration=s["detail"] + "，仅供测试")
            for s in data._approved["outline"]
        ],
    )


with tempfile.TemporaryDirectory() as d:
    app = create_app(d, replay)

    @app.get("/offline-test")
    def counts():
        return {"calls": calls}

    uvicorn.run(app, host="127.0.0.1", port=8210, access_log=False)
