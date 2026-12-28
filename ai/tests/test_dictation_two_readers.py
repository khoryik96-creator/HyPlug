"""Recordings between the two readers: the fast one (Parakeet) reads English;
Whisper, in a line of its own, reads the rest and, without the small model
that hears Malay and Chinese words, what the fast one is unsure of
(jobs/dictation_transcribe.py, jobs/dictation_whisper.py, worker.py)."""

from __future__ import annotations

import dataclasses
import functools
import logging
import threading
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import psycopg
import pytest

from hiringplug_ai import dictation_slots, worker
from hiringplug_ai.config import ConfigError, load_config
from hiringplug_ai.contracts import (
    DictationReader,
    DictationTranscribedJob,
    DictationTranscribeJob,
    DictationWhisperJob,
    JobKind,
)
from hiringplug_ai.dictation.audio import SAMPLE_RATE
from hiringplug_ai.dictation.check import CLIP, NOT_ON_THIS_PROCESSOR
from hiringplug_ai.dictation.engine import Reading, TooLate
from hiringplug_ai.dictation.parakeet import Heard, Parakeet
from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.jobs import DICTATION_KINDS, WHISPER_KINDS, Deps, dictation_transcribe, dictation_whisper
from hiringplug_ai.jobs.dictation_answer import NOT_SET_UP, TOO_LATE
from hiringplug_ai.queue import ClaimedJob, FollowUp, LeaseLostError, _enqueue_args

from .test_dictation_parakeet import Model as Speech
from .test_dictation_parakeet import reader, spoken

DB = {"HP_AI_DATABASE_URL": "postgresql://hp_ai:x@localhost/hiringplug"}
NOW = datetime(2026, 12, 22, 10, 0, tzinfo=UTC)
WORDS = "She asks for 9,000 a month."


class Fast:
    def __init__(self, heard: Heard | Exception, usable: bool = True, knows: str = "en ms zh") -> None:
        self.heard, self.usable, self.asked = heard, usable, 0
        self.ready = threading.Event()
        self.names: list[str] = []
        self.knows, self.language = knows.split(), ""

    def reads(self, language: str) -> bool:
        return language in self.knows

    def read(self, audio: np.ndarray, began: Any, names: Sequence[str] = (), language: str = "en") -> Heard:
        self.asked += 1
        self.names, self.language = list(names), language
        assert len(audio) > 10 * SAMPLE_RATE, "the recording, decoded"
        began()
        if isinstance(self.heard, Exception):
            raise self.heard
        return self.heard


class Whisper:
    def __init__(self, reading: Reading | Exception | None = None, usable: bool = True) -> None:
        self.reading = reading or Reading("Whisper heard this.", 11.0, None)
        self.usable = usable
        self.asked: list[tuple[str, str]] = []
        self.ready = threading.Event()
        self.ready.set()

    def read(
        self, _data: bytes, language: str, hints: str, _max: int, _alive: Any, *, too_late: Any
    ) -> Reading:
        if too_late():
            raise TooLate
        self.asked.append((language, hints))
        if isinstance(self.reading, Exception):
            raise self.reading
        return self.reading


def deps(fast: Fast | Parakeet | None, whisper: Whisper | None, fetched: list[str] | None = None) -> Deps:
    def download(url: str, _max: int) -> bytes:
        if fetched is not None:
            fetched.append(url)
        return CLIP.read_bytes()

    return Deps(
        download=download,
        ocr=None,
        limits=DEFAULT_LIMITS,
        max_download_bytes=50_000_000,
        dictation=lambda: whisper,  # type: ignore[arg-type,return-value]
        parakeet=lambda: fast,  # type: ignore[arg-type,return-value]
    )


def sent(language: str = "en", **more: Any) -> DictationTranscribeJob:
    return DictationTranscribeJob.model_validate(
        {
            "dictationId": "dic_01jbz6w0m0k8q9x2r3s4t5v6w7",
            "downloadUrl": "http://api/internal/files/x?exp=1&sig=s",
            "contentType": "audio/webm",
            "language": language,
            "hints": "notice period",
            "maxSeconds": 600,
            "readBy": NOW + timedelta(minutes=5),
            **more,
        }
    )


