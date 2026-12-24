"""Claude, and DeepSeek through its Anthropic-compatible endpoint, with
Anthropic's official Python SDK (the Messages API)."""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import anthropic
import httpx2

from . import (
    DEEPSEEK_RETIRED,
    KEY_REFUSED,
    TIMED_OUT,
    Completion,
    CutOffError,
    ProviderError,
    ProviderTimeoutError,
    time_left,
)
from .clock import hooks, timeout
from .retry import REJECTED_BEFORE_WORK, RejectedError, with_retries
from .stream import OnText

DEEPSEEK_URL = "https://api.deepseek.com/anthropic"

# Claude models that take server-side refusal fallbacks: when the model
# declines (a safety classifier, sometimes wrongly on recruiting text), the
# API answers with another model in the same call instead of failing.
FALLBACK_MODELS = frozenset({"claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"})
FALLBACK_BETA = "server-side-fallback-2026-07-01"

# Claude thinks before answering (it cannot be switched off on the current
# models), and thinking counts against max_tokens: room is added so the
# answer itself is never cut short. Kept under the size the SDK allows
# without streaming.
THINKING_ROOM = 8000
MAX_TOKENS = 20000


@dataclass(frozen=True)
class Messages:
    provider: str  # "claude" or "deepseek"
    api_key: str = field(repr=False)
    model: str
    timeout_seconds: float = 90.0
    http_client: httpx2.Client | None = None  # tests
    sleep: Callable[[float], None] = time.sleep
    until: float | None = None  # when the answer must be in (clock.py)

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        return self._ask(system, user, max_tokens, None)

    def stream(self, system: str, user: str, *, max_tokens: int, on_text: OnText) -> Completion:
        """As complete, the text handed to on_text as it is written (stream.py)."""
        return self._ask(system, user, max_tokens, on_text)

    def _ask(self, system: str, user: str, max_tokens: int, on_text: OnText | None) -> Completion:
        deepseek = self.provider == "deepseek"
        model = DEEPSEEK_RETIRED.get(self.model, self.model) if deepseek else self.model
        http = self.http_client
        if http is None and self.until is not None:
            http = anthropic.DefaultHttpxClient(event_hooks=hooks(httpx2, self.until))
        client = anthropic.Anthropic(
            api_key=self.api_key,
            base_url=DEEPSEEK_URL if deepseek else None,
            timeout=self.timeout_seconds,
            max_retries=0,  # retries are ours: only when no work was done
            http_client=http,
        )
        params: dict[str, Any] = {"model": model, "messages": [{"role": "user", "content": user}]}
        if system:  # CV Studio sends some prompts alone, with no system prompt
            params["system"] = system
        if deepseek:
            # DeepSeek V4 thinks by default: slow (30-160 s seen by CV Studio)
            # and no better at these extraction tasks.
            params["max_tokens"] = max_tokens
            params["thinking"] = {"type": "disabled"}
        else:
            params["max_tokens"] = min(max_tokens + THINKING_ROOM, MAX_TOKENS)
        fallbacks = not deepseek and model in FALLBACK_MODELS
        api: Any = client.beta.messages if fallbacks else client.messages
        extra: dict[str, Any] = {"betas": [FALLBACK_BETA], "fallbacks": "default"} if fallbacks else {}

        def send() -> Any:
            limits = timeout(httpx2, time_left(self.timeout_seconds, self.until))
            try:
                if on_text is None:
                    return api.create(**params, **extra, timeout=limits)
                with api.stream(**params, **extra, timeout=limits) as stream:
                    for text in stream.text_stream:
                        on_text(text)
                    return stream.get_final_message()
            except anthropic.APIStatusError as exc:
                if exc.status_code < 400:  # an error event in a stream already answering (overloaded midway)
                    raise ProviderError("the AI provider stopped while answering") from exc
                if exc.status_code in REJECTED_BEFORE_WORK and not _no_credit(exc):
                    raise RejectedError(exc.response.headers.get("retry-after")) from exc
                raise _status_error(exc, model) from exc
            except anthropic.APIConnectionError as exc:  # the SDK's time-outs are one too
                if isinstance(exc.__cause__, (httpx2.ConnectError, httpx2.ConnectTimeout)):
                    # Nothing was sent.
                    raise RejectedError(error=ProviderError("the AI provider could not be reached")) from exc
                if isinstance(exc, anthropic.APITimeoutError):
                    raise ProviderTimeoutError(TIMED_OUT) from exc
                raise ProviderError("the AI provider could not be reached") from exc
            except httpx2.TimeoutException as exc:  # while reading a stream: not wrapped by the SDK
                raise ProviderTimeoutError(TIMED_OUT) from exc
            except (httpx2.HTTPError, anthropic.APIError) as exc:
                raise ProviderError("the AI provider stopped while answering") from exc

        # One client per request, closed after it: a worker must not keep a
        # connection pool open for every call it ever made.
        with client:
            message = with_retries(
                send,
                lambda: ProviderError(
                    "the AI provider is busy (rate limited or overloaded); try again in a minute"
                ),
                self.sleep,
                self.until,
            )
        if message.stop_reason == "refusal":
            raise ProviderError("the AI declined to answer this request")
        text = "".join(block.text for block in message.content if block.type == "text")
        usage = message.usage
        done = Completion(
            text=text.strip(),
            model=str(message.model or model),
            input_tokens=_input_tokens(usage),
            output_tokens=int(usage.output_tokens or 0),
        )
        if message.stop_reason == "max_tokens":
            raise CutOffError(done)
        return done


def _input_tokens(usage: Any) -> int:
    """The whole prompt: input_tokens leaves out the part read from or written
    to the prompt cache (DeepSeek caches every prompt it has seen), which
    counted too little of the AI's use (1.254.1)."""
    return sum(
        int(getattr(usage, name, 0) or 0)
        for name in ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")
    )


def _no_credit(exc: anthropic.APIStatusError) -> bool:
    body = str(exc.body or "").lower()
    return exc.status_code == 402 or any(
        w in body for w in ("credit balance", "insufficient balance", "insufficient_quota")
    )


def _status_error(exc: anthropic.APIStatusError, model: str) -> ProviderError:
    """A fixed message per kind of failure: the provider's own text can echo
    part of the key, so it is never passed on."""
    status = exc.status_code
    if status in (401, 403):
        return ProviderError(KEY_REFUSED)
    if _no_credit(exc):
        return ProviderError("the AI provider account has no credit left: top it up, or switch provider")
    if status == 404 or (status in (400, 422) and "model" in str(exc.body or "").lower()):
        return ProviderError(
            f"the AI provider does not offer the model {model!r}: change it in Settings > AI provider"
        )
    return ProviderError(f"the AI provider answered with HTTP {status}")
