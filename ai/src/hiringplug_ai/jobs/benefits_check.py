"""The benefits reader checks its own answer (1.254.1), in code: every figure
in the client's text (benefits_facts.py) and every benefit it names should be
somewhere in what was read (an item's value, remarks or a grade's value, a
step, or not placed). What is not, and a single/married pair read without one
of its figures, is listed for the
recruiter as "Check these", beside "Not placed", so nothing is lost quietly.
The AI is asked again only when most of the figures are missing (mostly_lost).
Pure: unit tested.

A false alarm costs a glance; a fact lost costs a candidate a wrong offer.
So the check errs towards listing, but stays quiet on what is no benefit: the
job's pay, the years of experience it asks for, an address or a link. A
salary's amounts are never repeated in what is listed. What was lost in one
table is one line, not one a row.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from .benefits_facts import MONEY, Fact, Figures, facts_in, figures, given, in_digits, number, numbers_in
from .benefits_names import Missing, names_missing

MAX_CHECKS = 20
SNIPPET = 160
PARAGRAPH = 240  # a line longer than this is a paragraph, checked sentence by sentence
CLAUSE = 90  # a line shorter than this may say a benefit without its name ("14 days after 2 years")
COLUMNS = 24  # letters: a row of amounts with more is a sentence
SHOWN = 6  # as many lost figures are named in one line
MANY = 12  # figures lost, and half of all there are: the answer was given up on, not summed up

_NOISE = re.compile(  # links, addresses, phone numbers, dates and weights to lift: no figures of a benefit
    r"https?://\S+|www\.\S+|\S+@\S+|\b\d{4}-\d{2}-\d{2}\b|\b\d+\s*(?:pounds|lbs)\b|(?i:tahun\s+(?:19|20)\d\d\b)|"
    r"(?<![\w.,])\+?\d[\d-]*(?:[ -]\d{3,})+\b(?!\s*(?:%|days|hari))",
)
_BENEFIT = re.compile(
    r"\b(?:allowances?|subsid\w*|claims?|reimburs\w*|insur\w*|coverage|covers?|leaves?|cuti|elaun|bonus\w*|"
    r"incentives?|commissions?|epf|kwsp|socso|cpf|contribut\w*|medical|dental|copay|coinsurance|deductible|"
    r"pension|gratuity|loans?|discounts?|limits?|per diem|mileage|benefits?|faedah|kemudahan|had|entitle\w*|"
    r"holidays?|vacation|time off|days? off|pto|sick\w*|overtime|shifts?|working hours|hours (?:a|per) \w+|"
    r"probation|notice|rest days?|insured|dependants?|dependents?|spouse|maternity|paternity)\b",
    re.IGNORECASE,
)
_SALARY = re.compile(
    r"\b(?:salary|salaries|wages?|basic pay|remuneration|compensation|ctc|gross pay|take[- ]home|"
    r"gaji|upah)\b|\bbasic\s*(?::|(?:is|up to|from|RM|MYR|SGD)\b)",  # "Basic is up to RM 3,900", no cover
    re.IGNORECASE,
)
_PAY_RANGE = re.compile(  # "RM 3,000 - RM 4,500 per month": the job's pay
    rf"(?:{MONEY.pattern})\s*(?:-|\u2013|\u2014|to|~|hingga)\s*(?:{MONEY.pattern}|\d[\d,.]*\s?[kK]?)",
    re.IGNORECASE,
)
_ASKED = re.compile(  # what the job asks of a candidate
    r"\b(?:experiences?|experienced|pengalaman|years old|berumur|cgpa|proven track|working knowledge)\b",
    re.IGNORECASE,
)
_REPLY = re.compile(
    r"\b(?:shortlisted|respond|reply|applications? (?:will|are|must)|closing date)\b", re.IGNORECASE
)
_DUTY = re.compile(r"^\W*\(?\d{1,3}\s?%\)?\W")  # "30% Prepares...": how much of the job a duty is
_ADVANCE = re.compile(  # when to apply: "at least 30 days before the leave starts"
    r"\b\d+(?:\.\d+)?\s*-?\s*(?:working |calendar |business )?(?:days?|weeks?|months?|hours?)['\u2019]?\s+"
    r"(?:before|prior to|in advance|advance)\b",
    re.IGNORECASE,
)
_SINGLE = re.compile(r"\bsingle\b|\bbujang\b", re.IGNORECASE)
_MARRIED = re.compile(r"\bmarried\b|\bberkahwin\b", re.IGNORECASE)
_SENTENCE = re.compile(r"(?<=[.!?;])\s+(?=[A-Z(])")
_RANGE = re.compile(r"(\d+(?:\.\d+)?)\s*(?:to|-|\u2013|hingga)\s*(\d+(?:\.\d+)?)\s+[a-z]+", re.IGNORECASE)
_SUMMED_UP = re.compile(  # the range a reading writes over tiers it lists in its remarks
    r"(\d+(?:\.\d+)?)\s*(?:to|-|\u2013)\s*(\d+(?:\.\d+)?)\s+[a-z]+(?:\s+[a-z.]+)?,\s*by\b[^;:(]*",
    re.IGNORECASE,
)
_CELL = re.compile(r"\d[\d,]*(?:\.\d+)?")  # a table's cell that is a figure alone: its heading says of what
_YEAR = re.compile(r"(?:19|20)\d\d")
_CLAUSE = re.compile(  # a row of a list of contents, or a clause laid out as a table
    r"(?:part|clause|section|chapter|schedule|appendix|annex(?:ure)?|bab|bahagian|fasal|lampiran|seksyen)\b|"
    r"\d{1,3}(?:\.\d{1,3})+\.?$",
    re.IGNORECASE,
)
_TABLE = " | "


@dataclass(frozen=True)
class _Segment:
    text: str
    shown: str  # with the line it is carried on from
    table: int | None  # which table it is a row of
    salary: bool


@dataclass(frozen=True)
class _Lost:
    segment: _Segment
    said: list[str]


def _columns(line: str) -> bool:
    """Whether a line is a row of a table whose columns were lost ("31 to 35 $96.50 $47.80 $36.00")."""
    amounts = MONEY.findall(line)
    return len(amounts) >= 3 and len(re.sub(r"[^A-Za-z]", "", MONEY.sub("", line))) <= COLUMNS


def _segments(text: str) -> list[_Segment]:
    """The text in pieces to check, each with what to show of where it is: a line (a table's row is
    one), a long paragraph in sentences, and a line carried on from the one above (a wrapped cell,
    starting in small letters) shown after it."""
    out: list[_Segment] = []
    before, table, in_table = "", 0, False
    for raw in text.splitlines():
        line = " ".join(raw.split())
        if not line:
            before, in_table = "", False
            continue
        row = _TABLE in line or _columns(line)
        table += 1 if row and not in_table else 0
        in_table = row
        pieces = [line] if len(line) <= PARAGRAPH or row else _SENTENCE.split(line)
        for piece in (p.strip() for p in pieces):
            if piece:
                carried = bool(before) and piece[0].islower() and len(pieces) == 1 and not row
                shown = f"{before} {piece}" if carried else piece
                salary = bool(_SALARY.search(shown))
                out.append(_Segment(piece, shown, table if row else None, salary))
        before = line
    return out


def _pay(segment: _Segment) -> bool:
    """Whether the segment's amounts are the job's pay, never a benefit's."""
    return segment.salary or (bool(_PAY_RANGE.search(segment.text)) and not _BENEFIT.search(segment.shown))


