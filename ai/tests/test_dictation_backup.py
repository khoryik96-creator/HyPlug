"""Recorded calls read in the AI worker while the program that reads them on a
server is away (dictation_backup.py)."""

from __future__ import annotations

import threading
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import psycopg
import pytest

from hiringplug_ai import dictation_backup, dictation_slots, worker
from hiringplug_ai.config import load_config
from hiringplug_ai.contracts import JobKind
from hiringplug_ai.dictation_backup import AT_START_SECONDS, AWAY_SECONDS, Backup
from hiringplug_ai.download import download
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import WHISPER_KINDS, Deps
from hiringplug_ai.queue import ClaimedJob, Queue

from . import speech_program as program
from .test_dictation_apart import APART
from .test_queue_db import database  # noqa: F401 # the fixture
from .test_speech_worker import Calls, calls, files, pytestmark  # noqa: F401 # the fixtures; Linux, a database


class Fast(program.StandIn):
    """The fast reader, whose check (warm) ends as told."""

    def __init__(self, folder: Path, *checks: bool | None) -> None:
        super().__init__(folder)
        self.settled, self.checks, self.warmed = False, list(checks or (True,)), 0
        self.let_go = 0

    def warm(self) -> None:
        self.warmed += 1
        right = self.checks.pop(0)
        self.usable, self.settled = right is True, right is not None

    def check_again(self, _stop: threading.Event) -> None:
        while not self.settled:
            self.warm()

    def let_go_if_idle(self) -> bool:
        self.let_go += 1
        return True


class Seen:
    """Whether the program is there: True, False, or the database is away."""

    there: bool | None = True

    def calls_are_read(self) -> bool:
        if self.there is None:
            raise psycopg.OperationalError("the database is away")
        return self.there

    def close(self) -> None: ...


def looking(fast: Fast) -> tuple[Backup, Seen, list[float]]:
    seen, clock = Seen(), [100.0]
    queue: Any = seen
    reader: Any = fast
    return Backup(reader, queue, threading.Event(), clock=lambda: clock[0]), seen, clock


def test_the_fast_reader_is_loaded_here_only_while_nobody_reads_calls(tmp_path: Path) -> None:
    fast = Fast(tmp_path)
    backup, seen, clock = looking(fast)
    # Both start at the same time, and the program checks its models first.
    seen.there = False
    clock[0] += AT_START_SECONDS - 1
    backup.look()
    assert (backup.needed.is_set(), fast.warmed) == (False, 0)
    clock[0] += 1
    backup.look()
    backup.look()
    assert (backup.needed.is_set(), fast.warmed, fast.let_go) == (True, 1, 0), "kept while it is needed"
    seen.there = True
    backup.look()
    assert (backup.needed.is_set(), fast.let_go) == (False, 1)
    # Away again: a moment is let pass, for it to start again. Checked once.
    seen.there = False
    clock[0] += AWAY_SECONDS - 1
    backup.look()
    assert not backup.needed.is_set()
    clock[0] += 1
    backup.look()
    assert (backup.needed.is_set(), fast.warmed) == (True, 1)


def test_a_database_that_is_away_says_nothing_of_the_program(tmp_path: Path) -> None:
    fast = Fast(tmp_path)
    backup, seen, clock = looking(fast)
    seen.there = None
    clock[0] += 600
    backup.look()
    seen.there = False
    clock[0] += AWAY_SECONDS - 1
    backup.look()
    assert (backup.needed.is_set(), fast.warmed) == (False, 0)


@pytest.mark.parametrize(
    ("checks", "needed", "warmed"),
    [((None, None, True), True, 3), ((False,), False, 1)],
    ids=["a check that did not finish is made again", "one that reads wrong here is not used"],
)
def test_only_a_reader_that_reads_right_here_takes_calls(
    tmp_path: Path, checks: tuple[bool | None, ...], needed: bool, warmed: int
) -> None:
    fast = Fast(tmp_path, *checks)
    backup, seen, clock = looking(fast)
    seen.there = False
    for _ in range(3):
        clock[0] += AT_START_SECONDS
        backup.look()
    assert (backup.needed.is_set(), fast.warmed) == (needed, warmed)


