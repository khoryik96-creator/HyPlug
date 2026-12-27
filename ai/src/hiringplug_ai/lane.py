"""The lane: the jobs someone waits for on the page while the AI provider
writes (WAITED_KINDS: a call's notes sorted, its summary, Bola's answers, an
email), each on a thread of its own the moment it is queued. On the general
slots, three at a time, the last of twenty calls that ended together waited
two minutes for its turn.

A job that waits for an answer uses next to nothing of this server but a
connection to the database, so the lane's share theirs: one takes the jobs,
one hears of new ones, and one renews and completes all that run. A lease is
short and renewed while its job runs, so what a worker that died has left is
taken again within a minute; a worker that stops gives back what still runs
after a few seconds. And each job has a time for all it asks the provider
(within), shorter than its page waits."""

from __future__ import annotations

import contextlib
import dataclasses
import logging
import threading
import time
from collections.abc import Callable, Iterator

import psycopg

from .config import Config
from .contracts import JobKind
from .jobs import WAITED_KINDS, Deps
from .queue import ClaimedJob, FollowUp, LeaseLostError, Queue

log = logging.getLogger(__name__)

AT_ONCE = 160  # a limit, not a pool: a thread lives as long as its job
LEASE = 40  # seconds, renewed every third of it
GRACE = 6.0  # seconds a stopping lane waits for what runs, before giving it back
# But while the worker itself goes on (a piece of a call is still read), so
# does the lane, for so many seconds: no other worker would take it meanwhile.
MOST = 120.0
# A result is handed in again while the database is away (it restarts with
# an update), for so many seconds, a pause between two tries: the answer is paid for.
HAND_IN, PAUSE = 30.0, 0.5

# The seconds a job has for all it asks the provider: its tries while the
# provider has no room, and a sort's second answer. The page waits 2 minutes
# for a person's own notes, 3 for a note or an email, 6 for a call, and a
# sort that got no answer is still made roughly before then.
SORT = {"notes": 100.0, "note": 150.0, "call": 300.0}  # by what is sorted
OTHERS = {
    JobKind.assistant_ask.value: 120.0,
    JobKind.assistant_email.value: 150.0,
    JobKind.call_summary_write.value: 300.0,
}
LONG_NOTE = 20000  # characters: a longer note takes as long as a call (dictation_sort.is_long)


def within(job: ClaimedJob) -> float:
    """The seconds this job has for all it asks the provider."""
    if job.kind != JobKind.dictation_sort:
        return OTHERS.get(job.kind, max(OTHERS.values()))
    kind = str(job.payload.get("kind") or "notes")
    if kind == "note" and len(str(job.payload.get("text"))) > LONG_NOTE:
        kind = "call"
    return SORT.get(kind, SORT["notes"])


class Shared(Queue):
    """The connection the running jobs share: one statement, or one job's
    completion, at a time."""

    def __init__(self, conninfo: str, worker_id: str) -> None:
        super().__init__(conninfo, worker_id)
        self._lock = threading.RLock()

    @contextlib.contextmanager
    def _alone(self) -> Iterator[None]:
        """The connection, to one thread: closed when it is lost, so the next use connects anew."""
        with self._lock:
            try:
                yield
            except psycopg.OperationalError:
                super().close()
                raise

    def close(self) -> None:
        with self._alone():
            super().close()

    def enqueue(self, job: ClaimedJob, f: FollowUp) -> None:
        with self._alone():
            super().enqueue(job, f)

    def complete(self, job: ClaimedJob, follow_ups: list[FollowUp]) -> None:
        """As Queue.complete, handed in again while the database is away."""
        until: float | None = None
        while True:
            try:
                with self._alone():
                    super().complete(job, follow_ups)
            except LeaseLostError:
                if until is None:
                    raise
                # An earlier try was in after all: the connection was lost before it could say so.
                log.info("a job's result was in already", extra={"job_id": job.id})
            except psycopg.OperationalError:
                if until is None:  # said once, not at every try
                    until = time.monotonic() + HAND_IN
                    log.warning("a job's result could not be handed in; trying on", extra={"job_id": job.id})
                if time.monotonic() > until:
                    raise
                time.sleep(PAUSE)
                continue
            return

    def renew(self, job: ClaimedJob, lease_seconds: int) -> None:
        with self._alone():
            super().extend(job, lease_seconds)

    def extend(self, job: ClaimedJob, lease_seconds: int) -> None:
        """As Queue.extend, for a job about to take a long step; but with the
        database away the step is taken: most of the lease is left, and the
        lane renews it again soon."""
        try:
            self.renew(job, lease_seconds)
        except psycopg.OperationalError:
            log.warning("a job's lease was not renewed this time", extra={"job_id": job.id}, exc_info=True)

    def fail(self, job: ClaimedJob, error: str) -> str:
        with self._alone():
            return super().fail(job, error)

    def give_up(self, job: ClaimedJob, error: str) -> str:
        with self._alone():
            return super().give_up(job, error)


