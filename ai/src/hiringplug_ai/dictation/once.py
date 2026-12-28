"""Work done once, by whichever thread comes to it first."""

from __future__ import annotations

import contextlib
import threading
from collections.abc import Callable


class Stopped(Exception):  # noqa: N818 # no error: nobody needed what it would have given
    """The work was ended before it was done."""


class Once[T]:
    """Calling it gives what the work gave; who asks while it is done waits
    for it. A thread may begin it early, before anybody is known to need it:
    stopped then, it is done all the same if it is asked for."""

    def __init__(self, work: Callable[[], T]) -> None:
        self._work, self._lock = work, threading.Lock()
        self._gave: list[T] = []

    def begin(self) -> None:
        with self._lock:
            if not self._gave:
                with contextlib.suppress(Stopped):
                    self._gave.append(self._work())

    def __call__(self) -> T:
        while not self._gave:
            self.begin()
        return self._gave[0]
