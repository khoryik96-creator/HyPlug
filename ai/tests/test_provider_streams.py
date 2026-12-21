"""Answers as they are written (1.243.0): every provider a company can
choose, and the server's own, hand the text over while the AI writes, and
return the whole answer as complete does (text, model, tokens, failures)."""

from __future__ import annotations

import json
import time
from collections.abc import Iterator
from typing import Any

import httpx
import httpx2
import pytest

from hiringplug_ai.providers import Completion, OpenAICompatible, ProviderError
from hiringplug_ai.providers.messages import Messages
from hiringplug_ai.providers.qwen import QWEN_URL, Qwen
from hiringplug_ai.providers.responses import OPENAI_URL, Responses
from hiringplug_ai.providers.stream import complete_streaming, events

KEY = "sk-test-0123456789abcdef"
EVENTS = {"content-type": "text/event-stream; charset=utf-8"}
WORDS = ["Dana Lim", " is furthest", " along."]


def sse(*events_: dict[str, Any] | str, named: bool = False) -> bytes:
    out = []
    for e in events_:
        data = e if isinstance(e, str) else json.dumps(e)
        name = f"event: {e['type']}\n" if named and isinstance(e, dict) else ""
        out.append(f"{name}data: {data}\n\n")
    return "".join(out).encode()


def chat_stream(finish: str = "stop") -> bytes:
    chunks: list[dict[str, Any] | str] = [
        {"model": "qwen-plus", "choices": [{"index": 0, "delta": {"content": w}, "finish_reason": None}]}
        for w in WORDS
    ]
    chunks.append({"model": "qwen-plus", "choices": [{"index": 0, "delta": {}, "finish_reason": finish}]})
    chunks.append(
        {"model": "qwen-plus", "choices": [], "usage": {"prompt_tokens": 40, "completion_tokens": 7}}
    )
    chunks.append("[DONE]")
    return sse(*chunks)


class Replies:
    def __init__(self, *responses: httpx.Response) -> None:
        self.responses, self.seen = list(responses), []  # type: ignore[var-annotated]

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.seen.append(request)
        return self.responses[min(len(self.seen), len(self.responses)) - 1]


def test_server_sent_events_are_read_as_their_data() -> None:
    lines = [": a comment", "event: x", "data: one", "data: two", "", "data: three", ""]
    assert list(events(lines)) == ["one\ntwo", "three"]


def test_the_servers_own_provider_streams() -> None:
    replies = Replies(httpx.Response(200, content=chat_stream(), headers=EVENTS))
    got: list[str] = []
    done = OpenAICompatible("http://ai.test/v1", KEY, "m", transport=httpx.MockTransport(replies)).stream(
        "s", "u", max_tokens=50, on_text=got.append
    )
    assert got == WORDS
    assert done == Completion("Dana Lim is furthest along.", "qwen-plus", 40, 7)
    body = json.loads(replies.seen[0].content)
    assert body["stream"] is True
    assert body["stream_options"] == {"include_usage": True}


def test_the_servers_own_provider_says_why_it_failed() -> None:
    ai = OpenAICompatible(
        "http://ai.test/v1", KEY, "m", transport=httpx.MockTransport(Replies(httpx.Response(401)))
    )
    with pytest.raises(ProviderError, match="refused the API key"):
        ai.stream("s", "u", max_tokens=5, on_text=lambda t: None)


