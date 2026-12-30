"""A version of the program that reads recorded calls, run as a server runs it:
from its own code, with the real models and nothing set but what a server
sets, on a queue of its own."""

from __future__ import annotations

import functools
import os
import statistics
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import numpy as np
import psycopg
from psycopg.types.json import Jsonb

from hiringplug_ai.dictation.audio import SAMPLE_RATE, decode, wav
from hiringplug_ai.dictation.check import CLIP
from hiringplug_ai.dictation.parakeet_models import overflows

# The program, with its file that says "ready" where two versions do not share one.
START = (
    "import sys; from pathlib import Path; from hiringplug_ai import speech_worker as program;"
    " program.READY = Path(sys.argv[1]); program.main()"
)
READY_SECONDS = 180.0  # its models are checked and loaded in that
WORDS_SECONDS = 60.0
# As long as the page lets a piece of a call get (CALL_PIECES in
# web/src/components/dictation/pieces.ts), unless many call at once.
PIECE_SECONDS = 20
# How many times as long as with the version before is no longer chance (Took.times).
SLOWER = 1.05


@dataclass(frozen=True)
class Read:
    """What came of some pieces of calls sent at the same moment."""

    seconds: float  # until the last of them was answered
    words: list[str]
    left_to_whisper: int
    start: int = 0  # the how-manieth of the starts the two versions are given together


@dataclass
class Took:
    """The same pieces, sent again and again to this version and the one before."""

    now: list[Read] = field(default_factory=list)
    before: list[Read] = field(default_factory=list)

    @property
    def seconds(self) -> float:
        return min(read.seconds for read in self.now)

    @property
    def seconds_before(self) -> float | None:
        """None: there is nothing to compare with, or the version before left these to Whisper."""
        return min((read.seconds for read in self._read_before), default=None)

    @property
    def _read_before(self) -> list[Read]:
        return [read for read in self.before if not read.left_to_whisper]

    @property
    def times(self) -> float | None:
        """How many times as long this version takes as the one before. None: as seconds_before.

        The less of two figures: its quickest reading beside the quickest before, and the middle
        one of the starts, each compared in itself. A slower version moves both. One lucky reading
        (some are a tenth quicker than all others) moves only the first, a machine busy with
        something else for a while only the second."""
        if self.seconds_before is None:
            return None
        now, before = _by_start(self.now), _by_start(self._read_before)
        each = [now[start] / before[start] for start in now.keys() & before.keys()]
        return min(self.seconds / self.seconds_before, statistics.median(each))

    @property
    def slower(self) -> bool:
        return self.times is not None and self.times > SLOWER

    def cost(self, sums: float) -> float:
        """In the English model's own sums for the piece (seconds)."""
        return self.seconds / sums

    def looks_slow(self, sums: float, limit: float) -> bool:
        """So far: than the version before, or for what it may cost."""
        return self.slower or self.cost(sums) > limit


def _by_start(reads: list[Read]) -> dict[int, float]:
    """The quickest of each start."""
    quickest: dict[int, float] = {}
    for read in reads:
        quickest[read.start] = min(read.seconds, quickest.get(read.start, read.seconds))
    return quickest


