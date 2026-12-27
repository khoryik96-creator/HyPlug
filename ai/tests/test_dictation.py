"""Dictation: a recording read into text by the speech model on the server.

The real model test reads dictation/check.webm (11 seconds of a 1961
speech in the public domain, from OpenAI's Whisper tests, recorded as a
browser does: WebM with Opus) with the tiny model; the others use stand-ins."""

from __future__ import annotations

import os
import threading
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import numpy as np
import pytest

from hiringplug_ai.contracts import DictationTranscribedJob, DictationTranscribeJob, JobKind
from hiringplug_ai.dictation import check, fetch, folder
from hiringplug_ai.dictation.engine import SAMPLE_RATE, Engine, garbled
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import DICTATION_KINDS, HANDLERS, Deps, dictation_answer, dictation_transcribe

SPEECH = check.CLIP


class FakeSegment:
    def __init__(self, text: str) -> None:
        self.text = text


class FakeModel:
    def __init__(self) -> None:
        self.asked: list[dict[str, Any]] = []

    def transcribe(self, audio: Any, **kwargs: Any) -> tuple[list[FakeSegment], None]:
        self.asked.append(kwargs)
        return [FakeSegment(" Notice period one month, "), FakeSegment("expects RM 9,000. ")], None


class Clock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


def engine(seconds: float = 5.0, clock: Clock | None = None, loads: list[FakeModel] | None = None) -> Engine:
    made = loads if loads is not None else []

    def load(_folder: Path, _threads: int, _compute: str) -> FakeModel:
        made.append(FakeModel())
        return made[-1]

    made_ready = Engine(
        Path("/nowhere"),
        idle_seconds=600,
        clock=clock or Clock(),
        load=load,
        decode=lambda data: np.zeros(int(seconds * SAMPLE_RATE), dtype=np.float32),
    )
    made_ready.warm(load=False)  # as the worker's start does
    return made_ready


def test_a_recording_is_read_with_the_language_and_the_words_to_expect() -> None:
    loads: list[FakeModel] = []
    got = engine(loads=loads).read(b"webm", "ms", "notice period, SAP FICO", 600)
    assert got.text == "Notice period one month, expects RM 9,000."
    assert got.seconds == 5.0
    assert got.error is None
    asked = loads[0].asked[0]
    assert asked["language"] == "ms", "told the language, so an accent is not taken for another one"
    assert asked["initial_prompt"] == "notice period, SAP FICO"
    assert asked["vad_filter"] is True


def test_a_recording_too_long_or_unplayable_says_why_without_loading_the_model() -> None:
    loads: list[FakeModel] = []
    long = engine(seconds=601, loads=loads).read(b"webm", "en", "", 600)
    assert long.text is None
    assert long.error is not None
    assert "longer than 10 minutes" in long.error

    def broken(data: bytes) -> Any:
        raise ValueError("Invalid data found when processing input")

    bad = Engine(Path("/nowhere"), decode=broken, load=lambda f, t, c: pytest.fail("not loaded")).read(
        b"x", "en", "", 600
    )
    assert bad.error == "The recording could not be played: record it again."
    assert loads == [], "the model is not loaded for nothing"


def test_the_model_is_loaded_once_and_let_go_when_idle() -> None:
    clock, loads = Clock(), []  # type: ignore[var-annotated]
    e = engine(clock=clock, loads=loads)
    e.read(b"a", "en", "", 600)
    e.read(b"b", "en", "", 600)
    assert len(loads) == 1, "loaded once"
    clock.now = 599
    assert not e.let_go_if_idle()
    assert e.loaded
    clock.now = 601
    assert e.let_go_if_idle(), "its memory freed after ten minutes without use"
    assert not e.loaded
    e.read(b"c", "en", "", 600)
    assert len(loads) == 2, "loaded again when next needed"


def payload() -> DictationTranscribeJob:
    return DictationTranscribeJob.model_validate(
        {
            "dictationId": "dic_01jbz6w0m0k8q9x2r3s4t5v6w7",
            "downloadUrl": "http://api/internal/files/x?exp=1&sig=s",
            "contentType": "audio/webm",
            "language": "en",
            "hints": "notice period",
            "maxSeconds": 600,
        }
    )


