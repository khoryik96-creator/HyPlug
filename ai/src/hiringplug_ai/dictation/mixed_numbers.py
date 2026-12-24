"""The numbers in what the two readers of a call wrote, for mixed.py. The
Malaysian one is weak with them (it writes "lima ribu lima ratus" as "500"),
so a number the English one heard is never lost for its own; but what the
English one adds, a currency nobody said or "5005" for "five thousand five",
goes where the other did not hear it."""

from __future__ import annotations

import dataclasses
import re
from collections.abc import Iterable, Sequence

from .figures import NUMBERS, UNITS, figures
from .mixed_words import Word, likely, shared

NEAR_SECONDS = 0.3  # a number written by both is this near, at most
# How likely the English reader held a number it heard: in clear English all were above it.
HEARD = -0.5

_FIGURE = re.compile(r"\d[\d.,]*\d|\d")
_WELL_WRITTEN = re.compile(r"\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?")
_MALAY = {
    "satu": "one",
    "dua": "two",
    "tiga": "three",
    "empat": "four",
    "lima": "five",
    "enam": "six",
    "tujuh": "seven",
    "lapan": "eight",
    "sembilan": "nine",
    "sepuluh": "ten",
    "sebelas": "eleven",
    "ratus": "hundred",
    **dict.fromkeys(("ribu", "rebu", "ribo", "libu"), "thousand"),  # as the English reader spells it too
    "juta": "million",
}
_SMALL = {**UNITS, "zero": 0, **{h: n for n, h in enumerate("一二三四五六七八九", 1)}, "两": 2}
_HUNDREDS = re.compile(r"[1-9]00")
_THOUSAND = re.compile(r"thousand|[rly][ie]bu")  # "ribu" as the English reader spells it
# What makes a number of one word an amount: "two months", "three point".
_COUNTED = re.compile(
    r"(?:k|and|months?|weeks?|years?|days?|hours?|percent|ringgit|dollars?|bulan|minggu|tahun|hari|peratus)$"
)
_DOLLARS = re.compile(r"\$|dollar|\b(?:bucks?|sgd|usd)\b", re.IGNORECASE)
AFTER_IT = 4  # words after an amount: "dollars" is among them, or was not said
_SHORT = re.compile(r"[1-9]\d?00[1-9]")  # "5005"


def figures_in(words: Iterable[Word]) -> set[str]:
    """The figures in words, those said in English, Malay or Chinese words too."""
    text = figures(" ".join(_MALAY.get(w.key, w.text) for w in words)).lower()
    parts = re.findall(r"\d[\d.,]*\d|\d|[a-z]+|[\u3400-\u9fff]", text)
    found = {str(_SMALL.get(p, p)).replace(",", "") for p in parts}
    return {p for p in found if p[0].isdigit() or p in NUMBERS or p == "k"}


def numbers_in(said: Sequence[Word], after: Sequence[Word]) -> list[range]:
    """The English reader's numbers, each from its first word to its last. A
    small one alone counts before what is counted ("two months"): else "two"
    is as often "tu" misheard. after: the word said next."""
    found = []
    i = 0
    while i < len(said):
        n = i
        while n < len(said) and _in_number(said[n], n > i):
            n += 1
        run = said[i:n]
        counted = [w for w in [*said[n:], *after][:1] if _COUNTED.match(w.key)]
        small = len(run) == 1 and (run[0].key in UNITS or run[0].key in _MALAY)
        if run and (counted or not small) and likely([*run, *counted]) >= HEARD:
            found.append(range(i, n))
        i = n + 1
    return found


def _in_number(w: Word, inside: bool) -> bool:
    return (
        w.key in NUMBERS
        or w.key in _MALAY
        or w.key[:1].isdigit()
        or (inside and (w.key in ("point", "k") or _THOUSAND.search(w.key) is not None))
    )


def amount_in(words: Sequence[Word]) -> bool:
    """Whether a number is among words with what it counts after it: "two
    hours", "two weeks' time"."""
    counted = [v.key.split("'")[0] for v in words[1:]]
    return any(
        _in_number(w, inside=False)
        and key != "and"
        and (key in ("minute", "minutes") or _COUNTED.match(key) is not None)
        for w, key in zip(words, counted, strict=False)
    )


def can_be(w: Word, said: Sequence[Word]) -> bool:
    """Whether a figure of the Malaysian reader's can be right: not "45,0" or
    "0.5k", nor "500" where the English one heard a thousand (it writes "lima
    ribu lima ratus" so)."""
    written = _FIGURE.findall(w.text)
    if any(f.startswith("0.") or not _WELL_WRITTEN.fullmatch(f) for f in written):
        return False
    return not any(_HUNDREDS.fullmatch(f) for f in written) or not any(
        _THOUSAND.search(v.key) for v in said if shared(v, w) > -NEAR_SECONDS
    )


def as_both_heard(said: Sequence[Word], other: Sequence[Word]) -> list[Word]:
    """The English reader's words without what it adds to amounts of its own,
    where the other heard the same one: the "$" of "$140 a month" when nobody
    said dollars, and "5005" for "five thousand five" (5,500 here, which
    figures.py writes from the words)."""
    out: list[Word] = []
    for w in said:
        if "$" in w.text and _without_dollars(w, other):
            out.append(dataclasses.replace(w, text=w.text.replace("$", "")))
        elif _SHORT.fullmatch(w.key):
            out += _in_words(w, other) or [w]
        else:
            out.append(w)
    return out


def _then(w: Word, other: Sequence[Word]) -> range:
    """What the other reader wrote at the moment of w, a number there whole."""
    near = [n for n, v in enumerate(other) if shared(v, w) > -NEAR_SECONDS]
    if not near:
        return range(0)
    first, last = near[0], near[-1]
    while first > 0 and _in_number(other[first - 1], inside=False):
        first -= 1
    while last < len(other) - 1 and _in_number(other[last + 1], inside=True):
        last += 1
    return range(first, last + 1)


def _without_dollars(w: Word, other: Sequence[Word]) -> bool:
    """Whether the other reader has the same amount, and no dollars beside it."""
    then = _then(w, other)
    if not figures_in([w]) <= figures_in(other[n] for n in then):
        return False
    beside = other[max(0, then.start - 1) : then.stop + AFTER_IT]
    return not any(_DOLLARS.search(v.text) for v in beside)


def _in_words(w: Word, other: Sequence[Word]) -> list[Word]:
    """The words "five thousand five" for a "5005"; none when the other reader has not got them."""
    there = [other[n] for n in _then(w, other)]
    for n in (n for n, v in enumerate(there[:-1]) if v.key == "thousand"):
        first = n
        while first > 0 and there[first - 1].key in NUMBERS:
            first -= 1
        thousands = figures(" ".join(v.key for v in there[first : n + 1])).replace(",", "")
        if w.key == f"{thousands[:-1]}{UNITS.get(there[n + 1].key)}":
            return there[first : n + 2]
    return []
