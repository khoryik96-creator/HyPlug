"""Sending a paid request again only when the provider did no work."""

from __future__ import annotations

import itertools
import random
import time
from collections.abc import Callable

# 429: rate limited; 529 and 503 (DeepSeek's): overloaded. Each says the
# model did not run, so another try cannot bill twice. A 500, or a timeout
# after sending, may have run it: never sent again (CV Studio's rule).
REJECTED_BEFORE_WORK = frozenset({429, 503, 529})

# How long a request someone waits for (it has an `until`: the lane's) waits
# for its turn, in seconds: its pauses together. Twenty calls that end at once
# are more than a provider may take at once, and one turned away for good is
# sorted by rules instead of the AI.
PATIENCE = 60.0
# Any other is tried so many times in all: it holds one of the few general
# slots, and while the provider is down the CVs behind it would wait as well.
TRIES = 3


class RejectedError(Exception):
    """The provider did no work: it turned the request away, or no connection to it was made."""

    def __init__(self, retry_after: str | None = None, error: Exception | None = None) -> None:
        super().__init__("rejected before work")
        self.retry_after = retry_after
        self.error = error  # what to raise once it is not tried again (None: on_give_up's)


def delay(retry_after: str | None, attempt: int) -> float:
    """Retry-After when given (1-30 s), else about 0.5 s, 1 s, 2 s... up to 8,
    each a little shorter or longer: those turned away together do not all
    come back together."""
    try:
        return float(max(1, min(30, int(str(retry_after).strip()))))
    except (TypeError, ValueError):
        return min(8.0, 0.5 * 2.0**attempt) * random.uniform(0.5, 1.5)  # noqa: S311 - no secret


def with_retries[T](
    send: Callable[[], T],
    on_give_up: Callable[[], Exception],
    sleep: Callable[[float], None] = time.sleep,
    until: float | None = None,
) -> T:
    """What `send` returns: sent again after a pause each time it was turned
    away, TRIES times in all; with a time by which the answer must be in
    (`until`, a time.monotonic()), until the pauses would pass PATIENCE, or the
    next one that time."""
    waited = 0.0
    for attempt in itertools.count():
        try:
            return send()
        except RejectedError as exc:
            pause = delay(exc.retry_after, attempt)
            waited += pause
            if until is None:
                over = attempt + 1 >= TRIES
            else:
                over = waited > PATIENCE or time.monotonic() + pause > until
            if over:
                raise (exc.error or on_give_up()) from exc
        sleep(pause)
    raise AssertionError("unreachable")