def test_the_job_answers_with_the_text_and_never_without_a_model() -> None:
    fetched: list[int] = []

    def download(url: str, max_bytes: int) -> bytes:
        fetched.append(max_bytes)
        return b"webm"

    deps = Deps(
        download=download, ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=50_000_000, dictation=engine
    )
    (answer,) = dictation_transcribe.run(payload(), deps)
    assert answer.queue == "core"
    assert answer.kind == JobKind.dictation_transcribed
    assert isinstance(answer.payload, DictationTranscribedJob)
    assert answer.payload.text == "Notice period one month, expects RM 9,000."
    assert answer.payload.error is None
    assert fetched == [10 * 1024 * 1024], "a recording is at most 10 MB"

    off = Deps(
        download=download, ocr=None, limits=DEFAULT_LIMITS, max_download_bytes=1, dictation=lambda: None
    )
    (answer,) = dictation_transcribe.run(payload(), off)
    assert isinstance(answer.payload, DictationTranscribedJob)
    assert answer.payload.text is None
    assert answer.payload.error == dictation_answer.NOT_SET_UP
    assert answer.payload.temporary is None, "for good: the recording is deleted"


def test_a_recording_its_sender_stopped_waiting_for_is_passed_over_unread() -> None:
    # A backlog (a slow reader, a long call) must not hold up new recordings:
    # one reached after its readBy is answered at once, never fetched (its
    # link may be spent) nor read.
    fetched: list[str] = []

    def download(url: str, max_bytes: int) -> bytes:
        fetched.append(url)
        return b"webm"

    late = payload().model_copy(update={"readBy": datetime(2026, 11, 30, 10, 0, tzinfo=UTC)})
    deps = Deps(
        download=download,
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=1,
        dictation=lambda: pytest.fail("the speech model is not asked"),
    )
    after = lambda: datetime(2026, 11, 30, 10, 0, 1, tzinfo=UTC)  # noqa: E731
    (answer,) = dictation_transcribe.run(late, deps, now=after)
    assert isinstance(answer.payload, DictationTranscribedJob)
    assert answer.payload.error == dictation_answer.TOO_LATE
    assert answer.payload.temporary is True, "a passing reason: the API keeps the recording to read again"
    assert answer.payload.text is None
    assert fetched == []

    # Still waited for: read as usual (and one with no readBy, from before, too).
    deps = Deps(
        download=lambda url, n: b"webm",
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=1,
        dictation=engine,
    )
    before = lambda: datetime(2026, 11, 30, 9, 59, 59, tzinfo=UTC)  # noqa: E731
    for job in (late, payload()):
        (answer,) = dictation_transcribe.run(job, deps, now=before)
        assert isinstance(answer.payload, DictationTranscribedJob)
        assert answer.payload.text == "Notice period one month, expects RM 9,000."


def test_the_job_is_kept_while_each_stretch_is_read() -> None:
    kept: list[int] = []
    deps = Deps(
        download=lambda url, n: b"webm",
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=1,
        dictation=engine,
        keep_alive=lambda: kept.append(1),
    )
    dictation_transcribe.run(payload(), deps)
    assert len(kept) == 3, "once the model is loaded, then once per stretch read (two)"


def test_the_dictation_slot_takes_its_jobs_on_a_short_lease() -> None:
    from hiringplug_ai import dictation_slots, worker  # noqa: PLC0415

    leases: list[int] = []
    stop = threading.Event()

    class OneClaim:
        def claim_kinds(self, lease: int, kinds: list[str]) -> None:
            leases.append(lease)
            stop.set()

        def wait_for_work(self, seconds: float) -> None:
            pass

        def close(self) -> None:
            pass

    config = SimpleNamespace(lease_seconds=600, poll_seconds=0.01)
    worker.run_slot(
        OneClaim(),  # type: ignore[arg-type]
        None,  # type: ignore[arg-type]
        config,  # type: ignore[arg-type]
        stop,
        only=DICTATION_KINDS,
        lease_seconds=dictation_slots.LEASE_SECONDS,
    )
    assert leases == [dictation_slots.LEASE_SECONDS]
    assert dictation_slots.LEASE_SECONDS <= 180, "a read cut short is read again within minutes"