def handed(**more: Any) -> DictationWhisperJob:
    return DictationWhisperJob.model_validate({**sent().model_dump(exclude={"names"}), **more})


def held(**more: Any) -> DictationWhisperJob:
    by = NOW + timedelta(seconds=60)
    return handed(**{"text": WORDS, "readAgainBy": by, "seconds": 11.0, "readSeconds": 0.7, **more})


def transcribe(payload: DictationTranscribeJob, with_: Deps, at: datetime = NOW) -> FollowUp:
    (one,) = dictation_transcribe.run(payload, with_, now=lambda: at)
    return one


def whisper_run(payload: DictationWhisperJob, with_: Deps, at: datetime = NOW) -> DictationTranscribedJob:
    (one,) = dictation_whisper.run(payload, with_, now=lambda: at)
    assert (one.queue, one.kind) == ("core", JobKind.dictation_transcribed)
    assert isinstance(one.payload, DictationTranscribedJob)
    return one.payload


def answered(one: FollowUp) -> DictationTranscribedJob:
    assert (one.queue, one.kind) == ("core", JobKind.dictation_transcribed)
    assert isinstance(one.payload, DictationTranscribedJob)
    return one.payload


def handed_on(one: FollowUp) -> DictationWhisperJob:
    assert (one.queue, one.kind) == ("ai", JobKind.dictation_whisper)
    assert isinstance(one.payload, DictationWhisperJob)
    return one.payload


def test_sure_english_is_answered_by_the_fast_reader_alone() -> None:
    whisper = Whisper()
    got = answered(transcribe(sent(), deps(Fast(Heard(WORDS, sure=True)), whisper)))
    assert (got.text, got.error, got.reader) == (WORDS, None, DictationReader.parakeet)
    assert got.seconds == pytest.approx(11.0, abs=0.1)
    assert got.readSeconds is not None
    assert got.readSeconds < 5
    assert whisper.asked == []


def test_the_names_of_a_call_go_to_the_fast_reader_and_never_to_whisper() -> None:
    fast, whisper = Fast(Heard(WORDS, sure=True)), Whisper()
    answered(transcribe(sent(names=["Dana Lim", "Contoh Logistik"]), deps(fast, whisper)))
    assert fast.names == ["Dana Lim", "Contoh Logistik"]
    answered(transcribe(sent(), deps(fast, whisper)))
    assert fast.names == [], "the next recording was sent without"
    # Whisper writes whole sentences of its own around names it is given.
    unsure, english = Fast(Heard(WORDS, sure=False)), Fast(Heard(WORDS, sure=True), knows="en")
    for there, language in ((unsure, "en"), (unsure, "zh"), (english, "ms"), (None, "en")):
        job = sent(language, names=["Dana Lim"])
        for one in dictation_transcribe.run(job, deps(there, whisper), now=lambda: NOW):
            assert "Dana" not in one.payload.model_dump_json(), language
    assert whisper.asked == [("en", "notice period")]


def test_malay_words_in_an_english_call_are_answered_at_once_or_whisper_is_asked() -> None:
    took, tak = spoken("I want to took a peak then", -0.9), spoken("I want to tak pergi kerja then")
    fast = reader(Speech(took), malaysian=Speech(tak))
    got = answered(transcribe(sent(), deps(fast, Whisper())))
    assert (got.text, got.reader) == ("I want to tak pergi kerja then", DictationReader.parakeet)
    # Not there, or it broke: unsure of these words, they are read again.
    for malaysian in (None, Speech(RuntimeError("onnxruntime"))):
        fast = reader(Speech(took), malaysian=malaysian)
        assert handed_on(transcribe(sent(), deps(fast, Whisper()))).text == took.text


@pytest.mark.parametrize("language", ["ms", "zh"])
def test_a_call_set_to_malay_or_chinese_is_answered_by_the_fast_reader_too(language: str) -> None:
    fast, whisper = Fast(Heard("Saya nak cuti.", sure=True)), Whisper()
    got = answered(transcribe(sent(language), deps(fast, whisper)))
    assert (got.text, got.reader, fast.language) == ("Saya nak cuti.", DictationReader.parakeet, language)
    fast = Fast(Heard("Saya", sure=False))
    job = handed_on(transcribe(sent(language), deps(fast, whisper)))
    assert (job.language.value, job.text, job.readAgainBy) == (language, "Saya", NOW + timedelta(seconds=60))


