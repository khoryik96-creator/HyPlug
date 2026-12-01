"""Reads recordings into text with a Whisper model on the CPU (faster-whisper,
8-bit weights). The model is loaded on first use and let go after a while
without use, so its memory (about 2 GB for turbo) is held only while people
dictate. Several recordings are read at once (readers: the worker's
dictation slots, sharing one copy of the model), each with all the
processor's threads, in 8-bit arithmetic; in full arithmetic one at a time
(two at once each took several times as long as one alone, and passed their
leases).

Given prepare (the worker gives check.choose), the processor settings and
arithmetic that read a known clip right are found before the model is first
loaded (dictation/check.py); none: every reading says so at once. warm()
does that and loads the model ahead of the first recording (at the worker's
start), so the first words do not wait for it.

On some processors the 8-bit arithmetic goes wrong and the model writes
nothing but "!!!!" (its token 0) instead of words. Such an answer is never
handed back. The known clip is read again with the same model: read right,
it was this recording (music, noise) and it is said to be unreadable; read
wrong, the recording is read again with full 32-bit arithmetic (twice the
memory, slower), which is then kept for this worker's life.

When the check chose whisper.cpp (cpp.py: the same model, its own maths),
each recording is read by it in a process of its own, one at a time with all
the processor's threads but one, left to the rest of the server (nothing is
held between readings). Should its
answer go wrong, or it stop, while the known clip no longer reads right
either, the check is made again without it."""

from __future__ import annotations

import functools
import logging
import os
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from . import check
from .audio import SAMPLE_RATE, decode
from .check import NOT_ON_THIS_PROCESSOR, Choice
from .cpp import CODE as CPP_CODE
from .cpp import COMPUTE as CPP_COMPUTE
from .cpp import Cpp, CppError, reading_threads

log = logging.getLogger(__name__)

__all__ = ["SAMPLE_RATE", "Engine", "Reading", "TooLate", "garbled", "installed"]
SAFE_COMPUTE = "float32"  # full arithmetic, when 8-bit goes wrong on this processor
UNREADABLE = (
    "The speech model could not make out words in this recording (its answer was unreadable): "
    "try again, or type it."
)
_RUN = re.compile(r"([^\w\s])\1{3,}")  # one mark repeated: !!!!


def garbled(text: str) -> bool:
    """An answer of mostly one punctuation mark ("!!!!!!, In !!!!"): the
    model's arithmetic went wrong, not words heard. Letters in any script count."""
    marks = re.sub(r"\s+", "", text)
    if len(marks) < 12:
        return False
    return sum(ch.isalnum() for ch in marks) / len(marks) < 0.4


class TooLate(Exception):  # noqa: N818 # what it is, not an error
    """Its turn came after its sender stopped waiting: not read."""


@dataclass(frozen=True)
class Reading:
    """What a recording said (text), how long it was, or why it could not be read."""

    text: str | None
    seconds: float | None
    error: str | None


def _load(folder: Path, threads: int, compute: str, readers: int = 1) -> Any:
    from faster_whisper import WhisperModel  # noqa: PLC0415 # heavy: imported only when dictation is used

    # num_workers: that many recordings read at the same time (the weights
    # shared; each reading at once adds its working memory).
    return WhisperModel(
        str(folder), device="cpu", compute_type=compute, cpu_threads=threads, num_workers=readers
    )


