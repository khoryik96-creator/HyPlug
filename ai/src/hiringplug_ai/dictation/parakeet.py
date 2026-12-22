"""Reads English recordings with NVIDIA's Parakeet (TDT 0.6b v2, 8-bit, on
ONNX Runtime): a twelfth to a twentieth of Whisper's work, and fewer words
wrong on English as spoken in Asia, so the words of a call come back as it is
spoken, several calls at once. It reads English only, and is told nothing to
expect; so it says when it is unsure, and Whisper reads that piece again
(jobs/dictation_transcribe.py). Numbers it writes in words are made figures
(figures.py).

One recording at a time, with up to 3 threads: at that a piece of 12 seconds
takes well under one. The model (about 0.7 GB) is loaded by warm() or the
first recording, and let go after a while without use, as Whisper's is.
Before its first use a fresh process reads a known clip with it (check): on a
processor where its sums go wrong, or that it stops on, it is left off and
Whisper reads everything, as before it was there. After FAILURES readings in
a row that broke, too. What was said is never logged.

    python -m hiringplug_ai.dictation.parakeet [folder]
        reads the known clip twice, says how it went and how fast (in the AI
        worker's container: docker compose exec ai-worker
        /app/.venv/bin/python -m hiringplug_ai.dictation.parakeet)
"""

from __future__ import annotations

import logging
import os
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import numpy as np

from . import check
from .audio import SAMPLE_RATE, decode
from .cpp import cpus
from .engine import garbled
from .fetch_parakeet import installed
from .figures import figures
from .folder import parakeet_folder
from .speech import SpeechFinder, joined

log = logging.getLogger(__name__)

__all__ = ["Heard", "Parakeet", "installed"]

LONGEST_SECONDS = 30.0  # of speech read in one go
# Unsure of what it heard: how likely it held its own words (the mean of their
# log probabilities) in a second of speech or more, or hardly a word in four.
# Measured: these pick out what is not English, music, and far voices, about 1
# in 20 pieces of clear English.
LEAST_LIKELY = -0.25
JUDGED_FROM_SECONDS = 1.0
FEW_WORDS_FROM_SECONDS = 4.0
FEWEST_WORDS_A_SECOND = 0.5
FAILURES = 3  # readings in a row that broke: off until the worker restarts
CHECK_TIMEOUT_SECONDS = 120.0
# The browser cuts a recording at a pause (pieces.ts, QUIET); a loud end is
# the middle of what someone said.
QUIET = 0.015
EDGE_SECONDS = 0.1


class Tokens(Protocol):
    """What the model answers: its words, and how likely each part of them was."""

    @property
    def text(self) -> str: ...
    @property
    def logprobs(self) -> list[float] | None: ...


@dataclass(frozen=True)
class Heard:
    """What it heard (figures for numbers), and whether it is sure of it."""

    text: str
    sure: bool


def threads_for(cpus: int) -> int:
    """Its threads: 3 (more gain little), one CPU left to the rest of the server."""
    return min(3, max(1, cpus - 1))


def _load(folder: Path, threads: int) -> Callable[[np.ndarray], Tokens]:
    import onnx_asr  # noqa: PLC0415 # loaded only where the reader is installed
    import onnxruntime  # type: ignore[import-untyped]  # noqa: PLC0415

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads, options.inter_op_num_threads = threads, 1
    # Its threads sleep while they wait, leaving the CPUs to Whisper's.
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    options.log_severity_level = 3
    model = onnx_asr.load_model(
        "nemo-conformer-tdt",
        str(folder),
        quantization="int8",
        sess_options=options,
        providers=["CPUExecutionProvider"],
    ).with_timestamps()
    return lambda audio: model.recognize(audio, sample_rate=SAMPLE_RATE)


