"""The figures a client's terms of business say (terms_answer.py), to check the
AI's answer against: amounts ("RM60,001", "60K", "1.2 million"), percentages
("20%", "twenty per cent") and periods ("three (3) months", "14 hari"), in
figures or in English or Malay words. Pure: unit tested.
"""

from __future__ import annotations

import re
from datetime import date
from decimal import Decimal

_NUMBER = re.compile(
    r"(?<!\d)(?<!\d[.,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?: \d{3})+(?![\d,])|\d+(?:\.\d+)?)"
    r"(?:\s?(k|thousand|ribu|m|mil|million|juta)\b)?",
    re.IGNORECASE,
)
_TIMES = {
    "k": 1000,
    "thousand": 1000,
    "ribu": 1000,
    "m": 10**6,
    "mil": 10**6,
    "million": 10**6,
    "juta": 10**6,
}
_ONES = re.findall(
    r"\w+",
    "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen "
    "seventeen eighteen nineteen",
)
_TENS = re.findall(r"\w+", "twenty thirty forty fifty sixty seventy eighty ninety")
_SATU = re.findall(r"\w+", "satu dua tiga empat lima enam tujuh lapan sembilan")
_EN = {w: i for i, w in enumerate(_ONES, 1)} | {w: i * 10 for i, w in enumerate(_TENS, 2)} | {"fourty": 40}
_MS = {w: i for i, w in enumerate(_SATU, 1)} | {"sepuluh": 10, "sebelas": 11, "sebulan": 1}
_WORDS = re.compile(r"[a-z]+", re.IGNORECASE)
_PERCENT = re.compile(r"(\d+(?:\.\d+)?)\s*\)?\s*(?:%|per\s?cent\b|percent\b|peratus\b)", re.IGNORECASE)
_MONTHS = {
    name: i
    for i, names in enumerate(
        (
            "jan january januari",
            "feb february februari",
            "mar march mac",
            "apr april",
            "may mei",
            "jun june",
            "jul july julai",
            "aug august ogos",
            "sep sept september",
            "oct october oktober okt",
            "nov november",
            "dec december disember dis",
        ),
        1,
    )
    for name in names.split()
}
_NAMED = re.compile(
    r"(\d{1,2})(?:st|nd|rd|th|hb)?\s*(?:day\s+of\s+|[-/ .]\s*)?([a-z]{3,9})[-/ .,]*(\d{4}|\d{2})\b", re.I
)
_NAMED_US = re.compile(r"\b([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b", re.I)
_NUMERIC = re.compile(r"\b(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4}|\d{2})\b")
_ISO = re.compile(r"\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b")


def _worded(text: str) -> set[Decimal]:
    """The numbers up to 99 said in words: "forty-five", "tiga puluh"."""
    words = [w.lower() for w in _WORDS.findall(text)]
    out: set[Decimal] = set()
    for i, word in enumerate(words):
        nxt = words[i + 1] if i + 1 < len(words) else ""
        if word in _EN:
            out.add(Decimal(_EN[word]))
            if _EN[word] >= 20 and _EN.get(nxt, 20) < 10:
                out.add(Decimal(_EN[word] + _EN[nxt]))
        elif word in _MS:
            n = _MS[word]
            if nxt == "puluh":
                more = words[i + 2] if i + 2 < len(words) else ""
                out.add(Decimal(n * 10))
                out.add(Decimal(n * 10 + (_MS[more] if _MS.get(more, 10) < 10 else 0)))
            else:
                out.add(Decimal(n + 10 if nxt == "belas" else n))
    return out


def numbers(text: str) -> set[Decimal]:
    """Every number the text says."""
    out = _worded(text)
    for figure, unit in _NUMBER.findall(text):
        n = Decimal(re.sub(r"[, ]", "", figure))
        out |= {n, n * _TIMES[unit.lower()]} if unit else {n}
        out |= {Decimal(part) for part in figure.split(" ")} if " " in figure else set()  # or two figures
    return out


def percentages(text: str) -> list[tuple[Decimal, int]]:
    """The percentages in figures, with where each stands, in order."""
    return [(Decimal(m.group(1)), m.start()) for m in _PERCENT.finditer(text)]


def _year(y: str) -> int:
    return int(y) + 2000 if len(y) == 2 else int(y)


def dates(text: str) -> set[date]:
    """The dates the text says, a day and month in figures read both ways round."""
    found: list[tuple[int, int, int]] = []
    found += [
        (_year(y), _MONTHS[m.lower()], int(d)) for d, m, y in _NAMED.findall(text) if m.lower() in _MONTHS
    ]
    found += [
        (int(y), _MONTHS[m.lower()], int(d)) for m, d, y in _NAMED_US.findall(text) if m.lower() in _MONTHS
    ]
    found += [(int(y), int(m), int(d)) for y, m, d in _ISO.findall(text)]
    for a, b, y in _NUMERIC.findall(text):
        found += [(_year(y), int(b), int(a)), (_year(y), int(a), int(b))]
    out: set[date] = set()
    for y, m, d in found:
        try:
            out.add(date(y, m, d))
        except ValueError:
            continue
    return out


def two_ways(when: date, text: str) -> bool:
    """Whether the text gives this date in figures alone, where the day could be the month (03/04/2026)."""
    if when.day > 12 or when.day == when.month:
        return False
    swapped = date(when.year, when.day, when.month)
    return swapped in dates(text) and when in dates(text)
