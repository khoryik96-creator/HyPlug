"""The check of the fast readers at the worker's start (dictation/parakeet.py):
one that reads the known clip wrong here, or stops on it, is left off; one
whose check was only slow is checked again."""

from __future__ import annotations

import subprocess
import threading
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from hiringplug_ai.dictation import fetch_parakeet, parakeet
from hiringplug_ai.dictation.parakeet import ENGLISH, MALAYSIAN, Heard

from .test_dictation_parakeet import BOTH, SURE, Model, Said, reader, sound, spoken


def test_a_check_that_was_only_slow_is_made_again_and_the_reader_used_then() -> None:
    answers: list[dict[str, bool]] = [{}, {}, {ENGLISH: True}, BOTH]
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
    for known in (BOTH, {ENGLISH: True, MALAYSIAN: False}, {ENGLISH: False}, None, {}):
        asked: list[int] = []

        def checked(_f: Path, _t: float, known: Any = known, asked: list[int] = asked) -> dict[str, bool]:
            asked.append(1)
            if known is None:
                raise RuntimeError("no such folder")
            return dict(known)

        fast = reader(Model(SURE), malaysian=Model(spoken("")), checked=checked)
        fast.warm()
        fast.check_again(stopped if known == {} else threading.Event(), waits=(0,))
        assert len(asked) == 1, known
        assert fast.usable is bool(known and known[ENGLISH])


def test_one_that_broke_meanwhile_stays_off_when_the_small_one_is_checked_again() -> None:
    answers = [{ENGLISH: True}, BOTH]
    fast = reader(Model(RuntimeError("onnxruntime")), checked=lambda _f, _t: answers.pop(0))
    fast.warm()
    for _ in range(parakeet.FAILURES):
        with pytest.raises(RuntimeError, match="onnxruntime"):
            fast.read(sound(2))
    fast.check_again(threading.Event(), waits=(0,))
    assert not fast.usable


def test_the_check_runs_in_a_process_of_its_own_without_the_workers_settings(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("HP_AI_KEYS_SECRET", "secret")
    ran: list[dict[str, Any]] = []
    right = f"{ENGLISH}: read the known clip right, 30 times faster than speech\n"
    both = right + f"{MALAYSIAN}: read the known clip right, 60 times faster than speech\n"
    answer: list[Any] = [subprocess.CompletedProcess([], 0, stdout=both, stderr="")]

    def run(cmd: list[str], **kw: Any) -> Any:
        ran.append({"cmd": cmd, **kw})
        if isinstance(answer[0], Exception):
            raise answer[0]
        return answer[0]

    monkeypatch.setattr(subprocess, "run", run)
    assert parakeet.check_in_fresh_process(tmp_path) == BOTH
    assert ran[0]["cmd"][1:] == ["-m", "hiringplug_ai.dictation.parakeet", str(tmp_path)]
    assert not any(k.startswith("HP_") for k in ran[0]["env"])
    # The small one read wrong or stopped the process: the English one is used without it.
    for code, said in ((1, f"{MALAYSIAN}: read the known clip WRONG"), (-4, "")):
        answer[0] = subprocess.CompletedProcess([], code, stdout=right + said, stderr="")
        assert parakeet.check_in_fresh_process(tmp_path) == {ENGLISH: True, MALAYSIAN: False}
    # Read wrong, or crashed (an instruction this processor has not).
    for code, said in ((1, f"{ENGLISH}: read the known clip WRONG"), (-4, "")):
        answer[0] = subprocess.CompletedProcess([], code, stdout=said, stderr="")
        assert parakeet.check_in_fresh_process(tmp_path) == {ENGLISH: False, MALAYSIAN: False}
    # Out of time, stopped for want of memory, or not begun: nothing is known of what it did not reach.
    for unfinished, known in (
        (subprocess.TimeoutExpired([], 120, output=right.encode()), {ENGLISH: True}),
        (subprocess.TimeoutExpired([], 120), {}),
        (subprocess.CompletedProcess([], -9, stdout=right, stderr=""), {ENGLISH: True}),
        (OSError("no memory"), {}),
    ):
        answer[0] = unfinished
        assert parakeet.check_in_fresh_process(tmp_path) == known


def test_the_clip_must_be_read_right_twice_by_each(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert parakeet.main(["parakeet", str(tmp_path)]) == 2, "not installed"
    for file in fetch_parakeet.FILES:
        (tmp_path / file).write_bytes(b"")
    right = "Ask not what your country can do for you, ask what you can do for your country."
    loaded: list[Heard] = []

    class Reads:
        threads = 1

        def __init__(self, _folder: Path, *, load_malaysian: Any) -> None:
            assert load_malaysian is None, "each by itself"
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
        assert parakeet.main(["parakeet", str(tmp_path)]) == code
    assert f"{MALAYSIAN}: not installed" in capsys.readouterr().out

    small = fetch_parakeet.malaysian_folder(tmp_path) / "model"
    small.mkdir(parents=True)
    for file in fetch_parakeet.MALAYSIAN_FILES:
        (small / file).write_bytes(b"")
    loaded[:] = [first, Heard(right, sure=True), Heard(right, sure=True)]
    for text, code in ((right, 0), ("As naught.", 1)):
        monkeypatch.setattr(parakeet, "_load_malaysian", lambda _f, _t, text=text: Model(Said(text)))
        assert parakeet.main(["parakeet", str(tmp_path)]) == code
        lines = capsys.readouterr().out.splitlines()
        assert lines[0].startswith(f"{ENGLISH}: read the known clip right")
        assert lines[1].startswith(f"{MALAYSIAN}: read the known clip {'right' if code == 0 else 'WRONG'}")
