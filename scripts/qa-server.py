"""Isolated offline test driver for qa-ui.cjs. Uses a disposable DB and synthetic model outputs."""

import os
import sys
import tempfile
import time
from pathlib import Path

import uvicorn

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from app import model, sources, workflow
from app.main import create_app

os.environ["STUDIO_PORT"] = "3138"
fail_once = set()


def no_live_call(*args, **kwargs):
    raise AssertionError("live model disabled")


def fixture(task, payload, metrics):
    print(task, flush=True)
    time.sleep(0.18)
    if task == "intent":
        return {
            "mode": "create",
            "summary": "测试判断",
            "question": "",
            "goal": "理解直观规律",
            "platform": "B站",
            "seconds": 60,
            "audience": "学生",
            "options": [
                {"title": "一颗球", "angle": "抛球", "hook": "猜一猜"},
                {"title": "另一颗球", "angle": "互动", "hook": "试一试"},
            ],
        }
    if task == "plan":
        return {
            "chapters": [
                {
                    "title": f"段落 {i}",
                    "content": "讲实验",
                    "purpose": "解释",
                    "bridge": "下一步",
                    "seconds": payload["seconds"] // 3,
                    "questions": [f"问题 {i}"],
                }
                for i in range(1, 4)
            ]
        }
    if task == "check":
        return {
            "findings": [
                {
                    "question_id": q["id"],
                    "claim": q["question"],
                    "safe_claim": "换源示例"
                    if "自动换源" in q["question"]
                    else "限定说法",
                    "boundary": "在假设成立时",
                    "status": "与原文冲突" if "错误" in q["question"] else "支持",
                    "sources": [
                        {
                            "url": "https://example.org/alternate"
                            if q.get("avoid_urls")
                            else "https://example.org/demo",
                            "title": "实验原文",
                            "publisher": "示例",
                            "date": "未标注",
                            "locator": "第三段",
                            "quote": "故意匹配失败的引文"
                            if "不可读" in q["question"]
                            or ("自动换源" in q["question"] and not q.get("avoid_urls"))
                            else "A matched quote in document",
                        }
                    ],
                }
                for q in payload
            ]
        }
    if task == "refine":
        return {
            "chapters": [
                dict(c, content="调整后 " + c["content"]) for c in payload["outline"]
            ]
        }
    if task == "write":
        time.sleep(0.6)
        if (
            payload["title"] == "超时测试"
            and payload["write_chapters"][0] == 2
            and task not in fail_once
        ):
            fail_once.add(task)
            raise model.ModelFailure("模拟中断，未自动重试。")
        return {
            "lines": [
                {
                    "chapter": i,
                    "text": "换源示例。"
                    if i == 1
                    and payload["evidence"]
                    and payload["evidence"][0]["safe_claim"] == "换源示例"
                    else f"这是第{i}章。",
                    "refs": [payload["evidence"][0]["id"]]
                    if payload["evidence"]
                    else [],
                    "kind": "事实" if payload["evidence"] else "串联",
                    "visual": f"画面 {i}",
                }
                for i in payload["write_chapters"]
            ]
        }
    if task == "review":
        return {
            "summary": "独立审阅",
            "comments": [
                {
                    "line": l["line"],
                    "quote": l["text"][:3],
                    "priority": "优先处理",
                    "issue": "需限定",
                    "impact": "含糊",
                    "suggestion": "更具体",
                    "recheck": not payload["outline"] or l["text"] == "换源示例。",
                }
                for l in payload["lines"]
                if l["text"].strip()
            ],
        }
    if task == "patch":
        return {
            "changes": [
                {"line": l["line"], "text": "改过的" + l["text"]}
                for l in payload["lines"]
            ]
        }
    if task == "package":
        return {
            "titles": ["标题一", "标题二", "标题三"],
            "cover": "封面短句",
            "idea": "球在窗前",
        }
    if task == "reference":
        return {
            "technique": "首尾呼应",
            "steps": ["开头", "收尾"],
            "reusable": "以问题开场",
        }
    raise AssertionError(task)


def fixture_page(url, *, extract=False):
    if extract:
        return "网页正文测试" if url == "https://example.org/test" else ""
    return sources.normalized("A matched quote in document")


if __name__ == "__main__":

    def fake_validation(key, provider="openai"):
        if not key.startswith("sk-offline-"):
            raise model.ModelFailure("API Key 已失效或填写有误，请重新连接。")

    model.validate_key = fake_validation
    model.request_model = no_live_call
    model.invoke = no_live_call
    workflow.ask = fixture
    sources.read_page = fixture_page
    with tempfile.TemporaryDirectory(prefix="studio-qa-") as folder:
        uvicorn.run(create_app(folder), host="127.0.0.1", port=8140, access_log=False)
