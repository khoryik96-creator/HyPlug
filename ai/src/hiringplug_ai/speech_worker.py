"""Starts the program that reads recorded calls and nothing else (call_reader.py):

    python -m hiringplug_ai.speech_worker    (the AI worker's settings, HP_AI_*)

A container of its own on a server (deploy/docker-compose.prod.yml), where the
AI worker is told so (HP_AI_SPEECH=apart): beside the AI worker's other work
the reader kept a seventh of its speed, so many calls at the same moment fell
minutes behind. On a laptop the AI worker reads them itself."""

from __future__ import annotations

import os
import signal
import sys
from pathlib import Path

# There from when every reader has begun to ask for work until the word to
# stop: the container's health, and what an update waits for. It holds who
# reads (call_reader.py: FAST, OFF or WRONG).
READY = Path("/tmp/speech-ready")  # noqa: S108 # the container's own, with nobody else in it


def main() -> None:
    READY.unlink(missing_ok=True)  # a container started again keeps its files
    # Before numpy is loaded: else it starts threads, and a process with
    # threads must not fork (readers.py).
    os.environ["OPENBLAS_NUM_THREADS"] = "1"
    # Before what takes seconds (loading the program, the reader's check, its
    # models): a container's first process that has no answer to the word to
    # stop never hears it. Nothing is in its hands until it has forked.
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: sys.exit(0))
    from . import call_reader  # noqa: PLC0415 # only now, as said above

    call_reader.run(READY)


if __name__ == "__main__":
    main()
