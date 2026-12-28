"""The fast reader (dictation/parakeet.py), with stand-ins for its model and
the small ones beside it that know Malay and Chinese: what it is sure of, how
long recordings are read, and that each is left off when it does not work
here. Calls in Malay or Chinese are in test_dictation_languages.py, its check
in test_dictation_parakeet_check.py. The real one is checked where it is
installed: `python -m hiringplug_ai.dictation.parakeet_check`."""

from __future__ import annotations

import dataclasses
import logging
import threading
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from hiringplug_ai.dictation import fetch_parakeet, folder
from hiringplug_ai.dictation.audio import SAMPLE_RATE
from hiringplug_ai.dictation.parakeet import Heard, Parakeet, threads_for
from hiringplug_ai.dictation.parakeet_models import CHINESE, ENGLISH, MALAYSIAN
from hiringplug_ai.dictation.sure import sure_of

ALL = {ENGLISH: True, MALAYSIAN: True, CHINESE: True}


@dataclasses.dataclass
class Said:
    text: str
    logprobs: list[float] | None = None
    tokens: list[str] | None = None
    timestamps: list[float] | None = None
    # How much likelier each name is than what was written where it is looked for.
    names: dict[str, float] = dataclasses.field(default_factory=dict)

    def likelier(self, _where: range, words: str) -> float:
        return self.names.get(words, -99.0)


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
    chinese: Model | None = None,
    **kw: Any,
) -> Parakeet:
    """found: where speech is, in seconds (None: all of it); malaysian, chinese: None, not there."""

    def find() -> Any:
        return lambda audio: (
            [(0, len(audio))]
            if found is None
            else [(int(a * SAMPLE_RATE), int(b * SAMPLE_RATE)) for a, b in found]
        )

    here: dict[str, Any] = {"checked": lambda _folder, _timeout: ALL, "load": lambda _f, _t: model}
    for name, small in (("load_malaysian", malaysian), ("load_chinese", chinese)):
        here[name] = None if small is None else lambda _f, _t, small=small: small
    return Parakeet(Path("/p"), find=find, **{**here, **kw})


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
    fast = reader(Model(spoken(ENGLISH_READ.text, -0.2)), [(1, 5)], malaysian)
    assert fast.read(sound(6)) == Heard("I want to tak pergi kerja then went back okay sir.", sure=True)
    assert malaysian.seconds == [4], "the same speech as the English reader, its pauses left out"
    # Marks written on and on are never right, whoever else heard a word.
    for wrote in ("!" * 30, "yes" + "!" * 30):
        marks = Said(wrote, [-0.1], [f" {wrote}"], [0.0])
        assert not reader(Model(marks), malaysian=Model(spoken("yes"))).read(sound(2)).sure


def test_a_name_on_the_page_comes_out_as_it_is_spelt_there_also_beside_malay_words() -> None:
    names = ["Nurul Ain binti Hassan", "Contoh Logistik Sdn Bhd"]
    wrote = spoken("I am new rule ain and I took a peak country jaw now.", -0.2)
    wrote.names = {"Nurul Ain": -5.0}
    small = spoken("I am nurul in and I tak pergi kerja now.")
    small.timestamps = [0.1, 0.4, 0.7, 1.2, 1.6, 1.9, 2.2, 2.6, 3.1, 3.7]
    fast = reader(Model(wrote), malaysian=Model(small))
    assert fast.read(sound(5), names=names) == Heard("I am Nurul Ain and I tak pergi kerja now.", sure=True)
    assert fast.read(sound(5)) == Heard("I am new rule ain and I tak pergi kerja now.", sure=True), (
        "names are of one recording: the next was sent without"
    )
    # The small reader not there: the English one's names all the same.
    alone = reader(Model(wrote))
    assert alone.read(sound(5), names=names).text == "I am Nurul Ain and I took a peak country jaw now."
    assert alone.read(sound(5)).text == wrote.text


@pytest.mark.parametrize(
    ("english", "malaysian", "seconds", "sure"),
    [
        ("", "", 2.0, False),  # speech, and nothing made out of it
        ("- .", "yes", 2.0, False),
        ("", "then we will tell them finish already", 4.0, False),  # nothing by the English reader
        ("I would wish for", "", 8.6, False),  # hardly a word in two seconds
        ("I would wish for", "", 6.0, True),
        ("", "", 0.9, True),  # too short to tell
        ("mm", "我 要 早 退 可 以 吗", 8.6, True),  # Chinese: 7 characters are 4 words and more
        ("mm", "我 要 早", 8.6, False),
    ],
)
def test_a_piece_hardly_anything_was_made_of_is_for_whisper(
    english: str, malaysian: str, seconds: float, sure: bool
) -> None:
    heard = reader(Model(spoken(english)), malaysian=Model(spoken(malaysian))).read(sound(seconds))
    assert heard.sure is sure
    assert bool(heard.text) == bool(english or malaysian), "kept, should Whisper have no time"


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
        checked=lambda _f, _t: {ENGLISH: True, MALAYSIAN: False},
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
        load_malaysian=lambda f, t: loads.append((f / "malaysian", t)) or Model(spoken("")),  # type: ignore[func-returns-value]
        load_chinese=lambda f, t: loads.append((f / "chinese", t)) or Model(spoken("")),  # type: ignore[func-returns-value]
        find=lambda: lambda audio: [(0, len(audio))],
        checked=lambda _folder, _timeout: ALL,
    )
    assert not fast.ready.is_set()
    fast.warm()
    assert fast.ready.is_set()
    assert loads[0] == (Path("/p"), 3)
    assert set(loads[1:]) == {(Path("/p/malaysian"), 3), (Path("/p/chinese"), 3)}
    fast.read(sound(2))
    now[0] = 59
    assert not fast.let_go_if_idle()
    now[0] = 61
    assert fast.let_go_if_idle()
    assert not fast.loaded
    fast.read(sound(2))
    assert len(loads) == 6, "all loaded again when next needed"


@pytest.mark.parametrize("how", ["check", "load"])
def test_one_that_does_not_work_here_is_left_off_and_nothing_waits_for_it(how: str) -> None:
    def broken(_f: Path, _t: int) -> Any:
        raise RuntimeError("illegal instruction")

    fast = Parakeet(
        Path("/p"),
        checked=lambda _f, _t: ALL | {ENGLISH: how != "check"},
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
    assert {f[2] for f in asked} == {
        *fetch_parakeet.FILES,
        *fetch_parakeet.MALAYSIAN_FILES,
        *fetch_parakeet.CHINESE_FILES,
    }
    assert {f[0] for f in asked} == {
        "istupakov/parakeet-tdt-0.6b-v2-onnx",
        "Scicom-intl/Tiny-Malaysian-STT-Transducer",
        "csukuangfj/sherpa-onnx-sense-voice-funasr-nano-int8-2025-12-17",
    }
    for _repo, revision, _file, sha in asked:
        assert len(revision) == 40, "a commit, not a branch"
        assert len(sha) == 64
    licence = (tmp_path / "LICENCE.txt").read_text()
    assert "NVIDIA" in licence
    assert "Attribution" in licence
    for beside in (
        fetch_parakeet.malaysian_folder(tmp_path) / "model",
        fetch_parakeet.chinese_folder(tmp_path),
    ):
        assert "Apache License, Version 2.0" in (beside / "LICENCE.txt").read_text()
    assert folder.parakeet_folder({}).name == "parakeet-v2"
    assert folder.parakeet_folder({"HP_AI_DICTATION_PARAKEET_DIR": "/app/p"}) == Path("/app/p")