def _facts(segment: _Segment) -> list[Fact]:
    """The figures of a segment worth looking for: none of the job's pay or what it asks for."""
    text = _ADVANCE.sub(" ", in_digits(_NOISE.sub(" ", segment.text)))
    found = facts_in(text)
    if len(segment.text) > CLAUSE and not _BENEFIT.search(segment.shown):  # prose of something else
        found = [f for f in found if f.kind in ("money", "percent")]
    found = [f for f in found if f.number > 0 and (f.kind, f.number) != ("times", 1)]  # "$0.00", "once"
    if _pay(segment):
        found = [f for f in found if f.kind != "money"]
    if _ASKED.search(segment.shown) or _REPLY.search(segment.shown):
        found = [f for f in found if f.kind in ("money", "percent")]
    if _DUTY.match(segment.text) and not _BENEFIT.search(segment.text):
        found = [f for f in found if f.kind != "percent"]
    if segment.table is not None and not segment.salary:
        known = {f.number for f in found}
        cells = [c.strip() for c in text.split("|")]
        for cell in [] if _CLAUSE.match(cells[0]) else cells[1:]:  # the first cell says what a row is of
            if _CELL.fullmatch(cell) and not _YEAR.fullmatch(cell) and number(cell) >= 10:
                found += [Fact(cell, "bare", number(cell))] if number(cell) not in known else []
    return found