def test_a_server_of_ones_own_that_cannot_stream_is_asked_for_the_whole_answer() -> None:
    whole = {
        "model": "m",
        "choices": [{"message": {"content": "Dana Lim first."}}],
        "usage": {"prompt_tokens": 5},
    }
    refuses = Replies(
        httpx.Response(400, json={"error": "unknown field stream_options"}), httpx.Response(200, json=whole)
    )
    got: list[str] = []
    ai = OpenAICompatible("http://ai.test/v1", KEY, "m", transport=httpx.MockTransport(refuses))
    assert ai.stream("s", "u", max_tokens=5, on_text=got.append).text == "Dana Lim first."
    assert [json.loads(r.content)["stream"] for r in refuses.seen] == [True, False]
    ignores = Replies(httpx.Response(200, json=whole))  # answers whole, as if not asked to stream
    ai = OpenAICompatible("http://ai.test/v1", KEY, "m", transport=httpx.MockTransport(ignores))
    assert ai.stream("s", "u", max_tokens=5, on_text=got.append) == Completion("Dana Lim first.", "m", 5, 0)
    assert len(ignores.seen) == 1


def test_a_retry_after_a_long_wait_has_its_whole_time(monkeypatch: pytest.MonkeyPatch) -> None:
    now = [0.0]
    monkeypatch.setattr(time, "monotonic", lambda: now[0])

    def wait(seconds: float) -> None:
        now[0] += 65  # Retry-After: longer than a try may take, but the wait is no part of it

    busy = httpx.Response(429, json={"error": {"code": "rate_limit"}}, headers={"retry-after": "30"})
    qwen = Qwen(
        KEY,
        "qwen-plus",
        60,
        transport=httpx.MockTransport(Replies(busy, httpx.Response(200, content=chat_stream()))),
        sleep=wait,
    )
    assert qwen.stream("s", "u", max_tokens=5, on_text=lambda t: None).text == "Dana Lim is furthest along."
    done = sse({"type": "response.completed", "response": {"status": "completed"}}, named=True)
    gpt = Responses(
        KEY,
        "gpt-5",
        60,
        transport=httpx.MockTransport(Replies(busy, httpx.Response(200, content=done))),
        sleep=wait,
    )
    gpt.stream("s", "u", max_tokens=5, on_text=lambda t: None)


def test_qwen_streams_and_is_tried_again_when_busy() -> None:
    replies = Replies(
        httpx.Response(429, json={"error": {"code": "rate_limit"}}),
        httpx.Response(200, content=chat_stream()),
    )
    got: list[str] = []
    done = Qwen(KEY, "qwen-plus", transport=httpx.MockTransport(replies), sleep=lambda s: None).stream(
        "s", "u", max_tokens=50, on_text=got.append
    )
    assert len(replies.seen) == 2
    assert str(replies.seen[1].url) == QWEN_URL
    assert got == WORDS, "nothing is said from the turned-away try"
    assert done == Completion("Dana Lim is furthest along.", "qwen-plus", 40, 7)
    assert json.loads(replies.seen[1].content)["enable_thinking"] is False


def broken_off() -> bytes:
    """A stream that ends cleanly but early: no finish reason, no [DONE]."""
    return sse(
        *(
            {"model": "m", "choices": [{"index": 0, "delta": {"content": w}, "finish_reason": None}]}
            for w in WORDS[:2]
        )
    )


def test_a_chat_stream_that_ends_early_is_no_whole_answer() -> None:
    own = OpenAICompatible(
        "http://ai.test/v1",
        KEY,
        "m",
        transport=httpx.MockTransport(Replies(httpx.Response(200, content=broken_off(), headers=EVENTS))),
    )
    with pytest.raises(ProviderError, match="stopped while answering"):
        own.stream("s", "u", max_tokens=5, on_text=lambda t: None)
    qwen = Qwen(
        KEY, "qwen-plus", transport=httpx.MockTransport(Replies(httpx.Response(200, content=broken_off())))
    )
    with pytest.raises(ProviderError, match="stopped while answering"):
        qwen.stream("s", "u", max_tokens=5, on_text=lambda t: None)
    ended = sse(
        {"model": "m", "choices": [{"index": 0, "delta": {"content": "Done."}, "finish_reason": "stop"}]}
    )
    qwen = Qwen(KEY, "qwen-plus", transport=httpx.MockTransport(Replies(httpx.Response(200, content=ended))))
    assert qwen.stream("s", "u", max_tokens=5, on_text=lambda t: None).text == "Done.", (
        "a finish reason alone is an end"
    )


