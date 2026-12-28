"""The check of the fast reader (parakeet.py) before its first use: a fresh
process reads a known clip with each of its models, so that one whose sums
go wrong on this processor, or that stops on it, is left off. A check that did
not finish (a busy server) says nothing about it.

    python -m hiringplug_ai.dictation.parakeet_check [folder [alone]]
        reads the known clip twice with each, says how it went and how fast
        (in the AI worker's container: docker compose exec ai-worker
        /app/.venv/bin/python -m hiringplug_ai.dictation.parakeet_check);
        alone: as the program that only reads calls does, on one thread
"""

from __future__ import annotations

import logging
import os
import signal
import subprocess
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import numpy as np

from . import check
from .audio import SAMPLE_RATE, decode
from .fetch_parakeet import installed
from .folder import parakeet_folder
from .parakeet_models import CHINESE, ENGLISH, MALAYSIAN, Model, load_chinese, load_malaysian

log = logging.getLogger(__name__)

CHECK_TIMEOUT_SECONDS = 120.0  # recordings wait for it at the worker's start
# Said to the check: read as parakeet.alone() reads.
ALONE = "alone"
READ_RIGHT, READ_WRONG = "read the known clip right", "read the known clip WRONG"


def check_in_fresh_process(
    folder: Path, timeout: float = CHECK_TIMEOUT_SECONDS, how: tuple[str, ...] = ()
) -> dict[str, bool]:
    """Whether each of them read the known clip right, twice, in a process
    of their own: a processor one cannot run on stops that process, not the
    worker. One is left out when the check did not come to its end with it (a
    busy server, no memory): that says nothing about it. how: ALONE or none."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("HP_")}  # none of the worker's settings
    try:
        done = subprocess.run(  # noqa: S603 # this Python, this module, a folder: no shell
            [sys.executable, "-m", "hiringplug_ai.dictation.parakeet_check", str(folder), *how],
            env=env,
            capture_output=True,
            text=True,
            errors="replace",
            timeout=timeout,
            check=False,
        )
    except subprocess.TimeoutExpired as late:
        log.warning("the fast English reader's check did not finish", exc_info=True)
        said = late.stdout or b""
        return _said_of_each(said.decode(errors="replace") if isinstance(said, bytes) else said)
    except OSError:
        log.warning("the fast English reader's check could not run", exc_info=True)
        return {}
    if done.returncode != 0:
        log.warning(
            "the fast English reader's check failed",
            extra={"exit_code": done.returncode, "stderr": done.stderr[-500:]},
        )
    log.info("fast English reader checked: %s", done.stdout.strip()[-300:])
    said_of = _said_of_each(done.stdout)
    if done.returncode == -signal.SIGKILL:  # stopped from outside: the server was out of memory
        return said_of
    # Nothing said of one: it is not installed, or it stopped there.
    return dict.fromkeys((ENGLISH, MALAYSIAN, CHINESE), False) | said_of


def check_alone(folder: Path, timeout: float = CHECK_TIMEOUT_SECONDS) -> dict[str, bool]:
    """That check, of each as alone() reads with it."""
    return check_in_fresh_process(folder, timeout, (ALONE,))


def _said_of_each(said: str) -> dict[str, bool]:
    return {
        name: right
        for name in (ENGLISH, MALAYSIAN, CHINESE)
        for right, words in ((True, READ_RIGHT), (False, READ_WRONG))
        if any(line.startswith(f"{name}: {words}") for line in said.splitlines())
    }


def main(argv: list[str]) -> int:
    """Reads the known clip twice with each: 0 right, 1 one of them wrong, 2 not installed."""
    from . import parakeet  # noqa: PLC0415 # which has its models checked here

    folder = Path(argv[1]) if len(argv) > 1 else parakeet_folder()
    if not installed(folder):
        print(f"no fast English reader in {folder}: run task setup (HP_AI_DICTATION_MODEL turbo)")
        return 2
    clip: Any = decode(check.CLIP)
    by_itself = ALONE in argv[2:]
    english = (parakeet.alone if by_itself else parakeet.Parakeet)(
        folder, load_malaysian=None, load_chinese=None
    )

    def in_english(audio: np.ndarray) -> str:
        heard = english.read(audio)
        return heard.text if heard.sure else ""

    right = _reads_right(ENGLISH, in_english, clip)
    for name, there, load in (
        (MALAYSIAN, installed(folder, malaysian=True), load_malaysian),
        (CHINESE, installed(folder, chinese=True), load_chinese),
    ):
        if not there:
            print(f"{name}: not installed (run task setup)", flush=True)
            continue
        right = _reads_right(name, _text_of(load(folder, english.threads, alone=by_itself)), clip) and right
    return 0 if right else 1


def _text_of(model: Model) -> Callable[[np.ndarray], str]:
    return lambda audio: model(audio).text


def _reads_right(name: str, read: Callable[[np.ndarray], str], clip: Any) -> bool:
    """Said line by line, at once: should the next one stop the process, what was said of this one stands."""
    read(clip[: SAMPLE_RATE * 2])  # loaded before it is timed
    for _ in range(check.READINGS):
        started = time.monotonic()
        text = read(clip)
        took = time.monotonic() - started
        if not check.read_right(text):
            print(f"{name}: {READ_WRONG}", flush=True)
            return False
    print(f"{name}: {READ_RIGHT}, {check.CLIP_SECONDS / took:.0f} times faster than speech", flush=True)
    return True


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
