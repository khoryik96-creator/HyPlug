"""Reads recorded calls, and nothing else (speech_worker.py starts it).

The parent (readers.Family) checks and loads the fast reader
(dictation/parakeet.py) and forks as many children as recordings are read at
the same time (readers.readings). Each child claims dictation.transcribe jobs,
fetches the recording, reads it and hands the words in, by the same code the
AI worker does it with (worker.process, jobs/dictation_transcribe.py). What it
is unsure of goes on to Whisper, in the AI worker. One child more says every
half minute that the program runs (Settings > System).

Nobody waits long for what goes wrong. A child that crashes or hangs costs the
one recording it reads: the next child of its name gives that back at once and
reads it again. Twice in vain, it is only opened here and Whisper reads it; one
that ends a child as it is opened never reaches the AI worker, with all that
one has in hand. While the database or the app is away (an update), the words
in hand are kept and handed in when it is back. Told to stop, each child
finishes what it reads. What was said is never logged."""

from __future__ import annotations

import contextlib
import dataclasses
import functools
import logging
import os
import socket
import sys
import threading
import time
from collections.abc import Callable, Sequence
from ctypes import Array
from pathlib import Path
from typing import Any

import httpx
import psycopg

from . import heartbeat, logs, memory, readers
from .config import Config, ConfigError, load_config
from .contracts import JobKind
from .dictation import parakeet, parakeet_check, remember
from .dictation.audio import SAMPLE_RATE
from .dictation.cpp import cpus
from .dictation.parakeet import FastReader, Heard, LeftToWhisper
from .download import download, once_there
from .extraction import DEFAULT_LIMITS
from .jobs import Deps
from .queue import AI_QUEUE, ClaimedJob, FollowUp, Queue
from .worker import process

log = logging.getLogger(__name__)

KINDS = [JobKind.dictation_transcribe.value]
# Short, and renewed often: what a killed container had in hand waits no
# longer than this for another to take it.
LEASE_SECONDS = 20
RENEW_SECONDS = 5.0
# An app or a database that is away is asked again this often, for so long.
FETCH_AGAIN_SECONDS, HAND_IN_AGAIN_SECONDS = 0.5, 0.25
AWAY_SECONDS = 60.0
FETCH_TIMEOUT_SECONDS = 10.0
# From this attempt on a recording is only opened here, and read by Whisper.
OPENED_ONLY_FROM = 3
# The memory a child read with is kept for its next recording (memory.py), and
# given back when none has come for so long.
MEMORY_KEPT_SECONDS = 300.0
# A small model could not be loaded (no memory just then): asked for again so
# long after each time. Nothing is read meanwhile.
SMALL_ONES_AGAIN_SECONDS = (2.0, 5.0, 10.0)

# What the file that says "ready" holds: who reads the calls. The fast reader;
# Whisper for all, as the setting says (or the image has no other); Whisper, as
# the fast one reads wrong here (an update does not take that for the better).
FAST, OFF, WRONG = "parakeet", "off", "whisper"


class CallQueue(Queue):
    """The queue for a program that goes on through a restart of the database:
    a renewal that does not reach it is left for the next one (it asks who
    holds the job, not how late it is), and the words in hand are handed in
    for up to AWAY_SECONDS. Only "no longer yours" ends a reading."""

    def __init__(self, conninfo: str, worker_id: str, line: readers.Line, stop: threading.Event) -> None:
        super().__init__(conninfo, worker_id)
        self._line, self._stop = line, stop

    def _connection(self) -> psycopg.Connection[Any]:
        new = self._conn is None or self._conn.closed
        conn = super()._connection()
        if new:
            conn.execute(f"LISTEN job_{AI_QUEUE}")  # a constant, never user input
            self.reads_calls()  # or the AI worker would (dictation_backup.py)
        return conn

    def wait_for_work(self, timeout: float) -> None:
        """Listens on the connection it claims with: one for each child, not two."""
        for _ in self._connection().notifies(timeout=timeout, stop_after=1):
            pass

    def extend(self, job: ClaimedJob, lease_seconds: int) -> None:
        try:
            super().extend(job, lease_seconds)
        except psycopg.OperationalError:
            log.warning("a lease was not renewed: the database is away", exc_info=True)
            self.close()

    def complete(self, job: ClaimedJob, follow_ups: list[FollowUp]) -> None:
        self._line.rests()
        until, said = time.monotonic() + AWAY_SECONDS, False
        while True:
            try:
                super().complete(job, follow_ups)
            except psycopg.OperationalError:
                if time.monotonic() >= until:
                    raise
                if not said:
                    log.warning("the words are kept until the database is back", exc_info=True)
                said = True
                self.close()
                time.sleep(HAND_IN_AGAIN_SECONDS)
            else:
                return

    def fail(self, job: ClaimedJob, error: str) -> str:
        """While the program stops, what fails (an app that is away) is given
        back as if never taken: whoever takes over has it at once."""
        self._line.rests()
        if self._stop.is_set() and self.give_back(job):
            return "given back"
        return super().fail(job, error)