class Parakeet:
    """The fast reader, loaded when first needed and let go when idle."""

    def __init__(
        self,
        folder: Path,
        *,
        threads: int | None = None,
        idle_seconds: float = 600.0,
        clock: Callable[[], float] = time.monotonic,
        load: Callable[[Path, int], Callable[[np.ndarray], Tokens]] = _load,
        find: Callable[[], Callable[[np.ndarray], list[tuple[int, int]]]] = SpeechFinder,
        checked: Callable[[Path], bool] | None = None,
    ) -> None:
        self.folder = folder
        self.threads = threads or threads_for(cpus())
        self.idle_seconds = idle_seconds
        self.usable = True  # False: its check failed, or it broke FAILURES times in a row
        # Set once checked and loaded (or found not usable): recordings are
        # taken for it only then.
        self.ready = threading.Event()
        self._clock, self._load, self._find = clock, load, find
        self._checked = checked or check_in_fresh_process
        self._lock = threading.Lock()  # one recording at a time; guards what follows
        self._model: Callable[[np.ndarray], Tokens] | None = None
        self._speech: Callable[[np.ndarray], list[tuple[int, int]]] | None = None
        self._used = 0.0
        self._broke = 0

    @property
    def loaded(self) -> bool:
        return self._model is not None

    def warm(self) -> None:
        """Checks it on this processor, then loads it (the worker's start)."""
        try:
            if not self._checked(self.folder):
                self.usable = False
                log.warning("the fast English reader failed its check on this processor: Whisper reads all")
                return
            started = self._clock()
            with self._lock:
                self._get_model()
            log.info(
                "fast English reader loaded",
                extra={"duration_ms": int((self._clock() - started) * 1000), "threads": self.threads},
            )
        except Exception:
            self.usable = False
            log.exception("the fast English reader could not be loaded: Whisper reads all")
        finally:
            self.ready.set()

    def _get_model(self) -> Callable[[np.ndarray], Tokens]:
        # Loaded by warm() or a dictation slot, never one of the slots that
        # run lower: its threads keep the priority of the thread that made them.
        if self._speech is None:
            self._speech = self._find()
        if self._model is None:
            self._model = self._load(self.folder, self.threads)
        self._used = self._clock()
        return self._model

    def read(self, audio: np.ndarray, began: Callable[[], None] = lambda: None) -> Heard:
        """What is said in the recording (nothing said: no words, surely).
        began is called when its turn comes. An exception: it broke."""
        with self._lock:
            began()
            try:
                heard = self._read(audio)
            except Exception:
                self._broke += 1
                if self._broke >= FAILURES:
                    self.usable, self._model = False, None
                    log.warning("the fast English reader broke %d times in a row: off", FAILURES)
                raise
            finally:
                self._used = self._clock()
            self._broke = 0
            return heard

    def _read(self, audio: np.ndarray) -> Heard:
        audio = audio.astype(np.float32)
        model = self._get_model()
        assert self._speech is not None  # noqa: S101 # _get_model made it
        words: list[str] = []
        sure = True
        for parts in joined(self._speech(audio), LONGEST_SECONDS):
            got = model(np.concatenate([audio[a:b] for a, b in parts]))
            text = got.text.strip()
            sure = sure and sure_of(text, got.logprobs or [], sum(b - a for a, b in parts) / SAMPLE_RATE)
            if text:
                words.append(text)
        edge = int(EDGE_SECONDS * SAMPLE_RATE)
        text = figures(" ".join(words), cut_start=_loud(audio[:edge]), cut_end=_loud(audio[-edge:]))
        return Heard(text, sure)

    def let_go_if_idle(self) -> bool:
        """Frees the model's memory when unused for idle_seconds; True when it did."""
        with self._lock:
            if self._model is None or self._clock() - self._used < self.idle_seconds:
                return False
            self._model = None
        log.info("fast English reader let go (idle)")
        return True


def _loud(edge: np.ndarray) -> bool:
    return len(edge) > 0 and float(np.sqrt(np.mean(np.square(edge)))) >= QUIET


def sure_of(text: str, logprobs: list[float], seconds: float) -> bool:
    """Whether what it wrote for that much speech is to be trusted."""
    if seconds >= JUDGED_FROM_SECONDS and (not logprobs or sum(logprobs) / len(logprobs) < LEAST_LIKELY):
        return False
    if seconds >= FEW_WORDS_FROM_SECONDS and len(text.split()) / seconds < FEWEST_WORDS_A_SECOND:
        return False
    return not garbled(text)


def check_in_fresh_process(folder: Path, timeout: float = CHECK_TIMEOUT_SECONDS) -> bool:
    """Whether it reads the known clip right, twice, in a process of its own: a
    processor it cannot run on stops that process, not the worker."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("HP_")}  # none of the worker's settings
    try:
        done = subprocess.run(  # noqa: S603 # this Python, this module, a folder: no shell
            [sys.executable, "-m", "hiringplug_ai.dictation.parakeet", str(folder)],
            env=env,
            capture_output=True,
            text=True,
            errors="replace",
            timeout=timeout,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        log.warning("the fast English reader's check did not finish", exc_info=True)
        return False
    if done.returncode != 0:
        log.warning(
            "the fast English reader's check failed",
            extra={"exit_code": done.returncode, "stderr": done.stderr[-500:]},
        )
        return False
    log.info("fast English reader checked: %s", done.stdout.strip()[-200:])
    return True


def main(argv: list[str]) -> int:
    """Reads the known clip twice: 0 right, 1 wrong, 2 not installed."""
    folder = Path(argv[1]) if len(argv) > 1 else parakeet_folder()
    if not installed(folder):
        print(f"no fast English reader in {folder}: run task setup (HP_AI_DICTATION_MODEL turbo)")
        return 2
    reader = Parakeet(folder)
    clip: Any = decode(check.CLIP)
    reader.read(clip[: SAMPLE_RATE * 2])  # loaded before it is timed
    for _ in range(check.READINGS):
        started = time.monotonic()
        heard = reader.read(clip)
        took = time.monotonic() - started
        if not heard.sure or not check.read_right(heard.text):
            print("read the known clip WRONG")
            return 1
    print(f"read the known clip right, {check.CLIP_SECONDS / took:.0f} times faster than speech")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
