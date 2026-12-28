"""The second look at a recording (dictation/second_look.py), with a stand-in
for the English model's small decoder: that it reads as onnx-asr does, whose
steps it takes, and that how likely words are is every way of saying them."""

from __future__ import annotations

import functools
import math
from types import SimpleNamespace
from typing import Any

import numpy as np
import pytest
from onnx_asr.models.nemo import NemoConformerTdt

from hiringplug_ai.dictation import second_look
from hiringplug_ai.dictation.second_look import English, Read

PARTS = [" ", "a", "i", "n", "r", "u", " a", "ai", "ain", " n", " nu", "ru", "l", " ain", "q", "<blk>"]
CODES, MOVES, SIZE = 1024, 5, len(PARTS)


class Decoder:
    """What it says hangs on the sound of a moment and on all written before,
    in order: as the real one's does, by numbers drawn once."""

    def __init__(self) -> None:
        drawn = np.random.default_rng(7)
        self.sound = drawn.normal(size=(CODES, SIZE + MOVES)) / 8
        self.words = drawn.normal(size=(8, SIZE + MOVES)) * 1.5
        self.part = drawn.normal(size=(SIZE, 8))
        self.before = drawn.normal(size=(8, 8)) / 2
        self.told: list[int] = []

    def get_inputs(self) -> list[Any]:
        return [SimpleNamespace(name=f"input_states_{n}", shape=[1, 1, 8]) for n in (1, 2)]

    def run(self, wanted: list[str], given: dict[str, Any]) -> list[np.ndarray]:
        memory, told = given["input_states_1"][0, 0], []
        parts = np.asarray(given["targets"])[0]
        self.told += parts.tolist()
        for part in parts:
            memory = np.tanh(memory @ self.before + self.part[part])
            told.append(memory)
        sound = given["encoder_outputs"][0].T @ self.sound
        out = sound[None, :, None] + (np.array(told) @ self.words)[None, None]
        states = np.asarray(memory, np.float32)[None, None]
        answers = {"outputs": out.astype(np.float32), "output_states_1": states, "output_states_2": states}
        return [answers[name] for name in wanted]


def model(seconds: float = 2.0) -> NemoConformerTdt:
    """onnx-asr's own model, but for the two that take the time: what they
    give is here, that much of it a second."""
    it = NemoConformerTdt.__new__(NemoConformerTdt)
    drawn = np.random.default_rng(3).normal(size=(1, int(seconds / 0.08), CODES)).astype(np.float32)
    fake: Any = it
    fake.config, fake.clamp_encoder_out_lens = {}, False
    fake._vocab, fake._vocab_size, fake._blank_idx = dict(enumerate(PARTS)), SIZE, SIZE - 1
    fake._preprocessor = lambda sound, lengths: (sound, lengths)
    # A code more than there is sound for: it is left out.
    fake._encode = lambda _sound, _lengths, **_: (drawn, np.array([drawn.shape[1] - 1]))
    fake._decoder_joint = Decoder()
    return it


@pytest.fixture
def read() -> Read:
    got = English(model())(np.zeros(32_000, np.float32))
    assert len(got.tokens or []) > 8, "something to look at"
    return got


def test_it_reads_as_onnx_asr_does_to_the_last_digit(read: Read) -> None:
    sound = np.zeros((1, 32_000), np.float32), np.array([32_000])
    (theirs,) = model().recognize_batch(*sound, need_logprobs=True)
    assert (read.text, read.tokens) == (theirs.text, theirs.tokens)
    assert (read.timestamps, read.logprobs) == (theirs.timestamps, theirs.logprobs)


def test_words_are_cut_into_the_parts_the_model_writes_with() -> None:
    cut = English(model()).parts_of
    # Joined two by two, the pair first in the list first: not the longest part.
    assert [PARTS[n] for n in cut("nurul ain") or []] == [" nu", "ru", "l", " a", "i", "n"]
    assert cut("nu zain") is None, "it has no such letter"
    assert cut("") == []
    # What it does not write is left out, and an accent it does not know with its letter kept.
    for name in ("nur\u00fal ain", "nurul (ain)", "nurul \u9648 ain", "nurul\u2019 ain", "nurul & ain"):
        assert cut(name) == cut("nurul ain"), name


