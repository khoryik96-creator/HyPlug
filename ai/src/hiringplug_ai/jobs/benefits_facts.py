"""The figures in a client's benefits text, each with what it counts: money,
a percentage, a multiple of salary, or days, weeks, months, years or hours.
In English and in Malay ("14 hari", "tiga (3) bulan"), as people write them:
in digits or words ("three (3) days", "one week"), with a hyphen ("6-month"),
as a list ("14 / 18 / 22 days"), and with the comma groups of Malaysia or of
India ("RM1,500", "Rs 25,00,000"). Used to check a reading against its text
(benefits_check.py). Pure: unit tested.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..currencies import CODES, NAMES, SHORT, SIGNS

_NUM = r"\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?|\d+(?:\.\d+)?"
_K = r"(?:\s?[kK]\b)?"


def _any(words: list[str]) -> str:
    return "|".join(re.escape(w) for w in sorted(words, key=len, reverse=True))


# A code in capitals ("MYR 50"); "Sdn Bhd 5" and "TRY 2" name no money. "rm50" is how ads write it.
_CODES = _any([c for c in CODES if c not in ("TRY", "BHD")] + SHORT)
_BEFORE = (  # "S$50" is money; "S1" and "13A1" are grades
    rf"(?:(?<![A-Za-z\d])(?:{_CODES}|rm|Rm|myr|rs)\.?|(?<![A-Za-z\d])(?:US|S|HK|A|NZ)(?=\$)|{_any(SIGNS)})"
)
_AFTER = rf"(?:(?:{_CODES})(?![A-Za-z])|(?i:{_any(NAMES)})s?\b)"
MONEY = re.compile(rf"{_BEFORE}\$?\s?(?:{_NUM}){_K}|(?<![\d.,])(?:{_NUM}){_K}\s?{_AFTER}")
_CENTS = re.compile(rf"(?:{_NUM})\s?(?:sen|cents?)\b", re.IGNORECASE)
_GAP = r"-|\u2013|\u2014|/|~|,(?=\s)|&|\bto\b|\bor\b|\band\b|\bhingga\b|\batau\b|\bdan\b"
_NEXT = re.compile(  # the next amount, its currency not said: "RM500-1,000"
    rf"(?P<sign>{_BEFORE}\$?)\s?(?P<first>(?:{_NUM}){_K})(?!,?\d)(?P<gap>(?:\s*\([^()\n]{{1,40}}\))?\s*(?:{_GAP})\s*)"
    rf"(?=(?P<next>(?:{_NUM}){_K})(?![\d.,]*\d|\s?%|\s?-?\s?(?!(?:per|each|every|for|and|or|to|an?|if|when|yearly|"
    r"monthly|annually|daily|sebulan|setahun|sehari|hingga|atau|dan|untuk|max|min|single|married|plus|only|"
    r"reimbursed|p\.?a|p\.?m)\b)[A-Za-z]))"
)
_FIRST_OF = re.compile(  # "500-1,000 MYR"
    rf"(?<![\w.,])(?P<first>(?:{_NUM}){_K})(?=\s?(?:-|\u2013|\u2014|/|to|hingga)\s?(?:{_NUM}){_K}\s?(?P<sign>{_AFTER}))"
)
_FIRST_PERCENT = re.compile(  # "10-15%"
    r"(?<![\w.,])(?P<first>\d{1,2}(?:\.\d+)?)(?=\s?(?:-|\u2013|\u2014|/|&|to|or|and|hingga|atau|dan)\s?"
    r"\d{1,3}(?:\.\d+)?\s?(?:%|per\s?cent\b|percent\b|peratus\b))"
)
SIGNED = re.compile(rf"{_BEFORE}\$?\s?$")  # a currency right before a place
SIGN_AFTER = re.compile(rf"\s?{_AFTER}")
_LISTED = re.compile(r",|&|and|dan")  # these join other things too: "RM 500, 2 pax"
_PERCENT = re.compile(rf"(?:{_NUM})\s?(?:%|per\s?cent\b|percent\b|peratus\b)", re.IGNORECASE)
_TIMES = re.compile(rf"\b(?:{_NUM})\s?(?:[x\u00d7]\s*(?=[A-Za-z(])|times\b|kali\b)", re.IGNORECASE)
_SMALL = r"\d+(?:\.\d+)?"
_KIND = (  # of days: "5 unused days"
    r"working|calendar|consecutive|paid|unpaid|clear|business|full|additional|extra|unused|unutili[sz]ed|untaken|"
    r"remaining|accrued"
)
_COUNT = re.compile(
    rf"(?<![A-Za-z\d.,/])((?:{_SMALL})(?:\s*(?:/|,|&|or|to|-|\u2013|and|hingga|dan|atau)\s*(?:{_SMALL}))*)"
    rf"\s*-?\s*(?:(?i:{_KIND})\s+){{0,2}}"
    r"((?i:days?|weeks?|wks?|months?|mths?|mos|years?|yrs?|hours?|hrs?|hari|minggu|bulan|tahun|jam)|d)"
    r"(?![A-Za-z])"
)
_NUMBER = re.compile(rf"(?<![A-Za-z\d.,])({_NUM})(\s?[kK]\b)?(\s*-?\s*[a-z]{{3,}})?")
MOST_IN_ROW = 6  # amounts one after another under one currency
_UNITS = {
    "d": "day", "w": "week", "m": "month", "y": "year", "h": "hour",
    "ually": "year", "ual": "year", "daily": "day",
    "hari": "day", "minggu": "week", "bulan": "month", "tahun": "year", "jam": "hour",
}  # fmt: skip
_EACH = re.compile(  # "a year" and "annual" give one year
    r"\b(?:an?|per|each|every)\s+(day|week|month|year|hour)\b|\b(daily|weekly|monthly|yearly|hourly)\b|"
    r"\b(?:ann)(ually|ual)\b",
    re.IGNORECASE,
)
_ONES = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
}  # fmt: skip
_TENS = {
    "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80,
    "ninety": 90,
}  # fmt: skip
NUMBER_WORDS = {
    **_ONES,
    "ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16,
    "seventeen": 17, "eighteen": 18, "nineteen": 19,
    **_TENS,
    **{f"{ten}{gap}{one}": t + o for ten, t in _TENS.items() for one, o in _ONES.items() for gap in "- "},
    "satu": 1, "dua": 2, "tiga": 3, "empat": 4, "lima": 5, "enam": 6, "tujuh": 7, "lapan": 8, "sembilan": 9,
    "sepuluh": 10,
}  # fmt: skip
_WORDS = "|".join(NUMBER_WORDS)
_SPELT = re.compile(  # "sixteen (16) weeks"; a word that is no number stays: "leave (14) days"
    rf"\b(?:(?:{_WORDS})|([A-Za-z]+))\s*\((\d{{1,3}})\)(?=\s*-?\s*[A-Za-z])", re.IGNORECASE
)
_IN_WORDS = re.compile(
    rf"\b({_WORDS})(?=\s*-?\s*(?:(?:{_KIND})\s+)?"
    r"(?:days?|weeks?|months?|years?|hours?|hari|minggu|bulan|tahun|jam)\b)",
    re.IGNORECASE,
)
# What may follow a figure that counts nothing named ("60 per year"), where "60 instalments" counts those.
_BARE_AFTER = re.compile(
    r"and|per|for|the|max|maximum|minimum|with|each|inclusive|plus|only|from|until|sebulan|sehari|setahun|"
    r"sejam|untuk|dan|atau|hingga|single|married"
)


@dataclass(frozen=True)
class Fact:
    said: str  # as the text writes it
    kind: str  # money, percent, times, day, week, month, year or hour; bare: a table's own figure
    number: float


@dataclass(frozen=True)
class Figures:
    """What a text gives: figures with their kind, and those that say none."""

    kinds: frozenset[tuple[str, float]] = field(default_factory=frozenset)
    bare: frozenset[float] = field(default_factory=frozenset)
    every: frozenset[float] = field(default_factory=frozenset)


def number(text: str) -> float:
    m = re.search(rf"({_NUM})(\s?[kK]\b)?", text)
    if m is None:
        return -1.0
    n = float(m.group(1).replace(",", ""))
    return round(n * 1000 if m.group(2) else n, 4)


def numbers_in(text: str) -> set[float]:
    """Every number in the text ("RM1,500" and "RM1.5k" are both 1500)."""
    return {number(m.group(0)) for m in re.finditer(rf"(?:{_NUM}){_K}", text)}


def in_digits(text: str) -> str:
    """The text with its counts in digits: "three (3) days" and "three days" are "3 days"."""
    text = _SPELT.sub(lambda m: f"{m.group(1)} {m.group(2)}" if m.group(1) else m.group(2), text)
    return each_in_full(_IN_WORDS.sub(lambda m: str(NUMBER_WORDS[m.group(1).lower()]), text))


def each_in_full(text: str) -> str:
    """The text with each amount of a list or a range said whole: "RM 500-1,000" is "RM 500-RM 1,000",
    and "10-15%" is "10%-15%"."""

    def money(m: re.Match[str]) -> str:
        first, after = number(m.group("first")), number(m.group("next"))
        least = max(first / 20, 20) if _LISTED.search(m.group("gap")) else first / 20
        year = 1900 <= after < 2100 and "," not in m.group("next")
        return m.group(0) + (f"{m.group('sign').strip()} " if after >= least and not year else "")

    def percent(m: re.Match[str]) -> str:
        return m.group(0) + ("" if SIGNED.search(text, 0, m.start()) else "%")

    for _ in range(MOST_IN_ROW):
        fuller = _NEXT.sub(money, text)
        if fuller == text:
            break
        text = fuller
    text = _FIRST_OF.sub(lambda m: f"{m.group(0)} {m.group('sign')}", text)
    return _FIRST_PERCENT.sub(percent, text)


def _unit(word: str) -> str:
    w = word.lower()
    return _UNITS.get(w) or _UNITS[w[0]]


def _found(text: str) -> list[tuple[int, int, Fact]]:
    """The figures that say what they count, each with where it stands."""
    found: list[tuple[int, int, Fact]] = []
    for kind, pattern in (("money", MONEY), ("percent", _PERCENT), ("times", _TIMES)):
        found += [
            (m.start(), m.end(), Fact(m.group(0).strip(), kind, number(m.group(0))))
            for m in pattern.finditer(text)
        ]
    for m in _CENTS.finditer(text):
        sen = Fact(m.group(0).strip(), "money", round(number(m.group(0)) / 100, 4))
        found.append((m.start(), m.end(), sen))
    amounts = [(start, end) for start, end, f in found if f.kind == "money"]
    for m in _COUNT.finditer(text):
        for one in re.finditer(_SMALL, m.group(1)):
            at = m.start(1) + one.start()
            if any(start <= at < end for start, end in amounts):
                continue  # "RM 500, 14 days"
            length = Fact(f"{one.group()} {m.group(2)}", _unit(m.group(2)), round(float(one.group()), 4))
            found.append((m.start(), m.end(), length))
    return sorted(found, key=lambda f: f[0])


def facts_in(text: str) -> list[Fact]:
    """The figures the text gives, in order, each once (the text as in_digits writes it)."""
    out: list[Fact] = []
    for _, _, fact in _found(text):
        if fact.number >= 0 and not any(f.kind == fact.kind and f.number == fact.number for f in out):
            out.append(fact)
    return out


def _alike(kind: str, n: float) -> list[tuple[str, float]]:
    """The same length of time in other units: 24 months are 2 years, 2 weeks are 14 days."""
    out = [(kind, n)]
    if kind == "month":
        out.append(("year", round(n / 12, 4)))
    elif kind == "year":
        out.append(("month", round(n * 12, 4)))
    elif kind == "week":
        out.append(("day", round(n * 7, 4)))
    elif kind == "day":
        out.append(("week", round(n / 7, 4)))
    return out


def figures(text: str) -> Figures:
    """What a reading gives, to look a text's figures up in."""
    text = in_digits(text)
    typed = _found(text)
    kinds = {(f.kind, f.number) for _, _, f in typed}
    kinds |= {(_unit(next(w for w in m.groups() if w)), 1.0) for m in _EACH.finditer(text)}
    bare: set[float] = set()
    for m in _NUMBER.finditer(text):
        after = (m.group(3) or "").strip(" -")
        counts = any(start <= m.start() < end for start, end, _ in typed)  # its kind is said
        if (not after or _BARE_AFTER.fullmatch(after)) and not counts:
            bare.add(number(m.group(1) + (m.group(2) or "")))
    return Figures(frozenset(kinds), frozenset(bare), frozenset(numbers_in(text)))


def given(fact: Fact, read: Figures) -> bool:
    """Whether a reading gives a fact: the same figure of the same kind, or the figure with nothing said
    of what it counts (a small one alone proves nothing: a "2" is everywhere)."""
    if fact.kind == "bare":
        return fact.number in read.every
    if any(k in read.kinds for k in _alike(fact.kind, fact.number)):
        return True
    return fact.number >= 10 and fact.number in read.bare
