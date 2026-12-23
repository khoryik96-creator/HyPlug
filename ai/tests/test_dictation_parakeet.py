"""The fast English reader (dictation/parakeet.py), with stand-ins for its
model and the small one beside it that hears Malay and Chinese words: what it
is sure of, how long recordings are read, and that each is left off when it
does not work here. The real one is checked where it is
installed: `python -m hiringplug_ai.dictation.parakeet`."""

from __future__ import annotations

import contextlib
import dataclasses
import logging
import subprocess
import threading
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import pytest

from hiringplug_ai.dictation import fetch_parakeet, folder, parakeet
from hiringplug_ai.dictation.audio import SAMPLE_RATE
from hiringplug_ai.dictation.parakeet import ENGLISH, MALAYSIAN, Heard, Parakeet, sure_of, threads_for

BOTH = frozenset({ENGLISH, MALAYSIAN})


@dataclasses.dataclass
class Said:
    text: str
    logprobs: list[float] | None = None
    tokens: list[str] | None = None
    timestamps: list[float] | None = None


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


def spoken(text: str, likely: float = -0.1) -> Said:
    """Its words as the models give them: one part each, 0.3 seconds apart."""
    words = text.split()
    return Said(text, [likely] * len(words), [f" {w}" for w in words], [0.3 * n for n in range(len(words))])


def reader(
    model: Model,
    found: list[tuple[float, float]] | None = None,
    malaysian: Model | None = None,
    **kw: Any,
) -> Parakeet:
    """found: where speech is, in seconds (None: all of it); malaysian: None, not there."""

    def find() -> Any:
        return lambda audio: (
            [(0, len(audio))]
            if found is None
            else [(int(a * SAMPLE_RATE), int(b * SAMPLE_RATE)) for a, b in found]
        )

    beside = None if malaysian is None else lambda _f, _t: malaysian
    kw = {"checked": lambda _folder: BOTH, "load_malaysian": beside, **kw}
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


ENGLISH_READ = spoken("I want to took a peak then went back okay sir.", -0.4)
MALAYSIAN_READ = spoken("I want to tak pergi kerja then went bag okay sir.")


def test_malay_words_are_put_in_and_whisper_is_not_asked() -> None:
    malaysian = Model(MALAYSIAN_READ)
    fast = reader(Model(ENGLISH_READ), [(1, 5)], malaysian)
    assert fast.read(sound(6)) == Heard("I want to tak pergi kerja then went back okay sir.", sure=True)
    assert malaysian.seconds == [4], "the same speech as the English reader, its pauses left out"
    # Nothing but marks is never right, whoever read it.
    marks = Said("!" * 30, [-0.1], [" " + "!" * 30], [0.0])
    assert not reader(Model(marks), malaysian=Model(spoken("yes"))).read(sound(2)).sure
    # Little said, or nothing made out: the words stand all the same.
    assert reader(Model(Said("", [], [], [])), malaysian=Model(spoken(""))).read(sound(6)) == Heard(
        "", sure=True
    )


def test_a_figure_in_malay_words_or_a_piece_cut_in_two_is_kept_as_it_was_said() -> None:
    fast = reader(
        Model(spoken("my gadget lap and re boo then twenty six")),
        malaysian=Model(spoken("my gaji lapan ribu eh then")),
    )
    assert fast.read(sound(2, 0.2)).text == "my gaji lapan ribu eh then twenty six", "cut while speaking"
    quiet = np.concatenate([sound(3, 0.2), sound(0.3)])
    assert fast.read(quiet).text == "my gaji lapan ribu eh then 26"


