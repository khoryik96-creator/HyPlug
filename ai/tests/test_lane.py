"""The lane (lane.py): what someone waits for on the page while the AI provider
writes runs at once, twenty jobs or one, on three connections to the
database. A worker that stops gives back what still runs, and one whose
database goes away for a while starts nothing twice. Against a real database,
as the AI worker's own role."""

from __future__ import annotations

import contextlib
import functools
import os
import threading
import time
from collections.abc import Callable, Iterator

import psycopg
import pytest

from hiringplug_ai import lane, logs, worker
from hiringplug_ai.contracts import JobKind
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import WAITED_KINDS, Deps
from hiringplug_ai.lane import Lane
from hiringplug_ai.queue import ClaimedJob, LeaseLostError, Queue

from .lanes import Database, Wire, connections, cut_off, execute, finish, queued, settings, state, until
from .test_queue_db import database  # noqa: F401 - the real database, as the AI role

pytestmark = pytest.mark.db


@pytest.fixture
def db(database: Database, monkeypatch: pytest.MonkeyPatch) -> Database:  # noqa: F811
    """The queue, empty; a stopping lane waits a moment for what runs, not seconds."""
    execute(database, "DELETE FROM job")
    monkeypatch.setattr(lane, "GRACE", 1.5)
    return database


@contextlib.contextmanager
def running(
    url: str,
    work: Callable[[Queue, ClaimedJob], None],
    *,
    at_once: int = lane.AT_ONCE,
    lease: int = 40,
    goes_on: Callable[[], bool] = lambda: False,
) -> Iterator[threading.Event]:
    """A lane that runs its jobs with `work`, and the event that stops it."""
    stop = threading.Event()
    one = Lane(url, "pytest/lane", work, poll=0.1, at_once=at_once, lease=lease, goes_on=goes_on)
    thread = threading.Thread(target=one.run, args=(stop,), daemon=True)
    thread.start()
    try:
        yield stop
    finally:
        stop.set()
        thread.join(8)
    assert not thread.is_alive(), "it ends by itself"


class Held:
    """Work that waits for the test: which jobs started, and which were another worker's in the end."""

    def __init__(self) -> None:
        self.started: list[str] = []
        self.lost: list[str] = []
        self.go_on = threading.Event()

    def __call__(self, queue: Queue, claimed: ClaimedJob) -> None:
        self.started.append(claimed.id)
        self.go_on.wait(30)  # longer than the test waits for anything
        try:
            finish(queue, claimed)
        except LeaseLostError:
            self.lost.append(claimed.id)


def test_twenty_jobs_run_at_once(db: Database) -> None:
    ids = [queued(db, WAITED_KINDS[n % len(WAITED_KINDS)]) for n in range(20)]

    def a_second(queue: Queue, claimed: ClaimedJob) -> None:
        queue.extend(claimed, 40)
        time.sleep(1)
        finish(queue, claimed)

    began = time.monotonic()
    with running(db["ai"], a_second):
        until(lambda: all(state(db, i)[0] == "running" for i in ids))
        most = connections(db)
        until(lambda: all(state(db, i) == ("done", 1) for i in ids))
        assert time.monotonic() - began < 3, "a second each, all in the same one"
    assert most <= 3, "for all of them together"


def test_no_more_than_so_many_run_at_once(db: Database) -> None:
    ids, work = [queued(db) for _ in range(3)], Held()
    with running(db["ai"], work, at_once=2):
        until(lambda: len(work.started) == 2)
        time.sleep(0.3)
        assert work.started == ids[:2], "the third waits its turn in the queue"
        work.go_on.set()
        until(lambda: all(state(db, i) == ("done", 1) for i in ids))


