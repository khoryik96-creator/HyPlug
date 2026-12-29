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
from dataclasses import dataclass, field
from typing import Any

from .benefits_facts import (
    MONEY,
    SIGN_AFTER,
    SIGNED,
    Fact,
    Figures,
    facts_in,
    figures,
    given,
    in_digits,
    number,
    numbers_in,
)
from .benefits_names import Item, Missing, homeless, names_missing, said_as_not_done
from .benefits_pay import masked, names_pay

MAX_CHECKS = 20
SNIPPET = 160
PARAGRAPH = 240  # a line longer than this is a paragraph, checked sentence by sentence
CLAUSE = 90  # a line shorter than this may say a benefit without its name ("14 days after 2 years")
COLUMNS = 24  # letters: a row of amounts with more is a sentence
SHOWN = 6  # as many lost figures are named in one line
MANY = 12  # figures lost, and half of all there are: the answer was given up on, not summed up

_NOISE = re.compile(  # links, addresses, dates and weights to lift: no figures of a benefit
    r"https?://\S+|www\.\S+|\S+@\S+|\b\d{4}-\d{2}-\d{2}\b|\b\d+\s*(?:pounds|lbs)\b|(?i:tahun\s+(?:19|20)\d\d\b)"
)
_PHONE = re.compile(r"(?<![\w.,])\+?\d[\d-]*(?:[ -]\d{3,})+\b(?!\s*(?:%|days|hari))")
_PHONE_LEAST = 8  # digits: "RM 200-300" and "300-1200" are amounts
_BENEFIT = re.compile(
    r"\b(?:allowances?|subsid\w*|claims?|reimburs\w*|insur\w*|coverage|covers?|leaves?|cuti|elaun|bonus\w*|"
    r"incentives?|commissions?|epf|kwsp|socso|cpf|contribut\w*|medical|dental|copay|coinsurance|deductible|"
    r"pension|gratuity|loans?|discounts?|limits?|per diem|mileage|benefits?|faedah|kemudahan|had|entitle\w*|"
    r"holidays?|vacation|time off|days? off|pto|sick\w*|overtime|shifts?|working hours|hours (?:a|per) \w+|"
    r"probation|notice|rest days?|insured|dependants?|dependents?|spouse|maternity|paternity|"
    r"accept\w* (?:of )?(?:the |this |our |your )?offer|penerimaan tawaran)\b",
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
_SECTION = re.compile(r"(\d{1,2}(?:\.\d{1,2})+)\.?\s+(?=[A-Z])")  # "4.6 Working hours", a heading
_TABLE = " | "
_PAY_PERIOD = re.compile(
    r"\b(?:each|every|per|a) (?:pay period|pay\s?check|pay cycle|fortnight)\b|"
    r"\b(?:bi-?weekly|fortnightly|semi-?monthly)\b(?=.*\b(?:pay\w*|paid|deduct\w*|premium\w*|cost\w*)\b)",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class Form:
    """The agency's form: the label of each item, by its key."""

    benefits: dict[str, str] = field(default_factory=dict)
    steps: dict[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class _Segment:
    text: str
    shown: str  # with the line it is carried on from
    table: int | None  # which table it is a row of


@dataclass(frozen=True)
class _Lost:
    segment: _Segment
    said: list[str]


def _columns(line: str) -> bool:
    """Whether a line is a row of a table whose columns were lost ("31 to 35 $96.50 $47.80 $36.00")."""
    amounts = MONEY.findall(line)
    return len(amounts) >= 3 and len(re.sub(r"[^A-Za-z]", "", MONEY.sub("", line))) <= COLUMNS


def _sections(lines: list[str]) -> set[str]:
    """The numbers that count the text's headings, not hours or days: "4.6 Working hours" after "4.5 ..."."""
    found = {m.group(1) for line in lines if (m := _SECTION.match(line))}

    def beside(said: str) -> set[str]:
        front, _, last = said.rpartition(".")
        return {f"{front}.{int(last) - 1}", f"{front}.{int(last) + 1}"}

    return {said for said in found if beside(said) & found}


def _unnumbered(line: str, sections: set[str]) -> str:
    m = _SECTION.match(line)
    return line[m.end() :] if m and m.group(1) in sections else line


def _segments(text: str) -> list[_Segment]:
    """The text in pieces to check, each with what to show of where it is: a line (a table's row is
    one) without its heading's number, a long paragraph in sentences, and a line carried on from the one
    above (a wrapped cell, starting in small letters) shown after it."""
    out: list[_Segment] = []
    before, table, in_table = "", 0, False
    lines = [" ".join(raw.split()) for raw in text.splitlines()]
    sections = _sections(lines)
    for line in lines:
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
                out.append(_Segment(_unnumbered(piece, sections), shown, table if row else None))
        before = line
    return out


def without_noise(text: str) -> str:
    """The text without links, addresses, dates and phone numbers."""

    def phone(m: re.Match[str]) -> str:
        said = m.group(0)
        money = SIGNED.search(plain, 0, m.start()) or SIGN_AFTER.match(plain, m.end())
        long = sum(c.isdigit() for c in said) >= _PHONE_LEAST or said[0] in "+0"
        return " " if long and not money else said

    plain = _NOISE.sub(" ", text)
    return _PHONE.sub(phone, plain)


def _facts(segment: _Segment) -> list[Fact]:
    """The figures of a segment worth looking for: none of the job's pay or what it asks for."""
    before = without_noise(segment.shown[: -len(segment.text)])
    text = masked(before + without_noise(segment.text), len(before))
    text = _ADVANCE.sub(" ", in_digits(text))
    found = facts_in(text)
    if len(segment.text) > CLAUSE and not _BENEFIT.search(segment.shown):  # prose of something else
        found = [f for f in found if f.kind in ("money", "percent")]
    found = [f for f in found if f.number > 0 and (f.kind, f.number) != ("times", 1)]  # "$0.00", "once"
    if _ASKED.search(segment.shown) or _REPLY.search(segment.shown):
        found = [f for f in found if f.kind in ("money", "percent")]
    if _DUTY.match(segment.text) and not _BENEFIT.search(segment.text):
        found = [f for f in found if f.kind != "percent"]
    if segment.table is not None and not names_pay(segment.shown):
        known = {f.number for f in found}
        cells = [c.strip() for c in text.split("|")]
        for cell in [] if _CLAUSE.match(cells[0]) else cells[1:]:  # the first cell says what a row is of
            if _CELL.fullmatch(cell) and not _YEAR.fullmatch(cell) and number(cell) >= 10:
                found += [Fact(cell, "bare", number(cell))] if number(cell) not in known else []
    return found


def _snippet(segment: _Segment, near: str) -> str:
    """The segment, cut around a fact when long; pay never shown."""
    text = masked(segment.shown)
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


def _filled(reading: dict[str, Any], form: Form) -> list[Item]:
    """The items filled in, each with its label and all that was read into it."""
    rows = [
        (b["key"], [b.get("value"), b.get("remarks"), *(g["value"] for g in b.get("byGrade") or [])])
        for b in reading.get("benefits") or []
    ]
    rows += [(step["key"], [step.get("remarks")]) for step in reading.get("preOffer") or []]
    labels = {**form.benefits, **form.steps}
    return [Item(labels[key], " ; ".join(t for t in said if t)) for key, said in rows if key in labels]


def passed_over(
    text: str, reading: dict[str, Any], form: Form, seen: dict[str, Any]
) -> list[tuple[str, Missing]]:
    """The benefits the AI said it saw in the text and where each goes, but then did not fill in, with
    the item each goes to: "Paid time off" in a list of twenty was left out so."""
    lost = names_missing(without_noise(text), texts(reading), _filled(reading, form))
    return [(key, m) for m in lost if isinstance(key := seen.get(m.name), str) and key in form.benefits]


def _pay_period(text: str, items: list[str]) -> list[str]:
    """A period of its own kind that no item gives: "each pay period" read as "monthly"."""
    if any(_PAY_PERIOD.search(t) for t in items):
        return []
    for raw in text.splitlines():
        line = " ".join(raw.split())
        m = _PAY_PERIOD.search(line)
        if m is not None:
            where = _snippet(_Segment(line, line, None), m.group(0))
            return [
                f"\u201c{m.group(0)}\u201d is not in what was read: check the period in \u201c{where}\u201d"
            ]
    return []


def checks(text: str, reading: dict[str, Any], notes: list[str], form: Form | None = None) -> list[str]:
    """What the recruiter should check: what did not fit the form, benefits the text names and nothing
    read does (or only another item than their own), then figures left out; each once, the last ones
    only counted when there are many."""
    form = form or Form()
    items, plain = texts(reading), without_noise(text)
    figures_lost = missing(text, reading)
    names = [
        n
        for n in names_missing(plain, items, _filled(reading, form))
        if not any(n.where in line for line in figures_lost) and not said_as_not_done(n.name, notes)
    ]
    benefits = [b["key"] for b in reading.get("benefits") or []]
    read = [form.benefits[k] for k in benefits if k in form.benefits]
    empty = [label for key, label in form.benefits.items() if key not in benefits]
    apart = homeless(plain, items[: len(benefits)], empty, read)
    period = _pay_period(text, items) if items else []
    said = list(dict.fromkeys([*notes, *(n.line for n in names), *apart, *figures_lost, *period]))
    if len(said) > MAX_CHECKS:
        rest = len(said) - (MAX_CHECKS - 1)
        said = [*said[: MAX_CHECKS - 1], f"\u2026and {rest} more: compare the reading with the text"]
    return said
