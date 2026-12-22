"""The benefits reader checks its own answer (1.253.2), in code, with no
second AI call: every amount, percentage, multiple of salary and number of
days, weeks, months or years in the client's text should be somewhere in
what was read (an item's value, remarks or a grade's value, a step, or not
placed). What is not, and a single/married pair read without one of its
figures, is listed for the recruiter as "Check these", beside "Not placed",
so nothing is lost quietly. Pure: unit tested.

A false alarm costs a glance; a fact lost costs a candidate a wrong offer.
So the check errs towards listing, but stays quiet on small numbers alone
(a "2" is everywhere: it needs its unit) and on a salary: a sentence about
salary is checked for its percentages and days only, and its amounts are
never repeated in what is listed.
"""

from __future__ import annotations

import re
from typing import Any

MAX_CHECKS = 20
SNIPPET = 160
PARAGRAPH = 240  # a line longer than this is a paragraph, checked sentence by sentence

_NUM = r"\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?"
_K = r"(?:\s?[kK]\b)?"
_CURRENCY = (
    r"(?:RM|MYR|SGD|S\$|USD|US\$|HKD|HK\$|AUD|A\$|NZD|NZ\$|IDR|Rp\.?|PHP|₱|THB|฿|VND|INR|₹|Rs\.?|"
    r"CNY|RMB|JPY|¥|EUR|€|GBP|£|\$)"
)
_MONEY = re.compile(
    rf"(?<![A-Za-z]){_CURRENCY}\s?(?:{_NUM}){_K}"
    rf"|(?:{_NUM}){_K}\s?(?:MYR|SGD|USD|HKD|AUD|IDR|PHP|THB|INR|EUR|GBP|ringgit|dollars?)\b",
    re.IGNORECASE,
)
_PERCENT = re.compile(rf"(?:{_NUM})\s?(?:%|per\s?cent\b|percent\b)", re.IGNORECASE)
_MULTIPLE = re.compile(rf"\b(?:{_NUM})\s?[x\u00d7]\s*(?=[A-Za-z(])", re.IGNORECASE)
_SMALL = r"\d+(?:\.\d+)?"
_COUNT = re.compile(
    rf"((?:{_SMALL})(?:\s*(?:/|,|or|to|-|\u2013|and)\s*(?:{_SMALL}))*)\s*"
    r"(?:(?:working|calendar|consecutive|paid|unpaid|clear|business|full)\s+){0,2}"
    r"(days?|d|weeks?|wks?|months?|mths?|mos?|years?|yrs?)(?![A-Za-z])",
    re.IGNORECASE,
)
_NUMBER = re.compile(rf"({_NUM})(\s?[kK]\b)?")
_UNIT = {"d": "day", "w": "week", "m": "month", "y": "year"}
_SALARY = re.compile(
    r"\b(?:salary|salaries|wages?|basic pay|remuneration|compensation|ctc|gross pay|take[- ]home)\b",
    re.IGNORECASE,
)
_SINGLE = re.compile(r"\bsingle\b", re.IGNORECASE)
_MARRIED = re.compile(r"\bmarried\b", re.IGNORECASE)
_SENTENCE = re.compile(r"(?<=[.!?;])\s+(?=[A-Z(])")
_SUMMED_UP = re.compile(  # the range a reading writes over tiers it lists in its remarks
    rf"(?:{_SMALL})\s*(?:to|-|\u2013)\s*(?:{_SMALL})\s+[a-z]+(?:\s+[a-z.]+)?,\s*by\b[^;:(]*", re.IGNORECASE
)


def _number(text: str) -> float:
    m = _NUMBER.search(text)
    if m is None:
        return -1.0
    n = float(m.group(1).replace(",", ""))
    return round(n * 1000 if m.group(2) else n, 4)


def _unit(word: str) -> str:
    w = word.lower()
    return "month" if w.startswith("mo") or w.startswith("mth") else _UNIT[w[0]]


def _counts(text: str) -> set[tuple[float, str]]:
    """Every number of days, weeks, months or years: "14 / 18 / 22 days" is three."""
    return {
        (round(float(n), 4), _unit(m.group(2)))
        for m in _COUNT.finditer(text)
        for n in re.findall(_SMALL, m.group(1))
    }


def numbers_in(text: str) -> set[float]:
    """Every number in the text ("RM1,500" and "RM1.5k" are both 1500)."""
    return {_number(m.group(0)) for m in _NUMBER.finditer(text)}


