"""Reads recorded calls in the AI worker while nobody else does.

On a server a program of its own reads them (HP_AI_SPEECH=apart:
call_reader.py). Is it not there, whatever the reason, the fast reader is
loaded here and reads them as on a laptop, each within seconds. Otherwise each
would wait for LEFT_SECONDS (dictation_slots.py) and then for Whisper, as they
did after 1.290.0, whose program did not start on a server.

Whether it is there is asked of the database: each of its readers holds a lock
for as long as it is connected (Queue.reads_calls)."""

from __future__ import annotations

import dataclasses
import functools
import logging
import threading
import time
from collections.abc import Callable

import psycopg

from .config import Config
from .dictation.parakeet import Parakeet
from .download import once_there
from .jobs import Deps
from .queue import Queue

log = logging.getLogger("hiringplug_ai.worker")

LOOK_SECONDS = 3.0
# Nobody has been there for so long: longer than the program takes to start
# again. Longer as the AI worker starts: the program starts with it then, and
# checks its models first.
AWAY_SECONDS, AT_START_SECONDS = 12.0, 60.0
# Kept for so long after its last recording once the program is back.
IDLE_SECONDS = 600.0
# An app that is away (an update restarts it) is asked for a recording for so long.
APP_SECONDS = 60.0


class Backup:
    """The fast reader here, and when it is needed: its slots take recordings
    only then (dictation_slots). So it is loaded only then, and it is let go
    once the program is back."""

    def __init__(
        self,
        fast: Parakeet,
        queue: Queue,
        stop: threading.Event,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.fast = fast
        self.needed = threading.Event()
        self._queue, self._stop, self._clock = queue, stop, clock
        self._seen = clock() + AT_START_SECONDS - AWAY_SECONDS

    def deps(self, deps: Deps) -> Deps:
        """What its slots read with. A recording is fetched with patience: one
        that failed is left to the program (run_slot's untaken), and that is away."""

        def fetched(url: str, max_bytes: int) -> bytes:
            return once_there(functools.partial(deps.download, url, max_bytes), APP_SECONDS, self._stop)

        return dataclasses.replace(deps, parakeet=lambda: self.fast, download=fetched)

    def watch(self) -> None:
        """Looks whether the program is there, until stop is set (a daemon thread)."""
        while not self._stop.wait(LOOK_SECONDS):
            self.look()
        self._queue.close()

    def look(self) -> None:
        try:
            there = self._queue.calls_are_read()
        except psycopg.Error:  # the database is away, for the program too
            self._queue.close()
            there = True
        if there:
            self._seen = self._clock()
            if self.needed.is_set():
                self.needed.clear()
                log.info("recorded calls are read by the program of their own again")
            self.fast.let_go_if_idle()
        elif not self.needed.is_set() and self._clock() - self._seen >= AWAY_SECONDS:
            if not self.fast.settled:
                log.warning("nobody reads recorded calls: the fast reader is loaded here")
                self.fast.warm()
                self.fast.check_again(self._stop)
            if self.fast.usable:
                self.needed.set()
                log.warning("recorded calls are read here until the program of their own is back")


def backup(config: Config, stop: threading.Event) -> Backup:
    """The backup of the program that reads recorded calls on this server."""
    fast = Parakeet(config.dictation_parakeet_dir, idle_seconds=IDLE_SECONDS)
    return Backup(fast, Queue(config.database_url, f"{config.worker_id}/dictation-backup"), stop)
