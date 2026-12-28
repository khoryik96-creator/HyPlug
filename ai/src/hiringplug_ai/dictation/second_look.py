"""The fast English reader's model (NVIDIA's Parakeet, parakeet.py), with what
it made of the sound kept for a second look: how likely other words are, a
name that may be said on this call, at a moment where it wrote its own
(names.py asks). Nearly all the work of a reading is its encoder's, which
turns the sound into codes. Its small decoder says from those how likely words
are: so a look costs next to nothing, and no sound is read twice. It reads as
onnx-asr does (0.13), by its own steps: the same words, to the last digit."""

from __future__ import annotations

import math
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass
from itertools import pairwise
from typing import TYPE_CHECKING, Any

import numpy as np

if TYPE_CHECKING:
    from onnx_asr.models.nemo import NemoConformerTdt

Memory = tuple[Any, Any]  # the decoder's, of what it has written
# Two parts written after a moment are weighed with it: "Ani" or "any" is told by what follows too.
PARTS_AFTER = 2
# A look at more sound than this (0.08 s each) is not worth its time: no name is as long.
MOST_CODES = 130
# Marks the model does not write, as those it does.
_MARKS = str.maketrans("\u2018\u2019\u201b\u02bc\u2010\u2011\u2012\u2013\u2014", "''''-----")


class English:
    """The model: calling it reads a recording (16,000 samples a second)."""

    def __init__(self, model: NemoConformerTdt) -> None:
        self.model = model
        self._part = {part: n for n, part in model._vocab.items()}

    def __call__(self, audio: np.ndarray) -> Read:
        model = self.model
        sound = model._preprocessor(audio.astype(np.float32)[None], np.array([len(audio)], np.int64))
        codes, lengths = model._encode(*sound)
        ((parts, begin, likely, end),) = model._decoding(codes, lengths, need_logprobs=True)
        times = list(begin), list(end)
        return Read(self, codes[0][: lengths[0]], list(parts), times, list(likely or []))

    def parts_of(self, words: str) -> list[int] | None:
        """words cut into the parts the model writes with: letters, joined two
        by two in the order of its list. None: it does not know a letter."""
        found: list[int] = []
        for word in "".join(map(self._as_written, words.translate(_MARKS))).split():
            parts = [" ", *word]
            while True:
                pairs = [self._part.get(a + b, math.inf) for a, b in pairwise(parts)]
                best = min(pairs, default=math.inf)
                if best == math.inf:
                    break
                at = pairs.index(best)
                parts[at : at + 2] = [parts[at] + parts[at + 1]]
            if any(part not in self._part for part in parts):
                return None
            found += [self._part[part] for part in parts]
        return found

    def _as_written(self, letter: str) -> str:
        """The letter as the model writes it: without an accent it does not
        know, and nothing for what is no letter of ours: a bracket, a Chinese one."""
        if letter in self._part or letter.isspace():
            return letter
        bare = unicodedata.normalize("NFKD", letter)[0]
        return bare if bare.isascii() and bare.isalpha() else ""

    def told(self, parts: Sequence[int], memory: Memory) -> Memory:
        """The decoder's memory once it is told that these parts were written too."""
        nothing = np.zeros((1, 1024, 1), np.float32)
        first, second = self._run(["output_states_1", "output_states_2"], nothing, parts, memory)
        return first, second

    def likely(self, codes: np.ndarray, memory: Memory, last: int, parts: Sequence[int]) -> float:
        """How likely it is (the log of it) that parts, and no more, were said
        over codes: every way of laying them over the sound, summed. A part or
        a silence moves on by 0 to 4 codes, a silence by one at least."""
        (heard,) = self._run(["outputs"], codes.T[None], [last, *parts], memory)
        size = self.model._vocab_size
        words, moves = _log_softmax(heard[0][..., :size]), _log_softmax(heard[0][..., size:])
        many, steps = len(parts), moves.shape[-1]
        said = np.stack([words[:, n, part] for n, part in enumerate(parts)], axis=1)
        silent = words[..., self.model._blank_idx][..., None] + np.concatenate(
            [np.logaddexp(moves[..., :1], moves[..., 1:2]), moves[..., 2:]], axis=-1
        )
        # ways[t, n]: the first n parts said, and the sound heard up to t
        ways = np.full((len(codes) + steps, many + 1), -np.inf)
        ways[0, 0] = 0.0
        for t in range(len(codes)):
            for n in range(many):  # a part that takes no time: the next begins there too
                ways[t, n + 1] = np.logaddexp(ways[t, n + 1], ways[t, n] + said[t, n] + moves[t, n, 0])
            for step in range(1, steps):
                ways[t + step] = np.logaddexp(ways[t + step], ways[t] + silent[t, :, step - 1])
                on = ways[t, :-1] + said[t] + moves[t, :-1, step]
                ways[t + step, 1:] = np.logaddexp(ways[t + step, 1:], on)
        return float(np.logaddexp.reduce(ways[len(codes) :, many]))

    def _run(self, wanted: list[str], codes: np.ndarray, parts: Sequence[int], memory: Memory) -> Any:
        given = {
            "encoder_outputs": codes,
            "targets": np.array([parts], np.int32),
            "target_length": np.array([len(parts)], np.int32),
            "input_states_1": memory[0],
            "input_states_2": memory[1],
        }
        return self.model._decoder_joint.run(wanted, given)


