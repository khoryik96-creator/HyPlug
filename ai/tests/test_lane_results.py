"""What the lane hands in (lane.py): each result once, though the connection to
the database is lost meanwhile; the tokens of both a sort's answers; and each
job's time for all it asks the provider. Against a real database, as the AI
worker's own role; the AI is a stand-in, the people made up."""

from __future__ import annotations

import contextlib
import dataclasses
import json
import threading
import time
from collections import Counter
from collections.abc import Callable, Iterator
from typing import Any

import psycopg
import pytest

from hiringplug_ai import lane, worker
from hiringplug_ai.contracts import DictationSortJob, JobKind
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import WAITED_KINDS, Deps, dictation_sort
from hiringplug_ai.lane import Shared
from hiringplug_ai.providers import Completion
from hiringplug_ai.queue import ClaimedJob, LeaseLostError, Queue

from .lanes import Database, Wire, cut_off, execute, queued, settings, state, until
from .test_dictation_sort import copied, job
from .test_queue_db import database  # noqa: F401 - the real database, as the AI role

pytestmark = pytest.mark.db

SORTED = {
    "rfl": "Wants to leave as no growth.",
    "lf": "Looking for regional exposure.",
    "current_salary": "Current RM ⟨1⟩",
    "expected_salary": "expects ⟨2⟩k.",
    "np": "Notice ⟨3⟩ month.",
}
SORT = JobKind.dictation_sort


@pytest.fixture
def db(database: Database, monkeypatch: pytest.MonkeyPatch) -> Database:  # noqa: F811
    """The queue, empty; a stopping lane waits a moment for what runs, not seconds."""
    execute(database, "DELETE FROM job")
    monkeypatch.setattr(lane, "GRACE", 1.0)
    return database


def notes(kind: str = "notes") -> dict[str, Any]:
    """A sort as the app queues it (test_dictation_sort's)."""
    return {**job().model_dump(mode="json", warnings=False), "kind": kind}


def right(asked: str) -> str:
    """The notes, its figures as they were given."""
    answer = json.dumps({"sections": SORTED, "other": "Has a cat."}, ensure_ascii=False)
    return copied(answer, asked) if "Notes:" in asked else "Said."


def wrong(asked: str) -> str:
    """One figure mistyped: the AI is asked once more (dictation_sort.noted)."""
    return right(asked).replace("⟩k", "9⟩k")


@dataclasses.dataclass(frozen=True)
class Provider:
    """An AI that answers in these ways, one after the other (then the last again)."""

    ways: tuple[Callable[[str], str], ...] = (right,)
    limits: list[tuple[float, float]] = dataclasses.field(default_factory=list)  # each time it was asked
    timeout_seconds: float = 90.0
    until: float | None = None

    def complete(self, system: str, user: str, *, max_tokens: int) -> Completion:
        way = self.ways[min(len(self.limits), len(self.ways) - 1)]
        self.limits.append((self.timeout_seconds, self.until or 0))
        return Completion(text=way(user), model="m", input_tokens=1000, output_tokens=200)


@contextlib.contextmanager
def at_work(db: Database, ai: Provider) -> Iterator[None]:
    """The lane as the worker starts it, with this AI."""
    stop = threading.Event()
    deps = Deps(
        download=lambda url, most: b"",
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=1,
        ai=ai,
        long_timeout_seconds=600,
    )
    thread = lane.thread(settings(db), deps, worker.process, lambda: None, stop)
    thread.start()
    try:
        yield
    finally:
        stop.set()
        thread.join(8)


def results(db: Database) -> Counter[str]:
    """The jobs queued for the app, but for the word that the provider answers."""
    rows = execute(db, "SELECT kind FROM job WHERE queue = 'core' AND kind <> 'aiprovider.reported'")
    return Counter(kind for (kind,) in rows)


# --- Each result once ---


def test_a_connection_lost_before_the_result_is_in_costs_nothing(db: Database) -> None:
    def lost_meanwhile(asked: str) -> str:
        cut_off(db)
        return right(asked)

    ai = Provider((lost_meanwhile,))
    with at_work(db, ai):
        one = queued(db, SORT, notes())
        until(lambda: state(db, one)[0] == "done")
    assert state(db, one) == ("done", 1)
    assert results(db) == {"dictation.sorted": 1}, "once, and its tokens in it alone"
    assert len(ai.limits) == 1, "the AI is not asked again"