def _snippet(segment: _Segment, near: str) -> str:
    """The segment, cut around a fact when long; pay never shown."""
    text = MONEY.sub("\u2026", segment.shown) if _pay(segment) else segment.shown
    if len(text) <= SNIPPET:
        return text
    at = max(text.find(near), 0)
    start = max(at - SNIPPET // 3, 0)
    piece = text[start : start + SNIPPET].strip()
    return ("\u2026" if start > 0 else "") + piece + ("\u2026" if start + SNIPPET < len(text) else "")


def texts(reading: dict[str, Any]) -> list[str]:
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


def _read(text: str, items: list[str]) -> Figures:
    """The figures read, without a range the reading itself put over the tiers it lists ("14 to 20
    days, by length of service" reads no tier), but for one the text gives as a range."""
    ranges = {(m.group(1), m.group(2)) for m in _RANGE.finditer(in_digits(text))}

    def own(m: re.Match[str]) -> str:
        return m.group(0) if (m.group(1), m.group(2)) in ranges else " "

    return figures(_SUMMED_UP.sub(own, " ; ".join(items)))


def _named(said: list[str]) -> str:
    more = f" and {len(said) - SHOWN} more figures" if len(said) > SHOWN + 1 else ""
    return ", ".join(said if not more else said[:SHOWN]) + more


def _line(lost: list[_Lost], places: int) -> str:
    """One line for what was lost in a segment (and the same again in others), or in the rows of a table."""
    first = lost[0]
    said = list(dict.fromkeys(s for one in lost for s in one.said))
    where = f"\u201c{_snippet(first.segment, first.said[0])}\u201d"
    if len(lost) == 1:
        more = f" and {places - 1} more place{'s' if places > 2 else ''}" if places > 1 else ""
        return f"{_named(said)} in {where}{more}"
    return f"{_named(said)} in {len(lost)} rows of a table, from {where}"


def missing(text: str, reading: dict[str, Any]) -> list[str]:
    """The facts in the text that what was read leaves out, each with where the text says it."""
    items = texts(reading)
    read = _read(text, items)
    lost: list[list[_Lost]] = []
    apart: list[str] = []
    for segment in _segments(text):
        facts = _facts(segment)
        gone = [f.said for f in facts if not given(f, read)]
        if gone:
            same = lost and segment.table is not None and lost[-1][0].segment.table == segment.table
            if same:
                lost[-1].append(_Lost(segment, gone))
            else:
                lost.append([_Lost(segment, gone)])
            continue
        money = [f for f in facts if f.kind == "money"]
        if len(money) == 2 and len(_SINGLE.findall(segment.text)) == len(_MARRIED.findall(segment.text)) == 1:
            pair = [f.number for f in money]
            if not any(set(pair) <= numbers_in(t) for t in items):
                where = _snippet(segment, money[0].said)
                apart.append(
                    f"{money[1].said} is not beside {money[0].said} in what was read: \u201c{where}\u201d"
                )
    again: dict[tuple[str, ...], list[list[_Lost]]] = {}  # the same figure lost in several places
    for i, group in enumerate(lost):
        key = (str(i),) if len(group) > 1 else tuple(s.lower().rstrip("s") for s in group[0].said)
        again.setdefault(key, []).append(group)
    lines = [(groups[0], len(groups)) for groups in again.values()]
    lines.sort(key=lambda one: -min(sum(len(x.said) for x in one[0]), SHOWN))  # the most lost first
    return [_line(group, places) for group, places in lines] + apart


def lost_of(text: str, reading: dict[str, Any]) -> tuple[int, int]:
    """How many different figures of the text what was read leaves out, of how many."""
    read = _read(text, texts(reading))
    facts = {(f.kind, f.number): f for segment in _segments(text) for f in _facts(segment)}
    return sum(not given(f, read) for f in facts.values()), len(facts)


def mostly_lost(text: str, reading: dict[str, Any]) -> bool:
    """Whether the reading leaves out most of what the text says: a table's rates by grade answered with
    its first lines. Worth asking again, which costs a fraction of a cent."""
    lost, of = lost_of(text, reading)
    return lost >= MANY and lost * 2 >= of


def passed_over(
    text: str, reading: dict[str, Any], labels: list[str], seen: dict[str, Any], keys: set[str]
) -> list[tuple[str, Missing]]:
    """The benefits the AI said it saw in the text and where each goes, but then did not fill in, with
    the item each goes to: "Paid time off" in a list of twenty was left out so."""
    lost = names_missing(_NOISE.sub(" ", text), texts(reading) + labels)
    return [(seen[m.name], m) for m in lost if isinstance(seen.get(m.name), str) and seen[m.name] in keys]


def checks(
    text: str, reading: dict[str, Any], notes: list[str], labels: list[str] | None = None
) -> list[str]:
    """What the recruiter should check: what did not fit the form, benefits the text names and nothing
    read does, then figures left out; each once, the last ones only counted when there are many."""
    figures_lost = missing(text, reading)
    names = [
        n
        for n in names_missing(_NOISE.sub(" ", text), texts(reading) + (labels or []))
        if not any(n.where in line for line in figures_lost)
    ]
    said = list(dict.fromkeys([*notes, *(n.line for n in names), *figures_lost]))
    if len(said) > MAX_CHECKS:
        rest = len(said) - (MAX_CHECKS - 1)
        said = [*said[: MAX_CHECKS - 1], f"\u2026and {rest} more: compare the reading with the text"]
    return said
