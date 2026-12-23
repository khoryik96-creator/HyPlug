"""The server's own AI provider (HP_AI_*) and DeepSeek: its thinking is turned
off, so the answer has the whole length allowed, and an answer cut off at that
length is marked, for a job that cannot use half an answer to say so. The
company's DeepSeek counts the tokens it reads from cache too. Fake transports
only; no real API is called."""

from __future__ import annotations

import json

import httpx
import httpx2

from hiringplug_ai.providers import OpenAICompatible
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


def test_an_answer_cut_off_at_its_length_comes_back_marked() -> None:
    # A job that asks for one number has it in the first 20 tokens (company_industry, on a server of your
    # own); one that reads JSON does not take it (test_an_answer_cut_off_is_no_reading).
    ai = OpenAICompatible(
        "http://ai.test/v1", KEY, "m", transport=httpx.MockTransport(Replies(answer("length"), answer()))
    )
    done = ai.complete("s", "u", max_tokens=50)
    assert (done.cut_off, done.text) == (True, '{"benefits": [')
    assert (done.input_tokens, done.output_tokens) == (900, 4000), "charged for, so counted"
    assert not ai.complete("s", "u", max_tokens=50).cut_off


def test_a_streamed_answer_cut_off_at_its_length_comes_back_marked() -> None:
    replies = Replies(httpx.Response(200, content=chat_stream("length"), headers=EVENTS))
    ai = OpenAICompatible("https://api.deepseek.com/v1", KEY, "m", transport=httpx.MockTransport(replies))
    said: list[str] = []
    done = ai.stream("s", "u", max_tokens=50, on_text=said.append)
    assert done.cut_off
    assert done.text == "".join(said).strip(), "what was shown as it was written stays"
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