def test_a_result_that_was_in_already_is_not_counted_twice(
    db: Database, monkeypatch: pytest.MonkeyPatch
) -> None:
    complete, tries = Queue.complete, list[int]()

    def in_but_unsaid(self: Queue, claimed: ClaimedJob, follow_ups: list[Any]) -> None:
        tries.append(1)
        complete(self, claimed, follow_ups)
        if len(tries) == 1:
            raise psycopg.OperationalError("server closed the connection unexpectedly")

    monkeypatch.setattr(Queue, "complete", in_but_unsaid)
    with at_work(db, Provider()):
        one = queued(db, SORT, notes())
        until(lambda: len(tries) == 2)
    assert state(db, one) == ("done", 1)
    assert results(db) == {"dictation.sorted": 1}, "no word of an attempt whose tokens were lost"


def test_a_job_taken_by_another_worker_tells_what_it_spent(db: Database) -> None:
    def taken_meanwhile(asked: str) -> str:
        execute(db, "UPDATE job SET locked_by = 'another' WHERE status = 'running'")
        return wrong(asked)

    ai = Provider((taken_meanwhile, right))
    with at_work(db, ai):
        queued(db, SORT, notes())
        until(lambda: bool(results(db)))
    assert results(db) == {"ai.attempt_spent": 1}, "the result is the other worker's to give"
    assert len(ai.limits) == 1, "and no second answer is paid for"


def claimed_by(shared: Queue, db: Database) -> ClaimedJob:
    queued(db)
    claimed = shared.claim_kinds(40, [JobKind.assistant_ask.value])
    assert claimed is not None
    return claimed


