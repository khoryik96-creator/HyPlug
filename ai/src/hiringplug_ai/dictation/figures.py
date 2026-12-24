"""English numbers said in words, written as figures: "twenty six thousand
three hundred and forty" as "26,340", "thirty four point six" as "34.6". The
fast reader (parakeet.py) often writes them as they were said, where Whisper
writes figures, and a salary is read (and hidden from the AI) best as one.

A unit said straight after a thousand is hundreds here: "three thousand five"
is 3,500. It is written so only where the number surely ends there ("three
thousand five a month"), else left in words; 3,005 it never is, so the reader's
own "3,005" goes back to the words.

Only what is surely one number is changed. Left as said: numbers under ten,
years said in pairs ("twenty twenty six"), times and digits read out ("ten
thirty", "zero one two"), a range whose thousand is said once ("fifteen to
eighteen thousand", "between seven hundred and twenty eight thousand"), "nine
and a half", ordinals ("twenty first"), and a number the recording was cut in
the middle of. No currency is ever added; the ringgit's names it mishears
("ringgi", "RN 2,490") are put right."""

from __future__ import annotations

import itertools
import re
from collections.abc import Sequence
from dataclasses import dataclass


def _from(first: int, words: str, step: int = 1) -> dict[str, int]:
    return {w: (first + i) * step for i, w in enumerate(words.split())}


UNITS = _from(1, "one two three four five six seven eight nine")
TEENS = _from(10, "ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen")
TENS = _from(2, "twenty thirty forty fifty sixty seventy eighty ninety", 10)
SCALES = {"thousand": 1000, "million": 1_000_000, "billion": 1_000_000_000}
DIGITS = {"zero": 0, "oh": 0, **UNITS}
NUMBERS = {*UNITS, *TEENS, *TENS, *SCALES, "hundred", "zero"}
_WORDS = {n: w for w, n in {**UNITS, **TEENS, **TENS}.items()}
_WORDS |= {tens + n: f"{ten} {unit}" for ten, tens in TENS.items() for unit, n in UNITS.items()}
# What may stand inside a number, never at its ends.
INSIDE = {"and", "point", "oh"}
MILLION = 1_000_000
# What follows a number that is not one by itself: "twenty first", "ten and a half".
_ORDINAL = re.compile(
    r"[ \t-]+(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|\w+(?:teenth|tieth)|tenth|"
    r"eleventh|twelfth|hundredth|thousandth|millionth)s?\b|[ \t]+and[ \t]+(?:a[ \t]+)?(?:half|quarter)\b",
    re.IGNORECASE,
)
_WORD = re.compile(r"[A-Za-z]+")
_NEXT = re.compile(r"[ \t]+|-")  # between two words of one number
# Between the two numbers of a range.
_RANGE = re.compile(r"(?:[ \t]+(?:to|or)[ \t]+|[ \t]*[-,\u2013][ \t]*)", re.IGNORECASE)
# Before the first number of "between … and …" (a currency may come first).
_BETWEEN = re.compile(r"\bbetween[ \t]+(?:[A-Za-z]+[ \t]+)?$", re.IGNORECASE)
_AND = re.compile(r"\band\b", re.IGNORECASE)
# "three thousand five" with "hundred" after it, "two million five" with "hundred thousand".
_HUNDREDS = {
    "thousand": ("hundred",),
    "million": ("hundred", "thousand"),
    "billion": ("hundred", "million"),
}
# What follows where it surely ends there, not "eight thousand five months":
# what pay is said with, or a mark, the end or a small word (not enough after
# "two thousand five", which may be a year).
_PAY = re.compile(
    r"[ \t]+(?:(?:a|per|every|each)[ \t]+month|monthly|sebulan|ringgit|dollars?|basic|gross|nett?)\b",
    re.IGNORECASE,
)
_ENDS = re.compile(r"[ \t]*(?:[.,;:?!](?!\d)|$)|[ \t]+(?:only|now|already|but|lah?)\b", re.IGNORECASE)
# "three thousand five" as the reader itself writes it at times: "3,005", "3,0005".
_ITS_OWN = re.compile(r"(?<![\d.,])(\$|RM ?|)([1-9]\d?),00?0([1-9])(?!\d|[.,]\d)")
# How it writes a ringgit it does not know: none of them a word, and an "RN"
# only before a figure as large as pay.
_RINGGIT = re.compile(r"\b(r)ing(?:gi|git|got|gut|gid|it|ot)\b", re.IGNORECASE)
_RM = re.compile(r"\bRN(?= ?\d[\d,]{2})")


