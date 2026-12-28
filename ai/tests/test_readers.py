"""The processes of the program that reads recorded calls (readers.py): what
ends is started again, what hangs is killed and what works is let work."""

from __future__ import annotations

import json
import os
import signal
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest

from hiringplug_ai import readers

AI = Path(__file__).resolve().parents[1]

pytestmark = pytest.mark.skipif(
    sys.platform != "linux", reason="the reader of recorded calls runs in its Linux container only"
)


class Program:
    """tests/family_program.py, running."""

    def __init__(self, folder: Path, names: str) -> None:
        self.folder = folder
        self.logs = (folder / "logs").open("w", encoding="utf-8")
        env = {**os.environ, "PYTHONPATH": str(AI / "src"), "OPENBLAS_NUM_THREADS": "1"}
        self.run = subprocess.Popen(  # noqa: S603 # this Python, these tests: no shell
            [sys.executable, "-m", "tests.family_program", str(folder), names],
            cwd=AI,
            env=env,
            stdout=self.logs,
            stderr=self.logs,
        )

    def said(self, **what: Any) -> list[dict[str, Any]]:
        try:
            text = (self.folder / "said").read_text(encoding="utf-8")
        except FileNotFoundError:
            return []
        rows = [json.loads(line) for line in text.splitlines()]
        return [r for r in rows if all(r.get(k) == v for k, v in what.items())]

    def logged(self) -> list[dict[str, Any]]:
        return [json.loads(line) for line in (self.folder / "logs").read_text(encoding="utf-8").splitlines()]

    def until(self, true: Callable[[], Any], seconds: float = 20) -> Any:
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if got := true():
                return got
            time.sleep(0.02)
        raise AssertionError((self.folder / "logs").read_text(encoding="utf-8"))

    def stop(self) -> int:
        self.run.send_signal(signal.SIGTERM)
        return self.run.wait(20)


@pytest.fixture
def program(tmp_path: Path) -> Iterator[Callable[[str], Program]]:
    started: list[Program] = []

    def start(names: str) -> Program:
        started.append(Program(tmp_path, names))
        return started[-1]

    yield start
    for p in started:
        p.run.kill()  # its children end with it
        p.run.wait()
        p.logs.close()


def alive(pid: int) -> bool:
    try:
        return Path(f"/proc/{pid}/stat").read_text(encoding="utf-8").rsplit(")", 1)[1].split()[0] != "Z"
    except OSError:
        return False


def test_what_crashes_or_hangs_is_started_again_and_what_works_is_let_work(
    program: Callable[[str], Program],
) -> None:
    p = program("idle,crash,still,forever,long")
    p.until(lambda: p.said(did="ready"))
    p.until(lambda: all(len(p.said(did="began", name=n)) == 2 for n in ("crash", "still", "forever")))
    p.until(lambda: p.said(did="long"))
    # Nothing else was: not the one with nothing to read, nor the one with much.
    time.sleep(1)
    begun = {n: len(p.said(did="began", name=n)) for n in ("idle", "crash", "still", "forever", "long")}
    assert begun == {"idle": 1, "crash": 2, "still": 2, "forever": 2, "long": 1}
    hung = {r["reader"]: r["why"] for r in p.logged() if r["msg"] == "a reader hangs: killed"}
    assert set(hung) == {"still", "forever"}
    assert hung["still"] == "no work for 3 seconds"
    assert hung["forever"].endswith("processor seconds")
    ended = {
        r["reader"]: (r["exit_code"], r["in_hand"]) for r in p.logged() if "another is started" in r["msg"]
    }
    assert ended == {
        "crash": (-signal.SIGSEGV, True),
        "still": (-signal.SIGKILL, True),
        "forever": (-signal.SIGKILL, True),
    }

    assert p.stop() == 0
    assert len(p.said(did="ready")) == 1, "said once, however often one is started again"
    (unready,) = p.said(did="not ready")
    stopped = p.said(did="stopped")
    assert {r["name"] for r in stopped} == {"idle", "crash", "still", "forever", "long"}
    assert all(unready["at"] < r["at"] for r in stopped), "not ready any more as soon as it is told to stop"
    assert p.said(did="ended")
    assert not any(alive(r["pid"]) for r in p.said(did="began"))


def test_one_that_ends_as_it_begins_is_not_started_again_and_again_at_once(
    program: Callable[[str], Program],
) -> None:
    p = program("broken,idle")
    p.until(lambda: len(p.said(did="began", name="broken")) == 3)
    waits = [r["after_s"] for r in p.logged() if "another is started" in r["msg"]]
    assert waits[:2] == [0.0, 1.0]
    assert not p.said(did="ready"), "one of them has never asked for work"
    assert any("it ends as it begins" in str(r) for r in p.logged()), "why it ended is logged"
    assert p.stop() == 0


