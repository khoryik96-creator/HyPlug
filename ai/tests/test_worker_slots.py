"""An import's work never takes every slot: a CV someone uploads is read at
once, though thousands from an import wait on the paid AI (1.254.15)."""

from __future__ import annotations

import threading
import time
from typing import Any

import pytest

from hiringplug_ai import worker
from hiringplug_ai.config import load_config
from hiringplug_ai.queue import BACKGROUND, UPKEEP, ClaimedJob

DB = {"HP_AI_DATABASE_URL": "postgresql://hp_ai:x@localhost/hiringplug"}


def job(name: str, priority: int) -> ClaimedJob:
    return ClaimedJob(name, "ten_1", "document.parse_cv", {}, 1, 3, None, priority)


class Shared:
    """The one queue the slots claim from, as job_claim_except_kinds does: the
    most urgent first, none less urgent than `lowest`."""

    def __init__(self, jobs: list[ClaimedJob]) -> None:
        self.jobs, self.lock = jobs, threading.Lock()

    def slot(self, url: str, worker_id: str) -> Any:
        shared = self

        class Slot:
            running: ClaimedJob | None = None

            def claim_except(
                self, lease: int, kinds: list[str], lowest: int = BACKGROUND
            ) -> ClaimedJob | None:
                with shared.lock:
                    due = sorted((j for j in shared.jobs if j.priority <= lowest), key=lambda j: j.priority)
                    if not due:
                        return None
                    shared.jobs.remove(due[0])
                    return due[0]

            def claim_kinds(self, lease: int, kinds: list[str]) -> ClaimedJob | None:
                return None

            def wait_for_work(self, seconds: float) -> None:
                time.sleep(0.005)

            def close(self) -> None:
                pass

        return Slot()


@pytest.mark.parametrize("slots", [2, 3])
def test_an_upload_is_read_while_an_imports_cvs_wait_on_the_ai(
    monkeypatch: pytest.MonkeyPatch, slots: int
) -> None:
    shared = Shared([job(f"imported-{n}", BACKGROUND) for n in range(20)])
    release, uploaded, importing, stop = (threading.Event() for _ in range(4))
    started: list[str] = []

    def run(queue: Any, claimed: ClaimedJob, deps: Any, lease: int | None = None) -> None:
        started.append(claimed.id)
        if claimed.id == "uploaded":
            uploaded.set()
        else:
            importing.set()
            release.wait(10)  # the AI takes its time over an archive resume

    monkeypatch.setattr(worker, "process", run)
    config = load_config({**DB, "HP_AI_CONCURRENCY": str(slots)})
    _, threads = worker.general_slots(config, None, stop, queue=shared.slot)  # type: ignore[arg-type]
    for t in threads:
        t.start()
    try:
        assert importing.wait(5), "the import's are read meanwhile"
        time.sleep(0.1)  # every slot that would has taken one
        with shared.lock:
            shared.jobs.append(job("uploaded", 5))
        assert uploaded.wait(2), f"it waited for one of {started} to end"
    finally:
        stop.set()
        release.set()
        for t in threads:
            t.join(5)


def test_upkeep_a_few_at_a_time_goes_on_while_an_import_is_read(monkeypatch: pytest.MonkeyPatch) -> None:
    """Upkeep that queues its next few only once these are done (mending the
    formatted CVs) does not go to the back of the import's queue each time."""
    shared = Shared([job(f"imported-{n}", BACKGROUND) for n in range(12)])
    stop = threading.Event()
    done: list[str] = []
    slots: set[str] = set()

    def run(queue: Any, claimed: ClaimedJob, deps: Any, lease: int | None = None) -> None:
        with shared.lock:
            done.append(claimed.id)
            slots.add(threading.current_thread().name)
            if claimed.id == "imported-3":
                shared.jobs.append(job("upkeep-1", UPKEEP))
            elif claimed.id in ("upkeep-1", "upkeep-2"):
                shared.jobs.append(job(f"upkeep-{int(claimed.id[-1]) + 1}", UPKEEP))
            if len(done) == 15:
                stop.set()

    monkeypatch.setattr(worker, "process", run)
    config = load_config({**DB, "HP_AI_CONCURRENCY": "3"})
    _, threads = worker.general_slots(config, None, stop, queue=shared.slot)  # type: ignore[arg-type]
    for t in threads:
        t.start()
    for t in threads:
        t.join(5)
    stop.set()
    assert done[4:7] == ["upkeep-1", "upkeep-2", "upkeep-3"], done
    assert slots == {"slot-3"}, "the other slots are kept for people's own work"


def test_one_slot_alone_takes_everything() -> None:
    seen: list[int] = []

    class Q:
        running = None

        def claim_except(self, lease: int, kinds: list[str], lowest: int = BACKGROUND) -> None:
            seen.append(lowest)
            stop.set()

        def claim_kinds(self, lease: int, kinds: list[str]) -> None:
            return None

        def wait_for_work(self, seconds: float) -> None:
            pass

        def close(self) -> None:
            pass

    stop = threading.Event()
    config = load_config({**DB, "HP_AI_CONCURRENCY": "1"})
    _, threads = worker.general_slots(config, None, stop, queue=lambda url, wid: Q())  # type: ignore[arg-type,return-value]
    threads[0].start()
    threads[0].join(5)
    assert seen[0] == BACKGROUND, "with no other slot, an import would never be read"
