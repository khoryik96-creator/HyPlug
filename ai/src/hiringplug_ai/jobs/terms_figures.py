"""The figures a client's terms of business say (terms_answer.py), to check the
AI's answer against: amounts ("RM60,001", "60K", "Rp 120.000.000", "₹10,00,000",
"10 lakhs"), percentages ("20%", "17,5%", "22½ per cent") and periods
("three (3) months", "one and a half months", "14 hari"), in figures or in
English or Malay words. A figure that can be read two ways ("60.000") is
there both ways. Pure: unit tested.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from datetime import date
from decimal import Decimal

# What a figure is counted in
_UNITS = r"k|thousand|ribu|rb|m|mil|mio|million|juta|jt|lakhs?|lacs?|l|lpa|crores?|cr"
_FIGURE = r"\d{1,3}(?:,\s\d{3})+(?!\d)|\d{1,3}(?: \d{3})+(?![\d,.])|\d+(?:[.,'\u2019]\d+)*"
_NUMBER = re.compile(
    rf"(?<!\d)(?<!\d[.,])({_FIGURE})(?:\s?([¼½¾]|1/2\b))?(?:\s?({_UNITS})\b)?", re.IGNORECASE
)
_RANGE = re.compile(  # "60-100K": the first figure is in thousands too
    rf"(?<!\d)(?<!\d[.,])({_FIGURE})\s*(?:-|\u2013|\u2014|to|until|hingga|sampai|s/d)\s*(?:[A-Z]{{0,3}}[$€£₹]?\s?)?"
    rf"(?:{_FIGURE})\s?({_UNITS})\b",
    re.IGNORECASE,
)
_IN_THOUSANDS = re.compile(
    r"(?<!\d)['\u2018\u2019]\s?000\b|\b000['\u2019]?s\b|\(000\)|\bin thousands?\b|\bdalam ribu", re.IGNORECASE
)
_THOUSAND, _MILLION, _LAKH = 1000, 10**6, 10**5
_TIMES = {
    **dict.fromkeys(("k", "thousand", "ribu", "rb"), _THOUSAND),
    **dict.fromkeys(("m", "mil", "mio", "million", "juta", "jt"), _MILLION),
    **dict.fromkeys(("lakh", "lakhs", "lac", "lacs", "l", "lpa"), _LAKH),
    **dict.fromkeys(("crore", "crores", "cr"), 100 * _LAKH),
}
_ABOVE = (
    r"above|over|exceed(?:s|ing)?|(?:more|greater|higher)\s+than|beyond|>(?!\s*=)|melebihi|melampaui|"
    r"lebih\s+(?:dari(?:pada)?|besar)|(?:di\s?)?atas"
)
_BELOW = r"below|under|(?:less|lower|fewer)\s+than|<(?!\s*=)|kurang\s+dari(?:pada)?|(?:di\s?)?bawah"
_OVER = re.compile(_ABOVE, re.IGNORECASE)
_LIMIT = re.compile(  # "above RM60,000"; "not exceeding" and "no less than" have the amount in them
    rf"(?<!not )(?<!no )(?<!tidak )(?<!\w)({_ABOVE}|{_BELOW})\s*"
    rf"(?:[A-Z]{{1,3}}\.?\s?)?[$\u20ac\u00a3\u20b9]?\s?({_FIGURE})(?:\s?({_UNITS})\b)?",
    re.IGNORECASE,
)
_PARTS = {"¼": Decimal("0.25"), "½": Decimal("0.5"), "1/2": Decimal("0.5"), "¾": Decimal("0.75")}
_WESTERN = re.compile(r"\d{1,3}(?:,\s?\d{3})+(?:\.\d+)?")  # 1,200,000.50, and a scan's "60, 000"
_INDIAN = re.compile(r"\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?")  # 12,00,000
_DOTTED = re.compile(r"\d{1,3}(?:\.\d{3})+(?:,\d+)?")  # 1.200.000,50
_SPACED = re.compile(r"\d{1,3}(?:[ '\u2019]\d{3})+(?:\.\d+)?")  # 1 200 000, 1'200'000
_COMMA = re.compile(r"\d+,\d{1,2}")  # 17,5
_PLAIN = re.compile(r"\d+(?:\.\d+)?")

_ONES = re.findall(
    r"\w+",
    "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen "
    "seventeen eighteen nineteen",
)
_TENS = re.findall(r"\w+", "twenty thirty forty fifty sixty seventy eighty ninety")
_SATU = re.findall(r"\w+", "satu dua tiga empat lima enam tujuh lapan sembilan")
_ADDED = (
    {w: i for i, w in enumerate(_ONES, 1)}
    | {w: i * 10 for i, w in enumerate(_TENS, 2)}
    | {w: i for i, w in enumerate(_SATU, 1)}
    | {"fourty": 40, "delapan": 8, "sepuluh": 10, "sebelas": 11, "seratus": 100, "sebulan": 1}
)
_GROUPS = {"thousand": _THOUSAND, "ribu": _THOUSAND, "million": _MILLION, "juta": _MILLION}
_HUNDREDS = frozenset({"hundred", "ratus"})
_HALF = frozenset({"half", "setengah"})
_WORDS = re.compile(r"[a-z]+", re.IGNORECASE)
_PERCENT = re.compile(
    r"(?<!\d)(?<!\d[.,])(\d+(?:[.,]\d+)?)\s?([¼½¾]|1/2)?\s*\)?\s*(?:%|per\s?cent\b|percent\b|peratus\b|persen\b)",
    re.IGNORECASE,
)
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


def readings(figure: str) -> list[Decimal]:
    """What a figure can say, the likeliest first: "60.000" is sixty thousand, or 60 to three decimals."""
    out: list[Decimal] = []
    if _WESTERN.fullmatch(figure) or _INDIAN.fullmatch(figure) or _SPACED.fullmatch(figure):
        out.append(Decimal(re.sub(r"[, '\u2019]", "", figure)))
    if _DOTTED.fullmatch(figure):
        out.append(Decimal(figure.replace(".", "").replace(",", ".")))
    if _PLAIN.fullmatch(figure):
        out.append(Decimal(figure))
    if _COMMA.fullmatch(figure):
        out.append(Decimal(figure.replace(",", ".")))
    return out


def figure_in(text: str) -> list[Decimal]:
    """What the first figure in a text can say, with its unit ("RM 60K", "₹25 Lakhs", "22½%")."""
    found = _NUMBER.search(text)
    if not found:
        return []
    figure, part, unit = found.groups()
    times = _TIMES[unit.lower()] if unit else 1
    return [(n + _PARTS.get(part or "", Decimal(0))) * times for n in readings(figure)]


def _said(words: list[str], at: int) -> Iterator[Decimal]:
    """The numbers the words from here on say, longer and longer: "one hundred", then "and twenty"."""
    done, now = Decimal(0), Decimal(0)  # the thousands before, and what is being said
    for i in range(at, len(words)):
        word = words[i]
        if word in _ADDED:
            n, last = _ADDED[word], now % 100
            if now and not (last == 0 or (n < 10 and last >= 20 and last % 10 == 0)):
                return
            now += n
        elif word == "puluh" and 0 < now % 100 < 10:
            now += now % 100 * 9
        elif word == "belas" and 0 < now % 100 < 10:
            now += 10
        elif word in _HUNDREDS and 0 < now < 10:
            now *= 100
        elif word in _GROUPS and now:
            done, now = done + now * _GROUPS[word], Decimal(0)
        elif word in _HALF and (i == at or words[i - 1] in ("a", "and", "dua")):
            yield done + now + Decimal("0.5")
            return
        elif word in ("and", "a") and i > at:
            continue
        else:
            return
        yield done + now


def _worded(text: str) -> set[Decimal]:
    """The numbers said in words: "forty-five", "one hundred and twenty", "two and a half", "tiga puluh"."""
    words = [w.lower() for w in _WORDS.findall(text)]
    return {n for i, w in enumerate(words) if w in _ADDED or w in _HALF for n in _said(words, i)}


def in_thousands(text: str) -> bool:
    """Whether a table gives its salaries in thousands ("Annual salary (RM'000)")."""
    return _IN_THOUSANDS.search(text) is not None


def written(text: str) -> set[Decimal]:
    """Every number the text says, as it stands there: 60 in a table in thousands."""
    out = _worded(text)
    for figure, part, unit in _NUMBER.findall(text):
        apart = [Decimal(p) for p in re.findall(r"\d+", figure)] if not _PLAIN.fullmatch(figure) else []
        read = [n + _PARTS.get(part, Decimal(0)) for n in readings(figure)]
        grouped = _WESTERN.fullmatch(figure) and " " not in figure
        out |= {*read, *([] if grouped else apart)}  # or two figures, side by side
        if unit:
            out |= {n * _TIMES[unit.lower()] for n in read}
    for first, unit in _RANGE.findall(text):
        out |= {n * _TIMES[unit.lower()] for n in readings(first)}
    return out


def _in_full(said: set[Decimal]) -> set[Decimal]:
    """Numbers of a text with a table in thousands, those the table can have in full too."""
    return said | {n * _THOUSAND for n in said if n < _THOUSAND * 10}


def numbers(text: str) -> set[Decimal]:
    """Every number the text says, those of a table in thousands in full too."""
    return _in_full(written(text)) if in_thousands(text) else written(text)


def limits(text: str) -> tuple[set[Decimal], set[Decimal]]:
    """The amounts the text says "above" of (more than, >), and those it says "below" of (less than, <):
    a band that starts above 60,000 does not have it, and one below 60,000 neither."""
    out: tuple[set[Decimal], set[Decimal]] = set(), set()
    for word, figure, unit in _LIMIT.findall(text):
        said = out[0] if _OVER.fullmatch(word) else out[1]
        said |= {n * (_TIMES[unit.lower()] if unit else 1) for n in readings(figure)}
    return (_in_full(out[0]), _in_full(out[1])) if in_thousands(text) else out


def percentages(text: str) -> list[tuple[Decimal, int]]:
    """The percentages in figures, with where each stands, in order."""
    return [
        (Decimal(m.group(1).replace(",", ".")) + _PARTS.get(m.group(2) or "", Decimal(0)), m.start())
        for m in _PERCENT.finditer(text)
    ]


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
