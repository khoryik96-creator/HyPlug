"""A company's AI key refused by its provider: every provider says so in the
same words (providers.KEY_REFUSED), which the app shows wherever the AI is
used, links to Settings > AI provider, and never echo the key."""

from __future__ import annotations

import httpx
import httpx2
import pytest

from hiringplug_ai.providers import KEY_REFUSED, ProviderError
from hiringplug_ai.providers.messages import Messages
from hiringplug_ai.providers.qwen import Qwen
from hiringplug_ai.providers.responses import Responses

KEY = "sk-test-0000aaaa1111bbbb"  # made up: no real key, no real call


def test_the_words_say_who_can_fix_it_and_where() -> None:
    assert KEY_REFUSED.startswith("your company's AI key was refused")  # "key was refused": Go's ProblemOf
    assert "owner or admin" in KEY_REFUSED
    assert "Settings > AI provider" in KEY_REFUSED  # the app makes this a link


@pytest.mark.parametrize("status", [401, 403])
@pytest.mark.parametrize("provider", ["deepseek", "claude"])
def test_claude_and_deepseek(provider: str, status: int) -> None:
    reply = httpx2.Response(
        status, json={"type": "error", "error": {"type": "authentication_error", "message": KEY}}
    )
    client = httpx2.Client(transport=httpx2.MockTransport(lambda request: reply))
    with pytest.raises(ProviderError) as exc:
        Messages(provider, KEY, "some-model", http_client=client, sleep=lambda s: None).complete(
            "s", "u", max_tokens=5
        )
    assert str(exc.value) == KEY_REFUSED
    assert KEY not in str(exc.value)


@pytest.mark.parametrize("status", [401, 403])
def test_chatgpt(status: int) -> None:
    reply = httpx.Response(status, json={"error": {"code": "invalid_api_key", "message": KEY}})
    transport = httpx.MockTransport(lambda request: reply)
    with pytest.raises(ProviderError) as exc:
        Responses(KEY, "gpt-5.5", transport=transport, sleep=lambda s: None).complete("s", "u", max_tokens=5)
    assert str(exc.value) == KEY_REFUSED
    assert KEY not in str(exc.value)


@pytest.mark.parametrize(
    "reply",
    [
        httpx.Response(401, json={"error": {"message": KEY}}),
        httpx.Response(403, json={"error": {"message": KEY}}),
        httpx.Response(400, json={"error": {"code": "invalid_api_key", "message": KEY}}),
    ],
)
def test_qwen(reply: httpx.Response) -> None:
    transport = httpx.MockTransport(lambda request: reply)
    with pytest.raises(ProviderError) as exc:
        Qwen(KEY, "qwen-plus", transport=transport, sleep=lambda s: None).complete("s", "u", max_tokens=5)
    assert str(exc.value) == KEY_REFUSED
    assert KEY not in str(exc.value)
