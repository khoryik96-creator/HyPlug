"""The check of the fast readers at the worker's start (dictation/parakeet_check.py):
one that reads the known clip wrong here, or stops on it, is left off; one
whose check was only slow is checked again."""

from __future__ import annotations

import math
import subprocess
import threading
from pathlib import Path
from typing import Any

import numpy as np
import onnxruntime  # type: ignore[import-untyped]
import pytest

from hiringplug_ai.dictation import fetch_parakeet, parakeet, parakeet_check, parakeet_models
from hiringplug_ai.dictation.parakeet import Heard
from hiringplug_ai.dictation.parakeet_models import CHINESE, ENGLISH, MALAYSIAN

from .test_dictation_parakeet import ALL, SURE, Model, Said, reader, sound, spoken


def test_a_check_that_was_only_slow_is_made_again_and_the_reader_used_then() -> None:
    answers: list[dict[str, bool]] = [{}, {}, {ENGLISH: True}, ALL]
    limits: list[float] = []

    def checked(_folder: Path, limit: float) -> dict[str, bool]:
        limits.append(limit)
        return answers.pop(0)

    english, malaysian = spoken("sire knack cute tea la bye"), spoken("saya nak cuti la bye")
    fast = reader(Model(english), malaysian=Model(malaysian), checked=checked)
    fast.warm()
    assert fast.ready.is_set(), "nothing waits for it"
    assert not fast.usable, "Whisper reads meanwhile"
    assert not fast.loaded

    seen: list[tuple[float, bool]] = []

    class Stop(threading.Event):
        def wait(self, timeout: float | None = None) -> bool:
            seen.append((timeout or 0, fast.usable))
            return False

    fast.check_again(Stop(), waits=(1, 5))
    # Not finished again after 1; the English one right after 5, used at once
    # without the small one; that one right at the last.
    assert seen == [(1, False), (5, False), (5, True)]
    assert limits == [120, 600, 600, 600], "with more time than at the start"
    assert fast.usable
    assert fast.read(sound(3)).text == "saya nak cuti la bye"


def test_no_check_is_made_again_once_it_finished_or_the_worker_stops() -> None:
    stopped = threading.Event()
    stopped.set()
    for known in (ALL, ALL | {MALAYSIAN: False}, ALL | {CHINESE: False}, {ENGLISH: False}, None, {}):
        asked: list[int] = []

        def checked(_f: Path, _t: float, known: Any = known, asked: list[int] = asked) -> dict[str, bool]:
            asked.append(1)
            if known is None:
                raise RuntimeError("no such folder")
            return dict(known)

        small = Model(spoken(""))
        fast = reader(Model(SURE), malaysian=small, chinese=small, checked=checked)
        fast.warm()
        fast.check_again(stopped if known == {} else threading.Event(), waits=(0,))
        assert len(asked) == 1, known
        assert fast.usable is bool(known and known[ENGLISH])


def test_one_that_broke_meanwhile_stays_off_when_a_small_one_is_checked_again() -> None:
    answers = [{ENGLISH: True, MALAYSIAN: True}, ALL]
    broke = Model(RuntimeError("onnxruntime"))
    fast = reader(broke, chinese=Model(spoken("")), checked=lambda _f, _t: answers.pop(0))
    fast.warm()
    for _ in range(parakeet.FAILURES):
        with pytest.raises(RuntimeError, match="onnxruntime"):
            fast.read(sound(2))
    fast.check_again(threading.Event(), waits=(0,))
    assert not fast.usable


def test_one_that_only_could_not_be_loaded_is_worth_loading_again() -> None:
    known = {ENGLISH: True, MALAYSIAN: False}
    memory = [MemoryError()]

    def load(_folder: Path, _threads: int) -> Any:
        if memory:
            raise memory.pop()
        return Model(*[RuntimeError("onnxruntime")] * parakeet.FAILURES)

    fast = reader(Model(), checked=lambda _f, _t: known, load=load)
    assert not fast.could_not_load, "not tried yet"
    fast.warm()
    assert (fast.usable, fast.settled, fast.could_not_load) == (False, True, True)
    fast.warm()
    assert (fast.usable, fast.could_not_load) == (True, False)
    for _ in range(parakeet.FAILURES):
        with pytest.raises(RuntimeError, match="onnxruntime"):
            fast.read(sound(2))
    assert (fast.usable, fast.could_not_load) == (False, False), "it was loaded, and broke"
    known[ENGLISH] = False
    fast = reader(Model(), checked=lambda _f, _t: known)
    fast.warm()
    assert (fast.usable, fast.could_not_load) == (False, False), "it reads wrong here"


