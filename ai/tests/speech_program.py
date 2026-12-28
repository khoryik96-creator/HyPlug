"""The program that reads recorded calls (call_reader.py) with a stand-in for
its speech model, for its tests (test_speech_worker.py): how long a recording
is says what becomes of it. Run by itself, as it forks.

    python -m tests.speech_program FOLDER READINGS [parakeet|off]"""

from __future__ import annotations

import os
import signal
import sys
import time
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

from hiringplug_ai import call_reader, logs, readers
from hiringplug_ai.config import load_config
from hiringplug_ai.dictation import audio as sound
from hiringplug_ai.dictation.parakeet import Heard
from hiringplug_ai.dictation.speech import SpeechFinder
from hiringplug_ai.jobs import dictation_transcribe as transcribing

# What happens with a recording of so many seconds.
READ, UNSURE, CRASHES, HANGS_ONCE, SLOW, BREAKS, CRASHES_AS_OPENED = 1, 2, 3, 4, 5, 6, 7
WORDS = {READ: "Notice period one month.", SLOW: "Expects nine thousand.", HANGS_ONCE: "Can start in May."}
MAYBE = "Mumbles something."
# What reading takes in memory for a moment, in blocks as the readers' are.
TAKES = 60_000_000


def crash() -> None:
    os.kill(os.getpid(), signal.SIGSEGV)


class StandIn:
    def __init__(self, folder: Path) -> None:
        self._folder = folder
        self.usable = True
        # Loaded before the children are forked, as the real one's models are:
        # by the library that runs them, whatever that does as it is loaded.
        self._finds = SpeechFinder()

    def reads(self, _language: str) -> bool:
        return True

    def read(
        self,
        audio: Any,
        began: Callable[[], None] = lambda: None,
        names: Sequence[str] = (),
        language: str = "en",
    ) -> Heard:
        began()
        _in_memory = [b"x" * (TAKES // 10) for _ in range(10)]
        seconds = round(len(audio) / sound.SAMPLE_RATE)
        if seconds == CRASHES:
            crash()
        if seconds == BREAKS:
            self.usable = False  # as the real one after some in a row
            raise RuntimeError("onnxruntime")
        if seconds == HANGS_ONCE and not (self._folder / "hung").exists():
            (self._folder / "hung").touch()
            time.sleep(600)
        if seconds == SLOW:
            (self._folder / "slow").touch()
            until = time.monotonic() + 2.5
            while time.monotonic() < until:
                time.sleep(0.001)
        return Heard(WORDS[seconds], sure=True) if seconds != UNSURE else Heard(MAYBE, sure=False)


transcribe: Any = transcribing


def opened(data: bytes, max_seconds: int) -> Any:
    got = sound.opened(data, max_seconds)
    if got[1] == CRASHES_AS_OPENED:
        crash()
    return got


def main(folder: Path, readings: int, says: str) -> None:
    # Shorter than on a server, for the tests to end soon.
    readers.LOOK_SECONDS, readers.STILL_SECONDS = 0.2, 3.0
    call_reader.RENEW_SECONDS = 0.3
    call_reader.MEMORY_KEPT_SECONDS = 1.5
    transcribe.opened = opened
    config = load_config(os.environ)
    logs.configure(config.log_level, "speech")
    fast = StandIn(folder) if says == call_reader.FAST else call_reader.OnlyOpens("it is off")
    call_reader.serve(config, fast, says, folder / "ready", readers.board(readings + 1))


if __name__ == "__main__":
    main(Path(sys.argv[1]), int(sys.argv[2]), sys.argv[3] if len(sys.argv) > 3 else call_reader.FAST)
