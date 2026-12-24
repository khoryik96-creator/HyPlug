"""DeepSeek renamed its fast model (1.261.10): an older name, saved for a
company in Settings > AI provider or set for the server (HP_AI_MODEL), is sent
as the name it has now, before the day the old one stops. Fake transports only."""

from __future__ import annotations

import json
from typing import Any

import httpx
import pytest

from hiringplug_ai.contracts import AiProviderCheckedJob, AiProviderCheckJob
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import Deps, ai_check
from hiringplug_ai.providers import OpenAICompatible
from hiringplug_ai.providers.messages import Messages

from .test_ai_providers import message
from .test_provider_cut_off import answer
from .test_provider_streams import EVENTS, KEY, Replies, chat_stream, messages_stream, recording

NAME = "deepseek-flash"
OLDER = ["deepseek-v4-flash", "deepseek-v4-flash-vision-exp", "deepseek-chat", "deepseek-reasoner"]


def sent_for_a_company(model: str) -> str:
    seen, client = recording(messages_stream(NAME))
    Messages("deepseek", KEY, model, http_client=client).stream(
        "s", "u", max_tokens=9, on_text=lambda _: None
    )
    return str(json.loads(seen[0].content)["model"])


def sent_for_the_server(model: str, address: str = "https://api.deepseek.com/v1") -> set[str]:
    """Asked whole, and as it is written."""
    replies = Replies(answer(), httpx.Response(200, content=chat_stream(), headers=EVENTS))
    ai = OpenAICompatible(address, KEY, model, transport=httpx.MockTransport(replies))
    ai.complete("s", "u", max_tokens=9)
    ai.stream("s", "u", max_tokens=9, on_text=lambda _: None)
    return {json.loads(request.content)["model"] for request in replies.seen}


@pytest.mark.parametrize("model", OLDER)
def test_an_older_name_is_sent_as_the_name_it_has_now(model: str) -> None:
    assert sent_for_a_company(model) == NAME
    assert sent_for_the_server(model) == {NAME}


@pytest.mark.parametrize("model", [NAME, "deepseek-v4-pro"])
def test_any_other_name_is_sent_as_it_is(model: str) -> None:
    assert sent_for_a_company(model) == model
    assert sent_for_the_server(model) == {model}


def test_another_server_keeps_its_own_name_for_the_open_model() -> None:
    assert sent_for_the_server("deepseek-v4-flash", "https://ai.test/v1") == {"deepseek-v4-flash"}


def test_a_key_saved_with_the_older_name_still_passes_its_check() -> None:
    seen, client = recording(message())
    deps = Deps(
        download=lambda _u, _m: b"",
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=1,
        connect=lambda access: Messages(access.provider.value, KEY, access.model, http_client=client),
    )
    asked: dict[str, Any] = {
        "provider": "deepseek",
        "access": {"provider": "deepseek", "model": "deepseek-v4-flash", "sealedKey": "v1.sealed"},
    }
    [checked] = ai_check.run(AiProviderCheckJob.model_validate(asked), deps)
    assert isinstance(checked.payload, AiProviderCheckedJob)
    assert (checked.payload.ok, checked.payload.message) == (True, None)
    assert json.loads(seen[0].content)["model"] == NAME
