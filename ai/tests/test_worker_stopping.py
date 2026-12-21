"""The AI worker stops without losing the job it runs (an update stops it with
SIGTERM, and compose waits minutes for it), and its other work runs below
dictation's, so the speech reader keeps its CPUs."""

from __future__ import annotations

import os
import signal
import threading
import time
from typing import Any

import pytest

from hiringplug_ai import worker
from hiringplug_ai.config import load_config
from hiringplug_ai.jobs import DICTATION_KINDS
from hiringplug_ai.queue import ClaimedJob

DB = {"HP_AI_DATABASE_URL": "postgresql://hp_ai:x@localhost/hiringplug"}
JOB = ClaimedJob("job_1", "ten_1", "dictation.transcribe", {}, 1, 3, None)


class Q:
    """A queue with one job: what was claimed and completed."""

    def __init__(self) -> None:
        self.claims = 0
        self.completed: list[str] = []

    def claim_kinds(self, lease: int, kinds: list[str]) -> ClaimedJob | None:
        self.claims += 1
        return JOB if self.claims == 1 else None

    claim_except = claim_kinds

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