class Version:
    """checkout: where its code is; urls: its database, with nothing else on the queue."""

    def __init__(
        self, checkout: Path, models: Path, urls: dict[str, str], piece_url: str, logs: Path
    ) -> None:
        self._urls, self._piece_url = urls, piece_url
        self._db = psycopg.connect(urls["admin"], autocommit=True)
        self._db.execute("DELETE FROM job")
        self._log, self._ready = logs / "log", logs / "ready"
        self._sent = 0
        ai = checkout / "ai"
        own = ai / ".venv" / "bin" / "python"  # with the libraries that version was made with
        env = {name: os.environ[name] for name in ("PATH", "HOME") if name in os.environ}
        env |= {"PYTHONPATH": str(ai / "src"), "HP_AI_DATABASE_URL": urls["ai"]}
        env |= {"HP_AI_DICTATION_PARAKEET_DIR": str(models)}
        with self._log.open("wb") as log:
            self._run = subprocess.Popen(  # noqa: S603 # this Python, HyPlug's own code: no shell
                [str(own) if own.exists() else sys.executable, "-c", START, str(self._ready)],
                cwd=ai,
                env=env,
                stdout=log,
                stderr=log,
            )

    def reads_itself(self) -> bool:
        """Waits until it takes calls: whether its fast readers read them on
        this machine, or it leaves them all to Whisper."""
        says: str = self._until(self._says, READY_SECONDS)
        return says == "parakeet"

    def _says(self) -> str:
        """Who reads, once it is written: the file is there, empty, a moment before."""
        return self._ready.read_text(encoding="utf-8") if self._ready.exists() else ""

    def reads(self, *languages: str) -> Read:
        """A piece of a call set to each of these, all sent at the same moment."""
        ids = []
        began = time.monotonic()
        with self._db.transaction():
            for language in languages:
                self._sent += 1
                ids.append(f"dic_{self._sent:026d}")
                piece = {
                    "dictationId": ids[-1],
                    "downloadUrl": self._piece_url,
                    "contentType": "audio/wav",
                    "language": language,
                    "hints": "",
                    "maxSeconds": 600,
                }
                self._db.execute(
                    "SELECT job_enqueue(%s, 'ai', 'dictation.transcribe', %s, 'req_calls',"
                    " p_priority => 1::smallint)",
                    (self._urls["tenant"], Jsonb(piece)),
                )
        answers = self._until(functools.partial(self._answers, ids), WORDS_SECONDS)
        return Read(
            time.monotonic() - began,
            [payload.get("text") or "" for kind, payload in answers if kind == "dictation.transcribed"],
            sum(kind == "dictation.whisper" for kind, _ in answers),
        )

    def _answers(self, ids: list[str]) -> list[tuple[str, dict[str, Any]]] | None:
        rows = self._db.execute(
            "SELECT kind, payload FROM job WHERE kind IN ('dictation.transcribed', 'dictation.whisper')"
            " AND payload->>'dictationId' = ANY(%s)",
            (ids,),
        ).fetchall()
        return rows if len(rows) == len(ids) else None

    def _until(self, true: Callable[[], Any], seconds: float) -> Any:
        end = time.monotonic() + seconds
        while time.monotonic() < end and self._run.poll() is None:
            if got := true():
                return got
            time.sleep(0.005)
        raise AssertionError(f"the program in {self._log.parent.name} did not answer:\n{self.said()}")

    def said(self) -> str:
        """The end of its log: never what was said in a call."""
        return self._log.read_text(encoding="utf-8", errors="replace")[-6000:]

    def end(self) -> None:
        self._run.terminate()
        self._run.wait(60)
        self._db.close()


@contextmanager
def served_piece(folder: Path) -> Iterator[str]:
    """HyPlug's file server, with a piece of a call: the known recording
    (check.py), and its beginning once more."""
    piece = np.tile(decode(CLIP), 2)[: PIECE_SECONDS * SAMPLE_RATE]
    (folder / "piece.wav").write_bytes(wav(piece))

    class Quiet(SimpleHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *_args: Any) -> None:
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(folder)))
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}/piece.wav"
    finally:
        server.shutdown()
        server.server_close()


def english_sums(models: Path) -> Callable[[], float]:
    """How long the English model's own sums for the piece take on this
    machine, on one thread: no version does without them, so a limit counted
    in them holds on a slow machine as on a fast one."""
    import onnxruntime  # type: ignore[import-untyped]  # noqa: PLC0415 # loaded only where the reader is installed

    alone = onnxruntime.SessionOptions()
    alone.intra_op_num_threads = alone.inter_op_num_threads = 1
    if overflows():  # as the reader has them done there
        alone.add_session_config_entry("session.x64quantprecision", "1")
    model = onnxruntime.InferenceSession(
        str(models / "encoder-model.int8.onnx"), alone, providers=["CPUExecutionProvider"]
    )
    frames = PIECE_SECONDS * 100 + 1
    speech = np.random.default_rng(0).normal(size=(1, 128, frames)).astype(np.float32)

    def once() -> float:
        began = time.monotonic()
        model.run(None, {"audio_signal": speech, "length": np.array([frames], dtype=np.int64)})
        return time.monotonic() - began

    return once
