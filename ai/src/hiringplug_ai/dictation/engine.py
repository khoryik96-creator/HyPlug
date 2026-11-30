"""Reads recordings into text with a Whisper model on the CPU (faster-whisper,
8-bit weights). The model is loaded on first use and let go after a while
without use, so its memory (about 2 GB for turbo) is held only while people
dictate. One recording is read at a time.

Given prepare (the worker gives check.choose), the processor settings and
arithmetic that read a known clip right are found before the model is first
loaded (dictation/check.py); none: every reading says so at once. warm()
does that and loads the model ahead of the first recording (at the worker's
start), so the first words do not wait for it.

On some processors the 8-bit arithmetic goes wrong and the model writes
nothing but "!!!!" (its token 0) instead of words. Such an answer is never
handed back: the recording is read again with full 32-bit arithmetic (twice
the memory, slower), which is then kept for this worker's life; if that is
unreadable too, the recording is said to be unreadable."""

from __future__ import annotations

import io
import logging
import os
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .check import NOT_ON_THIS_PROCESSOR, Choice

log = logging.getLogger(__name__)

SAMPLE_RATE = 16000  # what Whisper hears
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


@dataclass(frozen=True)
class Reading:
    """What a recording said (text), how long it was, or why it could not be read."""

    text: str | None
    seconds: float | None
    error: str | None


def _load(folder: Path, threads: int, compute: str) -> Any:
    from faster_whisper import WhisperModel  # noqa: PLC0415 # heavy: imported only when dictation is used

    return WhisperModel(str(folder), device="cpu", compute_type=compute, cpu_threads=threads)


def _decode(data: bytes) -> Any:
    from faster_whisper.audio import decode_audio  # noqa: PLC0415 # as above

    return decode_audio(io.BytesIO(data), sampling_rate=SAMPLE_RATE)


class Engine:
    """The speech model, loaded when first needed and let go when idle."""

    def __init__(
        self,
        folder: Path,
        *,
        idle_seconds: float = 600.0,
        threads: int | None = None,
        clock: Callable[[], float] = time.monotonic,
        load: Callable[[Path, int, str], Any] = _load,
        decode: Callable[[bytes], Any] = _decode,
        prepare: Callable[[Path], Choice] | None = None,
    ) -> None:
        self.folder = folder
        self._prepare = prepare
        self._prepared = prepare is None
        self.usable = True  # False: no setting reads right on this processor
        self.idle_seconds = idle_seconds
        self.threads = threads or os.cpu_count() or 2
        self._clock = clock
        self._load = load
        self._decode = decode
        self._model: Any = None
        self.compute = "int8"  # 8-bit, unless it went wrong on this processor
        self._used = 0.0
        self._lock = threading.Lock()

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
    ) -> Reading:
        """The words heard in a recording. alive is called as each stretch is
        read: the job is still being worked on (its lease kept)."""
        with self._lock:
            self._get_ready()  # before anything imports CTranslate2 (decoding does)
        if not self.usable:
            return Reading(None, None, NOT_ON_THIS_PROCESSOR)
        try:
            audio = self._decode(data)
        except Exception:  # not a recording the decoder can play
            log.info("recording could not be decoded", exc_info=True)
            return Reading(None, None, "The recording could not be played: record it again.")
        seconds = round(len(audio) / SAMPLE_RATE, 1)
        if seconds > max_seconds:
            why = f"The recording is longer than {max_seconds // 60} minutes: stop and start again."
            return Reading(None, seconds, why)
        with self._lock:
            text = self._transcribe(audio, language, hints, alive)
            if garbled(text) and self.compute != SAFE_COMPUTE:
                log.warning(
                    "dictation model's 8-bit answer was unreadable: reading again with full arithmetic"
                )
                self.compute, self._model = SAFE_COMPUTE, None
                text = self._transcribe(audio, language, hints, alive)
            self._used = self._clock()
        if garbled(text):
            return Reading(None, seconds, UNREADABLE)
        return Reading(_RUN.sub(r"\1", text), seconds, None)

    def _get_ready(self) -> None:
        """Finds the settings that read right on this processor, once (under the lock)."""
        if self._prepared or self._prepare is None:
            return
        choice = self._prepare(self.folder)
        self._prepared = True
        if choice.compute is None:
            self.usable = False
            return
        os.environ.update(choice.env)  # read by CTranslate2 when it starts: it has not yet
        self.compute = choice.compute
        log.info("speech model settings chosen", extra={"setting": choice.name, "compute": choice.compute})

    def warm(self) -> None:
        """Gets ready and loads the model before the first recording (the worker's start)."""
        try:
            with self._lock:
                self._get_ready()
                if self.usable and self._model is None:
                    started = self._clock()
                    self._model = self._load(self.folder, self.threads, self.compute)
                    self._used = self._clock()
                    log.info(
                        "dictation model loaded ahead",
                        extra={"duration_ms": int((self._clock() - started) * 1000), "compute": self.compute},
                    )
        except Exception:  # the first recording tries again
            log.exception("the speech model could not be loaded ahead")

    def _transcribe(self, audio: Any, language: str, hints: str, alive: Callable[[], None]) -> str:
        """The words heard, with the model loaded (under the lock)."""
        if self._model is None:
            started = self._clock()
            self._model = self._load(self.folder, self.threads, self.compute)
            log.info(
                "dictation model loaded",
                extra={"duration_ms": int((self._clock() - started) * 1000), "compute": self.compute},
            )
            alive()
        segments, _ = self._model.transcribe(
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
        return " ".join(words).strip()

    def let_go_if_idle(self) -> bool:
        """Frees the model's memory when unused for idle_seconds; True when it did."""
        with self._lock:
            if self._model is None or self._clock() - self._used < self.idle_seconds:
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
