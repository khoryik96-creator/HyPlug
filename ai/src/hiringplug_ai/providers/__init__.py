"""The AI providers, behind one small interface (`complete`).

- `connect` builds the provider a company chose in Settings > AI provider
  (DeepSeek, Claude, ChatGPT or Qwen, with its own sealed key), following CV
  Studio's provider layer: Claude and DeepSeek through the Anthropic Messages
  API (DeepSeek's Anthropic-compatible endpoint, thinking off), ChatGPT
  through OpenAI's Responses API, Qwen through Alibaba Cloud Model Studio's
  OpenAI-compatible chat API.
- `OpenAICompatible` is the server's own provider (HP_AI_*): the OpenAI-style
  chat API of DeepSeek, a host running its open model, or your own server.
  On DeepSeek's own API thinking is off, as through its Anthropic endpoint:
  DeepSeek V4 thinks by default, and its thinking counted against the answer's
  tokens until nothing was left for the answer (1.254.1). An answer cut off at
  its length comes back marked (`cut_off`): enough for a job that reads its
  first number, not for one that reads JSON.

A paid request is sent again only when the provider did no work: it said so
(429 rate limit, 503 or 529 overloaded), or no connection to it was made
(retry.py). Anything else might bill twice. Keys are never logged, and
provider error texts (which can echo part of a key) are never passed on:
users see fixed messages.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Protocol
from urllib.parse import urlsplit

import httpx

from ..contracts import AiAccess, AiProviderName
from ..keys import SealedKeyError, open_key
from .clock import client_for
from .retry import REJECTED_BEFORE_WORK, RejectedError, with_retries


@dataclass(frozen=True)
class Completion:
    text: str
    model: str
    input_tokens: int
    output_tokens: int
    cut_off: bool = False  # it ran past the length allowed: only its start is here


class ProviderError(RuntimeError):
    """The provider did not answer; the message is safe to show users."""


class CutOffError(ProviderError):
    """The answer ran past the length allowed. The provider did answer, and charged for it: what it
    spent is counted (`done`), and it is no outage."""

    def __init__(self, done: Completion) -> None:
        super().__init__(CUT_OFF)
        self.done = done


class ProviderTimeoutError(ProviderError):
    """The provider did not answer in time: it may still have run the
    request, and billed it (its tokens are estimated: ProviderLog)."""


TIMED_OUT = "the AI provider did not answer in time"
CUT_OFF = "the AI's answer was cut off (it ran past the length allowed)"


def time_left(timeout_seconds: float, until: float | None) -> float:
    """The seconds a try may take: timeout_seconds, and never past `until`
    (when the answer must be in, a time.monotonic(); clock.py)."""
    if until is None:
        return timeout_seconds
    left = until - time.monotonic()
    if left <= 0:
        raise ProviderTimeoutError(TIMED_OUT)
    return min(timeout_seconds, left)


# A provider refused the key a company saved (Claude, DeepSeek, ChatGPT, Qwen):
# the same words wherever the AI is used, which the app turns into a link to
# the page where it is fixed, and a recruiter learns who can fix it. The
# provider is not named here (the notice numbers them, 1.148.0).
KEY_REFUSED = "your company's AI key was refused (an owner or admin can fix it in Settings > AI provider)"

# In every prompt whose answer a recruiter reads (or sends on): what comes
# back never says which AI wrote it, the owner's call (1.148.0).
UNNAMED = "Never say which AI model or company you are, and never name the AI that wrote the answer."


class Provider(Protocol):
    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion: ...


# What a server of one's own (vLLM, Ollama, a proxy) may answer when it
# cannot stream, or does not know stream_options: the answer is asked for
# whole instead (it did no work, so nothing is billed twice).
NO_STREAMING = frozenset({400, 404, 405, 422, 501})

# DeepSeek's own API, where thinking is switched off: no other server is sent
# the switch (an OpenAI-style server of one's own may refuse a field it does
# not know).
DEEPSEEK_HOSTS = frozenset({"api.deepseek.com"})

# DeepSeek renamed its fast model: it still takes the older names, but only
# for now (1.261.10). A company's saved setting and HP_AI_MODEL may have one, so
# the new name is sent for them, or every AI feature would stop that day.
DEEPSEEK_RETIRED = dict.fromkeys(
    ("deepseek-v4-flash", "deepseek-v4-flash-vision-exp", "deepseek-chat", "deepseek-reasoner"),
    "deepseek-flash",
)


@dataclass(frozen=True)
class OpenAICompatible:
    base_url: str  # e.g. https://api.deepseek.com/v1
    api_key: str
    model: str
    timeout_seconds: float = 90.0
    transport: httpx.BaseTransport | None = None  # tests
    sleep: Callable[[float], None] = time.sleep
    until: float | None = None  # when the answer must be in (clock.py)

    def body(self, system: str, user: str, max_tokens: int, *, stream: bool) -> dict[str, Any]:
        """The chat request: on DeepSeek's own API thinking off, and its model by its name now."""
        body: dict[str, Any] = {
            "model": self.model,
            # No system message when there is none (CV Studio sends some prompts alone).
            "messages": ([{"role": "system", "content": system}] if system else [])
            + [{"role": "user", "content": user}],
            "max_tokens": max_tokens,
            "temperature": 0.2,
            "stream": stream,
        }
        if stream:
            body["stream_options"] = {"include_usage": True}
        if (urlsplit(self.base_url).hostname or "").lower() in DEEPSEEK_HOSTS:
            body["thinking"] = {"type": "disabled"}
            body["model"] = DEEPSEEK_RETIRED.get(self.model, self.model)
        return body

    def _request(self, body: dict[str, Any]) -> dict[str, Any]:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return {"url": self.base_url.rstrip("/") + "/chat/completions", "json": body, "headers": headers}

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        request = self._request(self.body(system, user, max_tokens, stream=False))

        def send() -> httpx.Response:
            try:
                seconds = time_left(self.timeout_seconds, self.until)
                with client_for(seconds, self.until, self.transport) as client:
                    response = client.post(**request)
            except (httpx.ConnectError, httpx.ConnectTimeout) as exc:  # nothing was sent
                raise RejectedError(error=ProviderError("the AI provider could not be reached")) from exc
            except httpx.TimeoutException as exc:
                raise ProviderTimeoutError(TIMED_OUT) from exc
            except httpx.HTTPError as exc:
                raise ProviderError("the AI provider could not be reached") from exc
            _taken(response)
            return response

        return self._read(with_retries(send, _busy, self.sleep, self.until))

    def _read(self, response: httpx.Response) -> Completion:
        """A whole chat answer (JSON) read."""
        try:
            data = response.json()
            choice = data["choices"][0]
            text = choice["message"]["content"]
            usage = data.get("usage") or {}
            return Completion(
                text=str(text or "").strip(),
                model=str(data.get("model") or self.model),
                input_tokens=int(usage.get("prompt_tokens") or 0),
                output_tokens=int(usage.get("completion_tokens") or 0),
                cut_off=choice.get("finish_reason") == "length",
            )
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise ProviderError("the AI provider's answer could not be read") from exc

    def stream(
        self, system: str, user: str, *, max_tokens: int, on_text: Callable[[str], None]
    ) -> Completion:
        """As complete, the text handed to on_text as it is written (stream.py)."""
        from .stream import chat_chunks  # noqa: PLC0415 - stream.py imports this module

        request = self._request(self.body(system, user, max_tokens, stream=True))

        def send() -> Completion | None:
            seconds = time_left(self.timeout_seconds, self.until)
            deadline = time.monotonic() + seconds  # each try its own, after any wait
            try:
                with (
                    client_for(seconds, self.until, self.transport) as client,
                    client.stream("POST", **request) as response,
                ):
                    if response.status_code in NO_STREAMING:
                        return None  # a server of one's own that does not stream
                    _taken(response)
                    if "event-stream" not in response.headers.get("content-type", ""):
                        response.read()  # it answered whole, as if not asked to stream
                        return self._read(response)
                    text, model, usage, finish = chat_chunks(response.iter_lines(), on_text, deadline)
            except (httpx.ConnectError, httpx.ConnectTimeout) as exc:  # nothing was sent
                raise RejectedError(error=ProviderError("the AI provider could not be reached")) from exc
            except httpx.TimeoutException as exc:
                raise ProviderTimeoutError(TIMED_OUT) from exc
            except httpx.HTTPError as exc:
                raise ProviderError("the AI provider could not be reached") from exc
            return Completion(
                text=text.strip(),
                model=model or self.model,
                input_tokens=int(usage.get("prompt_tokens") or 0),
                output_tokens=int(usage.get("completion_tokens") or 0),
                cut_off=finish == "length",
            )

        done = with_retries(send, _busy, self.sleep, self.until)
        if done is None:  # not streamed, and no work done: asked for the whole answer
            return self.complete(system, user, max_tokens=max_tokens)
        return done


