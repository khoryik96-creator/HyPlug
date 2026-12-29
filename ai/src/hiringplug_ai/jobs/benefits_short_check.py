"""The check of a client's benefits put in short (benefits_short.py), in code:
each short line names the facts it comes from, so a figure that is in none of
them is wrong, and an amount, a percentage, a length of time, a benefit, a line
of the value, or what is not covered or for whom not, that no short line says
any more is lost. How long there is to claim, apply or report something is no
loss. What stays wrong or lost comes back as it was read. Pure: unit tested.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Any

from .benefits_facts import NUMBER_WORDS, facts_in, figures, given, in_digits, numbers_in
from .benefits_facts import Fact as Figure
from .benefits_names import named_in, names_in, only_named
from .benefits_parts import NAME_WORDS, label, unlabelled, within, words

VALUE, REMARKS = "value", "remarks"
MOST_JOINED = 110  # characters: a line of the client's page
MOST_REFUSED = 240  # characters of a fact that is about what is not covered, not a whole schedule

_OF = re.compile(r"\s*\[\s*(\d+(?:\s*(?:,|-|\u2013|and|&)\s*\d+)*)\s*\]")  # "[1, 3]"
_SPAN = re.compile(r"(\d+)\s*[-\u2013]\s*(\d+)")
_STOP = re.compile(r"(?<!\.[A-Za-z])\.$")  # at the end of a line, not of "6 p.m."
_COUNTED = {  # numbers in words that a short line may write in digits
    **NUMBER_WORDS, "once": 1, "first": 1, "twice": 2, "second": 2, "double": 2, "third": 3, "triple": 3,
    "fourth": 4, "fifth": 5, "half": 0.5, "sekali": 1,
}  # fmt: skip
_COUNT = re.compile(rf"\b(?:{'|'.join(sorted(_COUNTED, key=len, reverse=True))})(?![a-z])", re.IGNORECASE)
_CLAUSE = re.compile(
    r"[,;()]|\.\s|\s(?:and|but|or|which|who|provided|unless|if|dan|atau|jika)\s", re.IGNORECASE
)
_HOW_TO = re.compile(  # to claim, apply, book, report or prove something
    r"\b(?:claims? (?:must|shall|should|are|is|to be|will|need|older)|claim forms?|submi\w+|in advance|"
    r"prior to|appl(?:y|ied|ications?)\b|advance notice|notice(?! period)|notif\w+|inform\w*|"
    r"report(?:ed|ing)?\b|receipts?|certificates?|approv\w+|request\w*|book(?:ed|ing)|produc\w+|proof|"
    r"evidence|invoices?|bills?|forms?\b|process\w*|repl(?:y|ies)|respon\w+|register\w*|enrol\w*|"
    r"permohonan|tuntutan|dikemukakan|borang|resit|sijil)",
    re.IGNORECASE,
)
_BY_LAW = re.compile(r"\b(?:statutory|act(?:['\u2019]s)?|legal) minimum\b", re.IGNORECASE)
_REFUSED = re.compile(  # to someone, or of something: "not applicable to S Pass holders", "scaling excluded"
    r"\bnot (?:be )?(?:\w+ )?(?:covered|eligible|entitled|applicable|payable|included|insured)\b|"
    r"\bnot (?:cover|apply|include)\b|\bexclud(?:ed|es|ing)\b|\bineligible\b|"
    r"\btidak (?:\w+ )?(?:layak|dilindungi|termasuk|meliputi)\b|\bdikecualikan\b",
    re.IGNORECASE,
)
_LIMITED = re.compile(  # what a short line says it with
    r"\b(?:not?|none|never|nor|only|exclud\w*|excl|except\w*|exclusions?|without|unless|until|if|when|must|"
    r"needs?|required?|ineligible|tidak|tiada|bukan|hanya|sahaja|kecuali|dikecualikan|jika)\b",
    re.IGNORECASE,
)
_COVER = re.compile(r" (?:cover|insurance)$")
_CLAIMING = re.compile(r"\b(?:claims?|applications?|submissions?|approvals?|procedures?)\b", re.IGNORECASE)
_KIND = r"(?:(?:working|calendar|consecutive|business|clear) )?"
_DAYS = rf"\d+ {_KIND}(?:hours?|hrs?|days?|jam|hari)"
_TIME = rf"(?:{_DAYS}|\d+ {_KIND}(?:weeks?|months?|minggu|bulan))"
_DEADLINE = re.compile(  # a time to do it in or by, or how long before: "14 days in advance"
    rf"\b(?:within|dalam(?: masa| tempoh)?) (?:the )?{_TIME}\b|\bby the \d+|"
    rf"\b(?:n(?:ot|o) later than|tidak lewat dari(?:pada)?|older than)\b(?: {_TIME}\b)?|"
    rf"\b(?:more than|longer than|exceeding|over|melebihi) {_DAYS}\b|"
    rf"\b(?:submitted|received|reported) (?:later than|after) {_TIME}\b|"
    rf"\b{_TIME} (?:in advance|ahead|before|beforehand|prior|sebelum|lebih awal)\b|"
    rf"\b(?:{_DAYS}|\d+ weeks?)['\u2019]? (?:(?:advance|prior) )?notice\b",
    re.IGNORECASE,
)
_KEPT = re.compile(  # beside a time that is none of those: one to keep something, to wait, or to leave
    r"\b(?:carr(?:y|ied)|unused|encash\w*|taken (?:within|by|before)|served|of (?:\w+ )?service|"
    r"employment(?! act)|probation\w*|percubaan|confirm(?:ed|ation)|contract|resign\w*|berhenti|"
    r"terminat\w*|either (?:party|side))\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class Fact:
    n: int
    place: str  # the value, the remarks, or a grade
    text: str


@dataclass(frozen=True)
class Line:
    """A short line, and the numbers of the facts it says it comes from."""

    text: str
    of: frozenset[int] = frozenset()


Lines = dict[str, list[Line]]  # by place


@dataclass
class Item:
    """An item of the form as it was read: its facts, numbered."""

    id: str
    name: str
    valued: bool = True  # a step before an offer has remarks alone
    facts: list[Fact] = field(default_factory=list)
    grades: list[str] = field(default_factory=list)
    elsewhere: str = ""  # what the other items say

    def add(self, place: str, texts: list[str], *, grade: bool = False) -> None:
        if grade:
            self.grades.append(place)
        for text in texts:
            self.facts.append(Fact(len(self.facts) + 1, place, " ".join(text.split())))

    def places(self) -> list[str]:
        return [*(self.grades or [VALUE] * self.valued), REMARKS]

    def of(self, place: str) -> list[Fact]:
        return [f for f in self.facts if f.place == place]

    def as_read(self) -> dict[str, list[str]]:
        return {place: [f.text for f in self.of(place)] for place in self.places()}

    def shown(self) -> str:
        """The item as the AI is given it."""
        out = [f"ITEM {self.id}: {self.name}"]
        for place in self.places():
            if facts := self.of(place):
                out.append(f"grade {place}:" if place in self.grades else f"{place}:")
                out += [f"[{f.n}] {f.text}" for f in facts]
        return "\n".join(out)


def _n(facts: Iterable[Fact]) -> frozenset[int]:
    return frozenset(f.n for f in facts)


def _line(said: str) -> Line | None:
    of: set[int] = set()
    for m in _OF.finditer(said):
        of |= {int(n) for n in re.findall(r"\d+", m.group(1))}
        for a, b in _SPAN.findall(m.group(1)):
            of |= set(range(int(a), min(int(b), int(a) + 50) + 1))
    text = _STOP.sub("", " ".join(_OF.sub("", said).replace(";", ",").split()).strip(" ,")).strip()
    return Line(text, frozenset(of)) if text else None


def _read(said: Any) -> list[Line]:
    texts = said.splitlines() if isinstance(said, str) else said if isinstance(said, list) else []
    return [line for t in texts if isinstance(t, str) and (line := _line(t)) is not None]


def _by_grade(said: list[Any], item: Item) -> Lines:
    known = {" ".join(g.split()).lower(): g for g in item.grades}
    out: Lines = {}
    for g in said:
        name = known.get(" ".join(str(g.get("grade")).split()).lower()) if isinstance(g, dict) else None
        if name is not None:
            out[name] = _read(g.get("value"))
    return out


def _of_plans(whose: list[tuple[str, Line]], plans: int) -> Line:
    """One line for the plans that give the same: "Room: Plan 1 & Plan 2 RM300 a night"."""
    line, of = whose[0][1], frozenset(n for _, ln in whose for n in ln.of)
    own = list(dict.fromkeys(plan for plan, _ in whose))
    if len(own) == plans:  # all of them
        return Line(line.text, of)
    name, what = label(line.text), unlabelled(line.text)
    said = " & ".join([", ".join(own[:-1]), own[-1]]) if own[1:] else own[0]
    said += ":" if name is None or what[:1].isdigit() else ""
    return Line(f"{name}: {said} {what}" if name else f"{said} {what}", of)


def _plan_by_plan(said: list[Any], place: str) -> list[Line]:
    """The lines that come grade by grade where the item gives one text for all, in its remarks or as an
    insurer's schedule of plans: a line for each benefit and amount, saying whose it is."""
    plans = [
        (" ".join(g["grade"].split()), _read(g.get(place)))
        for g in said
        if isinstance(g, dict) and isinstance(g.get("grade"), str)
    ]
    found: dict[str, dict[str, list[tuple[str, Line]]]] = {}  # whose each amount is, by its benefit
    for plan, lines in plans:
        for ln in lines:
            of_it = found.setdefault((label(ln.text) or ln.text).lower(), {})
            of_it.setdefault(unlabelled(ln.text), []).append((plan, ln))
    return [_of_plans(whose, len(plans)) for of_it in found.values() for whose in of_it.values()]


