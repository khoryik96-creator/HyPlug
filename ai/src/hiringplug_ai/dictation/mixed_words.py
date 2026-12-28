"""What a speech reader answers, as words with their times, for mixed.py: the
readers give parts of words, when each began, and how likely each was."""

from __future__ import annotations

import dataclasses
import re
from collections.abc import Sequence
from dataclasses import dataclass
from itertools import pairwise
from typing import Protocol

from .malay_words import chinese

# A word part's length at most, and the last one's: a reader says only when each began.
WORD_SECONDS, LAST_SECONDS = 0.4, 0.24
COMMA = "\uff0c"  # the Chinese one, as wide as a character
_LETTER = re.compile(r"\w")
# The Malaysian reader's thousands: "RM8, 500" in two words, "RM10, 00" and
# "45,00" short of a zero.
_THOUSANDS = re.compile(r"(?<![\d.,])\d{1,3},$")
_REST = re.compile(r"(?:00|\d{3})(?!\d)")
_SHORT = re.compile(r"(?<![\d.,])(\d{1,3}),00(?!\d)")


class Tokens(Protocol):
    """What a reader answers: its words, in parts, when each began (seconds),
    and how likely each was."""

    @property
    def text(self) -> str: ...
    @property
    def tokens(self) -> list[str] | None: ...
    @property
    def timestamps(self) -> list[float] | None: ...
    @property
    def logprobs(self) -> list[float] | None: ...


@dataclass(frozen=True)
class Word:
    text: str
    start: float
    end: float
    likely: float  # the mean log probability of its parts
    parts: range = range(0)  # which of the reader's parts it is made of, its marks too
    name: bool = False  # of a name on the list, written as it is spelt there (names.py)

    @property
    def key(self) -> str:
        """The word itself, without its marks and capitals. A name's is in no
        list of words: neither Malay, nor rude, a number or a town."""
        key = re.sub(r"[^\w']", "", self.text.lower().replace("\u2019", "'"))
        return f"={key}" if self.name else key

    @property
    def middle(self) -> float:
        return (self.start + self.end) / 2


def words_of(read: Tokens, late: float = 0.0) -> list[Word]:
    """Its words, each late seconds earlier than it says. A new word begins
    with a space, a Chinese character is one by itself, and marks belong to
    the word before them."""
    tokens, times, likely = read.tokens or [], read.timestamps or [], read.logprobs or []
    parts: list[tuple[str, float, float, list[float]]] = []
    first: list[int] = []  # where each begins
    for n, (token, at, p) in enumerate(zip(tokens, times, likely, strict=True)):
        end = min(times[n + 1] if n + 1 < len(times) else at + LAST_SECONDS, at + WORD_SECONDS)
        letter = _LETTER.search(token) is not None
        if (
            not parts
            or token[:1] in (" ", "\u2581")
            or chinese(token)
            or (letter and chinese(parts[-1][0][-1:]))
        ):
            parts.append((token.strip(" \u2581"), at, end, [p]))
            first.append(n)
        else:
            text, start, ended, ps = parts[-1]
            parts[-1] = (text + token, start, end if letter else ended, [*ps, p] if letter else ps)
    words: list[Word] = []
    for (text, start, end, ps), (a, b) in zip(parts, pairwise([*first, len(tokens)]), strict=True):
        if _LETTER.search(text):
            words.append(Word(text, start - late, end - late, sum(ps) / len(ps), range(a, b)))
        elif words:
            last = words[-1]
            words[-1] = dataclasses.replace(last, text=last.text + text, parts=range(last.parts.start, b))
    return words


def whole_thousands(words: Sequence[Word]) -> list[Word]:
    """The Malaysian reader's "RM8, 500", "RM10, 00" and "45,00" as one figure
    each: 8,500, 10,000 and 45,000."""
    out: list[Word] = []
    for w in words:
        if out and _THOUSANDS.search(out[-1].text) and _REST.match(w.text):
            last = out[-1]
            out[-1] = Word(last.text + w.text, last.start, w.end, min(last.likely, w.likely))
        else:
            out.append(w)
    return [dataclasses.replace(w, text=_SHORT.sub(r"\1,000", w.text)) for w in out]


def text_of(words: Sequence[Word]) -> str:
    """The words written out, Chinese without spaces."""
    said = ""
    for w in words:
        together = said[-1:] == COMMA or (said and chinese(w.text) and chinese(said[-1]))
        said += w.text if together or not said else f" {w.text}"
    return said


def likely(words: Sequence[Word]) -> float:
    return sum(w.likely for w in words) / len(words)


def shared(a: Word, b: Word) -> float:
    """The seconds two words have in common; below zero, those between them."""
    return min(a.end, b.end) - max(a.start, b.start)
