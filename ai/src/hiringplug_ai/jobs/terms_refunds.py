"""The scale by which a client's terms of business give back part of the fee
("Week 1: 100% ... Week 8: 12.5%"), and where it ends: the guarantee lasts as
long as something is given back. An AI takes a step in the middle for it
often enough (terms_answer.py). Pure: unit tested.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from decimal import Decimal
from typing import NamedTuple

from .terms_figures import percentages

DAYS = {"day": 1, "week": 7, "month": 30}
_UNIT = r"(days?|hari|weeks?|minggu|months?|bulan)\b"
_UNITS = {"d": "day", "h": "day", "w": "week", "mi": "week", "mo": "month", "b": "month"}
_SPAN = r"\(?(\d{1,3})\)?(?:\s*(?:-|\u2013|\u2014|to|hingga|sampai)\s*\(?(\d{1,3})\)?)?"
_BEFORE = re.compile(rf"(?<!\w){_UNIT}\s*{_SPAN}(?!\d)", re.IGNORECASE)  # "Weeks 5 to 8"
_AFTER = re.compile(rf"(?<![\d.,]){_SPAN}\s*(?:calendar\s+)?{_UNIT}", re.IGNORECASE)  # "5-8 weeks"
_BARE = re.compile(rf"(?<![\d.,]){_SPAN}(?![\d.,]*\d)")  # "5 to 8", in a table headed "Weeks worked"
_IN = re.compile(rf"\b{_UNIT}", re.IGNORECASE)
_PIECE = re.compile(r"\n|[;,]\s|\band\s+(?=\d)")
_PERCENT = re.compile(r"\d+(?:[.,]\d+)?\s?[¼½¾]?\s*(?:%|per\s?cent|percent|peratus|persen)", re.IGNORECASE)
_NO_END = re.compile(
    r"\b(?:after|over|above|more|onwards?|beyond|lebih|atas|selepas)\b|\d\s*\+", re.IGNORECASE
)
_AMOUNT = re.compile(r"\d[\d.,]{3,}|\d\s?k\b|[$\u20ac\u00a3\u20b9]|\bRM", re.IGNORECASE)  # a band of salaries
_GIVES_BACK = re.compile(
    r"refund|rebate|credit(?:ed\b|\s+(?:note|the)\b)|replace|guarantee|warranty|leav|\bleft\b|terminat|resign|"
    r"ganti|jaminan|bayaran balik|pulang",
    re.IGNORECASE,
)
_ROUND = 400  # how far before its first step a scale's own words may stand


class Period(NamedTuple):
    number: int
    unit: str  # day, week or month

    @property
    def days(self) -> int:
        return self.number * DAYS[self.unit]


class _Step(NamedTuple):
    percent: Decimal
    ends: Period
    open: bool  # "after 12 weeks: 10%"


def _unit(word: str) -> str:
    small = word.lower()
    return next(unit for start, unit in _UNITS.items() if small.startswith(start))


def _step(piece: str, headed: str | None) -> _Step | None:
    """What one line or part of a sentence gives back until when, if that is all it says."""
    said = percentages(piece)
    rest = _PERCENT.sub(" ", piece)
    if len(said) != 1 or _AMOUNT.search(rest):
        return None
    if found := _AFTER.search(rest):
        first, last, unit = found.groups()
    elif found := _BEFORE.search(rest):
        unit, first, last = found.groups()
    elif headed and (found := _BARE.search(rest)):
        (first, last), unit = found.groups(), headed
    else:
        return None
    return _Step(said[0][0], Period(int(last or first), _unit(unit)), _NO_END.search(rest) is not None)


def _pieces(text: str) -> Iterator[tuple[int, str]]:
    """The lines and parts of sentences, with where each starts."""
    at = 0
    for cut in _PIECE.finditer(text):
        yield at, text[at : cut.start()]
        at = cut.end()
    yield at, text[at:]


def scales(text: str) -> list[list[Period]]:
    """The ends of each scale's steps that still give something back, first to last; not a scale whose last
    step has no end."""
    found: list[tuple[str, list[_Step]]] = []
    headed: str | None = None
    now: list[_Step] = []
    for at, piece in _pieces(text):
        if not piece.strip():
            continue
        step = _step(piece, headed)
        if step is None:
            now = []
            unit = _IN.search(piece)
            headed = unit.group(1) if unit and not re.search(r"\d", piece) else None
        elif now and step.percent == 0:
            continue  # "week 9 or more: 0%": the scale ends at week 8
        elif now and step.percent < now[-1].percent and (step.open or step.ends.days > now[-1].ends.days):
            now.append(step)
        else:
            now = [step]
            found.append((text[max(0, at - _ROUND) : at + len(piece)], now))
    return [
        [step.ends for step in steps]
        for around, steps in found
        if len(steps) > 1 and not steps[-1].open and _GIVES_BACK.search(around)
    ]


def guarantee(text: str, read: int | None) -> Period | None:
    """How long the guarantee is by the document's refund scale, when the AI found none (None) or took a
    step before the last for it (its days); else none, and what was read stands."""
    found = scales(text)
    if not found:
        return None
    end = max((steps[-1] for steps in found), key=lambda p: p.days)
    before = {step.days for steps in found for step in steps} - {end.days}
    return end if read is None or read in before else None