def test_a_result_is_handed_in_for_a_while_and_holds_up_no_other(
    db: Database, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(lane, "HAND_IN", 1.0)
    monkeypatch.setattr(lane, "PAUSE", 2.0)
    wire = Wire(db["ai"])
    shared = Shared(wire.url, "pytest/lane")
    claimed, raised = claimed_by(shared, db), list[Exception]()
    wire.cut()

    def hand_in() -> None:
        try:
            shared.complete(claimed, [])
        except psycopg.OperationalError as exc:
            raised.append(exc)

    began = time.monotonic()
    one = threading.Thread(target=hand_in, daemon=True)
    one.start()
    time.sleep(0.2)
    shared.extend(claimed, 40)  # as another job's thread does
    assert time.monotonic() - began < 1.5, "the pause between two tries is not on its time"
    one.join(8)
    assert len(raised) == 1, "given up in the end: the job is taken again after its lease"
    assert 2 <= time.monotonic() - began < 7
    wire.mend()
    shared.complete(claimed, [])
    assert state(db, claimed.id) == ("done", 1)
    shared.close()


def test_a_result_that_waits_for_the_database_is_told_once(
    db: Database, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    complete, tries = Queue.complete, list[int]()

    def away_for_a_while(self: Queue, claimed: ClaimedJob, follow_ups: list[Any]) -> None:
        tries.append(1)
        if len(tries) < 5:
            raise psycopg.OperationalError("the database system is starting up")
        complete(self, claimed, follow_ups)

    monkeypatch.setattr(Queue, "complete", away_for_a_while)
    monkeypatch.setattr(lane, "PAUSE", 0.01)
    shared = Shared(db["ai"], "pytest/lane")
    claimed = claimed_by(shared, db)
    shared.complete(claimed, [])
    assert state(db, claimed.id) == ("done", 1)
    assert [r.getMessage() for r in caplog.records if r.name == lane.log.name] == [
        "a job's result could not be handed in; trying on"
    ], "twenty jobs that try twice a second would fill the log"
    shared.close()


def test_a_lease_that_cannot_be_renewed_now_stops_no_step(
    db: Database, monkeypatch: pytest.MonkeyPatch
) -> None:
    wire = Wire(db["ai"])
    shared = Shared(wire.url, "pytest/lane")
    claimed = claimed_by(shared, db)
    wire.cut()
    shared.extend(claimed, 40)  # nothing raised: most of the lease is left
    wire.mend()
    shared.extend(claimed, 40)

    def says_goodbye(self: Queue, claimed: ClaimedJob, lease_seconds: int) -> None:
        raise psycopg.errors.AdminShutdown("terminating connection due to administrator command")

    with monkeypatch.context() as told:
        told.setattr(Queue, "extend", says_goodbye)
        shared.extend(claimed, 40)
    assert shared._conn is not None
    assert shared._conn.closed, "the next use connects anew, though this one did not look lost yet"
    execute(db, "UPDATE job SET locked_by = 'another' WHERE id = %s", claimed.id)
    with pytest.raises(LeaseLostError):  # but another worker's job is not worth paying for
        shared.extend(claimed, 40)
    shared.close()


# --- Its time with the provider ---


def test_each_job_has_one_time_for_all_it_asks(db: Database) -> None:
    ask = {
        "answerId": "ask_01jbz6w0m0k8q9x2r3s4t5v6w7",
        "kind": "question",
        "question": "Hi?",
        "sections": [],
    }
    email = {"draftId": "aem_01jbz6w0m0k8q9x2r3s4t5v6w7", "mode": "write", "recipient": "candidate"}
    summary = {"noteId": "note_01jbz6w0m0k8q9x2r3s4t5v6w7", "run": 1, "text": "Hi, this is Dana Lim."}
    ai = Provider()
    with at_work(db, ai):
        for kind, payload, seconds in (
            (SORT, notes(), 100),
            (SORT, notes("note"), 150),
            (SORT, notes("call"), 300),
            (JobKind.assistant_ask, ask, 120),
            (JobKind.assistant_email, {**email, "agency": "Northwind Trading Sdn Bhd"}, 150),
            (JobKind.call_summary_write, summary, 300),
        ):
            ai.limits.clear()
            one = queued(db, kind, payload)
            until(lambda one=one: state(db, one) == ("done", 1))  # type: ignore[misc]
            timeout, end = ai.limits[0]
            assert timeout == seconds, (kind, payload)
            assert seconds - 5 < end - time.monotonic() <= seconds


def test_a_second_answer_shares_the_time_and_both_are_counted(db: Database) -> None:
    def wrong_and_cut_off(asked: str) -> str:
        cut_off(db)  # so its lease cannot be renewed before the second is asked for
        return wrong(asked)

    ai = Provider((wrong_and_cut_off, right))
    with at_work(db, ai):
        one = queued(db, SORT, notes())
        until(lambda: state(db, one)[0] == "done")
    assert state(db, one) == ("done", 1)
    assert len(ai.limits) == 2
    assert ai.limits[0] == ai.limits[1], "one time for both"
    [(got,)] = execute(db, "SELECT payload FROM job WHERE kind = 'dictation.sorted'")
    assert (got["error"], got["rough"]) == (None, None)
    assert {s["key"]: s["text"] for s in got["sections"]} == SORTED
    assert (got["inputTokens"], got["outputTokens"]) == (2000, 400), "the provider charged for both"


def test_the_page_still_waits_when_a_jobs_time_is_over() -> None:
    def of(kind: JobKind, payload: dict[str, object]) -> float:
        return lane.within(ClaimedJob("job_1", "ten_1", kind.value, payload, 1, 5, None))

    # The page waits 120 seconds for a person's own notes, 180 for a note or an email and 360 for a call or a
    # long note (CallTranscript.tsx, useSpokenNote.tsx, AiEmailHelp.tsx): some are left for a rough sort.
    assert of(SORT, {"text": "x"}) == of(SORT, {"kind": None}) == of(SORT, {"kind": "notes"}) == 100
    assert of(SORT, {"kind": "call", "text": "x"}) == 300
    for length in (1, 20000, 20001):
        payload = {**notes("note"), "text": "x" * length}
        long = dictation_sort.is_long(DictationSortJob.model_validate(payload))
        assert of(SORT, payload) == (300 if long else 150)
    # A second answer asked for at the last moment has a minute and more.
    assert of(SORT, {"kind": "notes"}) - dictation_sort.AGAIN_WITHIN >= 60
    assert of(SORT, {"kind": "note"}) - dictation_sort.AGAIN_WITHIN >= 60
    assert of(SORT, {"kind": "call"}) - dictation_sort.AGAIN_WITHIN_LONG >= 60
    assert {kind.value for kind in WAITED_KINDS} == {SORT.value, *lane.OTHERS}, "no kind is without a limit"
