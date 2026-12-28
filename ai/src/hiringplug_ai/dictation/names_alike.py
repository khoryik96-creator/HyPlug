"""How alike a name sounds to the words a reader of calls wrote, for names.py:
Nurul Ain, and "new rule ain". Rough on purpose: consonants that voices and
spellings mix up are one, and a vowel says only that there is one. What is
alike enough is then judged on the sound itself (second_look.py). Pure."""

from __future__ import annotations

import functools
import re
import unicodedata
from collections.abc import Iterator, Sequence

import numpy as np

BY_SOUND = 0.6  # how much of it is how both sound, the rest being how they are spelt

_SOUNDS = [
    (re.compile(pattern), sound)
    for pattern, sound in (
        ("tion", "Sn"),  # S: sh, ch, j
        ("ph", "f"),
        (r"\bkn", "n"),
        ("wr", "r"),
        ("dge", "j"),
        ("tch|ch|sh|tj|cz|cc(?=[ei])", "S"),
        ("sc(?=[eiy])", "s"),
        ("c(?=[eiy])", "s"),
        ("ck|c|q|kh", "k"),
        ("x", "ks"),
        ("igh", "i"),
        ("gh", ""),
        ("z", "s"),
        ("v", "f"),
        ("b", "p"),
        ("d", "t"),
        ("g", "k"),
        ("j", "S"),
        ("[hwy]", ""),
        ("[aeiou]+", "a"),
        (r"(.)\1+", r"\1"),
    )
]
_LETTERS = "abcdefghijklmnopqrstuvwxyzS"
_AND = re.compile(r"&|(?<!\S)\+(?!\S)")


def aloud(text: str) -> str:
    """As it is said: "Bluewater & Northwind" with an "and"."""
    return " ".join(_AND.sub(" and ", text).split())


def plain(text: str) -> str:
    """Its letters alone, small and without accents, and the spaces between its words."""
    letters = unicodedata.normalize("NFKD", aloud(text)).lower()
    return " ".join(re.sub("[^a-z ]", "", letters).split())


@functools.lru_cache(20_000)
def _both(text: str) -> tuple[str, str]:
    """How it sounds, and how it is spelt."""
    spelt = sound = plain(text)
    for pattern, written in _SOUNDS:
        sound = pattern.sub(written, sound)
    return sound.replace(" ", ""), spelt.replace(" ", "")


def alike(a: str, b: str) -> float:
    """From 0 to 1, all of it the same."""
    return sum(
        part * (1 - _apart(x, y) / max(len(x), len(y), 1)) if x and y else 0.0
        for part, x, y in zip((BY_SOUND, 1 - BY_SOUND), _both(a), _both(b), strict=True)
    )


def _apart(a: str, b: str) -> int:
    """How many letters must be changed, put in or left out to make one the
    other. Asked some hundred times for a stretch of speech, so not by the
    usual table but by a column of it at a time, kept in the bits of two
    numbers (Myers, 1999): where it goes up by one from a letter of a to the
    next, and where down."""
    where, every = _where(a), (1 << len(a)) - 1
    up, down, apart = every, 0, len(a)
    for letter in b:
        same = where.get(letter, 0) | down
        across = (((same & up) + up) ^ up) | same
        more, less = down | ~(across | up) & every, up & across
        apart += (more >> len(a) - 1) - (less >> len(a) - 1)
        more = more << 1 | 1
        up, down = (less << 1 | ~(across | more)) & every, more & across & every
    return apart


@functools.lru_cache(20_000)
def _where(text: str) -> dict[str, int]:
    """Where each of its letters stands, as bits: the first is 1, the second 2, the third 4."""
    at = dict.fromkeys(text, 0)
    for n, letter in enumerate(text):
        at[letter] |= 1 << n
    return at


class Sounds:
    """Texts ready to be compared, many with many: how often each letter is in them."""

    def __init__(self, texts: Sequence[str]) -> None:
        self.texts = texts
        self._counts = [_counted([_both(text)[n] for text in texts]) for n in (0, 1)]

    def near(self, others: Sounds, least: np.ndarray) -> Iterator[tuple[int, int, float]]:
        """Which of these are alike to which of the others, and how much: as
        much at least as wanted of the two (inf: they are not compared)."""
        at_most = np.zeros((len(self.texts), len(others.texts)))
        for part, mine, theirs in zip((BY_SOUND, 1 - BY_SOUND), self._counts, others._counts, strict=True):
            same = sum(np.minimum.outer(a, b) for a, b in zip(mine.T, theirs.T, strict=True))
            longer = np.maximum.outer(mine.sum(1), theirs.sum(1))
            at_most += part * same / np.maximum(longer, 1)
        for n, m in zip(*np.nonzero(at_most >= least), strict=True):
            much = alike(self.texts[n], others.texts[m])
            if much >= least[n, m]:
                yield int(n), int(m), much


def _counted(texts: Sequence[str]) -> np.ndarray:
    counts = np.zeros((len(texts), len(_LETTERS)), np.int16)
    for row, text in zip(counts, texts, strict=True):
        for letter in text:
            row[_LETTERS.index(letter)] += 1
    return counts
