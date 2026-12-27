"""ChatGPT through OpenAI's Responses API (as CV Studio calls it)."""

from __future__ import annotations

import time
from collections.abc import Callable, Iterable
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
from .stream import OnText, json_events

OPENAI_URL = "https://api.openai.com/v1/responses"

# GPT-5 models reason before answering, and reasoning counts against
# max_output_tokens: room is added so the answer is never cut short.
REASONING_ROOM = 8000


@dataclass(frozen=True)
class Responses:
    api_key: str = field(repr=False)
    model: str
    timeout_seconds: float = 90.0
    transport: httpx.BaseTransport | None = None  # tests
    sleep: Callable[[float], None] = time.sleep
    until: float | None = None  # when the answer must be in (clock.py)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        body: dict[str, object] = {
            "model": self.model,
            "input": user,
            "max_output_tokens": max_tokens + REASONING_ROOM,
            "store": False,  # CVs are not kept at OpenAI for later retrieval
        }
        if system:  # CV Studio sends some prompts alone, with no instructions
            body["instructions"] = system
        headers = {"Content-Type": "application/json", "Authorization": f"Bearer {self.api_key}"}

        def send() -> httpx.Response:
            try:
                seconds = time_left(self.timeout_seconds, self.until)
                with client_for(seconds, self.until, self.transport) as client:
                    response = client.post(OPENAI_URL, json=body, headers=headers)
            except (httpx.ConnectError, httpx.ConnectTimeout) as exc:  # nothing was sent
                raise RejectedError(error=ProviderError("the AI provider could not be reached")) from exc
            except httpx.TimeoutException as exc:
                raise ProviderTimeoutError(TIMED_OUT) from exc
            except httpx.HTTPError as exc:
                raise ProviderError("the AI provider could not be reached") from exc
            if response.status_code in REJECTED_BEFORE_WORK and not _no_credit(response):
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
        except ValueError as exc:
            raise ProviderError("the AI provider's answer could not be read") from exc
        return self._done(_text(data), data)

    def stream(self, system: str, user: str, *, max_tokens: int, on_text: OnText) -> Completion:
        """As complete, the text handed to on_text as it is written (stream.py)."""
        body: dict[str, object] = {
            "model": self.model,
            "input": user,
            "max_output_tokens": max_tokens + REASONING_ROOM,
            "store": False,
            "stream": True,
        }
        if system:
            body["instructions"] = system
        headers = {"Content-Type": "application/json", "Authorization": f"Bearer {self.api_key}"}

        def send() -> tuple[str, dict[str, Any]]:
            seconds = time_left(self.timeout_seconds, self.until)
            deadline = time.monotonic() + seconds  # each try its own, after any wait
            try:
                with (
                    client_for(seconds, self.until, self.transport) as client,
                    client.stream("POST", OPENAI_URL, json=body, headers=headers) as response,
                ):
                    if response.status_code != httpx.codes.OK:
                        response.read()
                        if response.status_code in REJECTED_BEFORE_WORK and not _no_credit(response):
                            raise RejectedError(response.headers.get("retry-after"))
                        raise _status_error(response, self.model)
                    return _read_stream(response.iter_lines(), on_text, deadline)
            except (httpx.ConnectError, httpx.ConnectTimeout) as exc:  # nothing was sent
                raise RejectedError(error=ProviderError("the AI provider could not be reached")) from exc
            except httpx.TimeoutException as exc:
                raise ProviderTimeoutError(TIMED_OUT) from exc
            except httpx.HTTPError as exc:
                raise ProviderError("the AI provider could not be reached") from exc

        text, data = with_retries(
            send,
            lambda: ProviderError(
                "the AI provider is busy (rate limited or overloaded); try again in a minute"
            ),
            self.sleep,
            self.until,
        )
        return self._done(text or _text(data), data)

    def _done(self, text: str, data: dict[str, Any]) -> Completion:
        usage = data.get("usage") or {}
        done = Completion(
            text=text.strip(),
            model=str(data.get("model") or self.model),
            input_tokens=int(usage.get("input_tokens") or 0),
            output_tokens=int(usage.get("output_tokens") or 0),
        )
        if data.get("status") == "incomplete":
            raise CutOffError(done)
        return done


def _read_stream(lines: Iterable[str], on_text: OnText, deadline: float) -> tuple[str, dict[str, Any]]:
    """A Responses stream read: the text written, and the response as it ended."""
    text: list[str] = []
    for event in json_events(lines, deadline):
        kind = event.get("type")
        if kind == "response.output_text.delta" and event.get("delta"):
            text.append(str(event["delta"]))
            on_text(str(event["delta"]))
        elif kind in ("response.completed", "response.incomplete"):
            return "".join(text), event.get("response") or {}
        elif kind in ("response.failed", "error"):
            raise ProviderError("the AI provider stopped while answering")
    raise ProviderError("the AI provider's answer could not be read")


def _text(data: dict[str, Any]) -> str:
    """The answer's text: output_text when given, else the message blocks."""
    if data.get("output_text"):
        return str(data["output_text"])
    parts: list[str] = []
    for item in data.get("output") or []:
        if not isinstance(item, dict):
            continue
        if item.get("type") == "message":
            for block in item.get("content") or []:
                if isinstance(block, dict) and block.get("type") in ("output_text", "text"):
                    parts.append(str(block.get("text") or ""))
        elif item.get("type") in ("output_text", "text"):
            parts.append(str(item.get("text") or ""))
    return "".join(parts)


def _code(response: httpx.Response) -> str:
    try:
        error = response.json().get("error") or {}
        return str(error.get("code") or error.get("type") or "").lower()
    except (ValueError, AttributeError):
        return ""


def _no_credit(response: httpx.Response) -> bool:
    return response.status_code == 402 or _code(response) == "insufficient_quota"


def _status_error(response: httpx.Response, model: str) -> ProviderError:
    """A fixed message per kind of failure (OpenAI's own text can echo part of the key)."""
    status, code = response.status_code, _code(response)
    if status in (401, 403):
        return ProviderError(KEY_REFUSED)
    if _no_credit(response):
        return ProviderError("the AI provider account has no credit left: top it up, or switch provider")
    if status == 404 or code == "model_not_found":
        return ProviderError(
            f"the AI provider does not offer the model {model!r}: change it in Settings > AI provider"
        )
    return ProviderError(f"the AI provider answered with HTTP {status}")