class Fetch:
    """Fetches recordings over one connection kept open, and asks an app that
    is away again. Not once the program stops: an update starts the app only
    when every old container has ended, so waiting for it here would keep all
    of HyPlug away meanwhile."""

    def __init__(self, line: readers.Line, stop: threading.Event) -> None:
        self._line, self._stop = line, stop
        self._client = httpx.Client()

    def __call__(self, url: str, max_bytes: int) -> bytes:
        fetch = functools.partial(download, url, max_bytes, FETCH_TIMEOUT_SECONDS, self._client)
        data = once_there(fetch, AWAY_SECONDS, self._stop, FETCH_AGAIN_SECONDS)
        self._line.reads()  # watched from here on: opening a damaged one may hang too
        return data


class Watched:
    """The fast reader, with what it reads told to the parent."""

    def __init__(self, reader: FastReader, line: readers.Line) -> None:
        self._reader, self._line = reader, line

    @property
    def usable(self) -> bool:
        return self._reader.usable

    def reads(self, language: str) -> bool:
        return self._reader.reads(language)

    def read(
        self, audio: Any, began: Any = lambda: None, names: Sequence[str] = (), language: str = "en"
    ) -> Heard:
        self._line.reads(len(audio) / SAMPLE_RATE)
        try:
            return self._reader.read(audio, began, names, language)
        finally:
            self._line.rests()


class OnlyOpens:
    """Stands in for the reader where Whisper is to read. The recording is
    fetched and opened here first all the same: one that crashes the decoder
    then costs this child, not the AI worker with all that it has in hand."""

    usable = True

    def __init__(self, why: str) -> None:
        self._why = why

    def reads(self, language: str) -> bool:
        return True

    def read(
        self, audio: Any, began: Any = lambda: None, names: Sequence[str] = (), language: str = "en"
    ) -> Heard:
        raise LeftToWhisper(self._why)


def child(
    fast: FastReader, config: Config, worker_id: str, line: readers.Line, stop: threading.Event
) -> None:
    """One reader of calls, until told to stop, or its reader has broken
    several times in a row (parakeet.FAILURES: the next child begins afresh)."""
    _easily_spared()
    memory.keep()
    queue = CallQueue(config.database_url, worker_id, line, stop)
    reader = Watched(fast, line)
    deps = Deps(
        download=Fetch(line, stop),
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=config.max_download_bytes,
        renew_every=RENEW_SECONDS,
        whisper_elsewhere=True,
        parakeet=lambda: reader,
    )
    opens = dataclasses.replace(deps, parakeet=lambda: OnlyOpens("read here twice in vain"))
    # Nothing is in its hands: what its name still holds is somebody's who is
    # gone, or was lost with a connection.
    empty_handed, away = True, False
    last_read: float | None = None  # when it began on the recording whose memory it keeps
    while not stop.is_set() and reader.usable:
        line.rests()
        try:
            if empty_handed:
                _release(queue)
                empty_handed = False
                line.ready = 1.0
            job = queue.claim_kinds(LEASE_SECONDS, KINDS)
            away = False
            if job is None:
                queue.wait_for_work(config.poll_seconds)
                if last_read is not None and time.monotonic() - last_read > MEMORY_KEPT_SECONDS:
                    memory.give_back()
                    last_read = None
                continue
            last_read = time.monotonic()
            process(queue, job, opens if job.attempts >= OPENED_ONLY_FROM else deps, LEASE_SECONDS)
        except psycopg.OperationalError:
            if not away:
                log.warning("database unavailable; asked again until it is back", exc_info=True)
            queue.close()
            empty_handed = away = True
            stop.wait(FETCH_AGAIN_SECONDS)
    queue.close()