def test_when_the_malaysian_reader_breaks_the_english_one_stands_by_itself(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    for broken in (RuntimeError("onnxruntime"), Said("saya nak cuti", None, [" saya"], [0.0])):
        fast = reader(Model(ENGLISH_READ), malaysian=Model(broken))
        for _ in range(4):
            assert fast.read(sound(3)) == Heard(ENGLISH_READ.text, sure=False), "for Whisper to read again"
        assert fast.usable
    everything = " ".join(f"{r.getMessage()} {r.exc_text or ''}" for r in caplog.records)
    assert "broke on a recording" in everything
    assert "peak" not in everything
    assert "saya" not in everything

    def not_here(_f: Path, _t: int) -> Any:
        raise RuntimeError("no such file")

    fast = reader(Model(SURE), load_malaysian=not_here)
    fast.warm()
    assert fast.usable
    assert fast.read(sound(2)).text == SURE.text


def test_one_that_failed_its_check_is_not_loaded() -> None:
    fast = reader(
        Model(ENGLISH_READ),
        checked=lambda _f: frozenset({ENGLISH}),
        load_malaysian=lambda _f, _t: pytest.fail("not loaded: it reads wrong"),
    )
    fast.warm()
    assert fast.usable
    assert fast.read(sound(3)).text == ENGLISH_READ.text


def test_it_is_loaded_once_ahead_and_let_go_when_idle() -> None:
    now, loads = [0.0], []
    fast = Parakeet(
        Path("/p"),
        idle_seconds=60,
        threads=3,
        clock=lambda: now[0],
        load=lambda f, t: loads.append((f, t)) or Model(SURE),  # type: ignore[func-returns-value]
        load_malaysian=lambda f, t: loads.append((f / "beside", t)) or Model(spoken("")),  # type: ignore[func-returns-value]
        find=lambda: lambda audio: [(0, len(audio))],
        checked=lambda _folder: BOTH,
    )
    assert not fast.ready.is_set()
    fast.warm()
    assert fast.ready.is_set()
    assert loads == [(Path("/p"), 3), (Path("/p/beside"), 3)]
    fast.read(sound(2))
    now[0] = 59
    assert not fast.let_go_if_idle()
    now[0] = 61
    assert fast.let_go_if_idle()
    assert not fast.loaded
    fast.read(sound(2))
    assert len(loads) == 4, "both loaded again when next needed"


@pytest.mark.parametrize("how", ["check", "load"])
def test_one_that_does_not_work_here_is_left_off_and_nothing_waits_for_it(how: str) -> None:
    def broken(_f: Path, _t: int) -> Any:
        raise RuntimeError("illegal instruction")

    fast = Parakeet(
        Path("/p"),
        checked=lambda _f: BOTH if how != "check" else frozenset({MALAYSIAN}),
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
    # The small one read wrong, stopped the process or hung: the English one is used without it.
    for code, said in ((1, f"{MALAYSIAN}: read the known clip WRONG"), (-4, "")):
        answer[0] = subprocess.CompletedProcess([], code, stdout=right + said, stderr="")
        assert parakeet.check_in_fresh_process(tmp_path) == {ENGLISH}
    answer[0] = subprocess.TimeoutExpired([], 120, output=right.encode())
    assert parakeet.check_in_fresh_process(tmp_path) == {ENGLISH}
    # Read wrong, crashed (an instruction this processor has not), or hung: left off.
    for bad in (
        subprocess.CompletedProcess([], 1, stdout=f"{ENGLISH}: read the known clip WRONG", stderr=""),
        subprocess.CompletedProcess([], -4, stdout="", stderr=""),
        subprocess.TimeoutExpired([], 120),
        OSError("no memory"),
    ):
        answer[0] = bad
        assert not parakeet.check_in_fresh_process(tmp_path)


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


def test_a_file_that_is_not_the_one_pinned_is_not_kept(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    @contextlib.contextmanager
    def another(_how: str, url: str, **_kw: Any) -> Iterator[httpx.Response]:
        yield httpx.Response(200, content=b"another model", request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "stream", another)
    with pytest.raises(RuntimeError, match="not the pinned"):
        fetch_parakeet.fetch(tmp_path)
    assert list(tmp_path.iterdir()) == []


def test_its_files_are_pinned_and_fetched_only_beside_the_turbo_model(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    asked: list[tuple[str, str, str, str]] = []

    def download(folder: Path, files: list[tuple[str, str, str, str]]) -> list[str]:
        folder.mkdir(parents=True, exist_ok=True)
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
    assert {f[2] for f in asked} == {*fetch_parakeet.FILES, *fetch_parakeet.MALAYSIAN_FILES}
    assert {f[0] for f in asked} == {
        "istupakov/parakeet-tdt-0.6b-v2-onnx",
        "Scicom-intl/Tiny-Malaysian-STT-Transducer",
    }
    for _repo, revision, _file, sha in asked:
        assert len(revision) == 40, "a commit, not a branch"
        assert len(sha) == 64
    licence = (tmp_path / "LICENCE.txt").read_text()
    assert "NVIDIA" in licence
    assert "Attribution" in licence
    beside = (fetch_parakeet.malaysian_folder(tmp_path) / "model" / "LICENCE.txt").read_text()
    assert "Apache License, Version 2.0" in beside
    assert folder.parakeet_folder({}).name == "parakeet-v2"
    assert folder.parakeet_folder({"HP_AI_DICTATION_PARAKEET_DIR": "/app/p"}) == Path("/app/p")
