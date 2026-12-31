"""The program that reads recorded calls (call_reader.py, started by
speech_worker.py), on the real queue as the role it has on a server: every
recording is answered once, whatever ends or goes away while it is read."""

from __future__ import annotations

import json
import os
import signal
import socket
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from urllib.parse import urlsplit

import numpy as np
import psycopg
import pytest

from hiringplug_ai import call_reader, speech_worker
from hiringplug_ai.config import load_config
from hiringplug_ai.dictation import parakeet, parakeet_check
from hiringplug_ai.dictation.audio import SAMPLE_RATE, wav
from hiringplug_ai.dictation.parakeet_models import CHINESE, ENGLISH, MALAYSIAN

from . import speech_program as program
from .test_queue_db import database  # noqa: F401 # the fixture

AI = Path(__file__).resolve().parents[1]

pytestmark = [
    pytest.mark.db,
    pytest.mark.skipif(
        sys.platform != "linux", reason="the reader of recorded calls runs in its Linux container only"
    ),
]


class Files:
    """HyPlug's file server: /3 is a recording of three seconds."""

    def __init__(self) -> None:
        self.away = False
        self.asked: list[str] = []
        files = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def do_GET(self) -> None:
                name = self.path.strip("/")
                files.asked.append(name)
                status, body = 200, b""
                if files.away:
                    status = 503
                elif name == "gone":
                    status = 404
                else:
                    body = wav(np.zeros(int(name) * SAMPLE_RATE, dtype=np.float32))
                self.send_response(status)
                if name == "gone":
                    self.send_header("x-hyplug-file", "missing")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *_args: Any) -> None:
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()


class Calls:
    """The queue as the app sees it, and the program on it."""

    def __init__(self, urls: dict[str, str], files: Files, folder: Path) -> None:
        self.files, self.folder = files, folder
        self.ready = folder / "ready"
        self._urls = urls
        self._admin = psycopg.connect(urls["admin"], autocommit=True)
        self._admin.execute("DELETE FROM job")
        self._admin.execute("DELETE FROM server_process")
        self._logs = (folder / "logs").open("w", encoding="utf-8")
        self._run: subprocess.Popen[bytes] | None = None
        self._n = 0

    def send(self, recording: int | str, **more: Any) -> str:
        """Queues a recording, as the page's piece of a call; its id."""
        self._n += 1
        payload = {
            "dictationId": f"dic_{self._n:026d}",
            "downloadUrl": f"{self.files.url}/{recording}",
            "contentType": "audio/wav",
            "language": "en",
            "hints": "",
            "maxSeconds": 600,
            **more,
        }
        row = self._admin.execute(
            "SELECT job_enqueue(%s, 'ai', 'dictation.transcribe', %s::jsonb, 'req_pytest',"
            " p_priority => 1::smallint)",
            (self._urls["tenant"], json.dumps(payload)),
        ).fetchone()
        assert row is not None
        return str(row[0])

    def start(
        self, readings: int, says: str = call_reader.FAST, asks_every: float = 0.3
    ) -> subprocess.Popen[bytes]:
        # Nothing this computer is set to beside that: ORT_DISABLE_TELEMETRY,
        # set on the one it was written on, hid that it did not start on a server.
        env = {k: v for k, v in os.environ.items() if not k.startswith(("HP_", "ORT_"))}
        env |= {"PYTHONPATH": str(AI / "src"), "HP_AI_DATABASE_URL": self._urls["ai"]}
        env |= {"OPENBLAS_NUM_THREADS": "1", "NO_PROXY": "127.0.0.1", "HP_AI_POLL_SECONDS": str(asks_every)}
        self._run = subprocess.Popen(  # noqa: S603 # this Python, these tests: no shell
            [sys.executable, "-m", "tests.speech_program", str(self.folder), str(readings), says],
            cwd=AI,
            env=env,
            stdout=self._logs,
            stderr=self._logs,
        )
        self.until(self.ready.exists)
        return self._run

    def end(self) -> None:
        if self._run is not None:
            self._run.kill()
            self._run.wait()
        self._logs.close()
        self._admin.close()

    def job(self, job_id: str) -> tuple[str, int]:
        row = self._admin.execute("SELECT status, attempts FROM job WHERE id = %s", (job_id,)).fetchone()
        assert row is not None
        return row[0], row[1]

    def results(self, kind: str) -> list[dict[str, Any]]:
        """What was queued of this kind, in order."""
        rows = self._admin.execute("SELECT payload FROM job WHERE kind = %s ORDER BY id", (kind,)).fetchall()
        return [r[0] for r in rows]

    def words(self) -> list[str | None]:
        return [r.get("text") for r in self.results("dictation.transcribed")]

    def sql(self, query: str, args: tuple[Any, ...] = ()) -> list[tuple[Any, ...]]:
        done = self._admin.execute(query, args)
        return done.fetchall() if done.description else []

    def logs(self) -> list[dict[str, Any]]:
        """Its own lines: the library that runs the models prints a warning of
        its own as it is loaded on some computers (GitHub's)."""
        lines = (self.folder / "logs").read_text(encoding="utf-8").splitlines()
        return [json.loads(line) for line in lines if line.startswith("{")]

    def logged(self, words: str) -> list[dict[str, Any]]:
        return [r for r in self.logs() if words in r["msg"]]

    def until(self, true: Callable[[], Any], seconds: float = 30) -> Any:
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if got := true():
                return got
            time.sleep(0.02)
        raise AssertionError((self.folder / "logs").read_text(encoding="utf-8")[-6000:])