class Engine:
    """The speech model, loaded when first needed and let go when idle."""

    def __init__(
        self,
        folder: Path,
        *,
        idle_seconds: float = 600.0,
        threads: int | None = None,
        readers: int = 1,
        clock: Callable[[], float] = time.monotonic,
        load: Callable[[Path, int, str], Any] | None = None,
        decode: Callable[[bytes], Any] = decode,
        prepare: Callable[..., Choice] | None = None,
        cpp: Cpp | None = None,
    ) -> None:
        self.folder = folder
        self.cpp = cpp  # whisper.cpp, when it is built (the check may choose it)
        self.cpp_code: str | None = None  # its processor code, once chosen
        self._cpp_failed = False  # it went wrong: the check is made without it
        self._prepare = prepare
        self._prepared = prepare is None
        self.usable = True  # False: no setting reads right on this processor
        self.idle_seconds = idle_seconds
        self.threads = threads or os.cpu_count() or 2
        self.readers = readers
        self._clock = clock
        self._load: Callable[[Path, int, str], Any] = (
            load if load is not None else functools.partial(_load, readers=readers)
        )
        self._decode = decode
        self._model: Any = None
        self.compute = "int8"  # 8-bit, unless it went wrong on this processor
        self._used = 0.0
        self._reading = 0  # recordings being read now (the model is not let go under them)
        # Guards the model and the settings; the reading itself is outside
        # it, so recordings are read at the same time. Readings wait on it
        # for their turn (one at a time in full arithmetic).
        self._lock = threading.Condition()
        # Set once ready (the check made and the model loaded, or tried):
        # dictation slots take recordings only then.
        self.ready = threading.Event()

    @property
    def loaded(self) -> bool:
        return self._model is not None

    def read(
        self,
        data: bytes,
        language: str,
        hints: str,
        max_seconds: int,
        alive: Callable[[], None] = lambda: None,
        *,
        too_late: Callable[[], bool] = lambda: False,
    ) -> Reading:
        """The words heard in a recording. alive is called as each stretch is
        read: the job is still being worked on (its lease kept). too_late:
        asked when its turn comes; TooLate is raised when its sender stopped
        waiting meanwhile."""
        with self._lock:
            self._get_ready()  # before the model is loaded: CTranslate2 takes its settings as it starts
        if not self.usable:
            return Reading(None, None, NOT_ON_THIS_PROCESSOR)
        try:
            audio = self._decode(data)
        except Exception:  # not a recording the decoder can play
            log.info("recording could not be decoded", exc_info=True)
            return Reading(None, None, "The recording could not be played: record it again.")
        seconds = round(len(audio) / SAMPLE_RATE, 1)
        if seconds > max_seconds:
            long = f"The recording is longer than {max_seconds // 60} minutes: stop and start again."
            return Reading(None, seconds, long)
        text, why = self._heard(audio, language, hints, alive, too_late)
        if why is not None:
            return Reading(None, seconds, why)
        return Reading(_RUN.sub(r"\1", text), seconds, None)

    def _heard(
        self,
        audio: Any,
        language: str,
        hints: str,
        alive: Callable[[], None],
        too_late: Callable[[], bool],
    ) -> tuple[str, str | None]:
        """The words heard, or why there are none. An unreadable answer (or
        whisper.cpp stopping) with the known clip still read right is the
        recording's; else the arithmetic's: it is changed and read again."""
        text, compute = self._attempt(audio, language, hints, alive, too_late)
        if (text is None or garbled(text)) and compute != SAFE_COMPUTE:
            if self._reads_clip_right(alive):
                return "", UNREADABLE  # this recording, not the arithmetic
            with self._lock:
                if self.compute == compute:  # not switched yet by another reading
                    self._switch_from(compute)
            if not self.usable:
                return "", NOT_ON_THIS_PROCESSOR
            text, _ = self._attempt(audio, language, hints, alive)
        if text is None or garbled(text):
            return "", UNREADABLE
        return text, None

    def _attempt(
        self,
        audio: Any,
        language: str,
        hints: str,
        alive: Callable[[], None],
        too_late: Callable[[], bool] = lambda: False,
    ) -> tuple[str | None, str]:
        """The words heard and the arithmetic (None: whisper.cpp stopped on it)."""
        try:
            return self._transcribe(audio, language, hints, alive, too_late)
        except CppError:
            return None, CPP_COMPUTE

    def _switch_from(self, compute: str) -> None:
        """After a wrong answer the known clip no longer reads right with
        either (under the lock): whisper.cpp is left for the check's next
        choice without it; 8-bit for full arithmetic."""
        if compute == CPP_COMPUTE:
            log.warning("whisper.cpp's answer was unreadable: the speech model is checked again without it")
            self._cpp_failed, self._prepared, self.cpp_code, self.compute = True, False, None, "int8"
            self._get_ready()
            return
        log.warning("dictation model's 8-bit answer was unreadable: reading again with full arithmetic")
        self.compute, self._model = SAFE_COMPUTE, None

    def _reads_clip_right(self, alive: Callable[[], None]) -> bool:
        """Whether the model, as it is, still reads the known clip right."""
        try:
            clip = self._decode(check.CLIP.read_bytes())
        except Exception:  # cannot tell: as if not
            log.warning("the known clip could not be decoded", exc_info=True)
            return False
        text, _ = self._attempt(clip, "en", "", alive)
        return text is not None and check.read_right(text)

    def _get_ready(self) -> None:
        """Finds the settings that read right on this processor, once (under the lock)."""
        if self._prepared or self._prepare is None:
            return
        try:
            choice = self._prepare(self.folder, cpp=None) if self._cpp_failed else self._prepare(self.folder)
        except Exception:  # the check itself broke: nothing learnt
            log.exception("the speech model check failed: the model reads with its own choice, unchecked")
            choice = Choice("unchecked", {}, "int8")
        self._prepared = True
        if choice.compute is None:
            self.usable = False
            return
        code = choice.env.get(CPP_CODE)
        if code is not None and self.cpp is not None:
            self.cpp_code, self.compute = code, CPP_COMPUTE
        else:
            os.environ.update(choice.env)  # read by CTranslate2 when it starts: it has not yet
            self.compute = choice.compute
        log.info("speech model settings chosen", extra={"setting": choice.name, "compute": choice.compute})

    def warm(self) -> None:
        """Gets ready and loads the model before the first recording (the worker's start)."""
        try:
            with self._lock:
                self._get_ready()
                if self.usable and self._model is None and self.cpp_code is None:
                    started = self._clock()
                    self._model = self._load(self.folder, self.threads, self.compute)
                    self._used = self._clock()
                    log.info(
                        "dictation model loaded ahead",
                        extra={"duration_ms": int((self._clock() - started) * 1000), "compute": self.compute},
                    )
        except Exception:  # the first recording tries again
            log.exception("the speech model could not be loaded ahead")
        finally:
            self.ready.set()

    def _limit(self) -> int:
        """How many recordings are read at once: in full arithmetic, and with
        whisper.cpp (all the threads but one each, the soonest done first), one."""
        return 1 if self.compute in (SAFE_COMPUTE, CPP_COMPUTE) else max(1, self.readers)

    def _in_use(self, alive: Callable[[], None], too_late: Callable[[], bool]) -> tuple[Any, str, str | None]:
        """The model (loaded when it is not) and its arithmetic once it is this
        reading's turn, counted as reading until _done."""
        with self._lock:
            while self._reading >= self._limit():
                self._lock.wait(timeout=5)
            if too_late():
                raise TooLate
            if self._model is None and self.cpp_code is None:
                started = self._clock()
                self._model = self._load(self.folder, self.threads, self.compute)
                log.info(
                    "dictation model loaded",
                    extra={"duration_ms": int((self._clock() - started) * 1000), "compute": self.compute},
                )
                alive()
            self._reading += 1
            return self._model, self.compute, self.cpp_code

    def _done(self) -> None:
        with self._lock:
            self._reading -= 1
            self._used = self._clock()
            self._lock.notify_all()

    def _transcribe(
        self,
        audio: Any,
        language: str,
        hints: str,
        alive: Callable[[], None],
        too_late: Callable[[], bool] = lambda: False,
    ) -> tuple[str, str]:
        """The words heard, and the arithmetic they were read with (other readings go on meanwhile)."""
        model, compute, code = self._in_use(alive, too_late)
        try:
            if code is not None and self.cpp is not None:
                threads = reading_threads(self.threads)
                return self.cpp.read(audio, language, hints, alive, threads=threads, code=code), compute
            segments, _ = model.transcribe(
                audio,
                language=language,
                beam_size=1,
                vad_filter=True,  # silences skipped: quicker, and nothing made up in them
                condition_on_previous_text=False,  # one misheard part does not repeat
                initial_prompt=hints or None,
            )
            words: list[str] = []
            for s in segments:  # read stretch by stretch as they are asked for
                words.append(s.text.strip())
                alive()
            return " ".join(words).strip(), compute
        finally:
            self._done()

    def let_go_if_idle(self) -> bool:
        """Frees the model's memory when unused for idle_seconds; True when it did."""
        with self._lock:
            if self._model is None or self._reading or self._clock() - self._used < self.idle_seconds:
                return False
            self._model = None
        log.info("dictation model let go (idle)")
        return True

    def watch(self, stop: threading.Event, every: float = 30.0) -> None:
        """Lets the model go when idle, until stop is set (a daemon thread)."""
        while not stop.wait(every):
            self.let_go_if_idle()


def installed(folder: Path) -> bool:
    return (folder / "model.bin").is_file()