def _once(lines: list[Line]) -> list[Line]:
    """The lines, one said twice once, with the facts of both."""
    of: dict[str, frozenset[int]] = {}
    for ln in lines:
        of[ln.text] = of.get(ln.text, frozenset()) | ln.of
    return [Line(text, facts) for text, facts in of.items()]


def _sourced(line: Line, item: Item) -> Line:
    """A line that names no facts, with those that say each of its words."""
    said = set(words(line.text))
    return line if line.of else Line(line.text, _n(f for f in item.facts if said <= set(words(f.text))))


def _in_place(lines: Lines, item: Item) -> Lines:
    """The lines with those of the value that only repeat a remark, without a figure, among the remarks:
    "alternative treatment", of what is not paid for, is no benefit."""
    notes = _n(item.of(REMARKS))
    out: Lines = {place: [_sourced(ln, item) for ln in _once(said)] for place, said in lines.items()}
    for place in [p for p in out if p != REMARKS]:
        only = [ln for ln in out[place] if ln.of and ln.of <= notes and not facts_in(in_digits(ln.text))]
        out[place] = [ln for ln in out[place] if ln not in only]
        out[REMARKS] = [*out[REMARKS], *(ln for ln in only if ln not in out[REMARKS])]
    return out


def written(answer: dict[str, Any] | None, items: dict[str, Item]) -> dict[str, Lines]:
    """The short lines of an answer, by item and place."""
    out: dict[str, Lines] = {}
    said = (answer or {}).get("items")
    for one in said if isinstance(said, list) else []:
        item = items.get(one["id"]) if isinstance(one, dict) and isinstance(one.get("id"), str) else None
        if item is None or item.id in out:
            continue
        plans = graded if isinstance(graded := one.get("byGrade"), list) else []
        own = {VALUE: _read(one.get("value")) or _plan_by_plan(plans, VALUE)}
        notes = _read(one.get("remarks")) + _plan_by_plan(plans, REMARKS)
        if not item.valued:
            own, notes = {}, own[VALUE] + notes
        out[item.id] = _in_place({**(_by_grade(plans, item) if item.grades else own), REMARKS: notes}, item)
    return out


