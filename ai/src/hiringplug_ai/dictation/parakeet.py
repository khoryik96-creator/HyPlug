"""Reads English recordings with NVIDIA's Parakeet (TDT 0.6b v2, 8-bit, on
ONNX Runtime): a twelfth to a twentieth of Whisper's work, and fewer words
wrong on English as spoken in Asia, so the words of a call come back as it is
spoken, several calls at once. It reads English only. The Malay and Chinese
words said in between come from a small model that hears the same sound beside
it (Scicom's Tiny Malaysian STT Transducer, under a twentieth of its size):
mixed.py puts them in. Names the page knows may be said come out as spelt
there (names.py). A piece it made hardly anything of, and without that
one (not there, or it broke) any it is unsure of, it says so, and Whisper
reads that piece again (jobs/dictation_transcribe.py). Numbers written in
words are made figures (figures.py).

One recording at a time, with up to 3 threads: at that a piece of 12 seconds
takes about one. The models (about 0.8 GB) are loaded by warm() or the first
recording, and let go after a while without use, as Whisper's is. Before
their first use a fresh process reads a known clip with each (check): one
whose sums go wrong on this processor, or that stops on it, is left off. A
check that did not finish (a busy server) says nothing about it: Whisper reads
meanwhile, and the worker checks again later. Without Parakeet Whisper reads
everything, as before it was there; after FAILURES readings in a row that
broke, too. What was said is never logged.

    python -m hiringplug_ai.dictation.parakeet [folder [alone]]
        reads the known clip twice with each, says how it went and how fast
        (in the AI worker's container: docker compose exec ai-worker
        /app/.venv/bin/python -m hiringplug_ai.dictation.parakeet);
        alone: as the program that only reads calls does, on one thread
"""

from __future__ import annotations

import functools
import itertools
import logging
import math
import os
import signal
import subprocess
import sys
import threading
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import numpy as np

from . import check
from .audio import SAMPLE_RATE, decode
from .cpp import cpus
from .engine import garbled
from .fetch_parakeet import installed, malaysian_folder
from .figures import figures
from .folder import parakeet_folder
from .malay_words import chinese
from .mixed import Named, with_malay_and_chinese
from .mixed_words import Tokens, text_of, words_of
from .names import Names, with_names
from .second_look import English
from .speech import SpeechFinder, joined

log = logging.getLogger(__name__)

__all__ = ["Checked", "FastReader", "Heard", "LeftToWhisper", "Parakeet", "alone", "installed"]

LONGEST_SECONDS = 30.0  # of speech read in one go
# Unsure of what it heard: how likely it held its own words (the mean of their
# log probabilities) in a second of speech or more, or hardly a word in four.
# Measured: these pick out what is not English, music, and far voices, about 1
# in 20 pieces of clear English.
LEAST_LIKELY = -0.25
JUDGED_FROM_SECONDS = 1.0
FEW_WORDS_FROM_SECONDS = 4.0
FEWEST_WORDS_A_SECOND = 0.5
CHARACTERS_A_WORD = 1.6  # Chinese ones, to a word of them
FAILURES = 3  # readings in a row that broke: off until the worker restarts
# At the start recordings wait for the check. One that did not finish by then
# (a busy server) is made again after these, then as often as the last, with
# more time: Whisper reads meanwhile.
CHECK_TIMEOUT_SECONDS = 120.0
CHECK_AGAIN_SECONDS = (60.0, 300.0, 1800.0)
CHECK_AGAIN_TIMEOUT_SECONDS = 600.0
# The browser cuts a recording at a pause (pieces.ts, QUIET); a loud end is
# the middle of what someone said.
QUIET = 0.015
EDGE_SECONDS = 0.1

# Said to the check: read as alone() reads.
ALONE = "alone"

# The two models, as the check names them.
ENGLISH, MALAYSIAN = "English", "Malay and Chinese"
READ_RIGHT, READ_WRONG = "read the known clip right", "read the known clip WRONG"