@pytest.mark.parametrize("language", ["ms", "zh"])
def test_a_language_the_fast_reader_does_not_know_goes_to_whispers_line_a_step_later(language: str) -> None:
    fast, fetched = Fast(Heard(WORDS, sure=True), knows="en"), []  # type: ignore[var-annotated]
    one = transcribe(sent(language), deps(fast, Whisper(), fetched))
    job = handed_on(one)
    assert (job.language.value, job.hints, job.text, job.readAgainBy) == (
        language,
        "notice period",
        None,
        None,
    )
    assert job.readBy == NOW + timedelta(minutes=5), "its sender waits as long as before"
    assert (fast.asked, fetched) == (0, []), "handed on at once, not even fetched"
    # English read again waits a minute at most, so it goes first.
    claimed = ClaimedJob("job_1", "tnt_1", "dictation.transcribe", {}, 1, 5, None, priority=2)
    assert _enqueue_args(claimed, one)[-1] == 3
    assert _enqueue_args(claimed, dataclasses.replace(one, later=0))[-1] == 2
    assert _enqueue_args(dataclasses.replace(claimed, priority=9), one)[-1] == 9


def test_unsure_english_goes_to_whisper_with_the_words_heard() -> None:
    one = transcribe(sent(), deps(Fast(Heard(WORDS, sure=False)), Whisper()))
    job = handed_on(one)
    assert (job.text, job.readAgainBy, one.later) == (WORDS, NOW + timedelta(seconds=60), 0)
    assert job.seconds == pytest.approx(11.0, abs=0.1)
    assert job.readSeconds is not None
    # Speech, and not one word made out: Whisper reads it whenever it can.
    job = handed_on(transcribe(sent(), deps(Fast(Heard("", sure=False)), Whisper())))
    assert (job.text, job.readAgainBy) == (None, None)


@pytest.mark.parametrize("why", ["not ready", "not usable", "none"])
def test_unsure_words_stand_when_whisper_cannot_read_them_again(why: str) -> None:
    whisper: Whisper | None = Whisper(usable=why != "not usable")
    if why == "not ready" and whisper is not None:
        whisper.ready.clear()
    if why == "none":
        whisper = None
    got = answered(transcribe(sent(), deps(Fast(Heard(WORDS, sure=False)), whisper)))
    assert (got.text, got.reader) == (WORDS, DictationReader.parakeet)


def test_when_the_fast_reader_breaks_or_is_off_whisper_reads_it(caplog: pytest.LogCaptureFixture) -> None:
    one = transcribe(sent(), deps(Fast(RuntimeError("onnxruntime")), Whisper()))
    assert handed_on(one).text is None
    assert one.later == 0
    off = Fast(Heard(WORDS, sure=True), usable=False)
    assert handed_on(transcribe(sent(), deps(off, Whisper()))).text is None
    assert off.asked == 0
    # Not installed or turned off: read here, as before there was one.
    for language in ("en", "zh"):
        got = answered(transcribe(sent(language), deps(None, Whisper())))
        assert (got.text, got.reader) == ("Whisper heard this.", DictationReader.whisper)
        assert got.readSeconds is not None


def test_one_that_waited_too_long_or_cannot_be_played_says_so() -> None:
    fast = Fast(Heard(WORDS, sure=True))
    late = sent(readBy=NOW - timedelta(seconds=1))
    got = answered(transcribe(late, deps(fast, Whisper())))
    assert (got.error, got.temporary, fast.asked) == (TOO_LATE, True, 0)
    # Its turn came too late: the clock passes its time while it waits.
    times = iter([NOW, NOW + timedelta(minutes=6)])
    (one,) = dictation_transcribe.run(sent(), deps(fast, Whisper()), now=lambda: next(times))
    assert answered(one).error == TOO_LATE
    broken = dataclasses.replace(deps(fast, Whisper()), download=lambda _u, _m: b"not a recording")
    got = answered(transcribe(sent(), broken))
    assert got.error == "The recording could not be played: record it again."
    assert got.temporary is None