@pytest.fixture(scope="module")
def files() -> Iterator[Files]:
    served = Files()
    yield served
    served.server.shutdown()
    served.server.server_close()


@pytest.fixture
def calls(database: dict[str, str], files: Files, tmp_path: Path) -> Iterator[Calls]:  # noqa: F811
    files.away, files.asked[:] = False, []
    c = Calls(database, files, tmp_path)
    yield c
    c.end()


def test_recordings_are_read_and_what_whisper_is_to_read_is_handed_on(calls: Calls) -> None:
    read = [calls.send(program.READ) for _ in range(4)]
    unsure, breaks = calls.send(program.UNSURE), calls.send(program.BREAKS)
    gone, long = calls.send("gone"), calls.send(program.SLOW, maxSeconds=4)
    calls.start(2)
    assert calls.ready.read_text(encoding="utf-8") == "parakeet"
    answered = [*read, unsure, breaks, long]
    calls.until(lambda: calls.job(gone)[0] == "dead" and {calls.job(j)[0] for j in answered} == {"done"})

    assert [calls.job(j) for j in answered] == [("done", 1)] * 7
    answers = calls.results("dictation.transcribed")
    said = [a for a in answers if a.get("text")]
    assert [a["text"] for a in said] == [program.WORDS[program.READ]] * 4
    assert {a["reader"] for a in said} == {"parakeet"}
    assert len({a["dictationId"] for a in said}) == 4
    (refused,) = [a for a in answers if a.get("error")]
    assert "longer than" in refused["error"], "said at once: no reader need see it"
    to_whisper = {w.get("text") for w in calls.results("dictation.whisper")}
    assert to_whisper == {program.MAYBE, None}, "the unsure words go along; the reader broke on the other"
    assert calls.job(gone) == ("dead", 1), "its recording is not there: not asked for again"
    assert calls.files.asked.count("gone") == 1

    # The one whose reader broke for good has ended, and another reads in its place.
    calls.until(lambda: calls.logged("another is started"))
    calls.send(program.READ)
    calls.until(lambda: len(calls.words()) == 6)

    # Settings > System is told that it runs, in one row for the whole program.
    (row,) = calls.until(lambda: calls.sql("SELECT name, instance FROM server_process"))
    assert row == ("speech", socket.gethostname())
    everything = json.dumps(calls.logs())
    assert all(words not in everything for words in (*program.WORDS.values(), program.MAYBE))


