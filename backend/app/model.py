"""OpenAI and DeepSeek Responses provider. The current request is the only credential source."""

import json
from pathlib import Path
import httpx
from .access import current, MODEL, MODELS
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
        return "请检查 API Key 后重新连接，原文仍在。"
    return "暂时无法连接模型，请检查网络和密钥。原文仍在。"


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


API = {"openai": "https://api.openai.com/v1", "deepseek": "https://api.deepseek.com"}


def request_model(key, payload=None, timeout=12, *, provider="openai"):
    """No redirects, system proxies, inherited credentials or automatic retries."""
    base = API[provider]
    try:
        with httpx.Client(
            timeout=timeout,
            trust_env=False,
            follow_redirects=False,
            headers={"Authorization": "Bearer " + key},
        ) as client:
            if payload is None:
                response = client.get(
                    base + ("/models" if provider == "deepseek" else "/models/" + MODEL)
                )
            else:
                response = client.post(base + "/responses", json=payload)
        code = response.status_code
        if code == 401:
            context = current.get(None)
            if context and context.secret == key:
                context.secret = ""
            raise ModelFailure("API Key 已失效或填写有误，请重新连接。")
        if code in (402, 429):
            raise ModelFailure(
                "当前 API 额度不足或请求受限，已停止。请检查自己的余额和限额。"
            )
        if code in (403, 404):
            raise ModelFailure("此密钥无法访问所选模型，请检查模型权限和服务可用性。")
        if code == 400:
            raise ModelFailure("模型未接受该请求，请检查内容长度或模型功能。")
        if code != 200:
            raise ModelFailure("模型服务暂时不可用，已停止调用。")
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError()
        return data
    except httpx.TimeoutException:
        raise ModelFailure("模型请求超时，已停止，未自动重试。") from None
    except (httpx.HTTPError, ValueError):
        raise ModelFailure("无法连接模型服务 或返回格式异常，请检查网络。") from None


def validate_key(key, provider="openai"):
    response = request_model(key, provider=provider)
    items = response.get("data") if provider == "deepseek" else [response]
    if not isinstance(items, list) or not any(
        isinstance(item, dict) and item.get("id") == MODELS[provider] for item in items
    ):
        raise ModelFailure("未确认模型访问权限，请检查 API Key。")


def parse_response(data, search, m):
    if data.get("status") != "completed":
        raise ModelFailure("模型未完成本次请求，已保留上一步。")
    searches = 0
    parts = []
    for item in data.get("output", []):
        kind = item.get("type")
        if kind == "message" and item.get("role") == "assistant":
            for part in item.get("content", []):
                if part.get("type") == "refusal":
                    raise ModelFailure("模型未能处理本次内容，原文已保留。")
                if part.get("type") == "output_text":
                    parts.append(part["text"])
        elif kind == "web_search_call" and search:
            if (
                item.get("status") == "completed"
                and item.get("action", {}).get("type") == "search"
            ):
                searches += 1
        elif kind != "reasoning":
            raise ModelFailure("检测到未授权的工具记录，未采用结果。")
    if search and not searches:
        raise ModelFailure("这次没有已完成的网页检索记录，未采用结果。")
    usage = data.get("usage") or {}
    m.update(
        searches=searches,
        input_tokens=usage.get("input_tokens", 0),
        output_tokens=usage.get("output_tokens", 0),
        cached_input_tokens=(usage.get("input_tokens_details") or {}).get(
            "cached_tokens", 0
        ),
    )
    if not parts:
        raise ModelFailure("模型未返回内容。")
    return "".join(parts)


def invoke(result_type, body, search, metrics=None):
    access = current.get(None)
    if not access or not access.active():
        raise ModelFailure("连接已过期，请重新配置自己的 API Key。")
    key = access.secret
    m = metrics if metrics is not None else {}
    timeout = task_timeout(m.get("task", "check" if search else ""), m.get("target", 0))
    m.update(model=access.model, attempts=1, limit=timeout)
    payload = dict(
        model=access.model,
        store=False,
        input=body,
        text={
            "format": dict(
                type="json_schema",
                name=result_type.__name__,
                strict=True,
                schema=result_type.model_json_schema(),
            )
        },
    )
    if access.provider == "deepseek":
        payload.pop("store")
    if search:
        payload.update(tools=[{"type": "web_search"}], tool_choice="required")
    started = monotonic()
    try:
        result = parse_response(
            request_model(key, payload, timeout, provider=access.provider), search, m
        )
        if key in result:
            raise ModelFailure("响应含敏感内容，已丢弃。")
        return result
    finally:
        m["duration"] = round(monotonic() - started, 2)
