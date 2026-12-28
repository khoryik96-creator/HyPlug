"""Recordings read by a program of their own (HP_AI_SPEECH=apart:
call_reader.py), seen from the AI worker, which has Whisper: what is left to
it, and what it answers while Whisper is not ready."""

from __future__ import annotations

import dataclasses
import threading
from pathlib import Path
from typing import Any

import pytest

from hiringplug_ai import dictation_slots, worker
from hiringplug_ai.config import ConfigError, load_config
from hiringplug_ai.contracts import DictationReader, JobKind
from hiringplug_ai.dictation.engine import Reading
from hiringplug_ai.dictation.parakeet import Heard, LeftToWhisper
from hiringplug_ai.download import DownloadError
from hiringplug_ai.jobs import HANDLERS, WHISPER_KINDS, Deps
from hiringplug_ai.jobs.dictation_answer import NOT_SET_UP
from hiringplug_ai.queue import ClaimedJob, FollowUp, NotYetError

from .test_dictation_two_readers import (
    DB,
    WORDS,
    Fast,
    Whisper,
    answered,
    deps,
    handed,
    handed_on,
    held,
    sent,
    transcribe,
    whisper_run,
)

APART = {**DB, "HP_AI_SPEECH": "apart"}
FILES = ("config.json", "vocab.txt", "encoder-model.int8.onnx", "decoder_joint-model.int8.onnx")


def test_the_setting() -> None:
    assert not load_config(DB).speech_apart
    assert load_config(APART).speech_apart
    with pytest.raises(ConfigError, match="HP_AI_SPEECH must be empty or apart, got 'yes'"):
        load_config({**DB, "HP_AI_SPEECH": "yes"})


def test_the_ai_worker_keeps_whispers_slots_only() -> None:
    def slots(ready: threading.Event | None) -> list[Any]:
        none: Any = None
        made = dictation_slots.dictation_slots(
            load_config(APART), none, threading.Event(), worker.run_slot, lambda _url, _id: none, ready=ready
        )
        return [(s._kwargs["only"], s._kwargs["ready"], s._kwargs["left"]) for _q, s in made]  # type: ignore[attr-defined]

    # From the start, not once Whisper's check is done: words heard stand meanwhile.
    assert slots(threading.Event()) == [(WHISPER_KINDS, None, (JobKind.dictation_transcribe,))] * 2
    # With no Whisper here nothing is taken from the program that reads them.
    assert slots(None) == [(WHISPER_KINDS, None, ())] * 2


def test_the_fast_reader_is_not_loaded_twice(tmp_path: Path) -> None:
    env = {**APART, "HP_AI_DICTATION_PARAKEET_DIR": str(tmp_path)}
    assert not dictation_slots.read_apart(load_config(env)), "not installed: Whisper reads all"
    for file in FILES:
        (tmp_path / file).write_bytes(b"")
    assert dictation_slots.read_apart(load_config(env))
    assert dictation_slots.fast_reader(load_config(env)) is None
    assert not dictation_slots.read_apart(load_config({**env, "HP_AI_DICTATION_PARAKEET": "off"}))
    assert not dictation_slots.read_apart(load_config({**env, "HP_AI_SPEECH": ""}))
    assert dictation_slots.fast_reader(load_config({**env, "HP_AI_SPEECH": ""})) is not None

    # Whisper's model takes its memory only when something needs it, then.
    loads: list[bool] = []
    whisper: Any = type("W", (), {"warm": lambda _self, load: loads.append(load)})()
    dictation_slots.warm(None, whisper, threading.Event(), apart=True)
    dictation_slots.warm(None, whisper, threading.Event())
    assert loads == [False, True]


