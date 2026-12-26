"""Sanitized replay of interleaved hosted searches from CLI 0.180."""

import json
from subprocess import CompletedProcess
import pytest
from app.model import parse_events, ModelFailure


def start(item):
    return dict(type="item.started", item=item)


def done(item):
    return dict(type="item.completed", item=item)


def wrapper(n):
    return dict(type="tool_call", id=f"item_{n}", tool="exec")


def web(n):
    return dict(type="web_search", id=f"item_{n}", call_id=f"exec-hosted-{n}")


def parse(events, search=True, metrics=None):
    stream = "\n".join(
        json.dumps(e)
        for e in events
        + [done(dict(type="agent_message", text="result", phase="final_answer"))]
    )
    return parse_events(
        CompletedProcess([], 0, stream, ""),
        search,
        metrics if metrics is not None else {},
    )


BATCH = [
    start(wrapper(1)),
    start(web(2)),
    start(web(3)),
    done(web(3)),
    done(web(2)),
    done(wrapper(1)),
]
MARKERS = [start(wrapper(4)), done(wrapper(4))]


def test_real_order_and_host_only_pairs():
    m = {}
    next_batch = [start(wrapper(5)), start(web(6)), done(web(6)), done(wrapper(5))]
    assert (
        parse(
            BATCH + MARKERS + next_batch + [start(wrapper(7)), done(wrapper(7))],
            metrics=m,
        )
        == "result"
    )
    assert m == {"searches": 3, "wrapper_pairs": 4}


@pytest.mark.parametrize(
    "extra",
    [
        [start(wrapper(9))],
        [done(wrapper(9))],
        [start(wrapper(9)), done(wrapper(10))],
        MARKERS * 2,
        [start(wrapper(8)), done({**wrapper(8), "command": "anything"})],
        [start(dict(type="command_execution"))],
        [done(dict(type="file_change"))],
        [done(dict(type="mcp_tool_call"))],
        [done(dict(type="tool_call", tool="unrecognized"))],
    ],
)
def test_true_unrecognized_events_stay_blocked(extra):
    m = {}
    with pytest.raises(ModelFailure, match="未授权"):
        parse(BATCH + extra, metrics=m)
    assert (
        m["blocked_events"]
        and "anything" not in str(m)
        and "unrecognized" not in str(m)
    )


def test_cannot_bypass_search_or_non_web_role():
    for stream in (
        MARKERS,
        [done(web(2))] + MARKERS,
        [start(web(2)), done(web(2))] + MARKERS,
    ):
        with pytest.raises(ModelFailure):
            parse(stream)
    with pytest.raises(ModelFailure):
        parse(BATCH, search=False)
