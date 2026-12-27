"""dictation.whisper: read a recording with Whisper, in its own line beside
the fast English reader's (dictation_transcribe.py), and send the text (or why
not) back to Go. Handed over with words (the fast reader was unsure of them),
those stand when Whisper does not begin by readAgainBy, is not there or not
ready, cannot read the recording, or makes nothing out: a call never waits
long, nor loses a piece, for a second reading. One the fast reader read and
made nothing of has nothing said in it then, never an error. What was said is
never logged."""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from datetime import UTC, datetime
from typing import TYPE_CHECKING

from ..contracts import DictationReader, DictationWhisperJob
from ..dictation.engine import Engine, Reading, TooLate
from ..download import DownloadError
from ..queue import FollowUp, LeaseLostError, NotYetError
from .dictation_answer import MAX_RECORDING_BYTES, NOT_SET_UP, KeptAlive, answer, passed_over, read_answer

if TYPE_CHECKING:
    from . import Deps

log = logging.getLogger(__name__)

# How long a recording only Whisper can read is put back for while its check
# goes on (minutes, after some updates).
NOT_READY_SECONDS = 5


class _Turn:
    """Whether it is too late to begin, asked when Whisper is free to: the
    reading's own time counts from then."""

    def __init__(self, by: datetime | None, now: Callable[[], datetime]) -> None:
        self._by = by
        self._now = now
        self._began: float | None = None

    def too_late(self) -> bool:
        self._began = time.monotonic()
        return self._by is not None and self._now() > self._by

    def took(self) -> float | None:
        return time.monotonic() - self._began if self._began is not None else None


def run(  # noqa: PLR0911 - one answer for each way it can go
    payload: DictationWhisperJob, deps: Deps, now: Callable[[], datetime] = lambda: datetime.now(UTC)
) -> list[FollowUp]:
    held = payload.text is not None
    # The fast reader has read it (its words are unsure, or there are none):
    # what it heard is an answer, so Whisper is never waited for.
    heard = held or payload.readSeconds is not None
    turn = _Turn(payload.readAgainBy if held else payload.readBy, now)

    def words_stand(why: str) -> list[FollowUp]:
        log.info("not read again: %s", why, extra={"dictation_id": payload.dictationId.root})
        return read_answer(
            payload.dictationId,
            DictationReader.parakeet,
            payload.text,
            payload.seconds,
            read_seconds=payload.readSeconds,
        )

    if turn.too_late():
        return words_stand("Whisper was busy") if held else passed_over(payload.dictationId)
    engine = deps.dictation()
    if engine is None:
        return words_stand("no Whisper") if heard else [answer(payload.dictationId, error=NOT_SET_UP)]
    if not engine.ready.is_set():
        if heard:
            return words_stand("Whisper is not ready")
        raise NotYetError("Whisper is not ready", NOT_READY_SECONDS)
    turn = _Turn(payload.readAgainBy if held else payload.readBy, now)
    try:
        read = _read(engine, payload, deps, turn)
    except TooLate:  # waited for its turn past its sender's wait
        return words_stand("Whisper was busy") if held else passed_over(payload.dictationId)
    except LeaseLostError:
        raise
    except Exception as why:
        # With no words to stand, what could not be fetched just now is tried again.
        if not heard or (not held and isinstance(why, DownloadError)):
            raise
        log.warning("a second reading broke", exc_info=True)
        return words_stand("Whisper broke")
    if (held and not read.text) or (heard and read.error is not None):
        return words_stand("Whisper made nothing out")
    took = turn.took()
    fast = payload.readSeconds  # None: the fast reader did not read it
    return read_answer(
        payload.dictationId,
        DictationReader.whisper if fast is None else DictationReader.both,
        read.text,
        read.seconds,
        read_seconds=took if took is None or fast is None else took + fast,
        error=read.error,
    )


def _read(engine: Engine, payload: DictationWhisperJob, deps: Deps, turn: _Turn) -> Reading:
    with KeptAlive(deps.keep_alive, deps.renew_every) as lease:
        data = deps.download(payload.downloadUrl, min(deps.max_download_bytes, MAX_RECORDING_BYTES))
        return engine.read(
            data,
            payload.language.value,
            payload.hints,
            payload.maxSeconds,
            lease.alive,
            too_late=turn.too_late,
        )
