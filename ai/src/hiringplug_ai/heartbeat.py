"""Says every half minute that the AI worker runs, and which version of
HyPlug it runs, through server_process_seen(): Settings > System shows an AI
worker that stopped, or one still on the old version after an update. The
reader of recorded calls (speech_worker.py) says so in a name of its own. Each
instance (a replica: its host and process id) reports on its own. A report
that fails is logged and tried at the next beat.

The version is read afresh at every beat: in Docker from HP_AI_VERSION_FILE,
which bootstrap writes at every deploy (a shared volume), because an update
that leaves the AI worker's code as it was neither rebuilds nor restarts it
(its image carries no version: deploy/ai.Dockerfile); in a checkout, its
VERSION file."""

from __future__ import annotations

import contextlib
import logging
import os
import re
import socket
import threading
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import psycopg

log = logging.getLogger(__name__)

NAME = "ai-worker"
SPEECH = "speech"  # the reader of recorded calls (heartbeat.go names both)
EVERY = 30.0  # seconds

_PLAIN = re.compile(r"^\d+\.\d+\.\d+$")


def instance() -> str:
    """Names this process among other AI workers: its host and process id."""
    return f"{socket.gethostname()}/{os.getpid()}"


def version(start: Path | None = None, env: Mapping[str, str] | None = None) -> str:
    """The version deployed (HP_AI_VERSION_FILE, written by bootstrap), else
    the VERSION file nearest above start (this package: a checkout's);
    "unknown" when there is none."""
    shared = (os.environ if env is None else env).get("HP_AI_VERSION_FILE", "").strip()
    if shared:
        try:
            text = Path(shared).read_text(encoding="utf-8").strip()
        except OSError:
            text = ""
        if _PLAIN.match(text):
            return text
    here = (start or Path(__file__)).resolve()
    for folder in [here, *here.parents]:
        candidate = folder / "VERSION"
        try:
            text = candidate.read_text(encoding="utf-8").strip()
        except OSError:
            continue
        if _PLAIN.match(text):
            return text
    return "unknown"


class Heartbeat:
    """Reports that this process runs; keeps one connection between beats."""

    def __init__(
        self,
        database_url: str,
        running_version: str | Callable[[], str],
        *,
        connect: Callable[[str], Any] = psycopg.connect,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        name: str | None = None,
        program: str = NAME,
    ) -> None:
        self._url = database_url
        # Read at every beat when given as a function: the AI worker outlives updates that leave it as it was.
        self._version = running_version if callable(running_version) else lambda: running_version
        self._instance = name or instance()
        self._program = program
        self._connect = connect
        self._started = now()
        self._conn: Any = None

    def beat(self) -> bool:
        """Reports once; False (logged) when the database could not be told."""
        try:
            if self._conn is None:
                self._conn = self._connect(self._url)
                self._conn.autocommit = True
            self._conn.execute(
                "SELECT server_process_seen(%s, %s, %s, %s)",
                (self._program, self._instance, self._version(), self._started),
            )
        except psycopg.Error:
            conn, self._conn = self._conn, None
            if conn is not None:
                with contextlib.suppress(psycopg.Error):
                    conn.close()
            log.warning("could not report that this program (%s) runs", self._program, exc_info=True)
            return False
        return True

    def run(self, stop: threading.Event, every: float = EVERY) -> None:
        """Reports at once and then every `every` seconds until stop is set."""
        self.beat()
        while not stop.wait(every):
            self.beat()
