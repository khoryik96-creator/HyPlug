"""What the lane's tests share: jobs in a real queue, and a way to the
database that can be cut."""

from __future__ import annotations

import contextlib
import dataclasses
import json
import socket
import threading
import time
from collections.abc import Callable
from typing import Any
from urllib.parse import urlsplit, urlunsplit

import psycopg

from hiringplug_ai.config import Config, load_config
from hiringplug_ai.contracts import JobKind
from hiringplug_ai.queue import ClaimedJob, Queue

from .test_queue_db import AI_LOGIN

Database = dict[str, str]  # test_queue_db's: its addresses, and a company


def execute(db: Database, what: str, *values: object) -> list[tuple[Any, ...]]:
    """A statement as the database's owner, not as the AI worker."""
    with psycopg.connect(db["admin"], autocommit=True) as conn:
        done = conn.execute(what.encode(), values)
        return done.fetchall() if done.description else []


def queued(db: Database, kind: JobKind = JobKind.assistant_ask, payload: object = None) -> str:
    """A job someone waits for (or one of another kind) in the queue: its id."""
    enqueue = "SELECT job_enqueue(%s, 'ai', %s, %s::jsonb, 'req_pytest')"
    [(job_id,)] = execute(db, enqueue, db["tenant"], kind.value, json.dumps(payload or {}))
    return str(job_id)


def state(db: Database, job_id: str) -> tuple[str, int]:
    """A job's status, and how often it was taken."""
    [(status, attempts)] = execute(db, "SELECT status, attempts FROM job WHERE id = %s", job_id)
    return status, attempts


def until(met: Callable[[], bool], seconds: float = 8.0) -> None:
    end = time.monotonic() + seconds
    while not met():
        assert time.monotonic() < end, "waited in vain"
        time.sleep(0.02)


def finish(queue: Queue, claimed: ClaimedJob) -> None:
    queue.complete(claimed, [])


def settings(db: Database, **more: str) -> Config:
    return dataclasses.replace(load_config({"HP_AI_DATABASE_URL": db["ai"], **more}), poll_seconds=0.1)


# The AI worker's connections to this database (other tests may run beside these).
CONNECTED = "FROM pg_stat_activity WHERE usename = %s AND datname = current_database()"


def connections(db: Database) -> int:
    [(count,)] = execute(db, f"SELECT count(*) {CONNECTED}", AI_LOGIN[0])
    return int(count)


def cut_off(db: Database) -> None:
    """Ends the AI worker's connections, as a database that restarts does."""
    execute(db, f"SELECT pg_terminate_backend(pid) {CONNECTED}", AI_LOGIN[0])


class Wire:
    """The way to the database: a test cuts it, and mends it."""

    def __init__(self, url: str) -> None:
        parts = urlsplit(url)
        self.whole, self.ends = True, list[socket.socket]()
        self.to = (parts.hostname or "localhost", parts.port or 5432)
        self.door = socket.create_server(("127.0.0.1", 0))
        at = f"{parts.username}:{parts.password}@127.0.0.1:{self.door.getsockname()[1]}"
        self.url = urlunsplit(parts._replace(netloc=at))
        threading.Thread(target=self._let_in, daemon=True).start()

    def _let_in(self) -> None:
        while True:
            near, _ = self.door.accept()
            if not self.whole:
                near.close()
                continue
            far = socket.create_connection(self.to)
            self.ends += [near, far]
            for one, other in ((near, far), (far, near)):
                threading.Thread(target=self._pass_on, args=(one, other), daemon=True).start()

    def _pass_on(self, one: socket.socket, other: socket.socket) -> None:
        with contextlib.suppress(OSError):
            while said := one.recv(65536):
                other.sendall(said)
        with contextlib.suppress(OSError):
            other.shutdown(socket.SHUT_RDWR)

    def cut(self) -> None:
        self.whole = False
        for end in self.ends:
            with contextlib.suppress(OSError):
                end.shutdown(socket.SHUT_RDWR)
        self.ends.clear()

    def mend(self) -> None:
        self.whole = True