@pytest.mark.parametrize("slots", [1, 3])
def test_the_worker_answers_while_its_slots_are_taken(
    db: Database, monkeypatch: pytest.MonkeyPatch, slots: int
) -> None:
    """The worker as it starts, its general slots busy for minutes: what
    someone waits for is done all the same, and never by them."""
    others = [queued(db, JobKind.interview_prep_write) for _ in range(slots + 1)]
    release, stops, ran = threading.Event(), list[threading.Event](), dict[str, str]()

    def process(queue: Queue, claimed: ClaimedJob, deps: Deps, lease: int) -> None:
        ran[claimed.id] = threading.current_thread().name
        if claimed.id in others:
            release.wait(20)
        finish(queue, claimed)

    config = settings(db, HP_AI_CONCURRENCY=str(slots), HP_AI_WORKER_ID="pytest")
    monkeypatch.setattr(worker, "load_config", lambda env: config)
    monkeypatch.setattr(worker, "process", process)
    monkeypatch.setattr(worker, "stop_on_signals", stops.append)
    monkeypatch.setattr(logs, "configure", lambda level: None)
    for speech in ("speech_engine", "fast_reader", "warm", "let_go_when_idle"):
        monkeypatch.setattr(worker, speech, lambda *args: None)
    monkeypatch.setattr(worker, "dictation_slots", lambda *args, **settings: [])
    whole = threading.Thread(target=worker.main, daemon=True)
    whole.start()
    try:
        until(lambda: len(ran) == slots)
        waited = [queued(db, kind) for kind in WAITED_KINDS]
        until(lambda: all(state(db, i) == ("done", 1) for i in waited))
        assert all(ran[i].startswith("lane-") for i in waited)
        assert sum(i in others for i in ran) == slots, "the lane takes nothing else"
    finally:
        release.set()
        until(lambda: bool(stops))
        stops[0].set()
        whole.join(10)
    assert not whole.is_alive(), "and it stops with the worker"


def test_the_general_slots_never_take_what_someone_waits_for(
    db: Database, monkeypatch: pytest.MonkeyPatch
) -> None:
    waited, another = [queued(db, kind) for kind in WAITED_KINDS], queued(db, JobKind.interview_prep_write)
    monkeypatch.setattr(worker, "process", lambda queue, claimed, deps, lease: finish(queue, claimed))
    stop = threading.Event()
    _, slots = worker.general_slots(settings(db), None, stop)  # type: ignore[arg-type]
    for slot in slots:
        slot.start()
    until(lambda: state(db, another) == ("done", 1))
    stop.set()
    for slot in slots:
        slot.join(8)
    assert {state(db, i) for i in waited} == {("pending", 0)}, "queued before it, and left to the lane"


def test_its_jobs_run_below_dictation_as_searches_do(db: Database) -> None:
    seen: list[int] = []

    def work(queue: Queue, claimed: ClaimedJob, deps: Deps, lease: int) -> None:
        seen.append(os.getpriority(os.PRIO_PROCESS, threading.get_native_id()))
        finish(queue, claimed)

    stop, begin = threading.Event(), functools.partial(worker.lower_priority, worker.NICE_MEANING)
    deps = Deps(download=lambda url, most: b"", ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1)
    thread = lane.thread(settings(db), deps, work, begin, stop)
    queued(db)
    thread.start()
    until(lambda: bool(seen))
    stop.set()
    thread.join(8)
    assert seen == [max(os.getpriority(os.PRIO_PROCESS, 0), worker.NICE_MEANING)]


def test_a_stopping_worker_gives_back_what_still_runs(db: Database) -> None:
    quick, slow = queued(db), queued(db)
    stopping, held = threading.Event(), Held()

    def work(queue: Queue, claimed: ClaimedJob) -> None:
        stopping.wait(8)
        (held if claimed.id == slow else finish)(queue, claimed)

    with running(db["ai"], work) as stop:
        until(lambda: state(db, quick)[0] == state(db, slow)[0] == "running")
        stop.set()
        late = queued(db)
        time.sleep(0.5)  # the lane has seen the stop
        stopping.set()
    assert state(db, quick) == ("done", 1), "it had a moment to end"
    assert state(db, slow) == ("pending", 0), "waiting again at once, its attempt refunded"
    assert state(db, late) == ("pending", 0), "nothing is taken once stopping"
    following = Queue(db["ai"], "pytest-next/lane")
    taken = [following.claim_kinds(40, [JobKind.assistant_ask.value]) for _ in range(2)]
    assert {t.id for t in taken if t} == {late, slow}, "the next worker need not wait for a lease to end"
    held.go_on.set()
    until(lambda: held.lost == [slow])
    assert state(db, slow) == ("running", 1), "what the old one hands in late is not taken"
    following.close()


