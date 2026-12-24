"""How long a request to an AI provider may take.

httpx counts each wait for a piece of the answer on its own, so a provider
that sends a blank line now and then never passes its limit, and DeepSeek
does just that while a request waits for its turn, for up to ten minutes. An
answer someone waits for has a time by which it must be in (`until`, a
time.monotonic()): one still coming in then did not come in time.
"""

from __future__ import annotations

import time
from collections.abc import Callable, Iterator
from types import ModuleType
from typing import Any

import httpx

# How long making the connection may take, in seconds: a provider that runs
# answers well within one, and one that never does is tried again (retry.py)
# while the job's lease lasts.
CONNECT = 10.0


def timeout(lib: ModuleType, seconds: float) -> Any:
    """The limits of one try, for httpx or httpx2 (the Anthropic SDK's)."""
    return lib.Timeout(seconds, connect=min(CONNECT, seconds))


def client_for(seconds: float, until: float | None, transport: httpx.BaseTransport | None) -> httpx.Client:
    """The client of one try, which may take `seconds` and ends at `until`."""
    return httpx.Client(
        timeout=timeout(httpx, seconds),
        transport=transport,
        follow_redirects=False,
        event_hooks=hooks(httpx, until),
    )


def hooks(lib: ModuleType, until: float | None) -> dict[str, list[Callable[[Any], None]]]:
    """A client's event hooks that end an answer still coming in at `until` (None: no hooks)."""
    if until is None:
        return {}
    end: float = until
    stream: Any = lib.SyncByteStream  # what httpx wants an answer's body to be

    class Timed(stream):  # type: ignore[misc]
        """The answer's bytes, the clock looked at with every piece, a blank line too."""

        def __init__(self, inner: Any) -> None:
            self.inner = inner

        def __iter__(self) -> Iterator[bytes]:
            for piece in self.inner:
                if time.monotonic() > end:
                    raise lib.ReadTimeout("the whole answer took too long")
                yield piece

        def close(self) -> None:
            self.inner.close()

    def watch(response: Any) -> None:
        response.stream = Timed(response.stream)

    return {"response": [watch]}