@dataclass
class _Run:
    """Number words said one after another, where they stand, and as figures (None: not surely one number)."""

    start: int
    end: int
    words: list[str]
    figure: str | None = None

    @property
    def scaled(self) -> bool:
        return any(w in SCALES or w in ("hundred", "k") for w in self.words)


def figures(text: str, *, cut_start: bool = False, cut_end: bool = False) -> str:
    """text with its number words as figures. cut_start, cut_end: the
    recording begins or ends in the middle of speech, so a number there may go
    on in the piece before or after it (left in words, both halves read right)."""
    runs = _runs(text)
    for run, after in itertools.zip_longest(runs, runs[1:]):
        if _hundreds_left_out(text, run, after):
            run.words.extend(_HUNDREDS[run.words[-2]])
        if not _apart(text, run):
            both_ends = _between(text, run, after)
            run.figure = _both(run.words) if both_ends else _figure(run.words)
    if runs and cut_start and not _WORD.search(text[: runs[0].start]):
        runs[0].figure = None
    if runs and cut_end and not _WORD.search(text[runs[-1].end :]):
        runs[-1].figure = None
    _ranges(text, runs)
    written = [(run.start, run.end, run.figure) for run in runs if run.figure is not None]
    written += [(own.start(), own.end(), _in_words(text, own)) for own in _ITS_OWN.finditer(text)]
    for start, end, as_figure in sorted(written, reverse=True):
        text = text[:start] + as_figure + text[end:]
    return _RM.sub("RM", _RINGGIT.sub(r"\1inggit", text))


def _hundreds_left_out(text: str, run: _Run, after: _Run | None) -> bool:
    """Whether the run ends as "three thousand five" does, and surely says
    3,500: not "one hundred thousand five" nor "eight thousand five, six hundred"."""
    *before, scale, unit = ["", *run.words]
    if scale not in SCALES or unit not in UNITS or "hundred" in before:
        return False
    if after is not None and _RANGE.fullmatch(text, run.end, after.start):
        return False
    if _PAY.match(text, run.end):
        return True
    year = run.words[:2] == ["two", "thousand"]
    return not year and _ENDS.match(text, run.end) is not None


def _in_words(text: str, own: re.Match[str]) -> str:
    """The reader's own "3,005" as it was said, "three thousand five"."""
    currency, thousands, unit = own.groups()
    said = f"{_WORDS[int(thousands)]} thousand {_WORDS[int(unit)]}"
    if currency == "$":
        return said if "dollar" in text[own.end() : own.end() + 20].lower() else f"{said} dollars"
    return f"RM {said}" if currency else said


def _apart(text: str, run: _Run) -> bool:
    """Not a number by itself: "twenty first", "ten and a half", "at one point five"."""
    after_at = run.words[:2] == ["one", "point"] and re.search(r"\bat\s+$", text[: run.start], re.IGNORECASE)
    return bool(after_at or _ORDINAL.match(text, run.end))


def _between(text: str, run: _Run, after: _Run | None) -> bool:
    """Whether both numbers of "between … and …" are said in this run, its "and" the one between them."""
    if "and" not in run.words or not _BETWEEN.search(text[: run.start]):
        return False
    rest = text[run.end : after.start] if after else ""
    return not (_AND.search(rest) and "." not in rest)


def _both(words: list[str]) -> str | None:
    """The two numbers of a "between": None when it can be read in two ways,
    or the first may lack its thousand ("five hundred and six hundred thousand")."""
    found = []
    for at in (i for i, w in enumerate(words) if w == "and"):
        first, second = words[:at], words[at + 1 :]
        low, high = _one(first), _one(second)
        if low and high and bool(SCALES.keys() & first) == bool(SCALES.keys() & second):
            found.append(f"{low} and {high}")
    return found[0] if len(found) == 1 else None


def _ranges(text: str, runs: list[_Run]) -> None:
    """A range keeps its words unless both its ends are numbers said the same way."""
    for a, b in itertools.pairwise(runs):
        if _RANGE.fullmatch(text, a.end, b.start) and (
            a.figure is None or b.figure is None or a.scaled != b.scaled
        ):
            a.figure = b.figure = None