def test_qwen_cut_short_and_without_credit() -> None:
    cut = Qwen(
        KEY,
        "qwen-plus",
        transport=httpx.MockTransport(Replies(httpx.Response(200, content=chat_stream("length")))),
    )
    with pytest.raises(ProviderError, match="cut off"):
        cut.stream("s", "u", max_tokens=5, on_text=lambda t: None)
    broke = Qwen(
        KEY,
        "qwen-plus",
        transport=httpx.MockTransport(
            Replies(httpx.Response(429, json={"error": {"code": "Arrearage", "message": KEY}}))
        ),
    )
    with pytest.raises(ProviderError, match="no credit") as exc:
        broke.stream("s", "u", max_tokens=5, on_text=lambda t: None)
    assert KEY not in str(exc.value)


def responses_stream(end: str = "response.completed") -> bytes:
    deltas: list[dict[str, Any] | str] = [{"type": "response.output_text.delta", "delta": w} for w in WORDS]
    status = "completed" if end == "response.completed" else "incomplete"
    final = {
        "type": end,
        "response": {"status": status, "model": "gpt-5", "usage": {"input_tokens": 30, "output_tokens": 6}},
    }
    return sse({"type": "response.created", "response": {}}, *deltas, final, named=True)


def test_chatgpt_streams() -> None:
    replies = Replies(httpx.Response(200, content=responses_stream()))
    got: list[str] = []
    done = Responses(KEY, "gpt-5", transport=httpx.MockTransport(replies)).stream(
        "s", "u", max_tokens=50, on_text=got.append
    )
    assert got == WORDS
    assert done == Completion("Dana Lim is furthest along.", "gpt-5", 30, 6)
    assert str(replies.seen[0].url) == OPENAI_URL
    body = json.loads(replies.seen[0].content)
    assert body["stream"] is True
    assert body["store"] is False
    assert body["instructions"] == "s"


@pytest.mark.parametrize(
    ("response", "wanted"),
    [
        (httpx.Response(200, content=responses_stream("response.incomplete")), "cut off"),
        (
            httpx.Response(200, content=sse({"type": "response.failed", "response": {}})),
            "stopped while answering",
        ),
        (httpx.Response(402, json={"error": {"message": KEY}}), "no credit"),
        (httpx.Response(401, json={"error": {"message": KEY}}), "refused the API key"),
    ],
)
def test_chatgpt_stream_failures(response: httpx.Response, wanted: str) -> None:
    with pytest.raises(ProviderError, match=wanted) as exc:
        Responses(KEY, "gpt-5", transport=httpx.MockTransport(Replies(response))).stream(
            "s", "u", max_tokens=5, on_text=lambda t: None
        )
    assert KEY not in str(exc.value)


def messages_stream(model: str = "claude-opus-5-5", stop: str = "end_turn") -> httpx2.Response:
    events_: list[dict[str, Any]] = [
        {
            "type": "message_start",
            "message": {
                "id": "msg_1",
                "type": "message",
                "role": "assistant",
                "model": model,
                "content": [],
                "stop_reason": None,
                "stop_sequence": None,
                "usage": {"input_tokens": 12, "output_tokens": 1},
            },
        },
        {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}},
        *(
            {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": w}}
            for w in WORDS
        ),
        {"type": "content_block_stop", "index": 0},
        {
            "type": "message_delta",
            "delta": {"stop_reason": stop, "stop_sequence": None},
            "usage": {"output_tokens": 3},
        },
        {"type": "message_stop"},
    ]
    return httpx2.Response(
        200, content=sse(*events_, named=True), headers={"content-type": "text/event-stream"}
    )


