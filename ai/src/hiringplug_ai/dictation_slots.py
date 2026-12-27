"""Dictation's part of the AI worker (worker.py): its two speech models (made,
checked and loaded ahead, let go when idle) and the slots that read
recordings into words."""

from __future__ import annotations

import functools
import logging
import threading
from collections.abc import Callable

from .config import Config
from .contracts import JobKind
from .dictation import check, remember
from .dictation import engine as whisper
from .dictation import parakeet as fast_english
from .dictation.cpp import Cpp
from .jobs import DICTATION_KINDS, WHISPER_KINDS, Deps
from .queue import Queue

log = logging.getLogger("hiringplug_ai.worker")

# A speech read is kept as long as it goes on (its lease renewed as each
# stretch is read), so its lease is short: when the worker stops mid-read
# (restarted, or out of memory), the piece is read again within minutes,
# not after the usual lease, while a recorded call waits on it.
LEASE_SECONDS = 120


def speech_engine(config: Config, stop: threading.Event) -> whisper.Engine | None:
    """Dictation's speech model, None when it is not installed. whisper.cpp,
    when built with the model's files (cpp.py), is given to the check (which
    may choose it) and to the engine (which reads with it then). The check
    stops when the worker does; its choice is remembered across restarts
    (HP_AI_STATE_DIR: remember.py), so after an update dictation is ready at once."""
    if not whisper.installed(config.dictation_model_dir):
        return None
    cpp = Cpp.found(
        config.dictation_cpp, config.dictation_model_dir, config.dictation_model, config.dictation_readers
    )
    return whisper.Engine(
        config.dictation_model_dir,
        idle_seconds=config.dictation_idle_minutes * 60,
        readers=config.dictation_readers,
        prepare=remember.remembered(
            functools.partial(check.choose, stop=stop, cpp=cpp),
            remember.Memory(config.state_dir) if config.state_dir is not None else None,
            cpp,
        ),
        cpp=cpp,
    )


def fast_reader(config: Config) -> fast_english.Parakeet | None:
    """The fast English reader (parakeet.py); None when it is turned off or not installed."""
    if not config.dictation_parakeet:
        log.info("the fast English reader is off (HP_AI_DICTATION_PARAKEET): Whisper reads all")
        return None
    if not fast_english.installed(config.dictation_parakeet_dir):
        log.info("no fast English reader in %s: Whisper reads all", config.dictation_parakeet_dir)
        return None
    return fast_english.Parakeet(
        config.dictation_parakeet_dir, idle_seconds=config.dictation_idle_minutes * 60
    )


def warm(fast: fast_english.Parakeet | None, speech: whisper.Engine | None, stop: threading.Event) -> None:
    """Checks and loads the speech models, the fast one first: it takes
    seconds, and calls are read by it while Whisper's check goes on. Whisper's
    model is loaded ahead only when it reads the English ones too. A check of
    the fast one that did not finish is then made again, until stop is set (a
    daemon thread)."""
    if fast is not None:
        fast.warm()
    if speech is not None:
        speech.warm(load=fast is None or not fast.usable)
    if fast is not None:
        fast.check_again(stop)


def let_go_when_idle(
    fast: fast_english.Parakeet | None,
    speech: whisper.Engine | None,
    stop: threading.Event,
    every: float = 30.0,
) -> None:
    """Lets each speech model go when idle, until stop is set (a daemon thread)."""
    while not stop.wait(every):
        for reader in (fast, speech):
            if reader is not None:
                reader.let_go_if_idle()


def dictation_slots(
    config: Config,
    deps: Deps,
    stop: threading.Event,
    run: Callable[..., None],
    queue: Callable[[str, str], Queue] = Queue,
    *,
    ready: threading.Event | None = None,
    fast: threading.Event | None = None,
) -> list[tuple[Queue, threading.Thread]]:
    """One slot per speech reader (HP_AI_DICTATION_READERS): that many
    recordings are read at the same time, whoever sent them, so people who
    speak at once do not wait on each other. Each runs jobs one after another
    (run: worker.run_slot). They take only dictation's
    jobs, on a short lease, once the speech model is ready (ready: its check
    made and model loaded), so none waits minutes on it holding a job. With
    the fast English reader in use (fast: when it is ready), as many slots
    again are Whisper's own, so what it reads slowly never holds up what is
    read fast."""
    kinds: list[tuple[str, tuple[JobKind, ...], threading.Event | None]] = (
        [("dictation", DICTATION_KINDS, ready)]
        if fast is None
        else [("dictation", (JobKind.dictation_transcribe,), fast), ("whisper", WHISPER_KINDS, ready)]
    )
    out = []
    for name, only, when in kinds:
        for i in range(config.dictation_readers):
            q = queue(config.database_url, f"{config.worker_id}/{name}-{i + 1}")
            slot = threading.Thread(
                target=run,
                args=(q, deps, config, stop),
                kwargs={"only": only, "lease_seconds": LEASE_SECONDS, "ready": when},
                name=f"slot-{name}-{i + 1}",
            )
            out.append((q, slot))
    return out
