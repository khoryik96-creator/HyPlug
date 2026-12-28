"""How alike a name sounds to the words a reader of calls wrote, for names.py:
Nurul Ain, and "new rule line". Rough on purpose: consonants that voices and
spellings mix up are one, and a vowel says only that there is one. What is
alike enough is then judged on the sound itself (second_look.py). Pure."""

from __future__ import annotations

import functools
import re
import unicodedata
from collections.abc import Iterator, Sequence

import numpy as np

# So alike, a name may have been said there. Measured with the allowances of
# names.py on real and made-up voices: under it come words that only look like
# a name ("in travel", Intel).
ALIKE = 0.65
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


def plain(text: str) -> str:
    """Its letters alone, small and without accents, and the spaces between its words."""
    letters = unicodedata.normalize("NFKD", text).lower()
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
    """How many letters must be changed, put in or left out to make one the other."""
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        before, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            before, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, before + (x != y))
    return row[-1]


class Sounds:
    """Texts ready to be compared, many with many: how often each letter is in them."""

    def __init__(self, texts: Sequence[str]) -> None:
        self.texts = texts
        self._counts = [_counted([_both(text)[n] for text in texts]) for n in (0, 1)]

    def near(self, others: Sounds, allowed: np.ndarray) -> Iterator[tuple[int, int, float]]:
        """Which of these are alike to which of the others, and how much, where
        allowed says that the two may be compared."""
        at_most = np.zeros((len(self.texts), len(others.texts)))
        for part, mine, theirs in zip((BY_SOUND, 1 - BY_SOUND), self._counts, others._counts, strict=True):
            same = sum(np.minimum.outer(a, b) for a, b in zip(mine.T, theirs.T, strict=True))
            longer = np.maximum.outer(mine.sum(1), theirs.sum(1))
            at_most += part * same / np.maximum(longer, 1)
        for n, m in zip(*np.nonzero((at_most >= ALIKE) & allowed), strict=True):
            much = alike(self.texts[n], others.texts[m])
            if much >= ALIKE:
                yield int(n), int(m), much


def _counted(texts: Sequence[str]) -> np.ndarray:
    counts = np.zeros((len(texts), len(_LETTERS)), np.int16)
    for row, text in zip(counts, texts, strict=True):
        for letter in text:
            row[_LETTERS.index(letter)] += 1
    return counts
