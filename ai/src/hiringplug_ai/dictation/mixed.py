"""The Malay and Chinese words said in an English call. The fast English
reader (parakeet.py) writes them as English that looks right and means
something else ("tak pergi" as "took a peak"); the small Malaysian reader,
given the same sound, writes them as they were said, but is weaker in English
and with amounts, and silent at times. So the English reader's words stand,
and where the other wrote Malay or Chinese (malay_words.py), its words take
their place: that stretch alone, or the whole piece when much of it is not
English. Nothing is translated.

A figure the English reader heard is never replaced by another, nor lost.
Pure: what the two readers wrote in, the words out."""

from __future__ import annotations

import dataclasses
import re
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from difflib import SequenceMatcher
from typing import Protocol

from .figures import NUMBERS, UNITS, figures
from .malay_words import PLACES, chinese, maybe, surely

# Measured on public recordings of Malaysian and Singaporean speech.
CLOSE_SECONDS = 1.0  # the same word written by both began this near, at most
EDGE_SECONDS = 0.15  # a word whose middle is this far outside a stretch still goes out with it
MOSTLY = 0.4  # of its words Malay or Chinese: its whole reading stands, not a stretch
LEAST = 0.7  # as many words as the English reader's, at least: fewer, and it was silent for a while
CHARACTER = 1 / 1.6  # of a word in a Chinese character
WORD_SECONDS, LAST_SECONDS = 0.4, 0.24  # a word part's length at most, and the last one's
# How likely the English reader held its words (mean log probability): a
# figure it heard (all in clear English were above it), and a word or name it
# was sure of, not made one Malay word spelt this much alike ("Ghana", "ganas").
HEARD = -0.5
SURE = -0.05
ALIKE = 0.6

_LETTER = re.compile(r"\w")
_FIGURE = re.compile(r"\d[\d.,]*\d|\d")
_WELL_WRITTEN = re.compile(r"\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?")
# The Malaysian reader's thousands: "RM8, 500" in two words, "RM10, 00" and
# "45,00" short of a zero.
_THOUSANDS = re.compile(r"(?<![\d.,])\d{1,3},$")
_REST = re.compile(r"(?:00|\d{3})(?!\d)")
_SHORT = re.compile(r"(?<![\d.,])(\d{1,3}),00(?!\d)")
_LARGE = NUMBERS - UNITS.keys() - {"zero"}  # number words of ten and more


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

    @property
    def key(self) -> str:
        return re.sub(r"[^\w']", "", self.text.lower().replace("\u2019", "'"))


def with_malay_and_chinese(english: Tokens, malaysian: Tokens) -> str:
    """What was said: the English reader's text, with the Malay and Chinese words the Malaysian one heard."""
    other = _whole_thousands(_words(malaysian))
    odd = _not_english(other)
    if not any(odd):
        return english.text.strip()
    said = _words(english)
    if (
        sum(odd) >= max(2, MOSTLY * len(other))
        and _size(other) >= LEAST * _size(said)
        and not _figure_lost(said, other)
    ):
        return _text(other)
    words: list[Word] = []
    i = j = 0
    # Between two words written by both, and before the first and after the last.
    for i_next, j_next in [*_same(said, other), (len(said), len(other))]:
        here = [n - j for n in range(j, j_next) if odd[n]]
        gap = said[i:i_next]
        words += _swapped(gap, other[j:j_next], here) if here else gap
        words += said[i_next : i_next + 1]
        i, j = i_next + 1, j_next + 1
    return _text(words)


def _words(read: Tokens) -> list[Word]:
    """A new word begins with a space, a Chinese character is one by itself,
    and marks belong to the word before them."""
    tokens, times, likely = read.tokens or [], read.timestamps or [], read.logprobs or []
    parts: list[tuple[str, float, float, list[float]]] = []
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
        else:
            text, start, ended, ps = parts[-1]
            parts[-1] = (text + token, start, end if letter else ended, [*ps, p] if letter else ps)
    words: list[Word] = []
    for text, start, end, ps in parts:
        if _LETTER.search(text):
            words.append(Word(text, start, end, sum(ps) / len(ps)))
        elif words:
            words[-1] = dataclasses.replace(words[-1], text=words[-1].text + text)
    return words


def _whole_thousands(words: list[Word]) -> list[Word]:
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


def _text(words: Sequence[Word]) -> str:
    said = ""
    for w in words:
        together = said and chinese(w.text) and chinese(said[-1])
        said += w.text if together or not said else f" {w.text}"
    return said


