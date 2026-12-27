"""The AI worker says that it runs, and which version, for Settings > System."""

from __future__ import annotations

import os
import socket
import threading
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import psycopg

from hiringplug_ai.heartbeat import NAME, SPEECH, Heartbeat, instance, version


class FakeConn:
    def __init__(self, fail: bool = False) -> None:
        self.calls: list[tuple[str, tuple[Any, ...]]] = []
        self.fail = fail
        self.closed = False
        self.autocommit = False

    def execute(self, sql: str, params: tuple[Any, ...]) -> None:
        if self.fail:
            raise psycopg.OperationalError("the database went away")
        self.calls.append((sql, params))

    def close(self) -> None:
        self.closed = True


def test_it_reports_its_name_instance_version_and_start() -> None:
    conn = FakeConn()
    started = datetime(2026, 11, 26, 9, 0, tzinfo=UTC)
    beat = Heartbeat("postgres://x", "1.52.0", connect=lambda _: conn, now=lambda: started, name="ai-host/7")
    assert beat.beat()
    assert beat.beat()
    assert conn.autocommit
    sql = "SELECT server_process_seen(%s, %s, %s, %s)"
    assert conn.calls == [(sql, (NAME, "ai-host/7", "1.52.0", started))] * 2


def test_the_reader_of_recorded_calls_reports_in_a_name_of_its_own() -> None:
    conn = FakeConn()
    beat = Heartbeat("postgres://x", "1.290.0", connect=lambda _: conn, name="speech-host", program=SPEECH)
    assert beat.beat()
    assert conn.calls[0][1][:3] == ("speech", "speech-host", "1.290.0")


def test_each_instance_reports_on_its_own() -> None:
    """From the review of 1.62.0: two AI workers shared one row, so one that
    stopped never showed: each reports its host and process id."""
    conn = FakeConn()
    Heartbeat("postgres://x", "1.52.0", connect=lambda _: conn).beat()
    assert conn.calls[0][1][1] == instance()
    assert instance() == f"{socket.gethostname()}/{os.getpid()}"


def test_a_failed_report_is_tried_again_on_a_new_connection() -> None:
    conns = [FakeConn(fail=True), FakeConn()]
    made: list[FakeConn] = []

    def connect(_: str) -> FakeConn:
        made.append(conns[len(made)])
        return made[-1]

    beat = Heartbeat("postgres://x", "1.52.0", connect=connect)
    assert not beat.beat()
    assert conns[0].closed
    assert beat.beat()
    assert len(conns[1].calls) == 1


def test_it_reports_at_once_and_stops_when_told() -> None:
    conn = FakeConn()
    stop = threading.Event()
    beat = Heartbeat("postgres://x", "1.52.0", connect=lambda _: conn)
    stop.set()
    beat.run(stop, every=60)
    assert len(conn.calls) == 1


def test_the_version_is_the_nearest_version_file(tmp_path: Path) -> None:
    (tmp_path / "VERSION").write_text("1.52.0\n", encoding="utf-8")
    inner = tmp_path / "app" / "src" / "hiringplug_ai"
    inner.mkdir(parents=True)
    assert version(inner / "heartbeat.py") == "1.52.0"
    (tmp_path / "VERSION").write_text("not a version", encoding="utf-8")
    assert version(inner / "heartbeat.py") == "unknown"


def test_the_checkout_version_is_found() -> None:
    root = Path(__file__).resolve().parents[2]
    assert version() == (root / "VERSION").read_text(encoding="utf-8").strip()


def test_an_ai_worker_left_running_by_an_update_reports_the_version_deployed(tmp_path: Path) -> None:
    # An update that leaves the AI worker's code as it was does not restart
    # it: bootstrap writes the version deployed (HP_AI_VERSION_FILE), read
    # at every beat, so Settings > System does not call it an old version.
    shared = tmp_path / "version" / "VERSION"
    shared.parent.mkdir()
    shared.write_text("1.248.0\n", encoding="utf-8")
    env = {"HP_AI_VERSION_FILE": str(shared)}
    image = tmp_path / "app" / "src" / "hiringplug_ai" / "heartbeat.py"  # no VERSION in the image
    assert version(image, env) == "1.248.0"
    conn = FakeConn()
    beat = Heartbeat("postgres://x", lambda: version(image, env), connect=lambda _: conn, name="ai/1")
    beat.beat()
    shared.write_text("1.248.1\n", encoding="utf-8")  # the next update, the worker still running
    beat.beat()
    assert [call[1][2] for call in conn.calls] == ["1.248.0", "1.248.1"]

    shared.unlink()  # not written yet (bootstrap before this version): unknown, never an alarm
    assert version(image, env) == "unknown"
    (tmp_path / "VERSION").write_text("1.247.0\n", encoding="utf-8")
    assert version(image, {"HP_AI_VERSION_FILE": ""}) == "1.247.0", "a checkout: its VERSION file"