def test_an_answer_is_waited_for_while_the_stopping_worker_reads_on(db: Database) -> None:
    ends, reading = queued(db), threading.Event()

    def work(queue: Queue, claimed: ClaimedJob) -> None:
        time.sleep(3)  # past its lease, and past the moment a stopping lane waits
        finish(queue, claimed)

    reading.set()
    with running(db["ai"], work, lease=1, goes_on=reading.is_set) as stop:
        until(lambda: state(db, ends)[0] == "running")
        stop.set()
        until(lambda: state(db, ends) == ("done", 1))
        held = Held()
    assert state(db, ends) == ("done", 1), "nobody else would have taken it: its answer is not paid for twice"
    late = queued(db)
    with running(db["ai"], held, goes_on=reading.is_set) as stop:
        until(lambda: held.started == [late])
        stop.set()
        time.sleep(2)
        assert state(db, late)[0] == "running"
        reading.clear()  # the piece of the call is read: the worker ends
        until(lambda: state(db, late) == ("pending", 0))
    held.go_on.set()


def test_a_claim_that_fails_does_not_end_the_lane(db: Database, monkeypatch: pytest.MonkeyPatch) -> None:
    claim, claims = Queue.claim_kinds, list[int]()

    def fails_twice(self: Queue, lease: int, kinds: list[str]) -> ClaimedJob | None:
        claims.append(1)
        if len(claims) == 1:
            raise ValueError("a row that could not be read")
        if len(claims) == 2:
            raise psycopg.OperationalError("the database system is starting up")
        return claim(self, lease, kinds)

    monkeypatch.setattr(Queue, "claim_kinds", fails_twice)
    one = queued(db)
    with running(db["ai"], finish, at_once=1):  # its one place is free again each time
        until(lambda: state(db, one) == ("done", 1))
        cut_off(db)
        two = queued(db)
        until(lambda: state(db, two) == ("done", 1))


OVER = "UPDATE job SET locked_until = now() - interval '1 minute' WHERE id = %s"


def test_a_database_away_longer_than_the_lease_starts_nothing_twice(db: Database) -> None:
    wire, first, work = Wire(db["ai"]), queued(db), Held()
    with running(wire.url, work):
        until(lambda: work.started == [first])
        wire.cut()
        execute(db, OVER, first)
        time.sleep(0.3)  # the lane asks meanwhile, in vain
        wire.mend()
        second = queued(db)
        until(lambda: len(work.started) > 1)
        assert state(db, first) == ("running", 1), "renewed before anything is taken"
        work.go_on.set()
        until(lambda: state(db, first) == state(db, second) == ("done", 1))
    assert work.started == [first, second]


def test_its_own_job_handed_out_again_runs_on_alone(db: Database) -> None:
    first, work = queued(db), Held()
    with running(db["ai"], work):
        until(lambda: work.started == [first])
        execute(db, OVER, first)
        until(lambda: state(db, first) == ("running", 2))
        second = queued(db)
        until(lambda: len(work.started) > 1)
        work.go_on.set()
        until(lambda: state(db, first) == ("done", 2) and state(db, second) == ("done", 1))
    assert work.started == [first, second], "its answer is on its way: it is not asked for again"


def test_a_job_lost_to_another_worker_holds_up_no_other(db: Database) -> None:
    wire, first, work = Wire(db["ai"]), queued(db), Held()
    with running(wire.url, work):
        until(lambda: work.started == [first])
        wire.cut()
        taken = "UPDATE job SET locked_by = 'another', locked_until = now() + interval '1 hour' WHERE id = %s"
        execute(db, taken, first)
        time.sleep(0.3)
        wire.mend()
        second = queued(db)
        until(lambda: work.started == [first, second])
        work.go_on.set()
        until(lambda: work.lost == [first] and state(db, second) == ("done", 1))


def test_a_short_lease_is_renewed_while_its_job_runs(db: Database) -> None:
    """Told by its end, which moves on, not by a job that outlasts a lease of
    one second: that was over whenever the machine stood still for most of it."""
    one, work, ends = queued(db), Held(), set[object]()

    def renewed_twice() -> bool:
        ends.update(end for (end,) in execute(db, "SELECT locked_until FROM job WHERE id = %s", one) if end)
        return len(ends) > 2

    with running(db["ai"], work, lease=6):  # renewed every 2 seconds: 4 to spare
        until(renewed_twice)
        work.go_on.set()
        until(lambda: state(db, one)[0] == "done")
    assert state(db, one) == ("done", 1), "taken once"
