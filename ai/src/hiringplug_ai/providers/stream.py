"""Answers as they are written (1.243.0): a provider that can stream hands
each piece of text to `on_text` while the AI writes, so Bola can show and
say its first sentence seconds before the answer is done. The whole answer
(its text, model and tokens) is still returned at the end, exactly as
`complete` returns it, so everything after the call is unchanged. A provider
that cannot stream (a test's fake) just completes.
"""

from __future__ import annotations

import json
import time
from collections.abc import Callable, Iterable, Iterator
from typing import Any, Protocol

from . import TIMED_OUT, Completion, Provider, ProviderError, ProviderTimeoutError

OnText = Callable[[str], None]


class Streams(Protocol):
    def stream(self, system: str, user: str, *, max_tokens: int, on_text: OnText) -> Completion: ...


def complete_streaming(
    provider: Provider, system: str, user: str, *, max_tokens: int, on_text: OnText
) -> Completion:
    """The answer, its text handed to on_text as it comes when the provider streams."""
    stream = getattr(provider, "stream", None)
    if callable(stream):
        done: Completion = stream(system, user, max_tokens=max_tokens, on_text=on_text)
        return done
    return provider.complete(system, user, max_tokens=max_tokens)


def events(lines: Iterable[str]) -> Iterator[str]:
    """The data of each server-sent event (data lines joined; comments and other fields skipped)."""
    data: list[str] = []
    for line in lines:
        if line == "":
            if data:
                yield "\n".join(data)
                data = []
            continue
        if line.startswith("data:"):
            data.append(line[5:].removeprefix(" "))
    if data:
        yield "\n".join(data)


DONE = "[DONE]"


def _parsed(data: str, deadline: float) -> dict[str, Any] | None:
    """One event's data as JSON (None if no object); past the deadline the provider is too slow."""
    if time.monotonic() > deadline:
        raise ProviderTimeoutError(TIMED_OUT)
    try:
        event = json.loads(data)
    except ValueError as exc:
        raise ProviderError("the AI provider's answer could not be read") from exc
    return event if isinstance(event, dict) else None


def json_events(lines: Iterable[str], deadline: float) -> Iterator[dict[str, Any]]:
    """Each event's data as JSON, until [DONE]; past the deadline the provider is too slow."""
    for data in events(lines):
        if data.strip() == DONE:
            return
        event = _parsed(data, deadline)
        if event is not None:
            yield event


def chat_chunks(
    lines: Iterable[str], on_text: OnText, deadline: float
) -> tuple[str, str, dict[str, Any], str]:
    """An OpenAI-style chat stream read: its text, model, usage and why it
    ended. A stream that stops before saying it is done (no finish reason,
    no [DONE]) broke off: its text is no whole answer."""
    text: list[str] = []
    model = finish = ""
    usage: dict[str, Any] = {}
    done = False
    for data in events(lines):
        if data.strip() == DONE:
            done = True
            break
        chunk = _parsed(data, deadline)
        if chunk is None:
            continue
        if chunk.get("error"):
            raise ProviderError("the AI provider stopped while answering")
        model = str(chunk.get("model") or model)
        usage = chunk.get("usage") or usage
        for choice in chunk.get("choices") or []:
            piece = (choice.get("delta") or {}).get("content")
            if piece:
                text.append(str(piece))
                on_text(str(piece))
            finish = str(choice.get("finish_reason") or finish)
    if not done and not finish:
        raise ProviderError("the AI provider stopped while answering")
    return "".join(text), model, usage, finish
