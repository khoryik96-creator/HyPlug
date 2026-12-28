"""A program with children of readers.Family, for its tests (test_readers.py):
each child does what its place on the command line says. Run by itself, as the
tests' own process has threads, and a process with threads must not fork.

    python -m tests.family_program FOLDER idle,crash,…

Children write what happens to FOLDER/said, one JSON object a line."""

from __future__ import annotations

import json
import os
import signal
import sys
import threading
import time
from collections.abc import Callable
from functools import partial
from pathlib import Path

from hiringplug_ai import logs, readers


def say(folder: Path, **what: object) -> None:
    line = json.dumps({"pid": os.getpid(), "at": time.monotonic(), **what}) + "\n"
    with (folder / "said").open("a", encoding="utf-8") as f:
        f.write(line)


def once(folder: Path, name: str) -> bool:
    """Whether this is the first time: what goes wrong does so once."""
    try:
        (folder / name).touch(exist_ok=False)
    except FileExistsError:
        return False
    return True


def busy(seconds: float) -> None:
    until = time.thread_time() + seconds
    while time.thread_time() < until:
        pass


def crash(folder: Path, line: readers.Line) -> None:
    if once(folder, "crashed"):
        line.reads(3)
        os.kill(os.getpid(), signal.SIGSEGV)


def still(folder: Path, line: readers.Line) -> None:
    """It stands still, while a thread beside it works on (as the one that
    renews a job's lease does)."""

    def beside() -> None:
        while True:
            busy(0.001)
            time.sleep(0.3)

    if once(folder, "stood"):
        threading.Thread(target=beside, daemon=True).start()
        line.reads(3)
        time.sleep(600)


def forever(folder: Path, line: readers.Line) -> None:
    if once(folder, "went-round"):
        line.reads(3)
        busy(600)


def long(folder: Path, line: readers.Line) -> None:
    """Honest work, longer than a hang is let go on, on a long recording."""
    if once(folder, "long"):
        line.reads(600)
        busy(3)
        line.rests()
        say(folder, did="long")


DOES: dict[str, Callable[[Path, readers.Line], None]] = {
    "idle": lambda _folder, _line: None,
    "crash": crash,
    "still": still,
    "forever": forever,
    "long": long,
}


def live(folder: Path, name: str, line: readers.Line, stop: threading.Event) -> None:
    say(folder, did="began", name=name, threads=readers.threads())
    if name == "broken":
        raise ValueError("it ends as it begins")
    line.ready = 1.0
    DOES[name](folder, line)
    stop.wait()
    say(folder, did="stopped", name=name)


def main(folder: Path, names: list[str]) -> None:
    logs.configure("INFO", "family")
    # Shorter than on a server, for the tests to end soon.
    readers.LOOK_SECONDS, readers.STILL_SECONDS = 0.2, 3.0
    readers.WORK_A_SECOND, readers.WORK_MORE = 0.05, 0.5
    lines = readers.board(len(names))
    children = [readers.Child(name, lines[i], partial(live, folder, name)) for i, name in enumerate(names)]
    if "thread" in names:
        threading.Thread(target=time.sleep, args=(600,), daemon=True).start()
    readers.Family(children, lambda yes: say(folder, did="ready" if yes else "not ready")).run()
    say(folder, did="ended", threads=readers.threads())


if __name__ == "__main__":
    main(Path(sys.argv[1]), sys.argv[2].split(","))
