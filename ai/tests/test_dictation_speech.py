"""The speech finder without faster-whisper's own code (dictation/speech.py)
finds what faster-whisper's finds."""

from __future__ import annotations

import random
import subprocess
import sys

import numpy as np
import pytest

from hiringplug_ai.dictation import speech
from hiringplug_ai.dictation.audio import SAMPLE_RATE, decode
from hiringplug_ai.dictation.check import CLIP
from hiringplug_ai.dictation.speech import SpeechFinder, joined, stretches


def theirs(audio: np.ndarray, monkeypatch: pytest.MonkeyPatch, likely: list[float] | None = None) -> list:  # type: ignore[type-arg]
    from faster_whisper import vad  # noqa: PLC0415 # here, not in the worker: see speech.py

    if likely is not None:
        monkeypatch.setattr(vad, "get_vad_model", lambda: lambda _: likely)
    options = vad.VadOptions(min_silence_duration_ms=2000, speech_pad_ms=400, max_speech_duration_s=28)
    return [(s["start"], s["end"]) for s in vad.get_speech_timestamps(audio, options)]


def test_a_real_recording_with_pauses_is_split_as_faster_whisper_does(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clip = decode(CLIP)
    quiet = np.zeros(3 * SAMPLE_RATE, dtype=np.float32)
    audio = np.concatenate([quiet, clip, quiet, clip, clip, clip, clip, quiet])
    got = SpeechFinder()(audio)
    assert got == theirs(audio, monkeypatch)
    assert len(got) >= 3, "the pauses split it, and over 28 seconds of speech too"
    assert SpeechFinder()(np.zeros(5 * SAMPLE_RATE, dtype=np.float32)) == [], "silence: nothing"


@pytest.mark.parametrize("seed", range(40))
def test_any_run_of_speech_and_silence_is_split_as_faster_whisper_does(
    seed: int, monkeypatch: pytest.MonkeyPatch
) -> None:
    r = random.Random(seed)  # noqa: S311 # a test's own noise
    likely: list[float] = []
    while len(likely) < 3000:
        level = r.choice([0.05, 0.05, 0.4, 0.9, 0.9, 0.9])
        likely += [min(1, max(0, level + r.uniform(-0.1, 0.1)))] * r.choice([1, 2, 4, 20, 70, 300])
    length = len(likely) * speech.WINDOW - r.randrange(speech.WINDOW)
    audio = np.zeros(length, dtype=np.float32)
    assert stretches(likely, length) == theirs(audio, monkeypatch, likely)


def test_stretches_are_put_together_up_to_a_window() -> None:
    s = SAMPLE_RATE
    assert joined([(0, 10 * s), (15 * s, 25 * s), (30 * s, 45 * s), (50 * s, 82 * s)], 30) == [
        [(0, 10 * s), (15 * s, 25 * s)],
        [(30 * s, 45 * s)],
        [(50 * s, 82 * s)],
    ]
    assert joined([], 30) == []


def test_finding_speech_never_loads_the_other_engine() -> None:
    # CTranslate2 takes its processor settings once, as it is first imported:
    # the fast reader, ready first, must not import it before Whisper's check.
    code = (
        "import sys, numpy as np\n"
        "from hiringplug_ai.dictation.speech import SpeechFinder\n"
        "from hiringplug_ai.dictation import parakeet, engine\n"
        "SpeechFinder()(np.zeros(16000, dtype=np.float32))\n"
        "sys.exit(any(m.split('.')[0] in ('faster_whisper', 'ctranslate2') for m in sys.modules))\n"
    )
    assert subprocess.run([sys.executable, "-c", code], check=False).returncode == 0  # noqa: S603
