"""dictation.transcribe: read a recording into text with the speech model on
the server, and send the text (or why not) back to Go. What was said is
never logged."""

from __future__ import annotations

import logging
import threading
import time
from collections.abc import Callable
from datetime import UTC, datetime
from types import TracebackType
from typing import TYPE_CHECKING

from ..contracts import DictationTranscribedJob, DictationTranscribeJob, JobKind
from ..dictation.engine import TooLate
from ..queue import FollowUp

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py

NOT_SET_UP = (
    "Dictation is not set up on this server (no speech model): type it for now, and tell your administrator."
)
MAX_RECORDING_BYTES = 10 * 1024 * 1024
# Reached after its sender stopped waiting (readBy): not fetched or read, so a
# backlog nobody waits for is passed in moments and new recordings are read.
TOO_LATE = "Not read in time: the speech reader was busy. Speak it again, or type it."
# The job's lease is renewed this often while it is read (a reading in full
# arithmetic says nothing for longer than the lease).
KEEP_ALIVE_SECONDS = 30.0


class KeptAlive:
    """Renews a job's lease every `every` seconds while it is worked on (a
    reading may say nothing for minutes). A lease lost meanwhile (another
    worker took the job) is raised at the next alive() and on leaving."""

    def __init__(self, keep: Callable[[], None], every: float = KEEP_ALIVE_SECONDS) -> None:
        self._keep = keep
        self._every = every
        self._done = threading.Event()
        self.lost: BaseException | None = None
        self._thread = threading.Thread(target=self._run, name="dictation-lease", daemon=True)

    def _run(self) -> None:
        while not self._done.wait(self._every):
            try:
                self._keep()
            except Exception as e:  # noqa: BLE001 # kept to raise in the job's own thread
                self.lost = e
                return

    def alive(self) -> None:
        """Renews it now (as each stretch is read), or raises the lease lost meanwhile."""
        if self.lost is not None:
            raise self.lost
        self._keep()

    def __enter__(self) -> KeptAlive:
        self._thread.start()
        return self

    def __exit__(
        self, kind: type[BaseException] | None, value: BaseException | None, tb: TracebackType | None
    ) -> None:
        self._done.set()
        self._thread.join()
        if kind is None and self.lost is not None:
            raise self.lost


def run(
    payload: DictationTranscribeJob, deps: Deps, now: Callable[[], datetime] = lambda: datetime.now(UTC)
) -> list[FollowUp]:
    dictation = payload.dictationId

    def too_late() -> bool:
        return payload.readBy is not None and now() > payload.readBy

    def passed() -> list[FollowUp]:
        log.info("recording passed over: its sender stopped waiting", extra={"dictation_id": dictation.root})
        # Kept by the API (temporary): the browser asks for it again.
        return [_answer(dictation, None, None, TOO_LATE, temporary=True)]

    if too_late():
        return passed()
    engine = deps.dictation()
    if engine is None:
        return [_answer(dictation, None, None, NOT_SET_UP)]
    with KeptAlive(deps.keep_alive) as lease:
        data = deps.download(payload.downloadUrl, min(deps.max_download_bytes, MAX_RECORDING_BYTES))
        started = time.monotonic()
        try:
            read = engine.read(
                data,
                payload.language.value,
                payload.hints,
                payload.maxSeconds,
                lease.alive,
                too_late=too_late,
            )
        except TooLate:  # waited for its turn past its sender's wait
            return passed()
    took = time.monotonic() - started
    log.info(
        "recording read",
        extra={
            "dictation_id": dictation.root,
            "seconds": read.seconds,
            "read": read.error is None,
            "chars": len(read.text or ""),
            # How long it took, and for how long a recording: over 1 the
            # server reads slower than people speak, and a call falls behind.
            "read_ms": int(took * 1000),
            "speed": round(took / read.seconds, 2) if read.seconds else None,
        },
    )
    return [_answer(dictation, read.text, read.seconds, read.error)]


def _answer(  # type: ignore[no-untyped-def]
    dictation, text: str | None, seconds: float | None, error: str | None, *, temporary: bool = False
) -> FollowUp:
    """The answer to Go; temporary: failed for a passing reason (the recording is kept to read again)."""
    return FollowUp(
        queue=RESULT_QUEUE,
        kind=JobKind.dictation_transcribed,
        payload=DictationTranscribedJob(
            dictationId=dictation,
            text=(text or "")[:20000] or None,
            error=(error or "")[:500] or None,
            seconds=seconds,
            temporary=True if temporary else None,
        ),
    )