def _behind(line: Line, item: Item, place: str) -> list[Fact]:
    """The facts a line is taken from: those it names, and those of the same benefit ("Paternity: within
    30 days" of "Paternity leave: 2 weeks, within 30 days"). One that names none may be from any."""
    own = [f for f in item.facts if f.place in (place, REMARKS, VALUE)]
    name = set(words(label(line.text) or ""))
    return [f for f in own if f.n in line.of or (name and name <= set(words(f.text)))] or own


def _made_up(line: Line, item: Item, place: str) -> list[str]:
    """The figures of a line that the facts behind it do not give ("5 days" is given by "5 unused days",
    not by "5%")."""
    source = " ; ".join([item.name, place, *(f.text for f in _behind(line, item, place))])
    read, typed = figures(source), facts_in(in_digits(line.text))
    every = read.every | {float(_COUNTED[m.group(0).lower()]) for m in _COUNT.finditer(source)}
    counted = {n for _, n in read.kinds}  # what the facts say they count
    out = [f.said for f in typed if not given(f, read) and (f.number in counted or f.number not in every)]
    return out + [f"{n:g}" for n in sorted(numbers_in(line.text) - every - {f.number for f in typed})]


def _to_say(fact: Fact) -> list[Figure]:
    """The figures of a fact that a short line must say: all but how long there is to claim, apply or
    report ("within 30 days", "14 days in advance"), wherever they are said, and what a remark says the
    law gives anyway ("the Employment Act minimum is 7 days")."""
    text = in_digits(fact.text)
    left, start = "", 0
    for end in [*(m.start() for m in _CLAUSE.finditer(text)), len(text)]:
        clause, start = text[start:end], end
        if _KEPT.search(clause):
            left += clause
        elif fact.place != REMARKS or not _BY_LAW.search(clause):
            left += _DEADLINE.sub(" ", clause) if _HOW_TO.search(clause) else clause
    return facts_in(left)


