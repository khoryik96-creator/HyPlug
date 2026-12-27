"""Qwen through Alibaba Cloud Model Studio's OpenAI-compatible chat API.

The international (Singapore) endpoint: keys made in Model Studio's
international console work there, and CVs stay out of mainland China.
Thinking is off: HyPlug's prompts ask for short, structured answers, and
some Qwen 3 models refuse a non-streamed request while they think.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import httpx

from . import (
    KEY_REFUSED,
    TIMED_OUT,
    Completion,
    CutOffError,
    ProviderError,
    ProviderTimeoutError,
    time_left,
)
from .clock import client_for
from .retry import REJECTED_BEFORE_WORK, RejectedError, with_retries
from .stream import OnText, chat_chunks

QWEN_URL = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions"

# Model Studio's codes for an account that cannot pay (overdue, or no quota).
NO_CREDIT = frozenset({"arrearage", "insufficient_quota", "freetieronly"})


@dataclass(frozen=True)
class Qwen:
    api_key: str = field(repr=False)
    model: str
    timeout_seconds: float = 90.0
    transport: httpx.BaseTransport | None = None  # tests
    sleep: Callable[[float], None] = time.sleep
    until: float | None = None  # when the answer must be in (clock.py)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        body: dict[str, object] = {
            "model": self.model,
            # No system message when there is none (CV Studio sends some prompts alone).
            "messages": ([{"role": "system", "content": system}] if system else [])
            + [{"role": "user", "content": user}],
            "max_tokens": max_tokens,
            "temperature": 0.2,
            "stream": False,
            "enable_thinking": False,
        }
        headers = {"Content-Type": "application/json", "Authorization": f"Bearer {self.api_key}"}

        def send() -> httpx.Response:
            try:
                seconds = time_left(self.timeout_seconds, self.until)
                with client_for(seconds, self.until, self.transport) as client:
                    response = client.post(QWEN_URL, json=body, headers=headers)
            except (httpx.ConnectError, httpx.ConnectTimeout) as exc:  # nothing was sent
                raise RejectedError(error=ProviderError("the AI provider could not be reached")) from exc
            except httpx.TimeoutException as exc:
                raise ProviderTimeoutError(TIMED_OUT) from exc
            except httpx.HTTPError as exc:
                raise ProviderError("the AI provider could not be reached") from exc
            if response.status_code in REJECTED_BEFORE_WORK and _code(response) not in NO_CREDIT:
                raise RejectedError(response.headers.get("retry-after"))
            return response

        response = with_retries(
            send,
            lambda: ProviderError(
                "the AI provider is busy (rate limited or overloaded); try again in a minute"
            ),
            self.sleep,
            self.until,
        )
        if response.status_code != httpx.codes.OK:
            raise _status_error(response, self.model)
        try:
            data = response.json()
            choice = data["choices"][0]
            text = choice["message"]["content"]
            usage = data.get("usage") or {}
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise ProviderError("the AI provider's answer could not be read") from exc
        done = Completion(
            text=str(text or "").strip(),
            model=str(data.get("model") or self.model),
            input_tokens=int(usage.get("prompt_tokens") or 0),
            output_tokens=int(usage.get("completion_tokens") or 0),
        )
        if choice.get("finish_reason") == "length":
            raise CutOffError(done)
        return done

    def stream(self, system: str, user: str, *, max_tokens: int, on_text: OnText) -> Completion:
        """As complete, the text handed to on_text as it is written (stream.py)."""
        body: dict[str, object] = {
            "model": self.model,
            "messages": ([{"role": "system", "content": system}] if system else [])
            + [{"role": "user", "content": user}],
            "max_tokens": max_tokens,
            "temperature": 0.2,
            "stream": True,
            "stream_options": {"include_usage": True},
            "enable_thinking": False,
        }
        headers = {"Content-Type": "application/json", "Authorization": f"Bearer {self.api_key}"}

        def send() -> tuple[str, str, dict[str, Any], str]:
            seconds = time_left(self.timeout_seconds, self.until)
            deadline = time.monotonic() + seconds  # each try its own, after any wait
            try:
                with (
                    client_for(seconds, self.until, self.transport) as client,
                    client.stream("POST", QWEN_URL, json=body, headers=headers) as response,
                ):
                    if response.status_code != httpx.codes.OK:
                        response.read()
                        if response.status_code in REJECTED_BEFORE_WORK and _code(response) not in NO_CREDIT:
                            raise RejectedError(response.headers.get("retry-after"))
                        raise _status_error(response, self.model)
                    return chat_chunks(response.iter_lines(), on_text, deadline)
            except (httpx.ConnectError, httpx.ConnectTimeout) as exc:  # nothing was sent
                raise RejectedError(error=ProviderError("the AI provider could not be reached")) from exc
            except httpx.TimeoutException as exc:
                raise ProviderTimeoutError(TIMED_OUT) from exc
            except httpx.HTTPError as exc:
                raise ProviderError("the AI provider could not be reached") from exc

        text, model, usage, finish = with_retries(
            send,
            lambda: ProviderError(
                "the AI provider is busy (rate limited or overloaded); try again in a minute"
            ),
            self.sleep,
            self.until,
        )
        done = Completion(
            text=text.strip(),
            model=model or self.model,
            input_tokens=int(usage.get("prompt_tokens") or 0),
            output_tokens=int(usage.get("completion_tokens") or 0),
        )
        if finish == "length":
            raise CutOffError(done)
        return done


def _code(response: httpx.Response) -> str:
    try:
        error = response.json().get("error") or {}
        return str(error.get("code") or error.get("type") or "").lower()
    except (ValueError, AttributeError):
        return ""


def _status_error(response: httpx.Response, model: str) -> ProviderError:
    """A fixed message per kind of failure (the provider's own text can echo part of the key)."""
    status, code = response.status_code, _code(response)
    if status in (401, 403) or code == "invalid_api_key":
        return ProviderError(KEY_REFUSED)
    if status == 402 or code in NO_CREDIT:
        return ProviderError("the AI provider account has no credit left: top it up, or switch provider")
    if status == 404 or code in ("model_not_found", "modelnotfound"):
        return ProviderError(
            f"the AI provider does not offer the model {model!r}: change it in Settings > AI provider"
        )
    return ProviderError(f"the AI provider answered with HTTP {status}")
