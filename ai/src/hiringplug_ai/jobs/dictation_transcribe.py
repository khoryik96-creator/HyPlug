"""dictation.transcribe: read a recording into text with the speech model on
the server, and send the text (or why not) back to Go. What was said is
never logged."""

from __future__ import annotations

import logging
import time
from typing import TYPE_CHECKING

from ..contracts import DictationTranscribedJob, DictationTranscribeJob, JobKind
from ..queue import FollowUp

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

RESULT_QUEUE = "core"  # checked against the contract by tests/test_contract_wiring.py

NOT_SET_UP = (
    "Dictation is not set up on this server (no speech model): type it for now, and tell your administrator."
)
MAX_RECORDING_BYTES = 10 * 1024 * 1024


def run(payload: DictationTranscribeJob, deps: Deps) -> list[FollowUp]:
    dictation = payload.dictationId
    engine = deps.dictation()
    if engine is None:
        return [_answer(dictation, None, None, NOT_SET_UP)]
    data = deps.download(payload.downloadUrl, min(deps.max_download_bytes, MAX_RECORDING_BYTES))
    started = time.monotonic()
    read = engine.read(data, payload.language.value, payload.hints, payload.maxSeconds, deps.keep_alive)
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


def _answer(dictation, text: str | None, seconds: float | None, error: str | None) -> FollowUp:  # type: ignore[no-untyped-def]
    return FollowUp(
        queue=RESULT_QUEUE,
        kind=JobKind.dictation_transcribed,
        payload=DictationTranscribedJob(
            dictationId=dictation,
            text=(text or "")[:20000] or None,
            error=(error or "")[:500] or None,
            seconds=seconds,
        ),
    )
