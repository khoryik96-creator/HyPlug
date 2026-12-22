"""The server's own AI provider (HP_AI_*) and DeepSeek: its thinking is turned
off, so the answer has the whole length allowed, and an answer cut off at that
length is said plainly instead of reaching the job as broken JSON. The
company's DeepSeek counts the tokens it reads from cache too. Fake transports
only; no real API is called."""

from __future__ import annotations

import json

import httpx
import httpx2
import pytest

from hiringplug_ai.providers import CUT_OFF, OpenAICompatible, ProviderError
from hiringplug_ai.providers.messages import Messages

from .test_provider_streams import EVENTS, KEY, Replies, chat_stream


def answer(finish: str = "stop") -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "model": "deepseek-v4-flash",
            "choices": [
                {"message": {"role": "assistant", "content": '{"benefits": ['}, "finish_reason": finish}
            ],
            "usage": {"prompt_tokens": 900, "completion_tokens": 4000},
        },
    )


def test_deepseeks_thinking_is_turned_off_for_the_servers_own_provider() -> None:
    # Thinking on by default, DeepSeek spent all 4,000 tokens reasoning and the reading failed.
    replies = Replies(answer())
    OpenAICompatible(
        "https://api.deepseek.com/v1", KEY, "deepseek-v4-flash", transport=httpx.MockTransport(replies)
    ).complete("s", "u", max_tokens=8000)
    body = json.loads(replies.seen[0].content)
    assert body["thinking"] == {"type": "disabled"}
    assert body["max_tokens"] == 8000
    other = Replies(answer())
    OpenAICompatible("http://ai.test/v1", KEY, "m", transport=httpx.MockTransport(other)).complete(
        "s", "u", max_tokens=50
    )
    assert "thinking" not in json.loads(other.seen[0].content), "another server is sent what it knows"


def test_an_answer_cut_off_at_its_length_is_said_plainly() -> None:
    ai = OpenAICompatible(
        "http://ai.test/v1", KEY, "m", transport=httpx.MockTransport(Replies(answer("length")))
    )
    with pytest.raises(ProviderError) as err:
        ai.complete("s", "u", max_tokens=50)
    assert str(err.value) == CUT_OFF
    assert KEY not in str(err.value)


def test_a_streamed_answer_cut_off_at_its_length_is_said_plainly() -> None:
    replies = Replies(httpx.Response(200, content=chat_stream("length"), headers=EVENTS))
    ai = OpenAICompatible("https://api.deepseek.com/v1", KEY, "m", transport=httpx.MockTransport(replies))
    with pytest.raises(ProviderError, match="cut off"):
        ai.stream("s", "u", max_tokens=50, on_text=lambda _: None)
    assert json.loads(replies.seen[0].content)["thinking"] == {"type": "disabled"}


def test_the_tokens_read_from_cache_are_counted() -> None:
    def handle(request: httpx2.Request) -> httpx2.Response:
        usage = {"input_tokens": 100, "cache_read_input_tokens": 700, "cache_creation_input_tokens": 50}
        return httpx2.Response(
            200,
            json={
                "id": "msg_1",
                "type": "message",
                "role": "assistant",
                "model": "deepseek-v4-flash",
                "content": [{"type": "text", "text": "{}"}],
                "stop_reason": "end_turn",
                "stop_sequence": None,
                "usage": {**usage, "output_tokens": 9},
            },
        )

    client = httpx2.Client(transport=httpx2.MockTransport(handle))
    done = Messages("deepseek", KEY, "deepseek-chat", http_client=client).complete("s", "u", max_tokens=90)
    assert done.input_tokens == 850, "the allowance and the cost count every token read"
    assert done.output_tokens == 9