Model = Callable[[np.ndarray], Tokens]
Load = Callable[[Path, int], Model]


class Wrote(Tokens, Protocol):
    """What the English one makes of a recording: it can be asked how likely
    a name is where it wrote its own words (second_look.py)."""

    def likelier(self, where: range, words: str) -> float: ...


EnglishModel = Callable[[np.ndarray], Wrote]
# Which of the two read right on this processor, given their folder and the
# seconds that may take; one it did not come to its end with is left out.
Checked = Callable[[Path, float], dict[str, bool]]


@dataclass(frozen=True)
class Heard:
    """What it heard (figures for numbers), and whether that stands: not when
    it made hardly anything out, or was unsure with nothing to hear another
    language by."""

    text: str
    sure: bool


class LeftToWhisper(Exception):  # noqa: N818 # what it is, not an error
    """Instead of what is said: this recording is Whisper's to read (and why)."""


class FastReader(Protocol):
    """What a job asks of the fast reader (Parakeet; in the program that only
    reads calls, call_reader.py, what stands before it)."""

    @property
    def usable(self) -> bool: ...

    def read(
        self, audio: np.ndarray, began: Callable[[], None] = ..., names: Sequence[str] = ...
    ) -> Heard: ...


def threads_for(cpus: int) -> int:
    """Its threads: 3 (more gain little), one CPU left to the rest of the server."""
    return min(3, max(1, cpus - 1))


def _load(folder: Path, threads: int, *, alone: bool = False) -> EnglishModel:
    return English(_loaded(folder, threads, "nemo-conformer-tdt", alone=alone).asr)


def _load_malaysian(folder: Path, threads: int, *, alone: bool = False) -> Model:
    model = _loaded(malaysian_folder(folder), threads, "kaldi-rnnt", alone=alone)
    return lambda audio: model.recognize(audio, sample_rate=SAMPLE_RATE)


def _loaded(folder: Path, threads: int, kind: str, *, alone: bool) -> Any:
    import onnx_asr  # noqa: PLC0415 # loaded only where the reader is installed
    import onnxruntime  # type: ignore[import-untyped]  # noqa: PLC0415

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads, options.inter_op_num_threads = threads, 1
    # Its threads sleep while they wait, leaving the CPUs to Whisper's.
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    if alone:  # see alone(), below
        options.enable_cpu_mem_arena = options.enable_mem_pattern = False
        options.add_session_config_entry("session.disable_quant_qdq", "1")
    options.log_severity_level = 3
    return onnx_asr.load_model(
        kind,
        str(folder),
        quantization="int8",
        sess_options=options,
        providers=["CPUExecutionProvider"],
    ).with_timestamps()