def test_a_second_reading_takes_the_place_of_the_words_held() -> None:
    whisper = Whisper()
    got = whisper_run(held(), deps(None, whisper))
    assert (got.text, got.reader) == ("Whisper heard this.", DictationReader.both)
    assert got.readSeconds is not None
    assert got.readSeconds >= 0.7, "both readings' work"
    assert whisper.asked == [("en", "notice period")]
    got = whisper_run(handed(language="ms"), deps(None, whisper))
    assert got.reader == DictationReader.whisper
    assert whisper.asked[-1][0] == "ms"


def test_words_held_stand_after_a_minute_without_fetching_the_recording() -> None:
    whisper, fetched = Whisper(), []  # type: ignore[var-annotated]
    got = whisper_run(held(), deps(None, whisper, fetched), at=NOW + timedelta(seconds=61))
    assert (got.text, got.error, got.reader) == (WORDS, None, DictationReader.parakeet)
    assert (got.seconds, got.readSeconds) == (11.0, 0.7)
    assert (whisper.asked, fetched) == ([], []), "passed in a moment: the queue of them empties"
    # Passed while it waited for Whisper to be free.
    times = iter([NOW, NOW + timedelta(seconds=61)])
    (one,) = dictation_whisper.run(held(), deps(None, whisper), now=lambda: next(times))
    assert answered(one).text == WORDS
    # With no words, it is read as long as its sender waits.
    got = whisper_run(handed(), deps(None, whisper), at=NOW + timedelta(minutes=4))
    assert got.text == "Whisper heard this."
    got = whisper_run(handed(), deps(None, whisper), at=NOW + timedelta(minutes=6))
    assert (got.error, got.temporary) == (TOO_LATE, True)


@pytest.mark.parametrize(
    "reading",
    [
        Reading("", 11.0, None),
        Reading(None, 11.0, "unreadable"),
        Reading(None, None, NOT_ON_THIS_PROCESSOR),
        RuntimeError("whisper stopped"),
    ],
)
def test_words_held_are_never_lost_to_a_second_reading(reading: Reading | Exception) -> None:
    got = whisper_run(held(), deps(None, Whisper(reading)))
    assert (got.text, got.error, got.reader) == (WORDS, None, DictationReader.parakeet)
    assert whisper_run(held(), deps(None, None)).text == WORDS

    # With none, why is said as before, or the job tried again.
    if isinstance(reading, Exception):
        with pytest.raises(RuntimeError):
            whisper_run(handed(), deps(None, Whisper(reading)))
    else:
        assert whisper_run(handed(), deps(None, Whisper(reading))).error == reading.error
    assert whisper_run(handed(), deps(None, None)).error == NOT_SET_UP


def test_a_lost_lease_is_not_answered() -> None:
    with pytest.raises(LeaseLostError):
        whisper_run(held(), deps(None, Whisper(LeaseLostError("taken"))))


