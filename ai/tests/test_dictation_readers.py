"""Several recordings read at the same time (HP_AI_DICTATION_READERS): people
who speak at once do not wait on each other, and one person alone is read
with all the processor's threads, as fast as before."""

from __future__ import annotations

import sys
import threading
import types
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from hiringplug_ai import dictation_slots, worker
from hiringplug_ai.config import ConfigError, load_config
from hiringplug_ai.dictation.engine import SAFE_COMPUTE, SAMPLE_RATE, Engine
from hiringplug_ai.jobs import DICTATION_KINDS

DB = {"HP_AI_DATABASE_URL": "postgresql://hp_ai:x@localhost/hiringplug"}


class Segment:
    def __init__(self, text: str) -> None:
        self.text = text


class Model:
    """A model that waits at `gate` while reading (so two readings can meet there)."""

    def __init__(self, compute: str, gate: threading.Barrier | None = None, bang: bool = False) -> None:
        self.compute = compute
        self.gate = gate
        self.bang = bang

    def transcribe(self, audio: Any, **kwargs: Any) -> tuple[list[Segment], None]:
        if self.gate is not None:
            self.gate.wait()
        if self.bang and self.compute == "int8":
            return [Segment("!" * 120)], None
        return [Segment(" Notice one month. ")], None


def engine(models: list[Model], make: Any) -> Engine:
    def load(_folder: Path, _threads: int, compute: str) -> Model:
        models.append(make(compute))
        return models[-1]

    return Engine(
        Path("/m"), readers=2, load=load, decode=lambda data: np.zeros(SAMPLE_RATE * 3, dtype=np.float32)
    )


def read_together(eng: Engine, n: int = 2) -> list[Any]:
    got: list[Any] = [None] * n

    def one(i: int) -> None:
        got[i] = eng.read(b"webm", "en", "", 600)

    threads = [threading.Thread(target=one, args=(i,)) for i in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=10)
    return got


def test_two_recordings_are_read_at_the_same_time() -> None:
    # Each reading waits for the other inside the model: only readings that
    # run at once both get through (one after the other, the first would wait
    # for ever, and the gate gives up).
    gate = threading.Barrier(2, timeout=5)
    models: list[Model] = []
    eng = engine(models, lambda compute: Model(compute, gate))
    got = read_together(eng)
    assert [r.text for r in got] == ["Notice one month.", "Notice one month."]
    assert len(models) == 1, "one model, read by both"


def test_an_unreadable_answer_switches_to_full_arithmetic_once_for_readings_at_the_same_time() -> None:
    gate = threading.Barrier(2, timeout=5)
    models: list[Model] = []
    eng = engine(models, lambda compute: Model(compute, gate if compute == "int8" else None, bang=True))
    got = read_together(eng)
    assert [r.text for r in got] == ["Notice one month.", "Notice one month."]
    assert [m.compute for m in models] == ["int8", SAFE_COMPUTE], "switched once, loaded once more"
    assert eng.compute == SAFE_COMPUTE


def test_the_model_is_not_let_go_while_a_recording_is_read() -> None:
    now = [0.0]
    reading, finish = threading.Event(), threading.Event()

    class Slow(Model):
        def transcribe(self, audio: Any, **kwargs: Any) -> tuple[list[Segment], None]:
            reading.set()
            finish.wait(5)
            return [Segment("Notice one month.")], None

    eng = Engine(
        Path("/m"),
        idle_seconds=60,
        clock=lambda: now[0],
        load=lambda _f, _t, compute: Slow(compute),
        decode=lambda data: np.zeros(SAMPLE_RATE, dtype=np.float32),
    )
    t = threading.Thread(target=eng.read, args=(b"webm", "en", "", 600))
    t.start()
    assert reading.wait(5)
    now[0] = 600.0  # long past idle, but a recording is being read
    assert not eng.let_go_if_idle()
    finish.set()
    t.join(5)
    assert not eng.let_go_if_idle(), "just used"
    now[0] = 700.0
    assert eng.let_go_if_idle()


def test_the_model_is_loaded_for_as_many_readings_at_once_as_there_are_readers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    asked: list[dict[str, Any]] = []

    class WhisperModel:
        def __init__(self, folder: str, **kwargs: Any) -> None:
            asked.append(kwargs)

    fake = types.ModuleType("faster_whisper")
    fake.WhisperModel = WhisperModel  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "faster_whisper", fake)
    eng = Engine(Path("/m"), readers=3, threads=8)
    eng.warm()
    assert asked == [{"device": "cpu", "compute_type": "int8", "cpu_threads": 8, "num_workers": 3}], (
        "three readings at once, each with all the threads"
    )


def test_the_worker_has_a_dictation_slot_per_reader() -> None:
    config = load_config({**DB, "HP_AI_DICTATION_READERS": "3"})
    names: list[str] = []

    def queue(_url: str, worker_id: str) -> Any:
        names.append(worker_id)
        return object()

    slots = dictation_slots.dictation_slots(config, None, threading.Event(), worker.run_slot, queue)  # type: ignore[arg-type]
    assert len(slots) == 3
    assert len(set(names)) == 3, "each slot holds its own leases"
    for _q, slot in slots:
        assert slot._kwargs == {  # type: ignore[attr-defined]
            "only": DICTATION_KINDS,
            "lease_seconds": dictation_slots.LEASE_SECONDS,
            "ready": None,
            "left": (),
        }


def test_readers_are_two_unless_set_and_one_to_eight() -> None:
    assert load_config(DB).dictation_readers == 2
    assert load_config({**DB, "HP_AI_DICTATION_READERS": "4"}).dictation_readers == 4
    for bad in ("0", "9"):
        with pytest.raises(ConfigError, match="HP_AI_DICTATION_READERS must be 1 to 8"):
            load_config({**DB, "HP_AI_DICTATION_READERS": bad})
