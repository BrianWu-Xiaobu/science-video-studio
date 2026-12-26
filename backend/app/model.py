"""One isolated text request, using the locally authenticated Codex CLI."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from time import monotonic
from pydantic import ValidationError
from .schemas import Input, Result, Manuscript, ModelText, Research
import re

PROMPT = (Path(__file__).parent / "prompts/editor-v1.txt").read_text()


RESEARCH_PROMPT = (Path(__file__).parent / "prompts/research-v1.txt").read_text()
SCRIPT_PROMPT = (Path(__file__).parent / "prompts/script-v1.txt").read_text()


class ModelFailure(Exception):
    pass


def interpret(data: Input, text: str):
    try:
        raw = (
            text.strip()
            .removeprefix("```json")
            .removeprefix("```")
            .removesuffix("```")
            .strip()
        )
        if data.mode == "research":
            try:
                research = Research.model_validate_json(raw)
            except ValidationError:
                raise ModelFailure(
                    "未取得足够的可定位来源或完整结构。已保留选题，未写稿。"
                ) from None
            return Result(**research.model_dump(), revision="")
        if data.mode == "script":
            manuscript = Manuscript.model_validate_json(raw)
            if not data._approved or len(manuscript.scenes) != len(
                data._approved["outline"]
            ):
                raise ModelFailure("稿件与确认的结构不一致，已保留结构。")
            lines = [s.narration.strip() for s in manuscript.scenes]
            if (
                len(set(lines)) != len(lines)
                or any(not s.visual.strip() for s in manuscript.scenes)
                or not manuscript.title.strip()
                or any(not x.strip() for x in manuscript.checks)
                or any(
                    len(v) < 5
                    or re.search(
                        r"^(?:#{1,6}|镜头\s*\d|画面[：:]|旁白[：:]|请查找|待核实[：:]|建议拍摄|[0-9]+[、. ]+请)",
                        v,
                    )
                    for v in lines
                )
            ):
                raise ValueError()
            body = "\n\n".join(lines)
            short = re.search(r"(?:短句|\d{1,2}\s*秒|一句话讲|字以内)", data.text)
            if len(body) < (
                20
                if short or sum(s["seconds"] for s in data._approved["outline"]) < 35
                else 100
            ):
                raise ValueError()
            return Result(
                summary=manuscript.title.strip(),
                revision=body,
                points=[],
                scenes=manuscript.scenes,
                checks=manuscript.checks,
            )
        result = Result(**ModelText.model_validate_json(raw).model_dump())
        if not result.summary.strip():
            raise ValueError()
        if data.mode == "rewrite":
            if not result.revision.strip() or result.points:
                raise ValueError()
            result.revision = data.apply(result.revision)
        elif (
            not result.points
            or result.revision
            or any(
                not pt.title.strip() or not pt.detail.strip() for pt in result.points
            )
        ):
            raise ValueError()
        return result
    except (ValidationError, ValueError):
        raise ModelFailure("这次返回的格式不完整。原稿已保留，请重新尝试。") from None


def prompt(data):
    if data.mode == "script":
        if not data._approved:
            raise ModelFailure("请先确认本期结构。")
        return SCRIPT_PROMPT + json.dumps(data._approved, ensure_ascii=False)
    return (
        (RESEARCH_PROMPT if data.mode == "research" else PROMPT)
        + "\n"
        + json.dumps(
            dict(mode=data.mode, text=data.excerpt(), instruction=data.instruction),
            ensure_ascii=False,
        )
    )


def reason(msg):
    x = msg.lower()
    if any(
        s in x
        for s in ("usage limit", "quota", "credits", "rate limit", "429", "exceeded")
    ):
        return "当前额度不足或请求受限，已停止。请等待额度恢复，不会切换付费接口。"
    if "auth" in x or "login" in x or "401" in x:
        return "请在本机登录 Codex 后重试，原文仍在。"
    return "暂时无法连接 Codex，请检查网络和本机登录。原文仍在。"


def run_model(data: Input, metrics=None):
    if data.mode == "save" or not data.consent:
        raise ModelFailure("未确认发送。")
    body = prompt(data)
    search = data.mode == "research" and data.web_consent
    result_type = (
        Research if search else Manuscript if data.mode == "script" else ModelText
    )
    return interpret(data, invoke(result_type, body, search, metrics))


def task_timeout(task, target=0):
    # Structured scripts include a shot and citations for each spoken line.
    if task == "write":
        return min(900, max(240, 90 + round(target * 0.18)))
    return {
        "review": 300,
        "check": 300,
        "recheck": 300,
        "supplement": 300,
        "audit": 300,
        "plan": 180,
        "refine": 180,
    }.get(task, 120)


def invoke(result_type, body, search, metrics=None):
    m = metrics if metrics is not None else {}
    model = os.getenv("STUDIO_MODEL", "").strip()
    m.update(model=model or "Codex CLI（账号默认）", attempts=0)
    executable = shutil.which("codex")
    if not executable:
        raise ModelFailure("未找到本机 Codex，仍可仅保存。")
    env = {
        k: os.environ[k]
        for k in (
            "HOME",
            "PATH",
            "USER",
            "TMPDIR",
            "LANG",
            "CODEX_HOME",
            "HTTPS_PROXY",
            "HTTP_PROXY",
            "NO_PROXY",
            "SSL_CERT_FILE",
        )
        if k in os.environ
    }
    with tempfile.TemporaryDirectory(prefix="studio-") as directory:
        auth = subprocess.run(
            [executable, "login", "status"],
            capture_output=True,
            text=True,
            timeout=10,
            env=env,
            cwd=directory,
        )
        if (
            auth.returncode
            or "logged in using chatgpt" not in (auth.stderr + auth.stdout).lower()
        ):
            raise ModelFailure("请先用 ChatGPT 账号登录本机 Codex。不会使用付费 API。")
        schema = Path(directory) / "response.json"
        schema.write_text(json.dumps(result_type.model_json_schema()))
        args = [
            executable,
            "exec",
            "--json",
            "--ephemeral",
            "--ignore-user-config",
            "--no-subagents",
            "--no-read-memories",
            "--sandbox",
            "read-only",
            "--web-search",
            "live" if search else "disabled",
            "--skip-git-repo-check",
            "--output-schema",
            str(schema),
            "-c",
            "project_doc_max_bytes=0",
            "-c",
            'approval_policy="never"',
            "--effort",
            "low",
        ]
        for feature in (
            "computer_use",
            "tool_suggest",
            "shell_tool",
            "unified_exec",
            "apps",
            "plugins",
            "image_generation",
            "multi_agent_v2",
        ):
            args.extend(["--disable", feature])
        if model:
            args.extend(["-m", model])
        default_limit = task_timeout(
            m.get("task", "check" if search else ""), m.get("target", 0)
        )
        m["limit"] = float(os.getenv("STUDIO_TIMEOUT", str(default_limit)))
        started = monotonic()
        m["attempts"] = 1
        try:
            proc = subprocess.run(
                [*args, "-"],
                cwd=directory,
                input=body,
                text=True,
                capture_output=True,
                timeout=m["limit"],
                env=env,
            )
        except subprocess.TimeoutExpired:
            m["timed_out"] = True
            raise ModelFailure(
                f"本次调用超过 {m['limit']:g} 秒，已停止，没有自动重试。"
            ) from None
        finally:
            m["duration"] = round(monotonic() - started, 2)
        return parse_events(proc, search, m)


WEB_NAMES = {
    "web_search",
    "web.search",
    "web.run",
    "web",
    "web_search_call",
    "web.open",
    "web.find",
    "web_search_preview",
}


def parse_events(proc, search, m):
    """Validate CLI JSONL. Tool permissions are set before launch, not by this audit."""
    message = ""
    searches = 0
    wrappers = {}
    seen = set()
    paired = 0
    hosted = False
    hosted_calls = set()
    blocked = set()
    after_search = False
    for line in proc.stdout.splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if event.get("model"):
            m["model"] = event["model"]
        if event.get("usage"):
            m.update(event["usage"])
        phase = event.get("type")
        if phase not in ("item.completed", "item.started"):
            continue
        item = event.get("item", {})
        kind = item.get("type")
        tool = item.get("tool") or item.get("name")
        ident = item.get("id")
        start = phase == "item.started"
        adjacent = after_search
        if not start:
            after_search = search and kind == "web_search"
        if kind == "agent_message":
            if not start and item.get("phase") in (None, "final_answer"):
                message = item.get("text", "")
        elif kind in ("reasoning", "todo_list", "error"):
            continue
        elif search and kind == "web_search":
            call_id = item.get("call_id")
            if start:
                if (
                    wrappers
                    and ident
                    and isinstance(call_id, str)
                    and call_id.startswith("exec-")
                ):
                    hosted_calls.add((ident, call_id))
            else:
                searches += 1
                if wrappers and (ident, call_id) in hosted_calls:
                    hosted = True
                    hosted_calls.discard((ident, call_id))
        elif (
            search
            and kind in ("tool_call", "function_call_output")
            and tool in WEB_NAMES
        ):
            # Metadata cannot substitute for an actual completed search.
            continue
        elif search and kind == "tool_call" and item.get("tool") == "exec":
            # CLI 0.180 emits payload-free host lifecycle markers even between
            # batches of web calls. Pair IDs, never infer a command from "exec".
            if set(item) == {"id", "type", "tool"} and isinstance(ident, str) and ident:
                if start and ident not in seen:
                    wrappers[ident] = item
                    seen.add(ident)
                elif not start and wrappers.pop(ident, None) == item:
                    paired += 1
                else:
                    blocked.add("wrapper_mismatch")
            elif (
                not start and adjacent and item == {"type": "tool_call", "tool": "exec"}
            ):
                # Legacy completed-only stream without item IDs.
                continue
            else:
                blocked.add("unexpected_exec")
        else:
            blocked.add(
                kind
                if kind
                in (
                    "file_change",
                    "command_execution",
                    "mcp_tool_call",
                    "tool_call",
                    "function_call_output",
                    "web_search",
                )
                else "unknown_item"
            )
    if search:
        m.update(searches=searches, wrapper_pairs=paired)
    if wrappers or (paired and not hosted):
        blocked.add("unconfirmed_wrapper")
    if blocked:
        m["blocked_events"] = sorted(blocked)
        raise ModelFailure(
            "检测到未授权或无法确认的工具记录，未采用结果。原内容已保存。"
        )
    if proc.returncode or not message:
        raise ModelFailure(reason(proc.stdout + proc.stderr))
    if search and not searches:
        raise ModelFailure("这次未取得网页检索记录。已停止，不会用未检索的内容写稿。")
    return message
