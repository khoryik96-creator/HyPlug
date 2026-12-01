"""The speech model's arithmetic, checked on this server's processor before
it is first loaded (dictation/check.py), and the model loaded ahead.

On an 8-CPU AMD server with AVX-512 the model wrote "!!!!" for every piece,
in 8-bit and full arithmetic, for minutes each: the check finds settings that
read a known clip right, or says at once that none does."""

from __future__ import annotations

import os
import subprocess
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from hiringplug_ai.dictation import check, cpp, fetch, folder
from hiringplug_ai.dictation.check import Choice, Probe
from hiringplug_ai.dictation.engine import SAMPLE_RATE, Engine


class Probes:
    """Stand-in for reading the clip in a fresh process: an answer per setting, in order."""

    def __init__(self, *answers: Probe) -> None:
        self.answers = list(answers)
        self.asked: list[dict[str, str]] = []

    def __call__(self, _folder: Path, env: Mapping[str, str]) -> Probe:
        self.asked.append(dict(env))
        return self.answers[len(self.asked) - 1] if len(self.asked) <= len(self.answers) else Probe(None)


def test_settings_are_tried_in_turn_and_the_first_reading_right_and_fast_is_kept() -> None:
    probes = Probes(Probe(None), Probe("float32", 1.9), Probe("int8", 0.1))
    got = check.choose(Path("/model"), probes, check.SETTINGS)
    assert got == Choice("its own choice", {}, "float32")
    assert probes.asked == [{"CT2_USE_MKL": "1"}, {}], (
        "Intel MKL first; no more once one reads right and fast enough"
    )


def test_one_reading_right_but_slower_than_spoken_is_kept_only_when_none_is_faster() -> None:
    slow_then_fast = Probes(Probe("int8", 3.0), Probe(None), Probe("int8", 0.5))
    assert check.choose(Path("/m"), slow_then_fast, check.SETTINGS).name == "oneDNN no wider than AVX2"

    # The AMD server's: Intel MKL read right only in full precision, at 3.69.
    only_slow = Probes(Probe(None), Probe(None), Probe("float32", 3.69), Probe("int8", 2.5), Probe(None))
    got = check.choose(Path("/m"), only_slow, check.OTHER_SETTINGS)
    assert (got.name, got.compute) == ("AVX2 with Intel MKL", "int8"), "the fastest that reads right"
    ct2 = [s for s in check.OTHER_SETTINGS if cpp.CODE not in s[1]]
    assert len(only_slow.asked) == len(ct2), "every setting but whisper.cpp's (not built here)"


def test_an_intel_processor_tries_intel_mkl_first_and_any_other_onednn_capped_at_avx2(tmp_path: Path) -> None:
    # Without MKL, 8-bit maths is oneDNN's, with every instruction the
    # processor has (AVX-512 with VNNI went wrong on an AMD server): only
    # ONEDNN_MAX_CPU_ISA caps it, CT2_FORCE_CPU_ISA does not reach it.
    # whisper.cpp (its own maths, no MKL) comes first on any other maker's
    # processor, after MKL on Intel's.
    assert check.settings_for("GenuineIntel")[0] == ("Intel MKL", {"CT2_USE_MKL": "1"})
    assert check.settings_for("GenuineIntel")[2:4] == (check.CPP_ALL, check.CPP_AVX2)
    for maker in ("AuthenticAMD", "HygonGenuine", ""):
        first, second, third = check.settings_for(maker)[:3]
        assert (first[1], second[1]) == ({cpp.CODE: "all"}, {cpp.CODE: "avx2"}), maker
        assert third == check.ONEDNN_AVX2, maker
    for settings in (check.SETTINGS, check.OTHER_SETTINGS):
        names = [name for name, _ in settings]
        assert sorted(names) == sorted({*names}), "each once"
        assert names[-1] == "no wide instructions", "the slowest last"
        assert all(
            env.get("CT2_USE_MKL") == "1" or "ONEDNN_MAX_CPU_ISA" in env or cpp.CODE in env or not env
            for _, env in settings
        )

    info = tmp_path / "cpuinfo"
    info.write_text("processor\t: 0\nvendor_id\t: AuthenticAMD\ncpu family\t: 25\n", encoding="utf-8")
    assert check.vendor(info) == "AuthenticAMD"
    assert check.vendor(tmp_path / "missing") == ""


def test_when_every_setting_reads_wrong_nothing_is_chosen() -> None:
    assert check.choose(Path("/m"), Probes()) == Choice("none")


def test_a_check_that_could_not_run_decides_nothing() -> None:
    # Its processes crashed or timed out: nothing was learnt about the
    # arithmetic, so the model reads as it always has (8-bit, its own choice).
    got = check.choose(Path("/m"), lambda _f, _e: Probe(None, ran=False))
    assert got == Choice("unchecked", {}, "int8")