def test_who_reads_is_in_the_ready_file_from_the_moment_it_is_there(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    ready, there = tmp_path / "ready", []
    write = Path.write_text

    def write_slowly(self: Path, text: str, **more: Any) -> int:
        write(self, "", **more)  # as every file begins
        there.append(ready.exists())
        return write(self, text, **more)

    monkeypatch.setattr(Path, "write_text", write_slowly)
    for says in (call_reader.FAST, call_reader.OFF):  # and written again, by a program started again
        call_reader.say_ready(ready, says)
        assert ready.read_text(encoding="utf-8") == says
        ready.unlink()
    assert there == [False, False]
    assert not list(tmp_path.iterdir()), "nothing else is left there"


def test_a_recording_that_ends_whoever_reads_it_goes_on_and_stops_nobody_else(calls: Calls) -> None:
    crashes, as_opened = calls.send(program.CRASHES), calls.send(program.CRASHES_AS_OPENED)
    hangs = calls.send(program.HANGS_ONCE)
    calls.start(3)
    fine = [calls.send(program.READ) for _ in range(3)]
    calls.until(lambda: calls.job(as_opened)[0] == "dead" and calls.job(hangs)[0] == "done")
    calls.until(lambda: {calls.job(j)[0] for j in [crashes, *fine]} == {"done"})

    assert calls.job(hangs) == ("done", 2), "its reader was killed, and the next read it"
    assert calls.job(crashes) == ("done", 3), "read twice in vain, then opened only"
    (left,) = calls.results("dictation.whisper")
    assert left["dictationId"].endswith("1"), "Whisper reads that one"
    assert left.get("text") is None
    assert calls.job(as_opened)[1] == 5, "it ends whatever opens it: given up here, never handed on"
    assert sorted(w for w in calls.words() if w) == sorted(
        [program.WORDS[program.HANGS_ONCE], *[program.WORDS[program.READ]] * 3]
    )
    assert calls.logged("recordings of a reader that ended are read again")


def test_words_are_kept_while_the_database_is_away_and_recordings_while_the_app_is(calls: Calls) -> None:
    calls.start(1)
    name = urlsplit(calls._urls["admin"]).path.strip("/")
    slow = calls.send(program.SLOW)
    calls.until((calls.folder / "slow").exists)
    # The database goes away as it is read (longer than two renewals of its lease), and comes back.
    calls.sql(f"REVOKE CONNECT ON DATABASE {name} FROM PUBLIC")
    calls.sql(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity"
        " WHERE usename = 'hp_ai_pytest' AND datname = %s",
        (name,),
    )
    calls.until(lambda: calls.logged("the words are kept until the database is back"))
    assert calls.job(slow) == ("running", 1)
    calls.sql(f"GRANT CONNECT ON DATABASE {name} TO PUBLIC")
    calls.until(lambda: calls.job(slow)[0] == "done")
    assert calls.job(slow) == ("done", 1), "handed in, not read again"
    assert calls.words() == [program.WORDS[program.SLOW]]

    # And one is asked for until the app is there to give it.
    calls.files.away = True
    late = calls.send(program.READ)
    calls.until(lambda: calls.files.asked.count(str(program.READ)) >= 3)
    calls.files.away = False
    calls.until(lambda: calls.job(late)[0] == "done")
    assert calls.job(late) == ("done", 1), "no attempt lost"
    assert calls.words()[1:] == [program.WORDS[program.READ]]


def test_told_to_stop_it_finishes_what_it_reads_and_gives_back_what_it_cannot(calls: Calls) -> None:
    run = calls.start(2)
    slow = calls.send(program.SLOW)
    calls.until((calls.folder / "slow").exists)
    calls.files.away = True
    waits = calls.send(program.READ)
    calls.until(lambda: str(program.READ) in calls.files.asked)
    run.send_signal(signal.SIGTERM)
    calls.until(lambda: not calls.ready.exists(), 1.5)
    late = calls.send(program.READ)
    assert calls.job(slow)[0] == "running", "still read"
    assert run.wait(20) == 0
    assert calls.job(slow) == ("done", 1)
    assert calls.words() == [program.WORDS[program.SLOW]]
    assert calls.job(waits) == ("pending", 0), "as if never taken: whoever is next has it at once"
    assert calls.job(late) == ("pending", 0)


def test_what_a_reading_used_is_kept_for_the_next_and_given_back_at_rest(calls: Calls) -> None:
    """Got from the system anew for each piece of a call, it cost a tenth of
    the time. 1.294.0"""
    parent = calls.start(1).pid
    reader, _clerk = Path(f"/proc/{parent}/task/{parent}/children").read_text(encoding="utf-8").split()

    def holds() -> int:
        """Of its own, in bytes."""
        for line in Path(f"/proc/{reader}/status").read_text(encoding="utf-8").splitlines():
            if line.startswith("RssAnon:"):
                return int(line.split()[1]) * 1024
        raise AssertionError("no such line")

    at_first = holds()
    calls.send(program.READ)
    calls.until(lambda: calls.words() == ["Notice period one month."])
    assert holds() > at_first + 0.8 * program.TAKES, "kept for the next"
    calls.until(lambda: holds() < at_first + 0.2 * program.TAKES)


def test_with_the_fast_reader_off_each_is_opened_here_and_left_to_whisper(calls: Calls) -> None:
    calls.start(1, call_reader.OFF, asks_every=60)
    assert calls.ready.read_text(encoding="utf-8") == "off"
    jobs = [calls.send(program.READ), calls.send(program.SLOW, maxSeconds=4)]
    # Told of each as it is queued, not when it next asks.
    calls.until(lambda: [calls.job(j)[0] for j in jobs] == ["done", "done"], 10)
    (left,) = calls.results("dictation.whisper")
    assert left.get("text") is None
    (refused,) = calls.results("dictation.transcribed")
    assert "longer than" in refused["error"]


def config(models: Path, **more: str) -> Any:
    env = {"HP_AI_DATABASE_URL": "postgresql://x", "HP_AI_DICTATION_PARAKEET_DIR": str(models), **more}
    return load_config(env)


class Fast:
    """In place of parakeet.alone(): what the check finds, and whether it loads."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch, found: dict[str, bool]) -> None:
        self.checks = 0
        self.found = found
        self.memory = True  # to load it into
        self.small_one_fails = 0  # so many times, before there is memory for it too
        self.missing = "malaysian"  # which of the small ones that is
        monkeypatch.setattr(parakeet, "installed", lambda _folder: True)
        monkeypatch.setattr(parakeet_check, "check_alone", self.check)
        real = parakeet.alone
        nothing: Any = object()

        def load(_folder: Path, _threads: int) -> Any:
            if not self.memory:
                raise MemoryError
            return nothing

        def small(which: str) -> Any:
            def load_it(folder: Path, threads: int) -> Any:
                if self.small_one_fails and self.missing == which:
                    self.small_one_fails -= 1
                    raise MemoryError
                return load(folder, threads)

            return load_it

        stands: dict[str, Any] = {
            "load": load,
            "load_malaysian": small("malaysian"),
            "load_chinese": small("chinese"),
            "find": lambda: nothing,
        }
        monkeypatch.setattr(parakeet, "alone", lambda folder, **kw: real(folder, **{**stands, **kw}))

    def check(self, _folder: Path, _timeout: float) -> dict[str, bool]:
        self.checks += 1
        return self.found


def test_who_reads_is_settled_before_anything_is_read(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    models = tmp_path / "models"
    models.mkdir()
    fast, says = call_reader.loaded(config(models))
    assert (type(fast), says) == (call_reader.OnlyOpens, "off"), "not installed"

    here = Fast(monkeypatch, {ENGLISH: True, MALAYSIAN: True, CHINESE: True})
    state = {"HP_AI_STATE_DIR": str(tmp_path / "state")}
    fast, says = call_reader.loaded(config(models, HP_AI_DICTATION_PARAKEET="off", **state))
    assert (type(fast), says, here.checks) == (call_reader.OnlyOpens, "off", 0)
    for _ in range(2):
        fast, says = call_reader.loaded(config(models, **state))
        assert (fast.usable, says) == (True, "parakeet")
        assert here.checks == 1, "known from the start before"
    here.memory = False
    with pytest.raises(SystemExit) as ended:
        call_reader.loaded(config(models, **state))
    assert ended.value.code == 1, "read right, but not loaded: tried again, not left to Whisper for good"
    here.memory = True

    (models / "encoder.onnx").write_bytes(b"another")
    here.found = {ENGLISH: False, MALAYSIAN: True, CHINESE: True}
    for n in (2, 3):
        fast, says = call_reader.loaded(config(models, **state))
        assert (type(fast), says, here.checks) == (call_reader.OnlyOpens, "whisper", n), "and checked again"
    for unfinished in ({ENGLISH: True}, {ENGLISH: True, MALAYSIAN: True}):
        here.found = unfinished
        with pytest.raises(SystemExit) as ended:
            call_reader.loaded(config(models, **state))
        assert ended.value.code == 1, "the check did not finish: started again, not left without a small one"


@pytest.mark.parametrize(("which", "name"), [("malaysian", MALAYSIAN), ("chinese", CHINESE)])
def test_a_small_model_is_asked_for_again_and_english_never_waits_for_good(
    which: str, name: str, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """Without it a call in its language is Whisper's to read (minutes
    behind), until the program is next started."""
    waited: list[float] = []
    monkeypatch.setattr(time, "sleep", waited.append)
    here = Fast(monkeypatch, {ENGLISH: True, MALAYSIAN: True, CHINESE: True})
    here.missing = which
    models = tmp_path / "models"
    models.mkdir()
    settings = config(models, HP_AI_STATE_DIR=str(tmp_path / "state"))

    def start(small_one_fails: int) -> tuple[bool, str, list[float]]:
        waited.clear()
        here.small_one_fails = small_one_fails
        fast, says = call_reader.loaded(settings)
        assert isinstance(fast, parakeet.Parakeet)
        return fast.whole, says, list(waited)

    assert start(0) == (True, "parakeet", [])
    assert start(2) == (True, "parakeet", [2.0, 5.0]), "there at the third time"
    assert start(99) == (False, "parakeet", [2.0, 5.0, 10.0]), "English is read without it"
    assert here.checks == 1, "and none of it is checked again"
    here.found = here.found | {name: False}
    (models / "model.onnx").write_bytes(b"another")
    assert start(99) == (True, "parakeet", []), "one that reads wrong here is not missed"


def test_a_setting_it_cannot_use_is_said_and_ends_it(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(os, "environ", {"HP_AI_DICTATION_PARAKEET": "maybe"})
    with pytest.raises(SystemExit) as ended:
        call_reader.run(tmp_path / "ready")
    assert ended.value.code == 1
    assert "HP_AI_DICTATION_PARAKEET must be on or off" in capsys.readouterr().err


def test_it_starts_with_one_thread_and_can_be_stopped_while_it_loads(tmp_path: Path) -> None:
    ready = tmp_path / "ready"
    ready.write_text("parakeet", encoding="utf-8")  # left by the one before
    stand_in = (
        "import os, sys, time, types\n"
        "from pathlib import Path\n"
        "ready = Path(sys.argv[1])\n"
        "def run(file):\n"
        "    assert file == ready and not file.exists()\n"
        "    assert os.environ['OPENBLAS_NUM_THREADS'] == '1' and 'numpy' not in sys.modules\n"
        "    print('loading', flush=True)\n"
        "    time.sleep(600)\n"
        "from hiringplug_ai import speech_worker\n"
        "reader = types.SimpleNamespace(run=run)\n"
        "sys.modules['hiringplug_ai.call_reader'] = reader\n"
        "sys.modules['hiringplug_ai'].call_reader = reader\n"
        "speech_worker.READY = ready\n"
        "speech_worker.main()\n"
    )
    env = {**os.environ, "PYTHONPATH": str(AI / "src")}
    run = subprocess.Popen(  # noqa: S603 # this Python, the lines above: no shell
        [sys.executable, "-c", stand_in, str(ready)], env=env, stdout=subprocess.PIPE
    )
    try:
        assert run.stdout is not None
        assert run.stdout.readline() == b"loading\n"
        run.send_signal(signal.SIGTERM)
        assert run.wait(5) == 0
    finally:
        run.kill()
        run.wait()
        run.stdout and run.stdout.close()


def test_a_child_says_what_it_reads_whatever_becomes_of_it() -> None:
    told: list[Any] = []
    line: Any = SimpleNamespace(reads=lambda s=0.0: told.append(s), rests=lambda: told.append("rests"))

    class Breaks:
        usable = True

        def reads(self, language: str) -> bool:
            return language == "zh"

        def read(
            self, audio: Any, began: Any = None, names: Any = (), language: str = "en"
        ) -> parakeet.Heard:
            told.append(["read", *names, language])
            raise RuntimeError("onnxruntime")

    watched = call_reader.Watched(Breaks(), line)
    assert (watched.reads("zh"), watched.reads("ms")) == (True, False)
    with pytest.raises(RuntimeError, match="onnxruntime"):
        watched.read(np.zeros(SAMPLE_RATE * 2, dtype=np.float32), names=["Dana Lim"], language="zh")
    assert told == [2.0, ["read", "Dana Lim", "zh"], "rests"]


def test_the_program_says_where_it_is_ready() -> None:
    compose = (AI.parent / "deploy" / "docker-compose.prod.yml").read_text(encoding="utf-8")
    assert f"test -e {speech_worker.READY}" in compose, "its container's health looks there"