def _uncounted(text: str) -> set[float]:
    """The figures that leave what they count to the one before: "16 days, 20 after 5 years"."""
    return numbers_in(text) - {f.number for f in facts_in(in_digits(text))}


def _known(name: str, fact: Fact, item: Item, said: str, own: str) -> bool:
    """Whether the short lines say a benefit's name (its own lines, a cover by its parts: "Hospital room",
    "Hospital yearly limit"): or, for one a remark only mentions, another item."""
    cover = _COVER.sub("", name)
    if named_in(name, f"{item.name} ; {said}") or (cover != name and cover.lower() in own.lower()):
        return True
    return fact.place == REMARKS and (
        named_in(name, item.elsewhere) or name.lower() in item.elsewhere.lower()
    )


def _lost(fact: Fact, item: Item, lines: Lines) -> str | None:
    """What of a fact no line says any more, if anything."""
    near = [
        ln
        for place, ls in lines.items()
        if fact.place == REMARKS or place in (fact.place, REMARKS)
        for ln in ls
    ]
    said, own = (" ; ".join(ln.text for ln in ls) for ls in (near, [ln for ln in near if fact.n in ln.of]))
    read, uncounted, names = figures(said), _uncounted(own), names_in(fact.text)
    must = [f for f in _to_say(fact) if f.number and f.number not in uncounted]
    gone = [f.said for f in must if not given(f, read)]
    gone += [name for name in names if not _known(name, fact, item, said, own)]
    if len(fact.text) <= MOST_REFUSED and _REFUSED.search(fact.text) and not _LIMITED.search(own):
        gone.append("what is not covered, or who does not get it")
    if gone:
        return ", ".join(gone)
    if fact.place == REMARKS or facts_in(in_digits(fact.text)):
        return None
    if any(fact.n in ln.of for ln in near) or within(fact.text, said):
        return None
    if only_named(item.name, fact.text) or (names and len(words(fact.text)) <= NAME_WORDS):
        return None  # the benefit's name alone, and it is said
    return "all of it"


