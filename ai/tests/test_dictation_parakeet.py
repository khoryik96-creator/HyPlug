"""The fast English reader (dictation/parakeet.py), with a stand-in for its
model: what it is sure of, how long recordings are read, and that it is left
off when it does not work here. The real one is checked where it is
installed: `python -m hiringplug_ai.dictation.parakeet`."""

from __future__ import annotations

import dataclasses
import subprocess
import threading
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from hiringplug_ai.dictation import fetch_parakeet, folder, parakeet
from hiringplug_ai.dictation.audio import SAMPLE_RATE
from hiringplug_ai.dictation.parakeet import Heard, Parakeet, sure_of, threads_for


@dataclasses.dataclass
class Said:
    text: str
    logprobs: list[float] | None = None


class Model:
    """Answers in turn, and keeps how many seconds it was given."""

    def __init__(self, *answers: Said | Exception) -> None:
        self.answers = list(answers)
        self.seconds: list[float] = []

    def __call__(self, audio: np.ndarray) -> Said:
        self.seconds.append(len(audio) / SAMPLE_RATE)
        got = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(got, Exception):
            raise got
        return got


SURE = Said("Notice is one month.", [-0.01, -0.02])


def sound(seconds: float, loud: float = 0.0) -> np.ndarray:
    return np.full(int(seconds * SAMPLE_RATE), loud, dtype=np.float32)


def reader(model: Model, found: list[tuple[float, float]] | None = None, **kw: Any) -> Parakeet:
    """found: where speech is, in seconds (None: all of it)."""

    def find() -> Any:
        return lambda audio: (
            [(0, len(audio))]
            if found is None
            else [(int(a * SAMPLE_RATE), int(b * SAMPLE_RATE)) for a, b in found]
        )

    kw = {"checked": lambda _folder: True, **kw}
    return Parakeet(Path("/p"), load=lambda _f, _t: model, find=find, **kw)


def test_nothing_said_is_no_words_surely_and_never_reaches_the_model() -> None:
    model = Model(SURE)
    assert reader(model, []).read(sound(12)) == Heard("", sure=True)
    assert model.seconds == [], "silence is not read: it would make words up"


def test_a_long_recording_is_read_thirty_seconds_of_speech_at_a_time() -> None:
    model = Model(Said("One.", [-0.1]), Said("Two.", [-0.1]))
    got = reader(model, [(0, 12), (15, 27), (30, 50)]).read(sound(60))
    assert model.seconds == [24, 20], "the pauses left out"
    assert got == Heard("One. Two.", sure=False), "hardly a word in ten seconds"
    # Unsure of one stretch, unsure of the recording.
    model = Model(Said("It is one month notice, yes. " * 3, [-0.01]), Said("La la.", [-2.0]))
    assert not reader(model, [(0, 12), (12, 27), (30, 50)]).read(sound(60)).sure


@pytest.mark.parametrize(
    ("text", "logprobs", "seconds", "sure"),
    [
        ("Notice is one month.", [-0.1, -0.3], 3.0, True),
        ("Notis saya sebulan.", [-0.1, -0.5], 3.0, False),  # not likely: not English
        ("Yes.", [-0.9], 0.9, True),  # too short to tell
        ("", [], 1.0, False),  # speech, and no words
        ("", [], 0.9, True),
        ("Mm yes.", [-0.1], 3.9, True),
        ("Mm yes.", [-0.1], 4.1, False),  # under a word in two seconds
        ("Mm yes okay.", [-0.1], 4.1, True),
        ("!" * 30, [-0.1], 0.5, False),
    ],
)
def test_it_says_when_it_is_unsure(text: str, logprobs: list[float], seconds: float, sure: bool) -> None:
    assert sure_of(text, logprobs, seconds) is sure


def test_numbers_are_written_as_figures_but_not_one_cut_in_two() -> None:
    said = Said("I asked for twenty six thousand", [-0.01])
    quiet = np.concatenate([sound(2, 0.2), sound(0.3)])
    assert reader(Model(said)).read(quiet).text == "I asked for 26,000", "cut at a pause"
    assert reader(Model(said)).read(sound(2, 0.2)).text == said.text, "cut while speaking: it may go on"


def test_it_is_loaded_once_ahead_and_let_go_when_idle() -> None:
    now, loads = [0.0], []
    fast = Parakeet(
        Path("/p"),
        idle_seconds=60,
        threads=3,
        clock=lambda: now[0],
        load=lambda f, t: loads.append((f, t)) or Model(SURE),  # type: ignore[func-returns-value]
        find=lambda: lambda audio: [(0, len(audio))],
        checked=lambda _folder: True,
    )
    assert not fast.ready.is_set()
    fast.warm()
    assert fast.ready.is_set()
    assert loads == [(Path("/p"), 3)]
    fast.read(sound(2))
    now[0] = 59
    assert not fast.let_go_if_idle()
    now[0] = 61
    assert fast.let_go_if_idle()
    assert not fast.loaded
    fast.read(sound(2))
    assert len(loads) == 2, "loaded again when next needed"