def test_the_check_reads_the_answer_of_its_process(monkeypatch: pytest.MonkeyPatch) -> None:
    answers: list[Any] = []

    def run(cmd: list[str], **kwargs: Any) -> subprocess.CompletedProcess[str]:
        assert cmd[1:] == ["-m", "hiringplug_ai.dictation.check", "/model"]
        assert kwargs["env"]["CT2_USE_MKL"] == "1", "the setting reaches the process"
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return subprocess.CompletedProcess(cmd, answer[0], answer[1], "")

    monkeypatch.setattr(subprocess, "run", run)
    answers.extend(
        [
            (0, 'loading...\n{"compute": "int8", "speed": 0.3}\n'),
            (0, '{"compute": null}\n'),
            (1, ""),
            (0, "not json"),
            subprocess.TimeoutExpired("python", 1),
        ]
    )
    env = {"CT2_USE_MKL": "1"}
    assert check._probe(Path("/model"), env) == Probe("int8", 0.3)
    assert check._probe(Path("/model"), env) == Probe(None), "it read the clip wrong in each arithmetic"
    for _ in range(3):
        assert check._probe(Path("/model"), env) == Probe(None, ran=False), "nothing learnt"


class Model:
    def __init__(self, compute: str) -> None:
        self.compute = compute
        self.env = os.environ.get("HP_TEST_CT2_SETTING")

    def transcribe(self, audio: Any, **kwargs: Any) -> tuple[list[Any], None]:
        return [type("S", (), {"text": " Notice period one month. "})()], None


class Loads(list[Model]):
    """Each model loaded (with the arithmetic and the setting in place when it was)."""

    def __call__(self, _folder: Path, _threads: int, compute: str) -> Model:
        self.append(Model(compute))
        return self[-1]


class Prepared(list[Path]):
    """The check, answering choice: each folder it was asked about."""

    def __init__(self, choice: Choice) -> None:
        super().__init__()
        self.choice = choice

    def __call__(self, where: Path) -> Choice:
        self.append(where)
        return self.choice


def test_the_chosen_setting_is_in_place_before_the_model_is_loaded(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("HP_TEST_CT2_SETTING", raising=False)
    loads = Loads()
    eng = Engine(
        Path("/nowhere"),
        load=loads,
        decode=lambda data: np.zeros(SAMPLE_RATE * 3, dtype=np.float32),
        prepare=lambda _f: Choice("AVX2 with Intel MKL", {"HP_TEST_CT2_SETTING": "avx2"}, "float32"),
    )
    got = eng.read(b"webm", "en", "", 600)
    assert got.text == "Notice period one month."
    assert [(m.compute, m.env) for m in loads] == [("float32", "avx2")]
    monkeypatch.delenv("HP_TEST_CT2_SETTING")


def test_when_no_setting_reads_right_dictation_says_so_at_once() -> None:
    asked = Prepared(Choice("none"))

    def never(*_args: Any) -> Any:
        pytest.fail("neither decoded nor loaded: minutes of marks are not read")

    eng = Engine(Path("/m"), load=never, decode=never, prepare=asked)
    for _ in range(2):
        got = eng.read(b"webm", "en", "", 600)
        assert got.error == check.NOT_ON_THIS_PROCESSOR
        assert got.text is None
    assert asked == [Path("/m")], "checked once for the worker's life"


def test_the_model_is_loaded_ahead_and_the_first_recording_does_not_wait_for_it() -> None:
    loads = Loads()
    prepared = Prepared(Choice("its own choice", {}, "int8"))
    eng = Engine(
        Path("/m"),
        load=loads,
        decode=lambda data: np.zeros(SAMPLE_RATE * 3, dtype=np.float32),
        prepare=prepared,
    )
    eng.warm()
    assert eng.loaded
    assert eng.read(b"webm", "en", "", 600).text == "Notice period one month."
    assert len(loads) == 1
    assert prepared == [Path("/m")]


def test_a_model_that_cannot_be_loaded_ahead_does_not_stop_the_worker() -> None:
    def broken(*_args: Any) -> Any:
        raise OSError("disk")

    eng = Engine(Path("/m"), load=broken, prepare=lambda _f: Choice("its own choice", {}, "int8"))
    eng.warm()  # logged, not raised: the first recording tries again
    assert not eng.loaded


def test_the_check_reads_the_clip_right_in_a_fresh_process() -> None:
    if os.environ.get("HP_SKIP_DICTATION_TESTS") == "1":
        pytest.skip("HP_SKIP_DICTATION_TESTS=1")
    where = folder.default_folder({"HP_AI_DICTATION_MODEL": "tiny"})
    if not fetch.installed(where, "tiny"):
        pytest.fail(
            "the tiny speech model is not installed: run "
            "`HP_AI_DICTATION_MODEL=tiny uv run python -m hiringplug_ai.dictation.fetch` (or `task setup`)"
        )
    got = check.choose(where)
    assert got.name != "unchecked", "the check ran (a broken probe passes unnoticed otherwise)"
    assert got.compute in check.COMPUTES, "this processor reads it right with one of the settings"
    assert check.CLIP.is_file(), "the clip ships with the worker"