def recording(*responses: httpx2.Response) -> tuple[list[httpx2.Request], httpx2.Client]:
    seen: list[httpx2.Request] = []

    def handle(request: httpx2.Request) -> httpx2.Response:
        seen.append(request)
        return responses[min(len(seen), len(responses)) - 1]

    return seen, httpx2.Client(transport=httpx2.MockTransport(handle))


def test_claude_streams_with_its_refusal_fallbacks() -> None:
    seen, client = recording(messages_stream())
    got: list[str] = []
    done = Messages("claude", KEY, "claude-opus-5-5", http_client=client).stream(
        "sys", "u", max_tokens=1500, on_text=got.append
    )
    assert got == WORDS
    assert done == Completion("Dana Lim is furthest along.", "claude-opus-5-5", 12, 3)
    body = json.loads(seen[0].content)
    assert body["stream"] is True
    assert body["fallbacks"] == "default"
    assert "server-side-fallback-2026-07-01" in seen[0].headers["anthropic-beta"]
    assert client.is_closed


def test_deepseek_streams_and_is_tried_again_when_overloaded() -> None:
    busy = httpx2.Response(529, json={"type": "error", "error": {"type": "overloaded_error", "message": KEY}})
    seen, client = recording(busy, messages_stream("deepseek-v4-flash"))
    got: list[str] = []
    done = Messages("deepseek", KEY, "deepseek-chat", http_client=client, sleep=lambda s: None).stream(
        "s", "u", max_tokens=900, on_text=got.append
    )
    assert len(seen) == 2
    assert str(seen[1].url).startswith("https://api.deepseek.com/anthropic/v1/messages")
    assert got == WORDS
    assert done.text == "Dana Lim is furthest along."
    assert json.loads(seen[1].content)["thinking"] == {"type": "disabled"}


def test_a_claude_stream_that_breaks_off_is_a_provider_failure() -> None:
    def broken(request: httpx2.Request) -> httpx2.Response:
        def body() -> Iterator[bytes]:
            yield messages_stream().content[:400]
            raise httpx2.RemoteProtocolError("peer closed connection")

        return httpx2.Response(200, content=body(), headers={"content-type": "text/event-stream"})

    client = httpx2.Client(transport=httpx2.MockTransport(broken))
    with pytest.raises(ProviderError, match="stopped while answering"):
        Messages("claude", KEY, "claude-haiku-5-5", http_client=client).stream(
            "s", "u", max_tokens=5, on_text=lambda t: None
        )


def test_an_error_midway_through_a_claude_stream_says_it_stopped() -> None:
    events_ = messages_stream().content.split(b"event: content_block_stop")[0]
    overloaded = sse({"type": "error", "error": {"type": "overloaded_error", "message": KEY}}, named=True)
    seen, client = recording(
        httpx2.Response(200, content=events_ + overloaded, headers={"content-type": "text/event-stream"})
    )
    with pytest.raises(ProviderError) as exc:
        Messages("claude", KEY, "claude-haiku-5-5", http_client=client, sleep=lambda s: None).stream(
            "s", "u", max_tokens=5, on_text=lambda t: None
        )
    assert str(exc.value) == "the AI provider stopped while answering", "never 'answered with HTTP 200'"
    assert len(seen) == 1, "not sent again: it was already answering"
    assert KEY not in str(exc.value)


def test_claude_cut_short_while_streaming() -> None:
    _, client = recording(messages_stream(stop="max_tokens"))
    with pytest.raises(ProviderError, match="cut off"):
        Messages("claude", KEY, "claude-haiku-5-5", http_client=client).stream(
            "s", "u", max_tokens=5, on_text=lambda t: None
        )


def test_a_provider_that_cannot_stream_just_answers() -> None:
    class Plain:
        def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
            return Completion("whole", "m", 1, 1)

    got: list[str] = []
    assert complete_streaming(Plain(), "s", "u", max_tokens=5, on_text=got.append).text == "whole"
    assert got == []
