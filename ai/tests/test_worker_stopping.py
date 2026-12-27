"""The AI worker stops without losing the piece of a call it reads (an update
stops it with SIGTERM), without waiting for its other work (compose stops the
app too until it has gone), and its other work runs below dictation's, so the
speech reader keeps its CPUs."""

from __future__ import annotations

import os
import signal
import threading
import time
from typing import Any

import pytest

from hiringplug_ai import dictation_slots, worker
from hiringplug_ai.config import load_config
from hiringplug_ai.jobs import DICTATION_KINDS
from hiringplug_ai.queue import BACKGROUND, ClaimedJob

DB = {"HP_AI_DATABASE_URL": "postgresql://hp_ai:x@localhost/hiringplug"}
JOB = ClaimedJob("job_1", "ten_1", "dictation.transcribe", {}, 1, 3, None)


class Q:
    """A queue with one job: what was claimed and completed."""

    def __init__(self) -> None:
        self.claims = 0
        self.completed: list[str] = []
        self.running: ClaimedJob | None = None

    def claim_kinds(self, lease: int, kinds: list[str]) -> ClaimedJob | None:
        self.claims += 1
        return JOB if self.claims == 1 else None

    def claim_except(self, lease: int, kinds: list[str], lowest: int = BACKGROUND) -> ClaimedJob | None:
        return self.claim_kinds(lease, kinds)

    def wait_for_work(self, seconds: float) -> None:
        time.sleep(0.01)

    def close(self) -> None:
        pass


def test_sigterm_lets_the_running_job_finish_and_takes_no_other(monkeypatch: pytest.MonkeyPatch) -> None:
    started, stop = threading.Event(), threading.Event()
    q = Q()

    def reading(queue: Q, job: ClaimedJob, deps: Any, lease: int | None = None) -> None:
        started.set()
        time.sleep(0.5)  # a piece of a call being read when the update stops the worker
        queue.completed.append(job.id)

    monkeypatch.setattr(worker, "process", reading)
    before = {sig: signal.getsignal(sig) for sig in (signal.SIGINT, signal.SIGTERM)}
    try:
        worker.stop_on_signals(stop)
        slot = threading.Thread(target=worker.run_slot, args=(q, None, load_config(DB), stop),
                                kwargs={"only": DICTATION_KINDS})  # fmt: skip
        slot.start()
        assert started.wait(5)
        os.kill(os.getpid(), signal.SIGTERM)  # docker stop
        time.sleep(0.05)  # the handler runs on the main thread
        assert stop.is_set()
        slot.join(5)
    finally:
        for sig, handler in before.items():
            signal.signal(sig, handler)
    assert not slot.is_alive(), "the slot stops once its job is done"
    assert q.completed == ["job_1"], "the piece being read is finished, not dropped"
    assert q.claims == 1, "no new job is taken once stopping"


class Running:
    """A slot's queue as wait_for sees it: the job it runs, and what was given back."""

    def __init__(self, job: ClaimedJob) -> None:
        self.running: ClaimedJob | None = job
        self.given: list[str] = []

    def give_back(self, job: ClaimedJob) -> bool:
        self.given.append(job.id)
        return True


def test_a_stopping_worker_waits_for_dictation_then_a_little_for_the_rest() -> None:
    stop, release = threading.Event(), threading.Event()
    reading = threading.Thread(target=time.sleep, args=(0.5,))  # a piece of a call being read
    formatting = threading.Thread(target=release.wait, args=(30,), daemon=True)  # a CV, for minutes
    searching = threading.Thread(target=time.sleep, args=(0.2,), daemon=True)  # done within the grace
    long_q = Running(ClaimedJob("job_cv", "ten_1", "document.format", {}, 1, 3, None))
    short_q = Running(ClaimedJob("job_search", "ten_1", "meaning.search", {}, 1, 3, None))
    for t in (reading, formatting, searching):
        t.start()
    try:
        stop.set()  # SIGTERM
        began = time.monotonic()
        worker.wait_for([reading], [(formatting, long_q), (searching, short_q)], stop, grace_seconds=1.0)  # type: ignore[list-item]
        took = time.monotonic() - began
        assert not reading.is_alive(), "the piece being read is finished"
        assert long_q.given == ["job_cv"], (
            "the CV still being formatted is given back: taken again at once, its attempt refunded"
        )
        assert short_q.given == [], "work done within the grace is not given back"
        assert 0.9 < took < 5, (
            "seconds, not the minutes a CV takes: the app is down until the worker has gone"
        )
    finally:
        release.set()


def test_a_slot_says_which_job_it_runs(monkeypatch: pytest.MonkeyPatch) -> None:
    q, seen = Q(), []
    stop = threading.Event()

    def run(queue: Q, job: ClaimedJob, deps: Any, lease: int | None = None) -> None:
        seen.append(queue.running)
        stop.set()

    monkeypatch.setattr(worker, "process", run)
    worker.run_slot(q, None, load_config(DB), stop)  # type: ignore[arg-type]
    assert seen == [JOB], "what a stopping worker would give back"
    assert q.running is None, "none between jobs"


def test_only_dictation_slots_keep_a_stopping_worker() -> None:
    config = load_config({**DB, "HP_AI_CONCURRENCY": "2", "HP_AI_DICTATION_READERS": "2"})
    stop = threading.Event()
    none: Any = None

    def queue(_url: str, _worker_id: str) -> Any:
        return Q()

    queues, general = worker.general_slots(config, none, stop, queue)
    dictation = dictation_slots.dictation_slots(config, none, stop, worker.run_slot, queue)
    assert len(queues) == len(general) == 3, "two general slots and the meaning one"
    assert all(t.daemon for t in general), "a stopping worker does not wait for CVs, AI calls or searches"
    assert dictation
    assert not any(t.daemon for _, t in dictation), "it waits for the pieces of calls being read"


def test_other_work_runs_below_dictations(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: dict[str, int] = {}

    def record(name: str) -> Any:
        def run(queue: Q, job: ClaimedJob, deps: Any, lease: int | None = None) -> None:
            seen[name] = os.getpriority(os.PRIO_PROCESS, threading.get_native_id())
            stops[name].set()

        return run

    stops = {name: threading.Event() for name in ("general", "meaning", "dictation")}
    for name, kwargs in (
        ("general", {"nice": worker.NICE_GENERAL}),
        ("meaning", {"only": DICTATION_KINDS, "nice": worker.NICE_MEANING}),
        ("dictation", {"only": DICTATION_KINDS}),
    ):
        monkeypatch.setattr(worker, "process", record(name))
        slot = threading.Thread(
            target=worker.run_slot, args=(Q(), None, load_config(DB), stops[name]), kwargs=kwargs
        )
        slot.start()
        slot.join(5)
    base = os.getpriority(os.PRIO_PROCESS, 0)
    assert seen["dictation"] == base, "the speech reader keeps its priority"
    assert seen["general"] == max(base, worker.NICE_GENERAL), (
        "CVs, LibreOffice and CV Studio's renderer below it"
    )
    assert seen["meaning"] == max(base, worker.NICE_MEANING)
    assert os.getpriority(os.PRIO_PROCESS, threading.get_native_id()) == base, "only the slot's own thread"