class Lane:
    """work runs one job on the queue it is given, and completes it there."""

    def __init__(
        self,
        conninfo: str,
        worker_id: str,
        work: Callable[[Queue, ClaimedJob], None],
        *,
        poll: float,
        at_once: int = AT_ONCE,
        lease: int = LEASE,
        goes_on: Callable[[], bool] = lambda: False,
    ) -> None:
        """goes_on: whether the stopping worker still has something of its own to end."""
        self.shared = Shared(conninfo, worker_id)
        self.taker = Queue(conninfo, worker_id)  # the same worker's, so shared may complete what it takes
        self.work, self.poll, self.lease = work, poll, lease
        self.goes_on = goes_on
        self.free = threading.Semaphore(at_once)
        self.running: dict[str, ClaimedJob] = {}
        self.over = threading.Event()  # what still ran was let go

    def run(self, stop: threading.Event) -> None:
        """Takes jobs until stop is set, then lets go of those that still run."""
        threading.Thread(target=self._keep, name="lane-keep", daemon=True).start()
        away = False  # the database was: the leases of what runs may be over
        while not stop.is_set():
            if not self.free.acquire(timeout=0.5):
                continue
            started = False
            try:
                if away:
                    self._renew()  # first, or the queue would hand out what runs here
                    away = False
                started = self._take()
            except Exception:  # whatever it was, the next job is taken
                log.exception("the lane could not take a job; trying again shortly")
                away = True
                self.taker.close()
                self.shared.close()
                stop.wait(self.poll)
            finally:
                if not started:
                    self.free.release()
        self._let_go()

    def _take(self) -> bool:
        """Takes the next job and starts it; waits a little for one when there
        is none. Whether one was started."""
        job = self.taker.claim_kinds(self.lease, [kind.value for kind in WAITED_KINDS])
        if job is None:
            self.taker.wait_for_work(self.poll)
            return False
        if job.id in self.running:
            return False  # its lease had run out here: taken anew, it runs on
        self.running[job.id] = job
        try:
            threading.Thread(target=self._one, args=(job,), name=f"lane-{job.id[-6:]}", daemon=True).start()
        except RuntimeError:  # no thread to be had
            del self.running[job.id]
            self.taker.give_back(job)
            raise
        return True

    def _one(self, job: ClaimedJob) -> None:
        try:
            self.work(self.shared, job)
        except Exception:  # not even its failure could be recorded: it is taken again after its lease
            log.exception("a job of the lane was left as it is", extra={"job_id": job.id})
        finally:
            self.running.pop(job.id, None)
            self.free.release()

    def _keep(self) -> None:
        """Renews the leases of what runs, until it is let go."""
        pause = self.lease / 3
        while not self.over.wait(pause):
            try:
                self._renew()
                pause = self.lease / 3
            except Exception:
                log.warning("the lane's leases were not renewed; trying again shortly", exc_info=True)
                pause = self.poll

    def _renew(self) -> None:
        for job in list(self.running.values()):
            try:
                self.shared.renew(job, self.lease)
            except LeaseLostError:  # done this moment, or another worker's now: its thread says which
                log.info("a job of the lane is not its own any more", extra={"job_id": job.id})

    def _let_go(self) -> None:
        """Waits a little for what still runs (longer while the worker goes on
        anyway), then gives it back: its attempt refunded, taken again at once
        by the next worker."""
        began = time.monotonic()
        while self.running and time.monotonic() - began < (MOST if self.goes_on() else GRACE):
            time.sleep(0.05)
        self.over.set()
        for job in list(self.running.values()):
            try:
                given = self.taker.give_back(job)
            except psycopg.Error:
                log.warning("a job could not be given back: it is taken again after its lease", exc_info=True)
                continue
            if given:
                about = {"job_id": job.id, "kind": job.kind}
                log.info("job given back to the queue as the worker stops", extra=about)
        self.taker.close()
        self.shared.close()


def thread(
    config: Config,
    deps: Deps,
    work: Callable[[Queue, ClaimedJob, Deps, int], None],
    begin: Callable[[], None],
    stop: threading.Event,
    *,
    goes_on: Callable[[], bool] = lambda: False,
) -> threading.Thread:
    """The lane's thread, to be started; it ends by itself once stop is set.
    work runs one job (worker.process); begin is called first, on the thread
    itself (its priority: the threads it starts have it too); goes_on: as Lane's."""

    def one(queue: Queue, job: ClaimedJob) -> None:
        work(queue, job, dataclasses.replace(deps, within=within(job)), LEASE)

    def run() -> None:
        begin()
        worker_id = f"{config.worker_id}/lane"
        Lane(config.database_url, worker_id, one, poll=config.poll_seconds, goes_on=goes_on).run(stop)

    return threading.Thread(target=run, name="lane")