@pytest.mark.parametrize("how", ["check", "load"])
def test_one_that_does_not_work_here_is_left_off_and_nothing_waits_for_it(how: str) -> None:
    def broken(_f: Path, _t: int) -> Any:
        raise RuntimeError("illegal instruction")

    fast = Parakeet(
        Path("/p"),
        checked=lambda _f: how != "check",
        load=broken if how == "load" else lambda _f, _t: pytest.fail("not loaded: it reads wrong"),
        find=lambda: lambda _a: [],
    )
    fast.warm()
    assert not fast.usable
    assert fast.ready.is_set()


def test_three_readings_in_a_row_that_break_turn_it_off() -> None:
    broke = RuntimeError("onnxruntime")
    fast = reader(Model(broke, broke, SURE, broke, broke, broke))
    for good in (False, False, True, False, False):
        if good:
            assert fast.read(sound(2)).text
        else:
            with pytest.raises(RuntimeError, match="onnxruntime"):
                fast.read(sound(2))
        assert fast.usable
    with pytest.raises(RuntimeError):
        fast.read(sound(2))
    assert not fast.usable


def test_one_recording_is_read_at_a_time() -> None:
    reading, most, lock = [0], [0], threading.Lock()

    class Slow(Model):
        def __call__(self, audio: np.ndarray) -> Said:
            with lock:
                reading[0] += 1
                most[0] = max(most[0], reading[0])
            threading.Event().wait(0.02)
            with lock:
                reading[0] -= 1
            return SURE

    fast = reader(Slow(SURE))
    many = [threading.Thread(target=fast.read, args=(sound(2),)) for _ in range(4)]
    for t in many:
        t.start()
    for t in many:
        t.join()
    assert most[0] == 1


def test_its_threads_leave_a_cpu_to_the_rest_of_the_server() -> None:
    assert [threads_for(n) for n in (1, 2, 4, 8, 32)] == [1, 1, 3, 3, 3]


def test_the_check_runs_in_a_process_of_its_own_without_the_workers_settings(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("HP_AI_KEYS_SECRET", "secret")
    ran: list[dict[str, Any]] = []
    answer: list[Any] = [subprocess.CompletedProcess([], 0, stdout="read right", stderr="")]

    def run(cmd: list[str], **kw: Any) -> Any:
        ran.append({"cmd": cmd, **kw})
        if isinstance(answer[0], Exception):
            raise answer[0]
        return answer[0]

    monkeypatch.setattr(subprocess, "run", run)
    assert parakeet.check_in_fresh_process(tmp_path)
    assert ran[0]["cmd"][1:] == ["-m", "hiringplug_ai.dictation.parakeet", str(tmp_path)]
    assert not any(k.startswith("HP_") for k in ran[0]["env"])
    # Read wrong, crashed (an instruction this processor has not), or hung: left off.
    for bad in (
        subprocess.CompletedProcess([], 1, stdout="WRONG", stderr=""),
        subprocess.CompletedProcess([], -4, stdout="", stderr=""),
        subprocess.TimeoutExpired([], 120),
        OSError("no memory"),
    ):
        answer[0] = bad
        assert not parakeet.check_in_fresh_process(tmp_path)


def test_the_clip_must_be_read_right_twice(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    assert parakeet.main(["parakeet", str(tmp_path)]) == 2, "not installed"
    for file in fetch_parakeet.FILES:
        (tmp_path / file).write_bytes(b"")
    right = "Ask not what your country can do for you, ask what you can do for your country."
    loaded: list[Heard] = []

    class Reads:
        def __init__(self, _folder: Path) -> None:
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


def test_its_files_are_pinned_and_fetched_only_beside_the_turbo_model(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    asked: list[tuple[str, str, str, str]] = []

    def download(_folder: Path, files: list[tuple[str, str, str, str]]) -> list[str]:
        asked.extend(files)
        return [f[2] for f in files]

    monkeypatch.setattr(fetch_parakeet, "download", download)
    monkeypatch.setattr("sys.argv", ["fetch", str(tmp_path)])
    monkeypatch.setenv("HP_AI_DICTATION_MODEL", "tiny")
    fetch_parakeet.main()
    assert asked == []
    assert "not fetched" in capsys.readouterr().out
    monkeypatch.setenv("HP_AI_DICTATION_MODEL", "")
    fetch_parakeet.main()
    assert {f[2] for f in asked} == set(fetch_parakeet.FILES)
    for repo, revision, _file, sha in asked:
        assert repo == "istupakov/parakeet-tdt-0.6b-v2-onnx"
        assert len(revision) == 40, "a commit, not a branch"
        assert len(sha) == 64
    licence = (tmp_path / "LICENCE.txt").read_text()
    assert "NVIDIA" in licence
    assert "Attribution" in licence
    assert folder.parakeet_folder({}).name == "parakeet-v2"
    assert folder.parakeet_folder({"HP_AI_DICTATION_PARAKEET_DIR": "/app/p"}) == Path("/app/p")