class Read:
    """What the model wrote of a recording (mixed_words.Tokens), and what it
    wrote it from. Where a part begins and ends is counted in codes."""

    def __init__(
        self,
        model: English,
        codes: np.ndarray,
        parts: list[int],
        times: tuple[list[int], list[int]],
        likely: list[float],
    ) -> None:
        self._model, self._codes, self._parts = model, codes, parts
        self._begins, self._ends = times
        said = model.model._decode_tokens(parts, self._begins, likely, self._ends)
        self.text, self.tokens = said.text, said.tokens
        self.timestamps, self.logprobs = said.timestamps, said.logprobs
        self._there: dict[range, _There | None] = {}
        # What the decoder is told, one after the other: at first that nothing
        # was written yet. And its memory before some of them.
        self._told = [model.model._blank_idx, *parts]
        self._memory: dict[int, Memory] = {0: model.model._create_state()}

    def likelier(self, where: range, words: str) -> float:
        """How much likelier words are than the parts it wrote there, for the
        same sound and between the same words (the log of it: below zero, less
        likely). Minus infinity where it cannot tell."""
        if where not in self._there:
            self._there[where] = self._look(where)
        there, parts = self._there[where], self._model.parts_of(words)
        if there is None or parts is None:
            return -math.inf
        return self._likely(there, parts) - there.as_written

    def _likely(self, there: _There, parts: list[int]) -> float:
        return self._model.likely(there.codes, there.memory, there.last, [*parts, *there.then])

    def _look(self, where: range) -> _There | None:
        first, past = where.start, where.stop
        then = min(past + PARTS_AFTER, len(self._parts))
        begins = min(self._ends[first - 1], self._begins[first]) if first else 0
        ends = self._begins[then] if then < len(self._parts) else len(self._codes)
        ends = max(ends, self._begins[past - 1] + 1)
        if ends - begins > MOST_CODES:
            return None
        there = _There(
            self._codes[begins:ends], self._memory_before(first), self._told[first], self._parts[past:then]
        )
        there.as_written = self._likely(there, self._parts[first:past])
        return there

    def _memory_before(self, first: int) -> Memory:
        """The decoder's memory before it is told the part written before that
        one: from the nearest known, so that no part is told twice."""
        known = max(n for n in self._memory if n <= first)
        if known < first:
            self._memory[first] = self._model.told(self._told[known:first], self._memory[known])
        return self._memory[first]


@dataclass
class _There:
    """A moment of a recording: its codes, what the decoder had written before
    it, the parts written next, and how likely its own words are there."""

    codes: np.ndarray
    memory: Memory
    last: int
    then: list[int]
    as_written: float = 0.0


def _log_softmax(x: np.ndarray) -> np.ndarray:
    x = x - x.max(axis=-1, keepdims=True)
    return np.asarray(x - np.log(np.exp(x).sum(axis=-1, keepdims=True)))