def test_its_slots_take_what_nobody_has_taken_while_it_is_needed(tmp_path: Path) -> None:
    backup, _seen, _clock = looking(Fast(tmp_path))
    asked: list[Any] = []
    stop = threading.Event()

    class Q:
        running = None

        def claim_waiting(self, lease: int, kinds: list[str], seconds: int) -> ClaimedJob | None:
            asked.append((lease, kinds, seconds))
            return None

        def wait_for_work(self, _seconds: float) -> None:
            backup.needed.clear()  # the program is back
            threading.Timer(0.2, stop.set).start()

        def close(self) -> None: ...

    queue: Any = lambda _url, _id: Q()  # noqa: E731 # what dictation_slots calls Queue with
    deps = Deps(download, None, DEFAULT_LIMITS, 1)
    made: Any = dictation_slots.dictation_slots(
        load_config(APART), deps, stop, worker.run_slot, queue, ready=threading.Event(), backup=backup
    )
    whispers, its = [s for _q, s in made[:2]], [s for _q, s in made[2:]]
    assert [s._kwargs["only"] for s in whispers] == [WHISPER_KINDS] * 2
    assert [s._args[1].parakeet() for s in whispers] == [None] * 2, "Whisper's read with Whisper"
    assert [(s._kwargs["only"], s._args[1].parakeet()) for s in its] == [
        ((JobKind.dictation_transcribe,), backup.fast)
    ] * 2
    its[0].start()
    its[0].join(0.3)
    assert asked == [], "nothing is taken while the program is there"
    backup.needed.set()
    its[0].join(5)
    assert not its[0].is_alive()
    assert asked == [(dictation_slots.LEASE_SECONDS, ["dictation.transcribe"], 0)]


@pytest.fixture
def ai_worker(
    calls: Calls,  # noqa: F811
    database: dict[str, str],  # noqa: F811
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[Backup]:
    """The AI worker's part, on the real queue, looking often."""
    monkeypatch.setattr(dictation_backup, "LOOK_SECONDS", 0.05)
    monkeypatch.setattr(dictation_backup, "AT_START_SECONDS", 0.5)
    monkeypatch.setattr(dictation_backup, "AWAY_SECONDS", 0.5)
    config = load_config({**APART, "HP_AI_DATABASE_URL": database["ai"], "HP_AI_POLL_SECONDS": "0.2"})
    stop, fast = threading.Event(), Fast(tmp_path)
    reader: Any = fast
    backup = Backup(reader, Queue(database["ai"], "py:pytest/dictation-backup"), stop)
    slots = dictation_slots.dictation_slots(
        config, Deps(download, None, DEFAULT_LIMITS, 50_000_000), stop, worker.run_slot, backup=backup
    )
    threads = [threading.Thread(target=backup.watch, daemon=True), *(s for _q, s in slots)]
    for t in threads:
        t.start()
    yield backup
    stop.set()
    for t in threads:
        t.join(10)


def test_calls_are_read_here_until_their_program_is_back(calls: Calls, ai_worker: Backup) -> None:  # noqa: F811
    calls.until(ai_worker.needed.is_set)
    calls.send(program.READ)
    calls.until(lambda: calls.words() == [program.WORDS[program.READ]])
    # The app is away as well: asked until it is there, as nobody would take it again.
    calls.files.away = True
    late = calls.send(program.READ)
    calls.until(lambda: calls.files.asked.count(str(program.READ)) >= 3)
    calls.files.away = False
    calls.until(lambda: calls.job(late) == ("done", 1))
    # One that a reader there had in its hands may be what ended it: never opened here.
    with calls._admin.transaction():
        ended_it = calls.send(program.READ)
        calls.sql("UPDATE job SET attempts = 1 WHERE id = %s", (ended_it,))
    another = calls.send(program.READ)
    calls.until(lambda: calls.job(another)[0] == "done")
    assert calls.job(ended_it) == ("pending", 1)

    run = calls.start(1)
    calls.until(lambda: not ai_worker.needed.is_set())
    calls.until(lambda: calls.job(ended_it)[0] == "done")
    assert len(calls.logged("recording read")) == 1, "the program reads again"
    run.kill()  # with no word to anyone: its readers end too, and the database knows
    calls.until(ai_worker.needed.is_set)