@dataclass
class _Look:
    """What the check of an item's short lines finds."""

    wrong: list[tuple[Line, str]]
    lost: list[tuple[Fact, str]]


def _wrong(line: Line, item: Item, place: str) -> str | None:
    if bad := _made_up(line, item, place):
        return f"gives {', '.join(bad)}, not in its facts"
    return None if line.of else "does not say which facts it is taken from"


def _look(item: Item, lines: Lines) -> _Look:
    return _Look(
        [(ln, bad) for place, said in lines.items() for ln in said if (bad := _wrong(ln, item, place))],
        [(f, gone) for f in item.facts if (gone := _lost(f, item, lines)) is not None],
    )


def unsure(item: Item, lines: Lines | None) -> list[str]:
    """What is wrong with an item's short lines, as the AI is told it."""
    if lines is None:
        return [f"{item.id}: it was not answered"]
    look = _look(item, lines)
    return [
        *(f"{item.id}: \u201c{ln.text}\u201d {bad}" for ln, bad in look.wrong),
        *(f"{item.id}: of fact [{f.n}] no line says {gone}" for f, gone in look.lost),
    ]


def _on_claiming(line: str) -> bool:
    """A remark that only says how or until when to claim or apply ("Claims: by the 5th of the month"), not
    who may or how long to wait for it ("Claims: after 3 months of service")."""
    rest = in_digits(unlabelled(line))
    if not _CLAIMING.search(label(line) or "") or not (_DEADLINE.search(rest) or _HOW_TO.search(rest)):
        return False
    return not _KEPT.search(rest) and not facts_in(_DEADLINE.sub(" ", rest))


def _together(lines: list[str], *, grade: bool) -> list[str]:
    """The lines of one benefit as one where that stays short, or one under the other. For a grade always
    one: the grades are compared by its name."""
    out: list[str] = []
    for line in lines:
        name = (label(line) or "").lower()
        same = [i for i, had in enumerate(out) if name and (label(had) or "").lower() == name]
        if not same:
            out.append(line)
        elif grade or len(out[same[-1]]) + 2 + len(unlabelled(line)) <= MOST_JOINED:
            out[same[-1]] += f", {unlabelled(line)}"
        else:
            out.insert(same[-1] + 1, line)
    return out


def _headed(line: str, name: str) -> str:
    """A line without the name of its item, which stands beside it already: "Annual leave: 16 days"."""
    return unlabelled(line) if (label(line) or "").lower() == name.lower() else line


def mended(item: Item, lines: Lines | None) -> dict[str, list[str]] | None:
    """An item's short lines, with what is wrong or lost in them put back as it was read; None when it
    is better left as it was read: not answered, no shorter, or most of it put back."""
    if lines is None:
        return None
    bad = [ln for ln, _ in _look(item, lines).wrong]
    good = {place: [ln for ln in said if ln not in bad] for place, said in lines.items()}
    gone = {n for ln in bad for n in ln.of} - {n for said in good.values() for ln in said for n in ln.of}
    gone |= {f.n for f, _ in _look(item, good).lost}
    back = [f for f in item.facts if f.n in gone]
    if len(back) > len(item.facts) / 2:
        return None
    out: dict[str, list[str]] = {}
    for place in item.places():
        # A line taken from nothing but a fact that comes back whole would say it twice.
        kept = [ln for ln in good.get(place, []) if not ln.of or not ln.of <= gone]
        for fact in (f for f in back if f.place == place):
            at = next((i for i, ln in enumerate(kept) if ln.of and min(ln.of) > fact.n), len(kept))
            kept.insert(at, Line(fact.text, frozenset({fact.n})))
        said = [ln.text for ln in kept if place != REMARKS or not _on_claiming(ln.text)]
        out[place] = [_headed(t, item.name) for t in _together(said, grade=place in item.grades)]
        if item.of(place) and not out[place] and place != REMARKS:
            return None  # a value, or a grade's, with nothing left
    length, was = sum(len(t) for ts in out.values() for t in ts), sum(len(f.text) for f in item.facts)
    return out if length < was else None
