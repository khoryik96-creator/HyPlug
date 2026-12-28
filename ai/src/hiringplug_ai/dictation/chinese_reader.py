"""The reader of Chinese beside the fast English one (parakeet.py): the small
half, the CTC one, of FunAudioLLM's Fun-ASR-Nano, 8-bit, on ONNX Runtime. It
knows Mandarin with its accents and Cantonese, and the English said in between
less well. It hears a stretch of speech once: for each 0.06 seconds it tells
which part of a word is likeliest there, or none, and those one after another
are what was said. So it takes no longer than the English one, and makes
nothing up while nobody speaks. It writes no marks."""

from __future__ import annotations

import base64
import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from .once import Stopped
from .second_look import log_softmax

SHORTEST = 2000  # samples: less is no word
LOUD = 32768  # the sound as it was taught to it: 16-bit
# The sound's 80 bands for each 0.01 seconds are given to it seven side by
# side, every sixth; before the first come three more of it.
SIDE_BY_SIDE, EVERY, BEFORE = 7, 6, 3
STEP_SECONDS = 0.06
# Its parts are bytes, a Chinese character three or four: so many that make none are thrown away.
LOST = 8
_ONE = re.compile(r"[\u3400-\u9fff]|[^\u3400-\u9fff]+")


@dataclass
class Read:
    """What it wrote (mixed_words.Tokens): each Chinese character by itself."""

    tokens: list[str] = field(default_factory=list)
    timestamps: list[float] = field(default_factory=list)
    logprobs: list[float] = field(default_factory=list)

    @property
    def text(self) -> str:
        return "".join(self.tokens).strip()


class Chinese:
    """The model: calling it reads a recording (16,000 samples a second)."""

    def __init__(self, session: Any, parts: Sequence[bytes]) -> None:
        import onnxruntime  # type: ignore[import-untyped]  # noqa: PLC0415 # both only where it is installed
        from onnx_asr.preprocessors.numpy_preprocessor import KaldiPreprocessorNumpy  # noqa: PLC0415

        self._session, self._parts = session, parts  # the last part: nothing said
        self._run_options = onnxruntime.RunOptions
        self._now: Any = None  # the options of the reading under way: it can be stopped by them
        self._bands = KaldiPreprocessorNumpy("wespeaker")

    def __call__(self, audio: np.ndarray) -> Read:
        if len(audio) < SHORTEST:
            return Read()
        now = self._now = self._run_options()
        sound = audio.astype(np.float32)[None] * np.float32(LOUD)
        bands, _ = self._bands(sound, np.array([len(audio)], np.int64))
        try:
            ((heard,),) = self._session.run(None, {"x": side_by_side(bands[0])[None]}, now)
        except Exception:
            if now.terminate:
                raise Stopped from None
            raise
        best = heard.argmax(axis=-1)
        # The same part in a row is one; to be there twice, nothing is between.
        new = np.flatnonzero((best != len(self._parts) - 1) & (best != np.r_[-1, best[:-1]]))
        likely = log_softmax(heard[new].astype(np.float64))[np.arange(len(new)), best[new]]
        return written((self._parts[part] for part in best[new]), new * STEP_SECONDS, likely)

    def stop(self) -> None:
        """Nobody needs what another thread has it read: it ends at once (Stopped)."""
        if self._now is not None:
            self._now.terminate = True


def parts_in(file: Path) -> list[bytes]:
    """The model's parts, one a line: its bytes in base64, and its number."""
    return [base64.b64decode(line.split(" ")[0]) for line in file.read_text(encoding="ascii").splitlines()]


def side_by_side(bands: np.ndarray) -> np.ndarray:
    """The sound as the model takes it: 7 times 80 bands for each step."""
    steps = -(-len(bands) // EVERY)
    after = max(0, (steps - 1) * EVERY + SIDE_BY_SIDE - BEFORE - len(bands))
    padded = np.pad(bands, ((BEFORE, after), (0, 0)), mode="edge")
    seen = np.lib.stride_tricks.sliding_window_view(padded, SIDE_BY_SIDE, axis=0)[::EVERY][:steps]
    return seen.transpose(0, 2, 1).reshape(steps, -1)


def written(parts: Iterable[bytes], times: Iterable[float], likely: Iterable[float]) -> Read:
    """The parts as characters and words. A character begins when its first
    byte came, and is as likely as its parts on average."""
    read = Read()
    waiting, since = b"", 0.0
    held: list[float] = []
    for part, at, p in zip(parts, times, likely, strict=True):
        if part.startswith(b"<|") and part.endswith(b"|>"):
            continue  # says something of the sound: a language, music
        if not waiting:
            since, held = round(float(at), 2), []
        waiting += part
        held.append(float(p))
        try:
            text = waiting.decode()
        except UnicodeDecodeError:
            if len(waiting) < LOST:
                continue  # the rest of the character is to come
            text = waiting.decode(errors="ignore")
        waiting = b""
        for one in _ONE.findall(text):
            read.tokens.append(one)
            read.timestamps.append(since)
            read.logprobs.append(sum(held) / len(held))
    return read