def test_what_was_said_is_never_logged(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    for sure in (True, False):
        transcribe(sent(), deps(Fast(Heard(WORDS, sure=sure)), Whisper()))
    transcribe(sent(), deps(Fast(RuntimeError("onnxruntime")), Whisper()))
    for reading in (None, RuntimeError("stopped"), Reading("", 1.0, None)):
        whisper_run(held(), deps(None, Whisper(reading)))
    whisper_run(held(), deps(None, Whisper()), at=NOW + timedelta(hours=1))
    assert len(caplog.records) >= 8
    everything = " ".join(f"{r.getMessage()} {r.__dict__}" for r in caplog.records)
    assert "9,000" not in everything
    assert "Whisper heard" not in everything


def test_the_worker_gives_each_reader_its_own_slots() -> None:
    config = load_config({**DB, "HP_AI_DICTATION_READERS": "2"})
    fast, ready, names = threading.Event(), threading.Event(), []

    def queue(_url: str, worker_id: str) -> Any:
        names.append(worker_id)
        return object()

    none: Any = None
    made = functools.partial(
        dictation_slots.dictation_slots, config, none, threading.Event(), worker.run_slot, queue
    )
    slots = made(ready=ready, fast=fast)
    got = [(s._kwargs["only"], s._kwargs["ready"]) for _q, s in slots]  # type: ignore[attr-defined]
    assert got == [((JobKind.dictation_transcribe,), fast)] * 2 + [(WHISPER_KINDS, ready)] * 2, (
        "the others go on while Whisper reads one for a minute, and while its check runs"
    )
    assert len(set(names)) == 4
    # Without the fast reader Whisper's slots take both, jobs handed over before included.
    slots = made(ready=ready)
    assert [(s._kwargs["only"], s._kwargs["ready"]) for _q, s in slots] == [(DICTATION_KINDS, ready)] * 2  # type: ignore[attr-defined]


def test_no_other_slot_takes_whispers_jobs() -> None:
    stop, asked = threading.Event(), []

    class Q:
        running = None

        def claim_except(self, _lease: int, kinds: list[str], lowest: int = 9) -> None:
            asked.extend(kinds)
            stop.set()

        def wait_for_work(self, _seconds: float) -> None: ...

        def close(self) -> None: ...

    worker.run_slot(Q(), None, load_config(DB), stop)  # type: ignore[arg-type]
    assert {"dictation.transcribe", "dictation.whisper"} <= set(asked)


def test_the_fast_reader_is_warmed_first_and_whispers_model_loaded_ahead_only_without_it() -> None:
    order: list[Any] = []

    class One:
        def __init__(self, name: str, usable: bool = True) -> None:
            self.name, self.usable = name, usable

        def warm(self, **kw: Any) -> None:
            order.append((self.name, kw))

        def check_again(self, until: threading.Event) -> None:
            order.append(("checked again", until))

        def let_go_if_idle(self) -> bool:
            order.append(self.name)
            stop.set()
            return True

    stop = threading.Event()
    for fast, load in ((One("fast"), False), (One("fast", usable=False), True)):
        order.clear()
        dictation_slots.warm(fast, One("whisper"), stop)  # type: ignore[arg-type]
        # Its check, if it did not finish, only after Whisper's: until the worker stops.
        assert order == [("fast", {}), ("whisper", {"load": load}), ("checked again", stop)]
    order.clear()
    dictation_slots.warm(None, One("whisper"), stop)  # type: ignore[arg-type]
    assert order == [("whisper", {"load": True})]
    dictation_slots.warm(None, None, stop)
    order.clear()
    dictation_slots.let_go_when_idle(One("fast"), One("whisper"), stop, every=0.01)  # type: ignore[arg-type]
    assert order == ["fast", "whisper"]


def test_the_fast_reader_is_used_when_installed_and_not_turned_off(tmp_path: Path) -> None:
    env = {**DB, "HP_AI_DICTATION_PARAKEET_DIR": str(tmp_path), "HP_AI_DICTATION_IDLE_MINUTES": "3"}
    assert dictation_slots.fast_reader(load_config(env)) is None, "not installed"
    for file in ("config.json", "vocab.txt", "encoder-model.int8.onnx", "decoder_joint-model.int8.onnx"):
        (tmp_path / file).write_bytes(b"")
    fast = dictation_slots.fast_reader(load_config(env))
    assert fast is not None
    assert (fast.folder, fast.idle_seconds) == (tmp_path, 180)
    assert dictation_slots.fast_reader(load_config({**env, "HP_AI_DICTATION_PARAKEET": "off"})) is None
    with pytest.raises(ConfigError, match="HP_AI_DICTATION_PARAKEET must be on or off"):
        load_config({**DB, "HP_AI_DICTATION_PARAKEET": "maybe"})


def test_a_lost_database_is_the_jobs_failure_not_words_lost() -> None:
    # Keeping the lease failed while words are held: answered, and the
    # answer's own transaction then says whether the job is still ours.
    def keep() -> None:
        raise psycopg.OperationalError("gone")

    class Asks(Whisper):
        def read(self, *a: Any, too_late: Any) -> Reading:
            a[4]()  # alive
            raise AssertionError("not reached")

    with_ = dataclasses.replace(deps(None, Asks()), keep_alive=keep)
    assert whisper_run(held(), with_).text == WORDS