def shares(x: np.ndarray) -> np.ndarray:
    return np.asarray(np.exp(x) / np.exp(x).sum())


def every_way(at: Any, codes: int, parts: list[int]) -> float:
    """How likely parts are over so many codes, counted out way by way."""

    @functools.cache
    def on(t: int, n: int) -> float:
        if t >= codes:
            return float(n == len(parts))
        words, moves = at(t, n)
        silent = sum(moves[d] * on(t + max(d, 1), n) for d in range(MOVES)) * words[SIZE - 1]
        if n == len(parts):
            return float(silent)
        return float(silent + words[parts[n]] * sum(moves[d] * on(t + d, n + 1) for d in range(MOVES)))

    return on(0, 0)


@pytest.mark.parametrize("parts", [[4], [10, 11, 12], [9, 1, 2, 3, 6]])
def test_how_likely_words_are_is_every_way_of_saying_them(parts: list[int]) -> None:
    it = model()
    english, decoder = English(it), Decoder()
    codes = np.random.default_rng(5).normal(size=(7, CODES)).astype(np.float32)
    memory, last = english.told([15, 9, 5], it._create_state()), 11

    def at(t: int, n: int) -> tuple[np.ndarray, np.ndarray]:
        given = {"encoder_outputs": codes[t][None, :, None], "targets": [[last, *parts[:n]]]}
        (out,) = decoder.run(["outputs"], {**given, "input_states_1": memory[0]})
        return shares(out[0, 0, -1, :SIZE]), shares(out[0, 0, -1, SIZE:])

    got = english.likely(codes, memory, last, parts)
    assert got == pytest.approx(math.log(every_way(at, 7, parts)), abs=1e-5)


def test_what_it_wrote_itself_is_as_likely_as_itself(read: Read) -> None:
    tokens = read.tokens or []
    english = English(model())
    same = [
        range(a, b)
        for a in range(len(tokens))
        for b in range(a + 1, len(tokens) + 1)
        if [PARTS[n] for n in english.parts_of("".join(tokens[a:b])) or []] == tokens[a:b]
    ]
    assert same, "some words it would cut the same way"
    assert [read.likelier(where, "".join(tokens[where.start : where.stop])) for where in same] == (
        [pytest.approx(0, abs=1e-9)] * len(same)
    )


def test_no_part_is_told_twice_and_the_order_of_asking_changes_nothing(read: Read) -> None:
    many = len(read.tokens or [])
    wheres = [range(n, n + 2) for n in range(many - 1)]
    decoder: Any = read._model.model._decoder_joint
    decoder.told.clear()
    forth = [read.likelier(where, "ain") for where in wheres]
    # Each part before the last moment once. And for a moment what was written
    # and the name (two parts and three), the part before and those after it.
    after = [min(second_look.PARTS_AFTER, many - where.stop) for where in wheres]
    assert len(decoder.told) == wheres[-1].start + sum((1 + 2 + n) + (1 + 3 + n) for n in after)
    decoder.told.clear()
    assert read.likelier(wheres[-1], "ain") == forth[-1]
    assert len(decoder.told) == 1 + 3, "the name alone, when a moment is looked at again"

    there = English(model())(np.zeros(32_000, np.float32))
    back = [there.likelier(where, "ain") for where in reversed(wheres)]
    assert forth == [pytest.approx(p, abs=1e-4) for p in reversed(back)]
    assert len({round(p, 3) for p in forth}) > len(forth) / 2, "it depends on the moment"


def test_a_name_it_cannot_write_or_a_moment_too_long_is_never_likely() -> None:
    read = English(model(seconds=14))(np.zeros(16_000 * 14, np.float32))
    many = len(read.tokens or [])
    assert read.likelier(range(0, 1), "Zain") == -math.inf
    assert read.likelier(range(0, 1), "ain") > -math.inf
    assert read.likelier(range(0, many), "ain") == -math.inf, "more than ten seconds"
    assert read.likelier(range(many - 1, many), "ain") > -math.inf, "the last there is"
