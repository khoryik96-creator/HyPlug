"""The speech check's choice is remembered across restarts (dictation/
remember.py): after an update dictation is ready at once, not after minutes
of checking while a recorded call's parts wait."""

from __future__ import annotations

import functools
import threading
from pathlib import Path

import pytest

from hiringplug_ai import dictation_slots
from hiringplug_ai.config import load_config
from hiringplug_ai.dictation import check, cpp, remember
from hiringplug_ai.dictation.check import Choice
from hiringplug_ai.dictation.engine import Engine
from hiringplug_ai.dictation.parakeet_models import CHINESE, ENGLISH, MALAYSIAN

CPUINFO = (
    "processor\t: 0\nvendor_id\t: AuthenticAMD\nmodel name\t: AMD EPYC 9354P\nflags\t\t: fpu avx2 avx512f\n"
    "\nprocessor\t: 1\n"
)
CHOSEN = Choice("whisper.cpp", {cpp.CODE: "all"}, cpp.COMPUTE)


class Check:
    """Stand-in for the check: counts how often it is made."""

    def __init__(self, answer: Choice = CHOSEN) -> None:
        self.answer = answer
        self.made: list[dict[str, object]] = []

    def __call__(self, _folder: Path, **kw: object) -> Choice:
        self.made.append(kw)
        return self.answer


def setup(tmp_path: Path) -> tuple[Path, Path, remember.Memory]:
    model = tmp_path / "model"
    model.mkdir()
    (model / "model.bin").write_bytes(b"weights")
    cpuinfo = tmp_path / "cpuinfo"
    cpuinfo.write_text(CPUINFO, encoding="utf-8")
    return model, cpuinfo, remember.Memory(tmp_path / "state")


def test_a_remembered_check_is_used_when_nothing_changed(tmp_path: Path) -> None:
    model, cpuinfo, memory = setup(tmp_path)
    full = Choice("its own choice", {}, "float32")
    first = Check(full)
    assert remember.remembered(first, memory, None, cpuinfo)(model) == full
    assert len(first.made) == 1

    # The worker restarted (an update): ready at once, no check.
    again = Check(Choice("Intel MKL", {}, "int8"))
    eng = Engine(model, prepare=remember.remembered(again, memory, None, cpuinfo), load=lambda *a: object())
    eng.warm()
    assert eng.ready.is_set()
    assert again.made == [], "the check is not made again"
    assert eng.compute == "float32", "the remembered arithmetic"

    memory.forget()
    remember.remembered(Check(), memory, None, cpuinfo)(model)  # whisper.cpp, checked afresh
    assert remember.remembered(again, memory, None, cpuinfo)(model) == CHOSEN


def test_a_remembered_check_is_ignored_when_its_key_differs(tmp_path: Path) -> None:
    model, cpuinfo, memory = setup(tmp_path)
    remember.remembered(Check(), memory, None, cpuinfo)(model)

    (model / "model.bin").write_bytes(b"another model")  # a new model
    fresh = Check(Choice("Intel MKL", {}, "int8"))
    assert remember.remembered(fresh, memory, None, cpuinfo)(model).name == "Intel MKL"
    assert len(fresh.made) == 1

    cpuinfo.write_text(
        CPUINFO.replace("EPYC 9354P", "EPYC 7763").replace(" avx512f", ""), encoding="utf-8"
    )  # another processor
    other = Check()
    remember.remembered(other, memory, None, cpuinfo)(model)
    assert len(other.made) == 1


def test_a_changed_check_is_made_again(tmp_path: Path) -> None:
    # The check's own code (the words it expects), its clip, or how
    # whisper.cpp is run changed with an update: its old answer may not hold.
    model, cpuinfo, _ = setup(tmp_path)
    assert {p.name for p in remember.CHECKED_BY} == {"check.py", "check.webm", "cpp.py"}
    assert all(p.is_file() for p in remember.CHECKED_BY)
    words = tmp_path / "check.py"
    words.write_text('EXPECTED = "so what made you look"\n', encoding="utf-8")
    before = remember.key(model, None, cpuinfo, checked_by=(words,))
    assert remember.key(model, None, cpuinfo, checked_by=(words,)) == before, "the same check: the same key"
    words.write_text('EXPECTED = "so what brought you here"\n', encoding="utf-8")
    assert remember.key(model, None, cpuinfo, checked_by=(words,)) != before