def _runs(text: str) -> list[_Run]:
    """The runs of number words in text, "a" before a hundred or a scale and "k" after a number with them."""
    found = list(_WORD.finditer(text))
    words = [m.group().lower() for m in found]
    joined = [
        i > 0 and _NEXT.fullmatch(text, found[i - 1].end(), found[i].start()) is not None
        for i in range(len(found))
    ]
    runs: list[_Run] = []
    i = 0
    while i < len(words):
        article = words[i] == "a" and i + 1 < len(words) and joined[i + 1] and _large(words[i + 1])
        if words[i] not in NUMBERS and not article:
            i += 1
            continue
        end = i + 1
        while end < len(words) and joined[end] and (words[end] in NUMBERS or words[end] in INSIDE):
            end += 1
        while words[end - 1] in INSIDE:
            end -= 1
        if end < len(words) and joined[end] and words[end] == "k":
            end += 1
        runs.append(_Run(found[i].start(), found[end - 1].end(), words[i:end]))
        i = end
    return runs


def _large(word: str) -> bool:
    return word == "hundred" or word in SCALES


def _figure(words: list[str]) -> str | None:
    """The number these words say, or two or more joined by "and" (each of thousands, or none)."""
    if (one := _one(words)) is not None:
        return one
    parts: list[list[str]] = [[]]
    for w in words:
        if w == "and":
            parts.append([])
        else:
            parts[-1].append(w)
    scales = {next((w for w in p if w in (*SCALES, "hundred", "k")), "") for p in parts}
    if len(parts) < 2 or len(scales) > 1 or scales == {"hundred"}:
        return None
    said = [_one(p) for p in parts]
    return None if None in said else " and ".join(s for s in said if s is not None)


def _one(words: Sequence[str]) -> str | None:
    """One number of ten or more, or a decimal, in figures."""
    k = words[-1:] == ["k"]
    if k:
        words = words[:-1]
    if "point" in words:
        return _decimal(words, k=k)
    n = _whole(words)
    if n is None or (n < 10 and not k) or (words[0] == "a" and len(words) == 2):  # "a hundred" stays
        return None
    if k:
        return f"{n}k"
    if n % MILLION == 0:
        return f"{n // MILLION:,} million"
    return str(n) if 1900 <= n < 2100 else f"{n:,}"  # 2026: likely a year, which has no comma


def _decimal(words: Sequence[str], *, k: bool) -> str | None:
    """ "eight point two five", with a "k" or its scale after it."""
    at = list(words).index("point")
    before = 0 if list(words[:at]) == ["zero"] else _whole(words[:at])
    after = list(words[at + 1 :])
    scale = f" {after.pop()}" if after and after[-1] in SCALES and not k else ""
    if before is None or not after or any(w not in DIGITS for w in after):
        return None
    return f"{before:,}.{''.join(str(DIGITS[w]) for w in after)}{'k' if k else scale}"


def _whole(words: Sequence[str]) -> int | None:
    """The whole number words say, all of them; None when they are not one
    number, or not surely which ("three thousand five")."""
    total, i, last = 0, 0, 10**12
    while i < len(words):
        if total and words[i] == "and":
            i += 1
        elif total and len(words) == i + 1 and words[i] in UNITS:
            return None
        got = _below_thousand(words, i)
        if got is None:
            return None
        n, i = got
        scale = SCALES.get(words[i]) if i < len(words) else None
        if scale is None:
            return total + n if i == len(words) and n < last else None
        if scale >= last:
            return None
        total, last, i = total + n * scale, scale, i + 1
    return total or None


def _below_thousand(words: Sequence[str], i: int) -> tuple[int, int] | None:
    """The hundreds, tens and units at i ("eighty five hundred" too), and where they end."""
    if words[i : i + 1] == ["a"]:
        got: tuple[int, int] | None = (1, i + 1)
    else:
        got = _below_hundred(words, i)
    if got is None or got[1] >= len(words) or words[got[1]] != "hundred":
        return got
    n, i = got
    if n >= 10 and n % 10 == 0:  # "twenty hundred": two numbers
        return None
    i += 1
    rest = _below_hundred(words, i + 1 if words[i : i + 1] == ["and"] else i)
    return (n * 100 + rest[0], rest[1]) if rest else (n * 100, i)


def _below_hundred(words: Sequence[str], i: int) -> tuple[int, int] | None:
    if i >= len(words):
        return None
    w = words[i]
    if w in TENS:
        unit = UNITS.get(words[i + 1], 0) if i + 1 < len(words) else 0
        return TENS[w] + unit, i + (2 if unit else 1)
    n = TEENS.get(w) or UNITS.get(w)
    return (n, i + 1) if n else None
