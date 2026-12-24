"""What both of dictation's readings share (dictation_transcribe.py, by the
fast English reader; dictation_whisper.py): the job's lease kept while a
recording is read, and the answer to Go. What was said is never logged."""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from types import TracebackType

from ..contracts import DictationId, DictationReader, DictationTranscribedJob, JobKind
from ..queue import FollowUp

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


def passed_over(dictation: DictationId) -> list[FollowUp]:
    """Its sender stopped waiting: not read, and kept by the API (temporary), for the browser to ask again."""
    log.info("recording passed over: its sender stopped waiting", extra={"dictation_id": dictation.root})
    return [answer(dictation, error=TOO_LATE, temporary=True)]


def read_answer(
    dictation: DictationId,
    reader: DictationReader,
    text: str | None,
    seconds: float | None,
    *,
    read_seconds: float | None,
    error: str | None = None,
) -> list[FollowUp]:
    """The answer for a recording read (or not made out), logged by its length and times alone."""
    log.info(
        "recording read",
        extra={
            "dictation_id": dictation.root,
            "reader": reader.value,
            "seconds": seconds,
            "read": error is None,
            "chars": len(text or ""),
            # How long it took once its turn came, and for how long a
            # recording: over 1 the server reads slower than people speak,
            # and a call falls behind.
            "read_ms": int(read_seconds * 1000) if read_seconds is not None else None,
            "speed": round(read_seconds / seconds, 2) if read_seconds is not None and seconds else None,
        },
    )
    return [answer(dictation, text, seconds, error, reader=reader, read_seconds=read_seconds)]


def answer(
    dictation: DictationId,
    text: str | None = None,
    seconds: float | None = None,
    error: str | None = None,
    *,
    temporary: bool = False,
    reader: DictationReader | None = None,
    read_seconds: float | None = None,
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
            reader=reader,
            readSeconds=round(read_seconds, 3) if read_seconds is not None else None,
        ),
    )