class Parakeet:
    """The fast reader, loaded when first needed and let go when idle."""

    def __init__(
        self,
        folder: Path,
        *,
        threads: int | None = None,
        idle_seconds: float = 600.0,
        clock: Callable[[], float] = time.monotonic,
        load: Callable[[Path, int], EnglishModel] = _load,
        load_malaysian: Load | None = _load_malaysian,
        find: Callable[[], Callable[[np.ndarray], list[tuple[int, int]]]] = SpeechFinder,
        checked: Checked | None = None,
    ) -> None:
        self.folder = folder
        self.threads = threads or threads_for(cpus())
        self.idle_seconds = idle_seconds
        self.usable = True  # False: its check failed, or it broke FAILURES times in a row
        # Set once checked and loaded (or found not usable): recordings are
        # taken for it only then.
        self.ready = threading.Event()
        self._clock, self._load, self._find = clock, load, find
        self._load_malaysian = load_malaysian  # None: not there, or not known to work here
        self._malaysian_there = load_malaysian  # what it was given
        self._checked = checked or check_in_fresh_process
        self._known: dict[str, bool] = {}  # what the checks have shown of each: right or wrong
        self._settled = False  # nothing left to check
        self._lock = threading.Lock()  # one recording at a time; guards what follows
        self._model: EnglishModel | None = None
        self._malaysian: Model | None = None
        self._speech: Callable[[np.ndarray], list[tuple[int, int]]] | None = None
        self._used = 0.0
        self._broke = 0

    @property
    def loaded(self) -> bool:
        return self._model is not None

    @property
    def settled(self) -> bool:
        """Whether nothing is left to check: usable then says how it is."""
        return self._settled

    @property
    def reads_right(self) -> bool:
        """Whether the English one read right in its check here. One that is
        not usable all the same could not be loaded (no memory just then)."""
        return bool(self._known.get(ENGLISH))

    @property
    def could_not_load(self) -> bool:
        """Whether only that keeps it from being used: worth trying again, as
        one that broke FAILURES times in a row is not."""
        return self.reads_right and not self.usable and self._broke < FAILURES

    @property
    def whole(self) -> bool:
        """Whether the small one, where it read right in its check, is loaded too."""
        return self._malaysian is not None or not self._known.get(MALAYSIAN)

    def warm(self, timeout: float = CHECK_TIMEOUT_SECONDS) -> None:
        """Checks both on this processor, then loads them (the worker's
        start). Where a check did not finish, Whisper reads for the English
        one, and the small one's words are left out, until check_again."""
        try:
            self._known |= self._checked(self.folder, timeout)
            right, beside = self._known.get(ENGLISH), self._known.get(MALAYSIAN)
            self._settled = right is False or None not in (right, beside)
            if not right:
                self.usable = False
                log.warning(
                    "the fast English reader's check did not finish: Whisper reads until it is made again"
                    if right is None
                    else "the fast English reader failed its check on this processor: Whisper reads all"
                )
                return
            self._load_malaysian = self._malaysian_there if beside else None
            if not beside:
                log.warning(
                    "the check of the reader of Malay and Chinese words did not finish: to be made again"
                    if beside is None
                    else "the reader of Malay and Chinese words is not there or failed its check: off"
                )
            started = self._clock()
            with self._lock:
                self._get_model()
                self.usable = self._broke < FAILURES
            log.info(
                "fast English reader loaded",
                extra={
                    "duration_ms": int((self._clock() - started) * 1000),
                    "threads": self.threads,
                    "malay_and_chinese": self._malaysian is not None,
                },
            )
        except Exception:
            self.usable, self._settled = False, True
            log.exception("the fast English reader could not be loaded: Whisper reads all")
        finally:
            self.ready.set()

    def check_again(self, stop: threading.Event, waits: Sequence[float] = CHECK_AGAIN_SECONDS) -> None:
        """Makes the check again until it has finished, or stop is set. One
        that was only slow says nothing against a reader; one that read wrong,
        or stopped on this processor, is not asked again."""
        after = itertools.chain(waits, itertools.repeat(waits[-1]))
        while not self._settled and not stop.wait(next(after)):
            self.warm(CHECK_AGAIN_TIMEOUT_SECONDS)

    def _get_model(self) -> EnglishModel:
        # Loaded by warm() or a dictation slot, never one of the slots that
        # run lower: their threads keep the priority of the thread that made them.
        if self._speech is None:
            self._speech = self._find()
        if self._model is None:
            self._model = self._load(self.folder, self.threads)
        if self._malaysian is None and self._load_malaysian is not None:
            try:
                self._malaysian = self._load_malaysian(self.folder, self.threads)
            except Exception:
                self._load_malaysian = None
                log.exception("the reader of Malay and Chinese words could not be loaded: off")
        self._used = self._clock()
        return self._model

    def read(
        self, audio: np.ndarray, began: Callable[[], None] = lambda: None, names: Sequence[str] = ()
    ) -> Heard:
        """What is said in the recording (nothing said: no words, surely).
        began is called when its turn comes; names may be said in it. An
        exception: it broke."""
        with self._lock:
            began()
            try:
                heard = self._read(audio, Names(names))
            except Exception:
                self._broke += 1
                if self._broke >= FAILURES:
                    self.usable = False
                    self._model = self._malaysian = None
                    log.warning("the fast English reader broke %d times in a row: off", FAILURES)
                raise
            finally:
                self._used = self._clock()
            self._broke = 0
            return heard

    def _read(self, audio: np.ndarray, names: Names) -> Heard:
        audio = audio.astype(np.float32)
        model = self._get_model()
        assert self._speech is not None  # noqa: S101 # _get_model made it
        words: list[str] = []
        sure = True
        for parts in joined(self._speech(audio), LONGEST_SECONDS):
            speech = np.concatenate([audio[a:b] for a, b in parts])
            seconds = len(speech) / SAMPLE_RATE
            got = model(speech)
            named: Named = functools.partial(with_names, names=names, likelier=got.likelier)
            text = self._mixed(got, speech, named)
            if text is None:
                text = text_of(named(words_of(got), [])[0]) if names.all else got.text.strip()
                sure = sure and sure_of(text, got.logprobs or [], seconds)
            else:  # Whisper, asked again, was right no more often, but where hardly anything was made out
                heard = words_in(got.text) > 0 or seconds < JUDGED_FROM_SECONDS
                sure = sure and heard and enough(text, seconds) and not garbled(text)
            if text:
                words.append(text)
        edge = int(EDGE_SECONDS * SAMPLE_RATE)
        text = figures(" ".join(words), cut_start=_loud(audio[:edge]), cut_end=_loud(audio[-edge:]))
        return Heard(text, sure)

    def _mixed(self, english: Tokens, speech: np.ndarray, named: Named) -> str | None:
        """Its words with the names, Malay and Chinese said in between; None:
        the reader of those languages is not there, or broke."""
        if self._malaysian is None:
            return None
        try:
            return with_malay_and_chinese(english, self._malaysian(speech), named)
        except Exception:  # its own error, never the words heard
            log.warning("the reader of Malay and Chinese words broke on a recording", exc_info=True)
            return None

    def let_go_if_idle(self) -> bool:
        """Frees the models' memory when unused for idle_seconds; True when it did."""
        with self._lock:
            if self._model is None or self._clock() - self._used < self.idle_seconds:
                return False
            self._model = self._malaysian = None
        log.info("fast English reader let go (idle)")
        return True