def test_the_check_runs_in_a_process_of_its_own_without_the_workers_settings(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("HP_AI_KEYS_SECRET", "secret")
    ran: list[dict[str, Any]] = []
    right = f"{ENGLISH}: read the known clip right, 30 times faster than speech\n"
    small = "".join(
        f"{n}: read the known clip right, 60 times faster than speech\n" for n in (MALAYSIAN, CHINESE)
    )
    answer: list[Any] = [subprocess.CompletedProcess([], 0, stdout=right + small, stderr="")]

    def run(cmd: list[str], **kw: Any) -> Any:
        ran.append({"cmd": cmd, **kw})
        if isinstance(answer[0], Exception):
            raise answer[0]
        return answer[0]

    monkeypatch.setattr(subprocess, "run", run)
    assert parakeet_check.check_in_fresh_process(tmp_path) == ALL
    assert ran[0]["cmd"][1:] == ["-m", "hiringplug_ai.dictation.parakeet_check", str(tmp_path)]
    assert not any(k.startswith("HP_") for k in ran[0]["env"])
    # As the program that only reads calls reads with them.
    assert parakeet_check.check_alone(tmp_path, 30) == ALL
    assert ran[1]["cmd"][3:] == [str(tmp_path), "alone"]
    # A small one read wrong, stopped the process or is not there: the others are used without it.
    for name in (MALAYSIAN, CHINESE):
        rest = "".join(line for line in small.splitlines(keepends=True) if not line.startswith(name))
        for code, said in (
            (1, f"{name}: read the known clip WRONG"),
            (-4, ""),
            (0, f"{name}: not installed"),
        ):
            answer[0] = subprocess.CompletedProcess([], code, stdout=right + rest + said, stderr="")
            assert parakeet_check.check_in_fresh_process(tmp_path) == ALL | {name: False}
    # Read wrong, or crashed (an instruction this processor has not).
    for code, said in ((1, f"{ENGLISH}: read the known clip WRONG"), (-4, "")):
        answer[0] = subprocess.CompletedProcess([], code, stdout=said, stderr="")
        assert parakeet_check.check_in_fresh_process(tmp_path) == dict.fromkeys(ALL, False)
    # Out of time, stopped for want of memory, or not begun: nothing is known of what it did not reach.
    for unfinished, known in (
        (subprocess.TimeoutExpired([], 120, output=right.encode()), {ENGLISH: True}),
        (subprocess.TimeoutExpired([], 120), {}),
        (subprocess.CompletedProcess([], -9, stdout=right, stderr=""), {ENGLISH: True}),
        (OSError("no memory"), {}),
    ):
        answer[0] = unfinished
        assert parakeet_check.check_in_fresh_process(tmp_path) == known


def test_the_clip_must_be_read_right_twice_by_each(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert parakeet_check.main(["parakeet", str(tmp_path)]) == 2, "not installed"
    for file in fetch_parakeet.FILES:
        (tmp_path / file).write_bytes(b"")
    right = "Ask not what your country can do for you, ask what you can do for your country."
    loaded: list[Heard] = []

    class Reads:
        threads = 1

        def __init__(self, _folder: Path, *, load_malaysian: Any, load_chinese: Any) -> None:
            assert load_malaysian is load_chinese is None, "each by itself"
            self.answers = list(loaded)

        def read(self, _audio: np.ndarray) -> Heard:
            return self.answers.pop(0)

    monkeypatch.setattr(parakeet, "Parakeet", Reads)
    first = Heard("", sure=True)
    for second, third, code in (
        (Heard(right, sure=True), Heard(right, sure=True), 0),
        (Heard(right, sure=True), Heard("As naught.", sure=True), 1),
        (Heard(right, sure=False), Heard(right, sure=True), 1),
    ):
        loaded[:] = [first, second, third]
        assert parakeet_check.main(["parakeet", str(tmp_path)]) == code
    said = capsys.readouterr().out
    assert f"{MALAYSIAN}: not installed" in said
    assert f"{CHINESE}: not installed" in said

    install(tmp_path)
    loaded[:] = [first, Heard(right, sure=True), Heard(right, sure=True)]
    for texts, code in (((right, right), 0), (("As naught.", right), 1), ((right, "As naught."), 1)):
        for load, text in zip(("load_malaysian", "load_chinese"), texts, strict=True):
            monkeypatch.setattr(parakeet_check, load, lambda _f, _t, alone, text=text: Model(Said(text)))
        assert parakeet_check.main(["parakeet", str(tmp_path)]) == code
        lines = capsys.readouterr().out.splitlines()
        for line, name, text in zip(lines, (ENGLISH, MALAYSIAN, CHINESE), (right, *texts), strict=True):
            assert line.startswith(f"{name}: read the known clip {'right' if text == right else 'WRONG'}")


def install(folder: Path) -> None:
    """Its files, with nothing in them."""
    for there, files in (
        (folder, fetch_parakeet.FILES),
        (fetch_parakeet.malaysian_folder(folder) / "model", fetch_parakeet.MALAYSIAN_FILES),
        (fetch_parakeet.chinese_folder(folder), fetch_parakeet.CHINESE_FILES),
    ):
        there.mkdir(parents=True, exist_ok=True)
        for file in files:
            (there / file).write_bytes(b"")


def test_the_reader_by_itself_is_checked_and_loaded_as_it_reads(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    # One thread and no memory pools (several processes read with one copy of
    # it), kept for good; the check reads in that very way.
    loaded: list[tuple[str, Any]] = []

    class Loaded:
        @property
        def asr(self) -> Any:
            return self

        def with_timestamps(self) -> Any:
            return self

        def recognize(self, _audio: Any, sample_rate: int) -> Said:
            return Said("Ask not what your country can do for you, ask what you can do for your country.")

    def load_model(_kind: str, folder: str, *, sess_options: Any, **_kw: Any) -> Loaded:
        loaded.append((folder, sess_options))
        return Loaded()

    monkeypatch.setattr("onnx_asr.load_model", load_model)
    monkeypatch.setattr(
        parakeet_models, "English", lambda model: lambda audio: model.recognize(audio, 16_000)
    )

    chinese = str(fetch_parakeet.chinese_folder(tmp_path))
    real = onnxruntime.InferenceSession

    def session(model: str, sess_options: Any, providers: list[str]) -> Any:
        assert providers == [parakeet_models.PROCESSOR]
        if not model.startswith(chinese):  # what finds the speech
            return real(model, sess_options, providers)
        loaded.append((chinese, sess_options))
        return None

    monkeypatch.setattr("onnxruntime.InferenceSession", session)
    monkeypatch.setattr(parakeet_models, "Chinese", lambda _session, _parts: Model(Said("yes")))
    install(tmp_path)

    fast = parakeet.alone(tmp_path, checked=lambda _f, _t: ALL, find=lambda: lambda _a: [])
    assert not fast.settled
    fast.warm()
    assert (fast.usable, fast.settled, fast.threads, fast.idle_seconds) == (True, True, 1, math.inf)
    monkeypatch.setattr(parakeet, "SpeechFinder", lambda: lambda audio: [(0, len(audio))])
    assert parakeet_check.main(["parakeet", str(tmp_path), "alone"]) in (0, 1)
    small = [str(fetch_parakeet.malaysian_folder(tmp_path)), chinese]
    assert loaded[0][0] == loaded[3][0] == str(tmp_path)
    assert sorted(folder for folder, _ in loaded) == sorted([str(tmp_path), *small] * 2)
    for _, options in loaded:
        assert options.intra_op_num_threads == options.inter_op_num_threads == 1
        assert not options.enable_cpu_mem_arena
        assert not options.enable_mem_pattern
        assert options.get_session_config_entry("session.disable_quant_qdq") == "1"

    loaded.clear()
    parakeet_models.load_english(tmp_path, 3)
    ((_, options),) = loaded
    assert (options.intra_op_num_threads, options.enable_cpu_mem_arena) == (3, True), (
        "the AI worker's as before"
    )
