"""Drive the real text provider through the product API with a disposable database."""

import json, sys, tempfile, getpass
from datetime import datetime
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "backend"))
from fastapi.testclient import TestClient
from app.main import create_app
from app.model import run_model

if (
    not sys.stdin.isatty()
    or input("真实测试使用付费 API。输入 YES 继续 ").strip() != "YES"
):
    raise SystemExit("未授权付费测试。")
key = getpass.getpass("专用测试 API Key（不回显） ").strip()
cases = [
    dict(mode="idea", text="最近对记忆挺感兴趣，想做一期科普。"),
    dict(
        mode="topic",
        text="这期讲为什么会忘记刚才想说的话，给小学生听，2 分钟，不要术语。",
    ),
    dict(
        mode="rewrite",
        text="记忆是一个有趣的话题。我们今天就来讲讲它。\n第二段保留原样，下一步再核对资料。",
        line=0,
        instruction="只改开头，用一个有画面感的疑问句吸引听众。",
    ),
    dict(
        mode="topic",
        text="有人说坐车只要闭眼就一定不会晕车，是真的吗？我打算做一期辨析。",
    ),
    dict(mode="idea", text="走进房间突然忘了要干嘛，挺有意思。这能讲成什么故事？"),
    dict(
        mode="research",
        web_consent=True,
        text="把纸飞机带到太空扔出去，它能一路滑翔到月球吗？",
    ),
    dict(
        mode="research",
        web_consent=True,
        text="为什么宇航员在空间站里会飘起来？给小学生，60 秒。只查两篇 NASA 科普资料，每段要点一句话。",
    ),
]
evi = root / "docs/evidence/阶段2-1"
log = evi / "冒烟记录.md"
review = evi / "真实样例与评分.md"
if not review.exists():
    review.write_text(
        "# 首轮文字样例\n\n仅使用非私人示例。每组按意图吻合、表达可用、事实克制各打 1–3 分。1 需重做，2 需小改，3 可用。不可接受的内容请指出。\n"
    )


def trial(i):
    case = cases[i - 1]
    m = {}

    def provider(data):
        return run_model(data, m)

    with (
        tempfile.TemporaryDirectory() as d,
        TestClient(
            create_app(d, provider),
            base_url="http://127.0.0.1",
            headers={"x-studio": "local"},
        ) as c,
    ):
        access = c.post("/api/v1/session", json={"key": key})
        if not access.is_success:
            raise SystemExit("密钥验证失败。")
        c.headers["Authorization"] = "Bearer " + access.json()["token"]
        pid = c.post("/api/v1/projects", json={**case, "consent": True}).json()["id"]
        record = c.get("/api/v1/projects/" + pid).json()
        good = record["status"] == "ready"
        print(i, record["status"], record.get("error"), m, flush=True)
        if m.get("attempts"):
            now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            if not log.exists():
                log.write_text(f"""# 冒烟记录（冒烟脚本自动写入，不得手填）
- 产品：科普编导
- 阶段：阶段2-1
- 模型：OpenAI / {m["model"]}
- 写入时间：{now}
- 使用本次输入的 API Key。非流式调用，接口未提供的字段记为 -。不估算金额。

| 时间 | 链路 | 请求 ID | 输入 token | 输出 token | 首字耗时 | 总耗时 | 结构校验 | 重试次数 | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
""")
            label = "通过" if good else "失败"
            if (
                good
                and case["mode"] in ("idea", "topic")
                and len(record["result"]["points"]) != 3
            ):
                label = "瑕疵待打分"
            with log.open("a") as f:
                f.write(
                    f"| {now} | {i} {case['mode']} | - | {m.get('input_tokens', '-')} | {m.get('output_tokens', '-')} | - | {m.get('duration', '-')}s | {'首测合规' if good else '未通过'} | 0 | {label} |\n"
                )
        if not good:
            raise SystemExit(1)
        r = record["result"]
        if case["mode"] == "research":
            assert not r["revision"] and not r["scenes"] and not r["script_id"]
            assert len(r["facts"]) >= 2 and len(r["outline"]) >= 2 and m["searches"]
            (root / "data").mkdir(exist_ok=True)
            (
                root
                / "data"
                / ("research-trial.json" if i == 6 else f"research-trial-{i}.json")
            ).write_text(json.dumps(record, ensure_ascii=False))
            with review.open("a") as f:
                f.write(
                    f"\n## 选题调研 · {now}\n\n{case['text']}\n\n{r['summary']}\n\n"
                )
                for fact in r["facts"]:
                    f.write(
                        f"- {fact['claim']} [{fact['label']}]({fact['url']}) · {fact['locator']}\n"
                    )
                for part in r["points"] + r["outline"]:
                    f.write(f"- {part['title']} · {part['detail']}\n")
            return
        if case["mode"] == "rewrite":
            assert r["revision"].endswith(case["text"].split("\n")[1])
        with review.open("a") as f:
            f.write(
                f"\n## 样例 {i} · {now}\n\n{case['text']}\n\n{case.get('instruction', '')}\n\n{r['summary']}\n\n"
            )
            for pt in r["points"]:
                f.write(f"- **{pt['title']}**　{pt['detail']}\n")
            f.write(r["revision"] + "\n\n意图 __ / 表达 __ / 事实 __ / 不可接受项 __\n")
        a = c.post(
            f"/api/v1/projects/{pid}/decision", json={"accept": True, "index": 0}
        )
        assert a.json()["status"] == "accepted"


for i in map(int, sys.argv[1:]) if len(sys.argv) > 1 else [6]:
    trial(i)