def alone(folder: Path, **kw: Any) -> Parakeet:
    """The reader as the program that only reads calls has it (call_reader.py):
    loaded once and kept, then read with by several processes forked from it.
    So one thread (one with threads of its own cannot be forked, and a piece
    each is more than threads bring), and no memory pools: each of them would
    keep one, where so they share all that is loaded. With the pools off the
    8-bit weights are made ready once, as they are loaded, not for every
    piece. The same words come out, to the last digit."""
    way: dict[str, Any] = {
        "threads": 1,
        "idle_seconds": math.inf,
        "load": functools.partial(_load, alone=True),
        "load_malaysian": functools.partial(_load_malaysian, alone=True),
        "checked": check_alone,
    }
    return Parakeet(folder, **{**way, **kw})


def _loud(edge: np.ndarray) -> bool:
    return len(edge) > 0 and float(np.sqrt(np.mean(np.square(edge)))) >= QUIET


def sure_of(text: str, logprobs: list[float], seconds: float) -> bool:
    """Whether what it wrote for that much speech is to be trusted."""
    if seconds >= JUDGED_FROM_SECONDS and (not logprobs or sum(logprobs) / len(logprobs) < LEAST_LIKELY):
        return False
    return enough(text, seconds) and not garbled(text)


def enough(text: str, seconds: float) -> bool:
    """Whether that is as much as is said in so many seconds of speech: any
    word, or in a longer one a word in two seconds."""
    words = words_in(text)
    if seconds >= FEW_WORDS_FROM_SECONDS:
        return words / seconds >= FEWEST_WORDS_A_SECOND
    return words > 0 or seconds < JUDGED_FROM_SECONDS