def test_dictation_has_its_own_slot() -> None:
    assert {JobKind.dictation_transcribe, JobKind.dictation_whisper} == set(DICTATION_KINDS)
    assert set(DICTATION_KINDS) <= set(HANDLERS)


def test_the_model_is_chosen_by_setting() -> None:
    assert folder.model_name({}) == "turbo"
    assert folder.model_name({"HP_AI_DICTATION_MODEL": "Small "}) == "small"
    with pytest.raises(ValueError, match="turbo, small, tiny"):
        folder.model_name({"HP_AI_DICTATION_MODEL": "large"})
    assert folder.default_folder({"HP_AI_DICTATION_MODEL": "tiny"}).name == "whisper-tiny"
    assert set(fetch.MODELS) == set(folder.MODELS)


def test_a_real_recording_is_read_by_the_speech_model() -> None:
    if os.environ.get("HP_SKIP_DICTATION_TESTS") == "1":
        pytest.skip("HP_SKIP_DICTATION_TESTS=1")
    where = folder.default_folder({"HP_AI_DICTATION_MODEL": "tiny"})
    if not fetch.installed(where, "tiny"):
        pytest.fail(
            "the tiny speech model is not installed: run "
            "`HP_AI_DICTATION_MODEL=tiny uv run python -m hiringplug_ai.dictation.fetch` (or `task setup`)"
        )
    got = Engine(where, threads=2).read(SPEECH.read_bytes(), "en", "", 600)
    assert got.error is None
    assert got.seconds is not None
    assert 10 < got.seconds < 12
    assert got.text is not None
    assert "ask not what your country can do for you" in got.text.lower()


class BangModel(FakeModel):
    """A model whose arithmetic goes wrong in 8-bit on this processor: "!!!!" (its token 0) for words."""

    def __init__(self, compute: str, always: bool = False) -> None:
        super().__init__()
        self.compute = compute
        self.always = always

    def transcribe(self, audio: Any, **kwargs: Any) -> tuple[list[FakeSegment], None]:
        self.asked.append(kwargs)
        if self.compute == "int8" or self.always:
            return [FakeSegment("!" * 120), FakeSegment(", In"), FakeSegment("!" * 90)], None
        return [FakeSegment(" Based in Kuala Lumpur, notice one month. ")], None


def test_exclamation_marks_are_read_again_in_full_arithmetic_and_never_handed_back() -> None:
    loads: list[BangModel] = []

    def load(_folder: Path, _threads: int, compute: str) -> BangModel:
        loads.append(BangModel(compute))
        return loads[-1]

    eng = Engine(
        Path("/nowhere"), load=load, decode=lambda data: np.zeros(SAMPLE_RATE * 60, dtype=np.float32)
    )
    got = eng.read(b"webm", "en", "", 600)
    assert got.text == "Based in Kuala Lumpur, notice one month."
    assert [m.compute for m in loads] == ["int8", "float32"]
    assert eng.compute == "float32"
    eng.read(b"webm", "en", "", 600)
    assert len(loads) == 2, "full arithmetic is kept: no 8-bit try again"

    stuck: list[BangModel] = []

    def broken(_folder: Path, _threads: int, compute: str) -> BangModel:
        stuck.append(BangModel(compute, always=True))
        return stuck[-1]

    bad = Engine(Path("/nowhere"), load=broken, decode=lambda data: np.zeros(SAMPLE_RATE, dtype=np.float32))
    got = bad.read(b"webm", "en", "", 600)
    assert got.text is None, "never !!!! in the notes"
    assert got.error is not None
    assert "could not make out words" in got.error


def test_a_few_stray_marks_among_words_are_tidied() -> None:
    assert garbled("!" * 40 + ", In " + "!" * 40)
    assert not garbled("Notice is one month!!!! Really?")
    assert not garbled("她的通知期是一个月")
    assert not garbled("ok")
