"""Readings' turns and leases (review of 1.76.1 and 1.76.2): a job is kept as
long as it is read, readings in full arithmetic go one at a time, dictation
takes nothing before the speech model is ready, a reading whose turn came too
late is passed over, a check that did not finish never turns dictation off,
and one unreadable recording does not switch the arithmetic for good."""

from __future__ import annotations

import threading
import time
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from hiringplug_ai import worker
from hiringplug_ai.config import load_config
from hiringplug_ai.dictation import check
from hiringplug_ai.dictation.check import Choice, Probe
from hiringplug_ai.dictation.engine import SAFE_COMPUTE, SAMPLE_RATE, UNREADABLE, Engine, TooLate
from hiringplug_ai.jobs import DICTATION_KINDS
from hiringplug_ai.jobs.dictation_transcribe import KeptAlive

DB = {"HP_AI_DATABASE_URL": "postgresql://hp_ai:x@localhost/hiringplug"}


class Segment:
    def __init__(self, text: str) -> None:
        self.text = text


def test_a_job_is_kept_for_as_long_as_it_is_read() -> None:
    kept: list[float] = []
    with KeptAlive(lambda: kept.append(time.monotonic()), every=0.05) as lease:
        time.sleep(0.3)  # a reading that says nothing for a while
        assert lease.lost is None
    assert len(kept) >= 3, "renewed on a timer, not only as words come"


def test_a_lease_lost_meanwhile_is_never_completed() -> None:
    class LeaseLostError(Exception):
        pass

    def keep() -> None:
        raise LeaseLostError

    with pytest.raises(LeaseLostError), KeptAlive(keep, every=0.02):
        time.sleep(0.1)


def counting_engine(compute: str, readers: int, active: list[int], peak: list[int]) -> Engine:
    lock = threading.Lock()

    class Model:
        def transcribe(self, audio: Any, **kwargs: Any) -> tuple[list[Segment], None]:
            with lock:
                active[0] += 1
                peak[0] = max(peak[0], active[0])
            time.sleep(0.2)
            with lock:
                active[0] -= 1
            return [Segment("Notice one month.")], None

    return Engine(
        Path("/m"),
        readers=readers,
        load=lambda _f, _t, _c: Model(),
        decode=lambda data: np.zeros(SAMPLE_RATE * 3, dtype=np.float32),
        prepare=lambda _f: Choice("Intel MKL", {}, compute),
    )


def read_together(eng: Engine, n: int = 2) -> None:
    threads = [threading.Thread(target=eng.read, args=(b"webm", "en", "", 600)) for _ in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=10)


@pytest.mark.parametrize(("compute", "at_once"), [("int8", 2), (SAFE_COMPUTE, 1)])
def test_in_full_arithmetic_recordings_are_read_one_at_a_time(compute: str, at_once: int) -> None:
    # Two at once in full arithmetic each took several times as long as one
    # alone (and passed their leases): they wait their turn instead.
    active, peak = [0], [0]
    read_together(counting_engine(compute, 2, active, peak))
    assert peak[0] == at_once


def test_a_reading_whose_turn_came_too_late_is_not_read() -> None:
    reading, finish = threading.Event(), threading.Event()

    class Slow:
        def transcribe(self, audio: Any, **kwargs: Any) -> tuple[list[Segment], None]:
            reading.set()
            finish.wait(5)
            return [Segment("Notice one month.")], None

    eng = Engine(
        Path("/m"), readers=1, load=lambda _f, _t, _c: Slow(), decode=lambda d: np.zeros(SAMPLE_RATE)
    )
    first = threading.Thread(target=eng.read, args=(b"webm", "en", "", 600))
    first.start()
    assert reading.wait(5)
    got: list[BaseException] = []

    def second() -> None:
        try:
            eng.read(b"webm", "en", "", 600, too_late=lambda: True)
        except TooLate as e:
            got.append(e)

    waiting = threading.Thread(target=second)
    waiting.start()
    finish.set()
    first.join(5)
    waiting.join(5)
    assert got, "its sender stopped waiting while it waited its turn"


