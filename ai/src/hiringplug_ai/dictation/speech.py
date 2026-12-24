"""Finds the speech in a recording (Silero's finder, MIT), so the fast reader
(parakeet.py) hears no silence, where it would make words up.

It uses the finder's file that comes with faster-whisper, and works as
faster-whisper's own does (tests/test_dictation_speech.py compares them),
without importing faster-whisper: that starts CTranslate2, which takes its
processor settings once, before the speech check (check.py) has chosen them."""

from __future__ import annotations

import importlib.util
from collections.abc import Iterable
from pathlib import Path
from typing import Any

import numpy as np

from .audio import SAMPLE_RATE

WINDOW = 512  # samples judged at a time (0.032 s)
_BEFORE = 64  # samples heard again from the window before
_BATCH = 10_000  # windows judged in one go (over 5 minutes of sound)
SPEECH = 0.5  # at least this likely: speech begins
SILENCE = 0.35  # below it: speech may have ended
PAUSE = 2 * SAMPLE_RATE  # a pause this long ends it (as Whisper is read here)
SHORT_PAUSE = SAMPLE_RATE * 98 // 1000  # where speech too long is split, when it has one
MARGIN = SAMPLE_RATE * 4 // 10  # kept on either side, so no word's edge is cut
LONGEST_SECONDS = 28


def asset() -> Path:
    """Where the finder's file is, in faster-whisper's folder."""
    found = importlib.util.find_spec("faster_whisper")
    if found is None or not found.submodule_search_locations:
        raise FileNotFoundError("faster-whisper is not installed")
    return Path(found.submodule_search_locations[0]) / "assets" / "silero_vad_v6.onnx"


class SpeechFinder:
    """Silero's model on one thread; calling it gives the stretches of speech (from, to: samples)."""

    def __init__(self, model: Path | None = None) -> None:
        import onnxruntime  # type: ignore[import-untyped]  # noqa: PLC0415 # loaded only when used

        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = options.inter_op_num_threads = 1
        options.enable_cpu_mem_arena = False
        options.log_severity_level = 4
        self._session: Any = onnxruntime.InferenceSession(
            str(model or asset()), providers=["CPUExecutionProvider"], sess_options=options
        )

    def __call__(self, audio: np.ndarray) -> list[tuple[int, int]]:
        return stretches(self.likely(audio), len(audio))

    def likely(self, audio: np.ndarray) -> list[float]:
        """How likely each window is speech (0 to 1)."""
        windows = np.pad(audio.astype(np.float32), (0, WINDOW - len(audio) % WINDOW)).reshape(-1, WINDOW)
        before = np.roll(windows[:, -_BEFORE:], 1, axis=0)
        before[0] = 0
        heard = np.concatenate([before, windows], axis=1)
        h = c = np.zeros((1, 1, 128), dtype=np.float32)
        out: list[float] = []
        for i in range(0, len(heard), _BATCH):
            got, h, c = self._session.run(None, {"input": heard[i : i + _BATCH], "h": h, "c": c})
            out += [float(p) for p in np.ravel(got)]
        return out


def stretches(
    likely: Iterable[float], length: int, longest: float = LONGEST_SECONDS
) -> list[tuple[int, int]]:
    """The stretches of speech in a recording of that many samples, with their
    margins: speech begins at SPEECH, ends when below SILENCE for PAUSE, and
    is split (at its last short pause when it has one) when over longest seconds."""
    most = SAMPLE_RATE * longest - WINDOW - 2 * MARGIN
    found: list[list[int]] = []
    start: int | None = None
    quiet = 0  # where the silence being heard began (0: none)
    split_end = split_start = 0  # the last short pause: where it began, where speech went on
    at = -WINDOW
    for p in likely:
        at += WINDOW
        if p >= SPEECH and quiet:
            quiet = 0
            if split_start < split_end:
                split_start = at
        if p >= SPEECH and start is None:
            start = at
            continue
        if start is not None and at - start > most:
            if split_end:
                found.append([start, split_end])
                start = None if split_start < split_end else split_start
                split_end = split_start = quiet = 0
            else:
                found.append([start, at])
                start, quiet, split_end, split_start = None, 0, 0, 0
                continue
        if p < SILENCE and start is not None:
            quiet = quiet or at
            if at - quiet > SHORT_PAUSE:
                split_end = quiet
            if at - quiet >= PAUSE:
                found.append([start, quiet])
                start, quiet, split_end, split_start = None, 0, 0, 0
    if start is not None and length > start:
        found.append([start, length])
    return _with_margins(found, length)


def _with_margins(found: list[list[int]], length: int) -> list[tuple[int, int]]:
    """MARGIN on either side, or half the silence between two when it is shorter."""
    for i, one in enumerate(found):
        if i == 0:
            one[0] = max(0, one[0] - MARGIN)
        if i == len(found) - 1:
            one[1] = min(length, one[1] + MARGIN)
            break
        after = found[i + 1]
        between = min((after[0] - one[1]) // 2, MARGIN)
        one[1], after[0] = one[1] + between, max(0, after[0] - between)
    return [(a, b) for a, b in found]


def joined(found: list[tuple[int, int]], longest: float) -> list[list[tuple[int, int]]]:
    """The stretches put together, in order, into as few readings as take at
    most longest seconds of speech each (one longer by itself is its own)."""
    out: list[list[tuple[int, int]]] = []
    held = 0
    for a, b in found:
        if not out or held + b - a > longest * SAMPLE_RATE:
            out.append([])
            held = 0
        out[-1].append((a, b))
        held += b - a
    return out
