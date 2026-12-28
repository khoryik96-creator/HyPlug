"""The Python side of the job queue shared with Go.

The queue's rules live in PostgreSQL functions (migration 00003), called
identically from Go and Python: job_claim, job_enqueue, job_complete, job_fail.
This worker's database role may call those functions and nothing else.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

import psycopg
from pydantic import BaseModel

from .contracts import JobKind

AI_QUEUE = "ai"

# The least urgent priorities (jobqueue/rank.go): HyPlug's own upkeep (the
# contract's "low"), then an import's work ("lowest": thousands of CVs at
# once). Anything more urgent is someone's own.
UPKEEP = 8
BACKGROUND = 9


@dataclass(frozen=True)
class ClaimedJob:
    id: str
    tenant_id: str
    kind: str
    payload: dict[str, Any]
    attempts: int
    max_attempts: int
    request_id: str | None
    # 1 (someone waits on screen) to 9 (an import's); its results inherit it.
    priority: int = 5


@dataclass(frozen=True)
class FollowUp:
    """A job to queue when the current one completes (e.g. a result for Go)."""

    queue: str
    kind: JobKind
    payload: BaseModel
    # How many steps less urgent than the job it follows (0: as urgent).
    later: int = 0


class LeaseLostError(RuntimeError):
    """Another worker took this job after our lease expired; our results were discarded."""


class NotYetError(RuntimeError):
    """What a job needs is not ready yet (Whisper's check goes on): it is given
    back for so many seconds, as if never taken."""

    def __init__(self, why: str, seconds: int) -> None:
        super().__init__(why)
        self.seconds = seconds


# The lock that says recorded calls are read (Queue.reads_calls).
_READERS = "hashtextextended('recorded calls are read', 0)"

_ENQUEUE = "SELECT job_enqueue(%s, %s, %s, %s::jsonb, %s, p_priority => %s::smallint)"


def _enqueue_args(job: ClaimedJob, f: FollowUp) -> tuple[Any, ...]:
    return (
        job.tenant_id,
        f.queue,
        f.kind.value,
        json.dumps(f.payload.model_dump(mode="json", by_alias=True)),  # the contract's own names ("from")
        job.request_id,
        # A result is as urgent as the job that made it.
        min(BACKGROUND, job.priority + f.later),
    )


class Queue:
    def __init__(self, conninfo: str, worker_id: str) -> None:
        self._conninfo = conninfo
        self.worker_id = worker_id
        self._conn: psycopg.Connection[Any] | None = None
        self._listener: psycopg.Connection[Any] | None = None
        # The job this slot runs now (None between jobs): what a stopping
        # worker gives back when it cannot wait for it (give_back).
        self.running: ClaimedJob | None = None

    def _connection(self) -> psycopg.Connection[Any]:
        if self._conn is None or self._conn.closed:
            self._conn = psycopg.connect(self._conninfo, autocommit=True)
        return self._conn

    def close(self) -> None:
        for conn in (self._conn, self._listener):
            if conn is not None:
                conn.close()

    def claim(self, lease_seconds: int, queue: str = AI_QUEUE) -> ClaimedJob | None:
        row = (
            self._connection()
            .execute(
                "SELECT id, tenant_id, kind, payload, attempts, max_attempts, request_id, priority"
                " FROM job_claim(%s, %s, %s)",
                (queue, self.worker_id, lease_seconds),
            )
            .fetchone()
        )
        if row is None:
            return None
        return ClaimedJob(*row)

    def claim_kinds(self, lease_seconds: int, kinds: list[str], queue: str = AI_QUEUE) -> ClaimedJob | None:
        """Claim the next job of these kinds only (the meaning slot)."""
        row = (
            self._connection()
            .execute(
                "SELECT id, tenant_id, kind, payload, attempts, max_attempts, request_id, priority"
                " FROM job_claim_kinds(%s, %s, %s, %s)",
                (queue, self.worker_id, lease_seconds, kinds),
            )
            .fetchone()
        )
        if row is None:
            return None
        return ClaimedJob(*row)

    def claim_waiting(
        self, lease_seconds: int, kinds: list[str], seconds: int, queue: str = AI_QUEUE
    ) -> ClaimedJob | None:
        """Claim the next job of these kinds that was queued at least so many
        seconds ago and that nobody has taken, or whose reader is gone: what
        those it belongs to are not there to take. One of a reader that ended
        stays theirs: it may be what ended it."""
        row = (
            self._connection()
            .execute(
                "SELECT id, tenant_id, kind, payload, attempts, max_attempts, request_id, priority"
                " FROM job_claim_waiting(%s, %s, %s, %s, %s)",
                (queue, self.worker_id, lease_seconds, kinds, seconds),
            )
            .fetchone()
        )
        if row is None:
            return None
        return ClaimedJob(*row)

    def claim_except(
        self, lease_seconds: int, kinds: list[str], queue: str = AI_QUEUE, lowest: int = BACKGROUND
    ) -> ClaimedJob | None:
        """Claim the next job of any kind but these (the meaning slot's are left
        to it), and none less urgent than `lowest`."""
        row = (
            self._connection()
            .execute(
                "SELECT id, tenant_id, kind, payload, attempts, max_attempts, request_id, priority"
                " FROM job_claim_except_kinds(%s, %s, %s, %s, %s::smallint)",
                (queue, self.worker_id, lease_seconds, kinds, lowest),
            )
            .fetchone()
        )
        if row is None:
            return None
        return ClaimedJob(*row)

    def enqueue(self, job: ClaimedJob, f: FollowUp) -> None:
        """Queue one job for the same company as `job`, on its own (not tied to
        the job completing): a word to the app that must not wait for retries."""
        self._connection().execute(_ENQUEUE, _enqueue_args(job, f))

    def complete(self, job: ClaimedJob, follow_ups: list[FollowUp]) -> None:
        """Queue the follow-up jobs and mark this job done, atomically."""
        conn = self._connection()
        with conn.transaction():
            for f in follow_ups:
                conn.execute(_ENQUEUE, _enqueue_args(job, f))
            row = conn.execute("SELECT job_complete(%s, %s)", (job.id, self.worker_id)).fetchone()
            if row is None or not row[0]:
                raise LeaseLostError(job.id)  # rolls back the follow-ups

    def extend(self, job: ClaimedJob, lease_seconds: int) -> None:
        """Keep the claim on a job for another lease, before a long step.
        Raises LeaseLostError when another worker took it: stop, do not pay
        for work whose result would be discarded."""
        row = (
            self._connection()
            .execute("SELECT job_extend(%s, %s, %s)", (job.id, self.worker_id, lease_seconds))
            .fetchone()
        )
        if row is None or not row[0]:
            raise LeaseLostError(job.id)

    def give_back(self, job: ClaimedJob, seconds: int = 0) -> bool:
        """Lets go of a job this worker runs, as if never taken (its attempt
        given back, another worker may take it at once, or after so many
        seconds): the worker is stopping and cannot wait for it, or cannot do
        it yet. On its own connection, so it may be called from another
        thread while the slot still runs the job. False when it was no longer
        ours (done meanwhile, or taken by another)."""
        with psycopg.connect(self._conninfo, autocommit=True) as conn:
            row = conn.execute(
                "SELECT job_later(%s, %s, now() + make_interval(secs => %s))",
                (job.id, self.worker_id, seconds),
            ).fetchone()
        return bool(row and row[0])

    def release(self, queue: str = AI_QUEUE) -> int:
        """Gives back at once all that is still in this worker's name: asked
        before its first claim, when nothing is in its hands, so what an
        earlier one of its name held as it was killed does not wait for its
        lease to run out. Each keeps its place, and its attempt counts (it
        may be what ended the worker). Returns how many wait again."""
        row = (
            self._connection()
            .execute("SELECT job_release_worker(%s, %s)", (queue, self.worker_id))
            .fetchone()
        )
        return int(row[0]) if row else 0

    def reads_calls(self) -> None:
        """Says that recorded calls are read, for as long as this connection
        lasts: whatever ends the reader, the database knows at once."""
        self._connection().execute(f"SELECT pg_advisory_lock_shared({_READERS})")  # constants only

    def calls_are_read(self) -> bool:
        """Whether anyone says so right now."""
        row = self._connection().execute(f"SELECT pg_try_advisory_xact_lock({_READERS})").fetchone()
        return not (row and row[0])

    def fail(self, job: ClaimedJob, error: str) -> str:
        """Record a failure. Returns the job's new status: 'pending' (retried later) or 'dead'."""
        row = (
            self._connection()
            .execute("SELECT job_fail(%s, %s, %s)", (job.id, self.worker_id, error))
            .fetchone()
        )
        return str(row[0]) if row and row[0] else "unknown"

    def give_up(self, job: ClaimedJob, error: str) -> str:
        """End a job at once (dead), for a failure trying again cannot fix."""
        row = (
            self._connection()
            .execute("SELECT job_give_up(%s, %s, %s)", (job.id, self.worker_id, error))
            .fetchone()
        )
        return str(row[0]) if row and row[0] else "unknown"

    def wait_for_work(self, timeout: float) -> None:
        """Sleep until a job is queued on the AI queue (Postgres NOTIFY) or timeout passes."""
        if self._listener is None or self._listener.closed:
            self._listener = psycopg.connect(self._conninfo, autocommit=True)
            self._listener.execute(f"LISTEN job_{AI_QUEUE}")  # a constant, never user input
        for _ in self._listener.notifies(timeout=timeout, stop_after=1):
            break
