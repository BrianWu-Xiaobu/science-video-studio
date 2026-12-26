"""Replays of Responses API events without live model use."""

import pytest
from app.model import parse_response, ModelFailure

MESSAGE = dict(
    type="message", role="assistant", content=[dict(type="output_text", text="{}")]
)
SEARCH = dict(type="web_search_call", status="completed", action=dict(type="search"))


def parse(items, search=True):
    return parse_response(
        dict(status="completed", output=[*items, MESSAGE]), search, {}
    )


def test_real_search_only():
    assert parse([SEARCH]) == "{}"
    for items in (
        [],
        [dict(SEARCH, status="failed")],
        [dict(SEARCH, action=dict(type="open_page"))],
    ):
        with pytest.raises(ModelFailure, match="网页检索"):
            parse(items)
    with pytest.raises(ModelFailure, match="未授权"):
        parse([SEARCH], False)


@pytest.mark.parametrize(
    "tool",
    [
        "file_search_call",
        "shell_call",
        "exec",
        "function_call",
        "mcp_call",
        "computer_call",
        "web_search",
        "tool_call",
        "unknown",
    ],
)
def test_no_other_tools(tool):
    with pytest.raises(ModelFailure, match="未授权"):
        parse([SEARCH, dict(type=tool)])