def _release(queue: Queue) -> None:
    try:
        n = queue.release()
    except psycopg.errors.UndefinedFunction:
        return  # beside an older version of the database, before an update has brought it up
    if n:
        log.warning("%d recordings of a reader that ended are read again", n)


def _easily_spared() -> None:
    """When the server runs out of memory, a child here ends before its database does."""
    with contextlib.suppress(OSError):  # not allowed: as it is
        Path("/proc/self/oom_score_adj").write_text("500", encoding="utf-8")


def clerk(config: Config, host: str, line: readers.Line, stop: threading.Event) -> None:
    """Says every half minute that the program runs (the parent has no connection)."""
    line.ready = 1.0
    beat = heartbeat.Heartbeat(
        config.database_url, heartbeat.version, name=host, program=heartbeat.SPEECH
    )  # the version read at every beat
    beat.run(stop)


def loaded(config: Config, spare: Callable[[], int] = lambda: 0) -> tuple[FastReader, str]:
    """What the children read with, checked and loaded, and what the ready
    file says of it. spare: how many threads more the one that asks may read
    with. Exits when the check did not finish (a busy server), or the English
    model read right but could not be loaded (no memory just then): it is
    started again, and tries again, where else Whisper would read all from now
    on. The small ones, which read Malay and Chinese, are asked for again a
    few times, then done without: English comes first."""
    folder = config.dictation_parakeet_dir
    if not config.dictation_parakeet or not parakeet.installed(folder):
        log.info("the fast reader is off or not installed (%s): Whisper reads all", folder)
        return OnlyOpens("the fast reader is off"), OFF
    checked = remember.fast_check(parakeet_check.check_alone, config.state_dir)
    fast = parakeet.alone(folder, checked=checked, spare=spare)
    fast.warm()
    for seconds in SMALL_ONES_AGAIN_SECONDS:
        if not fast.usable or fast.whole:
            break
        time.sleep(seconds)
        fast.warm()  # loads what is missing
    if not fast.settled or (fast.reads_right and not fast.usable):
        log.error(
            "the fast reader's check did not finish, or it could not be loaded: tried again from the start"
        )
        sys.exit(1)
    return (fast, FAST) if fast.usable else (OnlyOpens("the fast reader reads wrong here"), WRONG)


def say_ready(ready_file: Path, says: str) -> None:
    """The file is whole from the moment it is there: who waits for it (an
    update of the server) reads at once who reads the calls."""
    new = ready_file.with_name(ready_file.name + ".new")
    new.write_text(says, encoding="utf-8")
    new.replace(ready_file)


def serve(config: Config, fast: FastReader, says: str, ready_file: Path, lines: Array[readers.Line]) -> None:
    """Reads calls until told to stop: a child for each line of the board, the
    last of them the clerk. ready_file says who reads, from when each has
    begun to ask for work."""
    host = socket.gethostname()
    readings = len(lines) - 1
    children = [
        readers.Child(name, lines[i], functools.partial(child, fast, config, f"py:{host}:{name}"))
        for i, name in enumerate(f"speech-{n + 1}" for n in range(readings))
    ]
    children.append(readers.Child("clerk", lines[readings], functools.partial(clerk, config, host)))

    def ready(yes: bool) -> None:
        if yes:
            say_ready(ready_file, says)
            log.info("calls are read here", extra={"readings": readings, "reader": says})
        else:
            ready_file.unlink(missing_ok=True)
            log.info("told to stop: what is being read is finished")

    readers.Family(children, ready).run()
    log.info("stopped")


def run(ready_file: Path) -> None:
    try:
        config = load_config(os.environ)
    except ConfigError as exc:
        print(f"speech: {exc}", file=sys.stderr)  # logging is not configured yet
        sys.exit(1)
    logs.configure(config.log_level, "speech")
    readings = readers.readings(cpus())
    lines = readers.board(readings + 1)
    fast, says = loaded(config, functools.partial(readers.spare, lines, readings))
    serve(config, fast, says, ready_file, lines)