def test_it_ends_rather_than_fork_with_a_thread_of_its_own(program: Callable[[str], Program]) -> None:
    p = program("thread,idle")
    assert p.run.wait(20) == 1
    assert p.said(did="began") == []
    assert "no child is forked from a process with 2 threads" in (p.folder / "logs").read_text(
        encoding="utf-8"
    )


def test_the_library_that_runs_the_models_starts_no_thread_and_reports_nothing() -> None:
    # As on a server, where nobody has told it so but this package: with the
    # thread its reports go out over, the reader of calls ended as it began.
    asks = (
        "import os\n"
        "from hiringplug_ai import readers\n"
        "from hiringplug_ai.dictation.speech import SpeechFinder\n"
        "finds = SpeechFinder()\n"
        "print(os.environ['ORT_DISABLE_TELEMETRY'], readers.threads())\n"
    )
    env = {"PATH": os.environ["PATH"], "PYTHONPATH": str(AI / "src"), "OPENBLAS_NUM_THREADS": "1"}
    said = subprocess.run(  # noqa: S603 # this Python, the lines above: no shell
        [sys.executable, "-c", asks], env=env, capture_output=True, text=True, check=True, timeout=60
    )
    assert said.stdout.split() == ["1", "1"]


def test_its_children_never_outlive_it(program: Callable[[str], Program]) -> None:
    p = program("idle,idle")
    begun = p.until(lambda: p.said(did="ready") and p.said(did="began"))
    assert len(begun) == 2
    p.run.send_signal(signal.SIGKILL)
    p.until(lambda: not any(alive(r["pid"]) for r in begun))


def test_how_many_read_at_the_same_time() -> None:
    assert [readers.readings(n) for n in (1, 2, 3, 4, 6, 8, 12, 64)] == [1, 1, 2, 3, 4, 6, 8, 8]


def test_how_many_threads_more_each_may_read_with() -> None:
    """The server's 8 processors, 6 readings: up to two recordings with three
    threads each, up to four with two, more of them with one."""
    for readings, may in ((1, [0]), (2, [1, 0]), (3, [2, 1, 0]), (6, [2, 2, 1, 1, 0, 0])):
        lines = readers.board(readings + 1)  # the last is the clerk's, who reads nothing
        got = []
        for line in lines[:readings]:
            line.reads()  # it asks with its own recording in hand
            got.append(readers.spare(lines, readings))
        assert got == may
        for line in lines[1:readings]:
            line.rests()
        assert readers.spare(lines, readings) == may[0]


def test_the_board_says_what_is_in_hand() -> None:
    line = readers.board(2)[1]
    assert (line.ready, line.since, line.speech) == (0, 0, 0)
    before = time.monotonic()
    line.reads()  # fetched
    since = line.since
    assert before <= since <= time.monotonic()
    line.reads(12.5)  # opened: the same recording, and how long it is
    assert (line.since, line.speech) == (since, 12.5)
    line.rests()
    line.reads(3)
    assert line.since > since, "the next one"


def test_a_hang_is_told_by_the_work_done_not_by_the_clock(monkeypatch: pytest.MonkeyPatch) -> None:
    used = [100.0]
    monkeypatch.setattr(readers, "work", lambda _pid: used[0])
    child = readers.Child("speech-1", readers.board(1)[0], lambda _line, _stop: None, pid=1)
    hangs = readers.Family._hangs

    assert hangs(child, 0) == "", "it has nothing in hand"
    assert hangs(child, 1000) == ""
    child.line.reads(60)
    now = 1000.0
    assert hangs(child, now) == ""
    # A minute of speech, read slowly on a busy server: hours, if need be.
    for _ in range(300):
        now += 9
        used[0] += 0.1
        assert hangs(child, now) == ""
    assert used[0] < 100 + readers.WORK_A_SECOND * 60 + readers.WORK_MORE
    assert hangs(child, now + 9.9) == ""
    assert hangs(child, now + 10.1) == "no work for 10 seconds"
    # The work of the recording before does not count, nor how long that one stood.
    child.line.rests()
    child.line.reads(60)
    now += 20
    assert hangs(child, now) == ""
    used[0] += 64.9
    assert hangs(child, now + 1) == ""
    used[0] += 0.2
    assert hangs(child, now + 2) == "65 processor seconds"
    # That its lease goes on being renewed is no reading.
    child.line.rests()
    child.line.reads(60)
    for second in range(11):
        assert hangs(child, now + 3 + second) == ""
        used[0] += 0.004
    assert hangs(child, now + 14) == "no work for 10 seconds"


def test_the_work_a_process_has_done_is_that_of_all_its_threads() -> None:
    def busy() -> None:
        until = time.thread_time() + 0.1
        while time.thread_time() < until:
            pass

    before = readers.work(os.getpid())
    helper = threading.Thread(target=busy)
    helper.start()
    helper.join()
    assert 0.08 <= readers.work(os.getpid()) - before < 5