def test_a_recording_nobody_has_taken_for_a_while_is_read_here(monkeypatch: pytest.MonkeyPatch) -> None:
    left = ClaimedJob("job_1", "tnt_1", "dictation.transcribe", {}, 1, 5, None)
    asked: list[Any] = []
    done: list[ClaimedJob] = []
    stop = threading.Event()

    class Q:
        running = None

        def claim_kinds(self, _lease: int, kinds: list[str]) -> None:
            asked.append(kinds)

        def claim_waiting(self, lease: int, kinds: list[str], seconds: int) -> ClaimedJob:
            asked.append((lease, kinds, seconds))
            return left

        def wait_for_work(self, _seconds: float) -> None:
            asked.append("waits")
            stop.set()

        def close(self) -> None: ...

    def process(_q: Any, job: ClaimedJob, _deps: Any, lease: int, *_gate: Any) -> None:
        done.append(job)
        assert lease == dictation_slots.LEASE_SECONDS
        stop.set()

    monkeypatch.setattr(worker, "process", process)
    run: Any = worker.run_slot
    kw = {"only": WHISPER_KINDS, "lease_seconds": dictation_slots.LEASE_SECONDS}
    whisper = Whisper()
    reads = deps(None, whisper)
    run(Q(), reads, load_config(APART), stop, left=(JobKind.dictation_transcribe,), **kw)
    assert asked == [["dictation.whisper"], (120, ["dictation.transcribe"], 45)], "its own work first"
    assert done == [left]
    asked.clear()
    stop.clear()
    run(Q(), reads, load_config(APART), stop, **kw)
    assert asked == [["dictation.whisper"], "waits"], "only where it is told to"
    # While Whisper's check goes on (minutes), or where it reads wrong, taking
    # one would hide it from the program that reads them, and put it back.
    whisper.ready.clear()
    for cannot in (whisper, Whisper(usable=False)):
        asked.clear()
        stop.clear()
        run(Q(), deps(None, cannot), load_config(APART), stop, left=(JobKind.dictation_transcribe,), **kw)
        assert asked == [["dictation.whisper"], "waits"]


def test_words_heard_stand_while_whisper_is_not_ready() -> None:
    # Its check is made anew after some updates and takes minutes: a piece
    # that waited for it would hold up all the words after it on the page.
    whisper = Whisper()
    whisper.ready.clear()
    got = whisper_run(held(), deps(None, whisper))
    assert (got.text, got.error, got.reader) == (WORDS, None, DictationReader.parakeet)
    # Speech with not one word made out of it: nothing said, no error.
    got = whisper_run(handed(readSeconds=0.4, seconds=11.0), deps(None, whisper))
    assert (got.text, got.error, got.reader) == (None, None, DictationReader.parakeet)
    # Malay, which only Whisper reads, is put back until it is ready.
    with pytest.raises(NotYetError) as later:
        whisper_run(handed(language="ms"), deps(None, whisper))
    assert later.value.seconds == 5
    assert whisper.asked == []


def test_a_recording_read_with_nothing_made_out_never_ends_in_an_error() -> None:
    nothing_made_out = handed(readSeconds=0.4, seconds=11.0)
    for why in (Reading(None, 11.0, "unreadable"), RuntimeError("whisper stopped")):
        got = whisper_run(nothing_made_out, deps(None, Whisper(why)))
        assert (got.text, got.error) == (None, None)
    assert whisper_run(nothing_made_out, deps(None, None)).error is None, "no Whisper here"
    assert whisper_run(handed(), deps(None, None)).error == NOT_SET_UP
    # Whisper has not seen it: tried again.
    with pytest.raises(DownloadError):
        whisper_run(nothing_made_out, deps(None, Whisper(DownloadError("the app is away"))))


def test_the_reader_hands_on_whatever_whisper_is_doing() -> None:
    # It cannot know whether Whisper is there, in the AI worker: that one sees to it.
    def apart(fast: Any) -> Deps:
        return dataclasses.replace(deps(fast, None), whisper_elsewhere=True)

    assert handed_on(transcribe(sent(), apart(Fast(Heard(WORDS, sure=False))))).text == WORDS
    assert answered(transcribe(sent(), apart(Fast(Heard(WORDS, sure=True))))).text == WORDS
    left = handed_on(transcribe(sent(), apart(Fast(LeftToWhisper("read here twice in vain")))))
    assert (left.text, left.readSeconds) == (None, None), "not read here at all"


def test_a_job_that_cannot_be_done_yet_is_put_back_not_failed(monkeypatch: pytest.MonkeyPatch) -> None:
    said: list[Any] = []

    class Q:
        def give_back(self, job: ClaimedJob, seconds: int = 0) -> bool:
            said.append((job.id, seconds))
            return True

        def fail(self, *_a: Any) -> str:
            raise AssertionError("it did not fail")

        complete = give_up = enqueue = fail

    def not_yet(_payload: Any, _deps: Any) -> list[FollowUp]:
        raise NotYetError("Whisper is not ready", 5)

    handler = HANDLERS[JobKind.dictation_whisper]
    monkeypatch.setitem(HANDLERS, JobKind.dictation_whisper, type(handler)(handler.payload_model, not_yet))
    payload = handed(language="ms").model_dump(mode="json")
    job = ClaimedJob("job_1", "tnt_1", "dictation.whisper", payload, 1, 5, None)
    queue: Any = Q()
    worker.process(queue, job, deps(None, Whisper()), 120)
    assert said == [("job_1", 5)]
