"""dictation.transcribe: read a recording into text on the server, and send
the text (or why not) back to Go. English is read by the fast reader
(dictation/parakeet.py), in about a second a piece, the Malay and Chinese
words in between too, and names the sender's page knows as it spells them;
the rest goes on to Whisper's own line
(dictation.whisper, dictation_whisper.py): Malay and Chinese recordings, what
the fast reader broke on or made hardly anything of and, when the small model
for those words is not there, what it is unsure of, with the words it heard,
which stand when Whisper does not begin on them in time. So several calls at
once are read as they are spoken. On a server the fast reader is a program of
its own (call_reader.py), which runs this too. Without the fast reader (off,
not installed, or that program away) Whisper reads the recording here. What
was said is never logged."""

from __future__ import annotations

import logging
import time
from collections.abc import Callable, Sequence
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING

from ..contracts import (
    DictationLanguage,
    DictationReader,
    DictationTranscribeJob,
    DictationWhisperJob,
    JobKind,
)
from ..dictation.audio import opened
from ..dictation.engine import TooLate
from ..dictation.parakeet import FastReader, Heard, LeftToWhisper
from ..queue import AI_QUEUE, FollowUp
from . import dictation_whisper
from .dictation_answer import MAX_RECORDING_BYTES, KeptAlive, answer, passed_over, read_answer

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

# How long unsure words wait for Whisper to begin reading them again: longer,
# and the call would fall behind for them.
READ_AGAIN_SECONDS = 60


def run(
    payload: DictationTranscribeJob, deps: Deps, now: Callable[[], datetime] = lambda: datetime.now(UTC)
) -> list[FollowUp]:
    for_whisper = DictationWhisperJob.model_validate(payload.model_dump(exclude={"names"}))
    fast = deps.parakeet()
    if fast is None:
        return dictation_whisper.run(for_whisper, deps, now)
    if payload.readBy is not None and now() > payload.readBy:
        return passed_over(payload.dictationId)
    if payload.language != DictationLanguage.en:
        # One step less urgent than English read again: that waits a minute at most.
        return [_to_whisper(for_whisper, later=1)]
    if not fast.usable:
        return [_to_whisper(for_whisper)]
    names = [name.root for name in payload.names or []]
    return _read_fast(fast, for_whisper, names, deps, now)


def _read_fast(
    fast: FastReader,
    job: DictationWhisperJob,
    names: Sequence[str],
    deps: Deps,
    now: Callable[[], datetime],
) -> list[FollowUp]:
    started = time.monotonic()

    def began() -> None:  # its turn has come
        nonlocal started
        if job.readBy is not None and now() > job.readBy:
            raise TooLate
        started = time.monotonic()

    with KeptAlive(deps.keep_alive, deps.renew_every):
        data = deps.download(job.downloadUrl, min(deps.max_download_bytes, MAX_RECORDING_BYTES))
        audio, seconds, why = opened(data, job.maxSeconds)
        if why is not None:
            return [answer(job.dictationId, seconds=seconds, error=why)]
        try:
            heard = fast.read(audio, began, names)
        except TooLate:  # waited for its turn past its sender's wait
            return passed_over(job.dictationId)
        except LeftToWhisper as why:
            log.info("recording left to Whisper: %s", why, extra={"dictation_id": job.dictationId.root})
            return [_to_whisper(job)]
        except Exception:  # its own error, never the words heard
            log.exception(
                "the fast English reader broke: Whisper reads it",
                extra={"dictation_id": job.dictationId.root},
            )
            return [_to_whisper(job)]
    took = time.monotonic() - started
    if heard.sure or not whisper_reads(deps):
        return read_answer(job.dictationId, DictationReader.parakeet, heard.text, seconds, read_seconds=took)
    log.info(
        "recording to be read again by Whisper",
        extra={"dictation_id": job.dictationId.root, "seconds": seconds, "read_ms": int(took * 1000)},
    )
    return [_to_whisper(_again(job, heard, seconds, took, now()))]


def whisper_reads(deps: Deps) -> bool:
    """Whether Whisper is there, checked and reading right on this processor
    (in another program: that one sees to it, dictation_whisper.py)."""
    if deps.whisper_elsewhere:
        return True
    whisper = deps.dictation()
    return whisper is not None and whisper.usable and whisper.ready.is_set()


def _again(
    job: DictationWhisperJob, heard: Heard, seconds: float | None, took: float, now: datetime
) -> DictationWhisperJob:
    job = job.model_copy(update={"seconds": seconds, "readSeconds": round(took, 3)})
    if not heard.text:  # nothing made out of speech: Whisper reads it whenever it can
        return job
    by = now + timedelta(seconds=READ_AGAIN_SECONDS)
    return job.model_copy(update={"text": heard.text[:20000], "readAgainBy": by})


def _to_whisper(job: DictationWhisperJob, later: int = 0) -> FollowUp:
    return FollowUp(queue=AI_QUEUE, kind=JobKind.dictation_whisper, payload=job, later=later)