def test_only_a_settled_choice_is_remembered(tmp_path: Path) -> None:
    model, cpuinfo, memory = setup(tmp_path)
    for unsettled in (
        Choice("whisper.cpp", {cpp.CODE: "all"}, cpp.COMPUTE, sure=False),  # a setting never finished
        Choice("unchecked", {}, "int8"),
        Choice("none"),
    ):
        remember.remembered(Check(unsettled), memory, None, cpuinfo)(model)
        later = Check()
        remember.remembered(later, memory, None, cpuinfo)(model)
        assert len(later.made) == 1, f"{unsettled.name}: checked again at the next start"
        memory.forget()


def test_a_choice_that_went_wrong_is_forgotten(tmp_path: Path) -> None:
    model, cpuinfo, memory = setup(tmp_path)
    remember.remembered(Check(), memory, None, cpuinfo)(model)
    without = Check(Choice("Intel MKL", {}, "int8"))
    # The engine checks again without whisper.cpp after it went wrong.
    assert remember.remembered(without, memory, None, cpuinfo)(model, cpp=None).name == "Intel MKL"
    after = Check()
    remember.remembered(after, memory, None, cpuinfo)(model)
    assert len(after.made) == 1, "forgotten: checked afresh at the next start"


def test_a_damaged_memory_is_checked_again(tmp_path: Path) -> None:
    model, cpuinfo, memory = setup(tmp_path)
    memory.path.parent.mkdir(parents=True)
    memory.path.write_text("{not json", encoding="utf-8")
    made = Check()
    remember.remembered(made, memory, None, cpuinfo)(model)
    assert len(made.made) == 1


def test_the_worker_remembers_the_check_where_it_is_told(tmp_path: Path) -> None:
    model = tmp_path / "model"
    model.mkdir()
    (model / "model.bin").write_bytes(b"weights")
    env = {
        "HP_AI_DATABASE_URL": "postgresql://ai@localhost/hp",
        "HP_AI_DICTATION_MODEL": "tiny",
        "HP_AI_DICTATION_MODEL_DIR": str(model),
        "HP_AI_DICTATION_CPP": str(tmp_path / "none"),
        "HP_AI_STATE_DIR": str(tmp_path / "state"),
    }
    stop = threading.Event()
    eng = dictation_slots.speech_engine(load_config(env), stop)
    assert eng is not None
    inner = eng._prepare.choose  # type: ignore[union-attr]
    assert isinstance(inner, functools.partial)
    assert inner.func is check.choose
    assert inner.keywords == {"stop": stop, "cpp": None}


def test_the_fast_readers_check_is_made_again_when_anything_changed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    model, cpuinfo, memory = setup(tmp_path)
    made: list[Path] = []
    right = found = {ENGLISH: True, MALAYSIAN: True, CHINESE: True}

    def check_all(folder: Path, _timeout: float) -> dict[str, bool]:
        made.append(folder)
        return found

    def checks(state: Path | None = memory.path.parent) -> int:
        """How many are made at a start with things as they are now."""
        made.clear()
        assert remember.fast_check(check_all, state, cpuinfo)(model, 1.0) == found
        return len(made)

    assert (checks(), checks()) == (1, 0)
    assert checks(None) == 1, "nowhere to keep it"
    (model / "model.bin").write_bytes(b"another model")
    assert (checks(), checks()) == (1, 0)
    cpuinfo.write_text(CPUINFO.replace("EPYC 9354P", "EPYC 7763"), encoding="utf-8")
    assert (checks(), checks()) == (1, 0)
    monkeypatch.setattr(remember, "_version", lambda _package: "99")  # an update of what runs the models
    assert (checks(), checks()) == (1, 0)
    words = tmp_path / "check.py"
    words.write_text("EXPECTED = 'other words'", encoding="utf-8")
    code = {"check.py", "chinese_reader.py", "parakeet.py", "parakeet_check.py", "parakeet_models.py"}
    assert {p.name for p in remember.FAST_CHECKED_BY} == {*code, "check.webm"}
    assert all(p.is_file() for p in remember.FAST_CHECKED_BY)
    monkeypatch.setattr(remember, "FAST_CHECKED_BY", (words,))
    assert (checks(), checks()) == (1, 0)

    words.write_text("EXPECTED = 'yet other words'", encoding="utf-8")
    for other in (
        *(right | {name: False} for name in right),
        {ENGLISH: True},
        {ENGLISH: True, MALAYSIAN: True},
    ):
        found = other
        assert (checks(), checks()) == (1, 1), "only that all three read right is kept"