def _taken(response: httpx.Response) -> None:
    """Raises why, when the server's own provider did not take the request."""
    if response.status_code in REJECTED_BEFORE_WORK:
        raise RejectedError(response.headers.get("retry-after"))
    if response.status_code in (httpx.codes.UNAUTHORIZED, httpx.codes.FORBIDDEN):
        raise ProviderError("the AI provider refused the API key (check HP_AI_PROVIDER_KEY)")
    if response.status_code != httpx.codes.OK:
        raise ProviderError(f"the AI provider answered with HTTP {response.status_code}")


def _busy() -> ProviderError:
    return ProviderError("the AI provider is busy (rate limited or overloaded); try again in a minute")


def connect(access: AiAccess, secret: str, timeout_seconds: float) -> Provider:
    """The provider a company chose, with its key opened."""
    from .messages import Messages  # noqa: PLC0415 - keeps the SDK out of the env-only path
    from .qwen import Qwen  # noqa: PLC0415
    from .responses import Responses  # noqa: PLC0415

    try:
        key = open_key(access.sealedKey, access.provider.value, secret)
    except SealedKeyError as exc:
        raise ProviderError(str(exc)) from exc
    if access.provider == AiProviderName.openai:
        return Responses(key, access.model, timeout_seconds)
    if access.provider == AiProviderName.qwen:
        return Qwen(key, access.model, timeout_seconds)
    return Messages(access.provider.value, key, access.model, timeout_seconds)
