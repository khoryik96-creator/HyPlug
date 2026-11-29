"""Reads recordings into text with a Whisper model on the CPU (faster-whisper,
8-bit weights). The model is loaded on first use and let go after a while
without use, so its memory (about 2 GB for turbo) is held only while people
dictate. One recording is read at a time."""

from __future__ import annotations

import io
import logging
import os
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)

SAMPLE_RATE = 16000  # what Whisper hears


@dataclass(frozen=True)
class Reading:
    """What a recording said (text), how long it was, or why it could not be read."""

    text: str | None
    seconds: float | None
    error: str | None


def _load(folder: Path, threads: int) -> Any:
    from faster_whisper import WhisperModel  # noqa: PLC0415 # heavy: imported only when dictation is used

    return WhisperModel(str(folder), device="cpu", compute_type="int8", cpu_threads=threads)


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
        load: Callable[[Path, int], Any] = _load,
        decode: Callable[[bytes], Any] = _decode,
    ) -> None:
        self.folder = folder
        self.idle_seconds = idle_seconds
        self.threads = threads or os.cpu_count() or 2
        self._clock = clock
        self._load = load
        self._decode = decode
        self._model: Any = None
        self._used = 0.0
        self._lock = threading.Lock()

    @property
    def loaded(self) -> bool:
        return self._model is not None

    def read(self, data: bytes, language: str, hints: str, max_seconds: int) -> Reading:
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
            if self._model is None:
                started = self._clock()
                self._model = self._load(self.folder, self.threads)
                log.info(
                    "dictation model loaded", extra={"duration_ms": int((self._clock() - started) * 1000)}
                )
            segments, _ = self._model.transcribe(
                audio,
                language=language,
                beam_size=1,
                vad_filter=True,  # silences skipped: quicker, and nothing made up in them
                condition_on_previous_text=False,  # one misheard part does not repeat
                initial_prompt=hints or None,
            )
            text = " ".join(s.text.strip() for s in segments).strip()
            self._used = self._clock()
        return Reading(text, seconds, None)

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
