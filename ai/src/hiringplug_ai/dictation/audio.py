"""A recording decoded to what Whisper hears: one channel, 16,000 samples a
second, as numbers from -1 to 1. Done with PyAV (FFmpeg) alone, as
faster-whisper does it, without loading faster-whisper: importing it starts
CTranslate2, which takes its processor settings once, before the speech
check (check.py) has chosen them."""

from __future__ import annotations

import gc
import io
import wave
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np

SAMPLE_RATE = 16000  # what Whisper hears


def decode(data: bytes | Path) -> np.ndarray:
    """The recording's sound (float32), or an exception when it cannot be played."""
    import av  # noqa: PLC0415 # FFmpeg: loaded only when dictation is used

    resampler = av.audio.resampler.AudioResampler(format="s16", layout="mono", rate=SAMPLE_RATE)
    out = io.BytesIO()
    source = io.BytesIO(data) if isinstance(data, bytes) else str(data)
    with av.open(source, mode="r", metadata_errors="ignore") as container:
        for frame in _frames(container.decode(audio=0), av):
            for resampled in resampler.resample(frame):
                out.write(resampled.to_ndarray().tobytes())
        for resampled in resampler.resample(None):  # what it still holds
            out.write(resampled.to_ndarray().tobytes())
    del resampler
    gc.collect()  # FFmpeg's resampler is let go only then
    return np.frombuffer(out.getbuffer(), dtype=np.int16).astype(np.float32) / 32768.0


def _frames(frames: Iterator[Any], av: Any) -> Iterator[Any]:
    """The frames that can be read (a damaged one is passed over, as faster-whisper does)."""
    while True:
        try:
            frame = next(frames)
        except StopIteration:
            return
        except av.error.InvalidDataError:
            continue
        frame.pts = None  # a recording cut from a longer one: its times are not checked
        yield frame


def wav(audio: np.ndarray) -> bytes:
    """The sound as a 16-bit WAV file, in memory (what whisper.cpp reads; it
    is never written to disk)."""
    pcm = (np.clip(audio, -1.0, 1.0) * 32767.0).astype("<i2")
    out = io.BytesIO()
    with wave.open(out, "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(SAMPLE_RATE)
        f.writeframes(pcm.tobytes())
    return out.getvalue()