def _size(words: Sequence[Word]) -> float:
    return sum(CHARACTER if chinese(w.text) else 1 for w in words)


def _not_english(words: Sequence[Word]) -> list[bool]:
    """Which words are Malay or Chinese: those surely so, and those that may
    be beside one of them or beside each other."""
    n = len(words)
    may = [maybe(w.key) for w in words]
    odd = [
        surely(w.key) or (may[i] and ((i > 0 and may[i - 1]) or (i + 1 < n and may[i + 1])))
        for i, w in enumerate(words)
    ]
    for i in (*range(n), *reversed(range(n))):
        if may[i] and ((i > 0 and odd[i - 1]) or (i + 1 < n and odd[i + 1])):
            odd[i] = True
    return odd


def _amounts(words: Sequence[Word]) -> list[str]:
    """Its figures, and number words of ten and more left as said."""
    text = figures(_text(words))
    large = [w for w in re.findall(r"[a-z]+", text.lower()) if w in _LARGE]
    return [f.replace(",", "") for f in _FIGURE.findall(text)] + large


def _figure_lost(out: Sequence[Word], new: Sequence[Word]) -> bool:
    """Whether the English reader's words stand for a figure's sake: one it
    heard is not in the new words, or theirs cannot be one ("45,0", "0.5k")."""
    heard = Counter(_amounts([w for w in out if w.likely >= HEARD]))
    written = [f for w in new for f in _FIGURE.findall(w.text)]
    return not heard <= Counter(_amounts(new)) or any(
        f.startswith("0.") or not _WELL_WRITTEN.fullmatch(f) for f in written
    )


def _same(said: Sequence[Word], other: Sequence[Word]) -> list[tuple[int, int]]:
    """Where both wrote the same word within CLOSE_SECONDS, in order: the
    longest and nearest pairs (a longest common subsequence)."""
    n, m = len(said), len(other)
    mine, theirs = [w.key for w in said], [w.key for w in other]
    best = [[0.0] * (m + 1) for _ in range(n + 1)]

    def worth(i: int, j: int) -> float:
        apart = abs(said[i].start - other[j].start)
        if mine[i] != theirs[j] or apart > CLOSE_SECONDS:
            return 0.0
        return min(1.0, 0.45 + 0.12 * len(mine[i])) - 0.15 * apart

    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            w = worth(i, j)
            best[i][j] = max(best[i + 1][j], best[i][j + 1], w + best[i + 1][j + 1] if w else 0.0)
    pairs = []
    i = j = 0
    while i < n and j < m:
        w = worth(i, j)
        if w and best[i][j] == w + best[i + 1][j + 1]:
            pairs.append((i, j))
            i, j = i + 1, j + 1
        elif best[i][j] == best[i + 1][j]:
            i += 1
        else:
            j += 1
    return pairs


def _likely(words: Sequence[Word]) -> float:
    return sum(w.likely for w in words) / len(words)


def _swapped(said: Sequence[Word], other: Sequence[Word], odd: Sequence[int]) -> Sequence[Word]:
    """said, with the stretch of other from its first to its last Malay or
    Chinese word (odd: where they are) in it, and other's English beside it
    where the English reader has nothing there or was less sure."""
    first, last = odd[0], odd[-1]

    def better(w: Word) -> bool:
        there = [v for v in said if v.end > w.start + 0.05 and v.start < w.end - 0.05]
        return not _amounts([w]) and (not there or _likely(there) < w.likely)

    while first > 0 and better(other[first - 1]):
        first -= 1
    while last < len(other) - 1 and better(other[last + 1]):
        last += 1
    new = other[first : last + 1]
    begins, ends = new[0].start - EDGE_SECONDS, new[-1].end + EDGE_SECONDS
    out = [v for v in said if begins <= (v.start + v.end) / 2 <= ends]
    if _figure_lost(out, new) or (len(odd) == 1 and _sure_name(out, new, other[odd[0]])):
        return said
    at = out[0].start if out else new[0].start - 0.02
    before = [v for v in said if v not in out and v.start < at]
    return [*before, *new, *(v for v in said if v not in out and v not in before)]


def _sure_name(out: Sequence[Word], new: Sequence[Word], odd: Word) -> bool:
    """Whether both heard one word much alike, and the English reader was
    sure of its own: Ghana, not "ganas"."""
    if not out or chinese(odd.text) or odd.key in PLACES or _likely(out) <= SURE:
        return False
    return SequenceMatcher(None, _text(out).lower(), _text(new).lower()).ratio() >= ALIKE