def _segments(text: str) -> list[tuple[str, str]]:
    """The text in pieces to check, each with what to show of where it is: a line (a table's row is
    one), a long paragraph in sentences, and a line carried on from the one above (a wrapped cell,
    starting in small letters) shown after it."""
    out: list[tuple[str, str]] = []
    before = ""
    for raw in text.splitlines():
        line = " ".join(raw.split())
        if not line:
            before = ""
            continue
        pieces = [line] if len(line) <= PARAGRAPH or " | " in line else _SENTENCE.split(line)
        for piece in (p.strip() for p in pieces):
            if piece:
                shown = f"{before} {piece}" if before and piece[0].islower() and len(pieces) == 1 else piece
                out.append((piece, shown))
        before = line
    return out


def _facts(segment: str, salary: bool) -> list[tuple[str, float, str | None]]:
    """The facts a segment gives: as written, the number, and the unit for a count."""
    found: list[tuple[int, str, float, str | None]] = []
    for pattern in (_PERCENT, _MULTIPLE) if salary else (_MONEY, _PERCENT, _MULTIPLE):
        found += [
            (m.start(), m.group(0).strip(), _number(m.group(0)), None) for m in pattern.finditer(segment)
        ]
    for m in _COUNT.finditer(segment):
        unit, word = _unit(m.group(2)), m.group(2)
        found += [
            (m.start(), f"{n} {word}", round(float(n), 4), unit) for n in re.findall(_SMALL, m.group(1))
        ]
    found.sort(key=lambda f: f[0])
    out: list[tuple[str, float, str | None]] = []
    for _, said, n, kind in found:
        if n >= 0 and (said, n, kind) not in out:
            out.append((said, n, kind))
    return out


def _snippet(segment: str, near: str, salary: bool) -> str:
    """The segment, cut around a fact when long; a salary's amounts never shown."""
    text = _MONEY.sub("…", segment) if salary else segment
    if len(text) <= SNIPPET:
        return text
    at = max(text.find(near), 0)
    start = max(at - SNIPPET // 3, 0)
    piece = text[start : start + SNIPPET].strip()
    return ("…" if start > 0 else "") + piece + ("…" if start + SNIPPET < len(text) else "")


def _texts(reading: dict[str, Any]) -> list[str]:
    """What was read, item by item (each item's value, remarks and grades' values together)."""
    out = [
        " ; ".join(
            [b.get("value") or "", b.get("remarks") or ""] + [g["value"] for g in b.get("byGrade") or []]
        )
        for b in reading.get("benefits") or []
    ]
    out += [s.get("remarks") or "" for s in reading.get("preOffer") or []]
    out += list(reading.get("notPlaced") or [])
    return [t for t in out if t.strip()]


def missing(text: str, reading: dict[str, Any]) -> list[str]:
    """The facts in the text that what was read leaves out, each with where the text says it."""
    items = _texts(reading)
    said = _SUMMED_UP.sub(" ", " ; ".join(items))  # "14 to 20 days, by length of service" reads no tier
    numbers = numbers_in(said)
    counts = _counts(said)

    def read(n: float, unit: str | None) -> bool:
        if unit is None:
            return n in numbers
        return (n, unit) in counts or (n >= 10 and n in numbers)  # a small number alone proves nothing

    out: list[str] = []
    for segment, shown in _segments(text):
        salary = bool(_SALARY.search(shown))
        facts = _facts(segment, salary)
        lost = [said for said, n, unit in facts if not read(n, unit)]
        if lost:
            out.append(f"{', '.join(lost)} in “{_snippet(shown, lost[0], salary)}”")
            continue
        money = [(said, n) for said, n, unit in facts if unit is None and _MONEY.fullmatch(said)]
        pair = len(_SINGLE.findall(segment)) == 1 and len(_MARRIED.findall(segment)) == 1 and len(money) == 2
        if pair and not any(all(n in numbers_in(t) for _, n in money) for t in items):
            (first, _), (second, _) = money
            where = _snippet(shown, first, salary)
            out.append(f"{second} is not beside {first} in what was read: “{where}”")
    return out


def checks(text: str, reading: dict[str, Any], notes: list[str]) -> list[str]:
    """What the recruiter should check: what did not fit the form, then facts left out."""
    said = [*notes, *missing(text, reading)]
    if len(said) > MAX_CHECKS:
        rest = len(said) - (MAX_CHECKS - 1)
        said = [*said[: MAX_CHECKS - 1], f"…and {rest} more: compare the reading with the text"]
    return said