def test_dictation_takes_nothing_before_the_speech_model_is_ready() -> None:
    claims: list[float] = []
    stop, ready = threading.Event(), threading.Event()

    class Q:
        def claim_kinds(self, lease: int, kinds: list[str]) -> None:
            claims.append(time.monotonic())

        def wait_for_work(self, seconds: float) -> None:
            stop.wait(0.01)

        def close(self) -> None:
            pass

    config = load_config(DB)
    slot = threading.Thread(target=worker.run_slot, args=(Q(), None, config, stop),
                            kwargs={"only": DICTATION_KINDS, "ready": ready})  # fmt: skip
    slot.start()
    time.sleep(0.3)
    assert claims == [], "no job is held while the check runs"
    ready.set()
    time.sleep(0.3)
    stop.set()
    slot.join(5)
    assert claims, "taken once ready"


class Probes:
    def __init__(self, *answers: Probe) -> None:
        self.answers = list(answers)
        self.asked = 0

    def __call__(self, _folder: Path, _env: Any) -> Probe:
        self.asked += 1
        return self.answers.pop(0) if self.answers else Probe(None, ran=False)


SETTINGS = (check.MKL, check.ONEDNN_AVX2)


def test_a_setting_that_did_not_finish_is_tried_again_for_longer() -> None:
    first = Probes(Probe("float32", 3.7, ran=False), Probe(None))  # MKL too slow to finish, oneDNN wrong
    again = Probes(Probe("float32", 3.7))
    got = check.choose(Path("/m"), first, SETTINGS, retry=again)
    assert (got.name, got.compute) == ("Intel MKL", "float32"), "not 'none': it reads right, slowly"
    assert again.asked == 1, "only what did not finish"


def test_a_check_that_never_finishes_does_not_turn_dictation_off() -> None:
    got = check.choose(Path("/m"), Probes(Probe(None, ran=False), Probe(None)), SETTINGS, retry=Probes())
    assert got == Choice("unchecked", {}, "int8")


def test_the_check_stops_when_the_worker_does() -> None:
    stop = threading.Event()
    stop.set()
    probes = Probes(Probe("int8", 0.3))
    assert check.choose(Path("/m"), probes, SETTINGS, stop=stop).name == "unchecked"
    assert probes.asked == 0


def test_a_check_that_breaks_is_not_run_again_for_every_recording() -> None:
    asked: list[Path] = []

    def broken(folder: Path) -> Choice:
        asked.append(folder)
        raise UnicodeDecodeError("utf-8", b"\xff", 0, 1, "bad")

    class Model:
        def transcribe(self, audio: Any, **kwargs: Any) -> tuple[list[Segment], None]:
            return [Segment("Notice one month.")], None

    eng = Engine(
        Path("/m"), load=lambda _f, _t, _c: Model(), decode=lambda d: np.zeros(SAMPLE_RATE), prepare=broken
    )
    for _ in range(2):
        assert eng.read(b"webm", "en", "", 600).text == "Notice one month."
    assert asked == [Path("/m")]
    assert eng.usable


def test_one_unreadable_recording_does_not_switch_the_arithmetic() -> None:
    # Music or noise can come back as marks: the known clip read right with
    # the same model says it was the recording, not the arithmetic.
    loads: list[str] = []

    class Model:
        def __init__(self, compute: str) -> None:
            loads.append(compute)

        def transcribe(self, audio: Any, **kwargs: Any) -> tuple[list[Segment], None]:
            clip = len(audio) == SAMPLE_RATE * 11
            return [Segment("ask not what your country can do" if clip else "♪♪♪♪ ♪♪♪♪ ♪♪♪♪ ♪♪♪♪")], None

    def decode(data: bytes) -> Any:
        return np.zeros(SAMPLE_RATE * (3 if data == b"webm" else 11), dtype=np.float32)

    eng = Engine(Path("/m"), load=lambda _f, _t, c: Model(c), decode=decode)
    got = eng.read(b"webm", "en", "", 600)
    assert got.error == UNREADABLE
    assert eng.compute == "int8"
    assert loads == ["int8"], "not loaded again in full arithmetic"