def words_in(text: str) -> float:
    """How many words that is, marks by themselves being none."""
    characters = sum(map(chinese, text))
    others = "".join(" " if chinese(c) else c for c in text).split()
    return sum(any(map(str.isalnum, w)) for w in others) + characters / CHARACTERS_A_WORD


def check_in_fresh_process(
    folder: Path, timeout: float = CHECK_TIMEOUT_SECONDS, how: tuple[str, ...] = ()
) -> dict[str, bool]:
    """Whether each of the two read the known clip right, twice, in a process
    of their own: a processor one cannot run on stops that process, not the
    worker. One is left out when the check did not come to its end with it (a
    busy server, no memory): that says nothing about it. how: ALONE or none."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("HP_")}  # none of the worker's settings
    try:
        done = subprocess.run(  # noqa: S603 # this Python, this module, a folder: no shell
            [sys.executable, "-m", "hiringplug_ai.dictation.parakeet", str(folder), *how],
            env=env,
            capture_output=True,
            text=True,
            errors="replace",
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired as late:
        log.warning("the fast English reader's check did not finish", exc_info=True)
        said = late.stdout or b""
        return _said_of_each(said.decode(errors="replace") if isinstance(said, bytes) else said)
    except OSError:
        log.warning("the fast English reader's check could not run", exc_info=True)
        return {}
    if done.returncode != 0:
        log.warning(
            "the fast English reader's check failed",
            extra={"exit_code": done.returncode, "stderr": done.stderr[-500:]},
        )
    log.info("fast English reader checked: %s", done.stdout.strip()[-300:])
    said_of = _said_of_each(done.stdout)
    if done.returncode == -signal.SIGKILL:  # stopped from outside: the server was out of memory
        return said_of
    return {ENGLISH: False, MALAYSIAN: False} | said_of  # nothing said of one: it stopped there


def check_alone(folder: Path, timeout: float = CHECK_TIMEOUT_SECONDS) -> dict[str, bool]:
    """That check, of the two as alone() reads with them."""
    return check_in_fresh_process(folder, timeout, (ALONE,))


def _said_of_each(said: str) -> dict[str, bool]:
    return {
        name: right
        for name in (ENGLISH, MALAYSIAN)
        for right, words in ((True, READ_RIGHT), (False, READ_WRONG))
        if f"{name}: {words}" in said
    }


def main(argv: list[str]) -> int:
    """Reads the known clip twice with each: 0 right, 1 one of them wrong, 2 not installed."""
    folder = Path(argv[1]) if len(argv) > 1 else parakeet_folder()
    if not installed(folder):
        print(f"no fast English reader in {folder}: run task setup (HP_AI_DICTATION_MODEL turbo)")
        return 2
    clip: Any = decode(check.CLIP)
    by_itself = ALONE in argv[2:]
    english = (alone if by_itself else Parakeet)(folder, load_malaysian=None)
    load_small = functools.partial(_load_malaysian, alone=True) if by_itself else _load_malaysian

    def in_english(audio: np.ndarray) -> str:
        heard = english.read(audio)
        return heard.text if heard.sure else ""

    right = _reads_right(ENGLISH, in_english, clip)
    if not installed(folder, malaysian=True):
        print(f"{MALAYSIAN}: not installed (run task setup)")
        return 0 if right else 1
    malaysian = load_small(folder, english.threads)
    return 0 if _reads_right(MALAYSIAN, lambda a: malaysian(a).text, clip) and right else 1


def _reads_right(name: str, read: Callable[[np.ndarray], str], clip: Any) -> bool:
    """Said line by line, at once: should the second one stop the process, the first one's word stands."""
    read(clip[: SAMPLE_RATE * 2])  # loaded before it is timed
    for _ in range(check.READINGS):
        started = time.monotonic()
        text = read(clip)
        took = time.monotonic() - started
        if not check.read_right(text):
            print(f"{name}: {READ_WRONG}", flush=True)
            return False
    print(f"{name}: {READ_RIGHT}, {check.CLIP_SECONDS / took:.0f} times faster than speech", flush=True)
    return True


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
