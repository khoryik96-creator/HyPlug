"""What the AI answered of a client's benefits, mapped to the contract
(company.read_benefits; Go cleans it again). Pure: unit tested.

Nothing the AI read is dropped quietly (1.253.2):
- An item written twice (the AI sometimes splits one item into several
  entries) is joined into one, never cut down to its first entry.
- A value per grade stands for the value (the form keeps one or the other):
  what a value written beside values per grade says that they do not (what
  every grade shares) moves to the remarks; values per
  grade that are all the same are one value; with fewer than two grades, or
  for a grade not in the list, the values per grade are written out in the
  text; a grade cell that is only a dash ("not eligible") is left out.
- A value longer than the form takes moves its last parts to the remarks;
  what still runs past a limit is cut, and said (the notes, shown to the
  recruiter as "Check these").
- Remarks repeating the value, or a grade's own value when they name that
  grade ("max 18 days (Executive)"), and a not-placed fact already in an
  item, are left out.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any

from .benefits_check import numbers_in

if TYPE_CHECKING:
    from ..contracts import CompanyReadBenefitsJob

VALUE_MAX = 1000
REMARKS_MAX = 2000
GRADE_MAX = 60
GRADES_MAX = 12
NOT_PLACED_MAX = 30
NOT_PLACED_CHARS = 500
JOIN = "; "

_DASH = re.compile(r"^[\s\-\u2010-\u2015\u2212]*$")
_PARTS = re.compile(r";\s+|\s*\n+\s*")
_WORDS = re.compile(r"[a-z]+|\d+(?:[.,]\d+)*")
_GRADE_NAMED = re.compile(r"\s*\(([^()]{1,60})\)\s*$")  # "max 18 days (Executive)"
_ALL_GRADES = re.compile(r"\b(?:all|every|each)\s+(?:grades?|staff|employees)\b", re.IGNORECASE)


def _text(value: Any) -> str | None:
    return value.strip() or None if isinstance(value, str) else None


def _one_line(value: str) -> str:
    return " ".join(value.split())


def _words(text: str) -> list[str]:
    return _WORDS.findall(text.lower())


def _within(part: str, text: str) -> bool:
    """Whether part's words come, in order and together, in text (whole words only)."""
    a, b = _words(part), _words(text)
    if not a:
        return True
    return any(b[i : i + len(a)] == a for i in range(len(b) - len(a) + 1))


def _unsaid(value: str, grades: list[str], grade_values: list[str]) -> str | None:
    """The parts of a value written beside values per grade that no grade's value says (what every
    grade shares, say); None when it only sums them up ("14 days (Executive) / 18 days (Manager)")."""
    said = " ; ".join(grade_values)
    numbers, words = numbers_in(said), set(_words(said))
    kept: list[str] = []
    for part in (p.strip() for p in _PARTS.split(value)):
        bare = _ALL_GRADES.sub(" ", part)
        for g in sorted(grades, key=len, reverse=True):  # "(E1-E3)" is no figure of the benefit
            bare = re.sub(re.escape(g), " ", bare, flags=re.IGNORECASE)
        figures = numbers_in(bare)
        if figures:
            if not figures <= numbers:
                kept.append(part)
        elif any(w not in words for w in _words(bare) if len(w) >= 4):
            kept.append(part)
    return _joined(kept)


def _joined(pieces: list[str]) -> str | None:
    """The pieces, each once, joined by "; "."""
    out: list[str] = []
    for p in pieces:
        if p and not any(_words(p) == _words(q) for q in out):
            out.append(p)
    return JOIN.join(out) or None


def _shouted(grade: str) -> bool:
    letters = [c for c in grade if c.isalpha()]
    return bool(letters) and all(c.isupper() for c in letters) and any(len(w) >= 4 for w in grade.split())


def _spelt(grade: str, saved: list[str]) -> str:
    """A grade as the company spells it, or in normal capitals when shouted ("SENIOR MANAGER (S1-S2)")."""
    for s in saved:
        if s.lower() == grade.lower():
            return s
    if not _shouted(grade):
        return grade
    return " ".join(w.capitalize() if w.isalpha() and len(w) >= 4 else w for w in grade.split(" "))


class _Notes:
    """What did not fit the form, said to the recruiter."""

    def __init__(self) -> None:
        self.said: list[str] = []

    def cut(self, text: str | None, limit: int, what: str) -> str | None:
        if text is None or len(text) <= limit:
            return text
        self.said.append(f"{what} ran past the {limit:,} characters the form takes, so its end was cut")
        return text[:limit].rstrip()


def _fit_value(value: str | None, remarks: str | None) -> tuple[str | None, str | None]:
    """A value too long for the form keeps its first parts; the rest goes first in the remarks."""
    if value is None or len(value) <= VALUE_MAX:
        return value, remarks
    parts = [p for p in _PARTS.split(value) if p.strip()]
    kept: list[str] = []
    while parts and len(JOIN.join([*kept, parts[0]])) <= VALUE_MAX:
        kept.append(parts.pop(0))
    if not kept:  # one part longer than the form takes: cut later, and said
        return value, remarks
    return JOIN.join(kept), _joined([*parts, remarks or ""])


def _named(name: str, grades: list[str]) -> list[str]:
    """The grades a remark's closing "(...)" names: all of them, or the one it names or begins
    ("Manager" for "Manager (M1-M2)"); none when it names no grade, or more than one could be meant."""
    n = _one_line(name)
    if _ALL_GRADES.fullmatch(n) or n.lower() == "all":
        return list(grades)
    said = _words(n)
    hits = [g for g in grades if g.lower() == n.lower()]
    hits = hits or [g for g in grades if said and _words(g)[: len(said)] == said]
    return hits if len(hits) == 1 else []


def _says(part: str, text: str) -> bool:
    bare = re.sub(r"^\[?[^:\]]{1,60}[:\]]\s*", "", part)  # "Executive: 14 days" against Executive's value
    return _within(part, text) or (bare != part and _within(bare, text))


def _without_repeats(
    remarks: str | None, said: list[str], by_grade: dict[str, str] | None = None
) -> str | None:
    """The remarks without the parts the value (or a grade's value) already says. A part naming its
    grade ("max 18 days (Executive)") goes only when that grade's own value says it."""
    if remarks is None:
        return None
    grades = by_grade or {}
    kept: list[str] = []
    for part in (p.strip() for p in _PARTS.split(remarks)):
        if not part:
            continue
        if any(_says(part, s) for s in said if s):
            continue
        end = _GRADE_NAMED.search(part) if grades else None
        if end is not None:
            core, named = part[: end.start()], _named(end.group(1), list(grades))
            if named and all(_says(core, grades[g]) for g in named):
                continue
        kept.append(part)
    return _joined(kept)


def _grades(answer: dict[str, Any], saved: list[str]) -> list[str]:
    out: list[str] = []
    for g in answer.get("grades") or []:
        if not isinstance(g, str) or not _one_line(g):
            continue
        name = _spelt(_one_line(g)[:GRADE_MAX], saved)
        if name.lower() not in (x.lower() for x in out) and len(out) < GRADES_MAX:
            out.append(name)
    return out


def _gathered(entries: list[Any], keys: set[str]) -> dict[str, list[dict[str, Any]]]:
    """The answer's entries by template key, in the order first written (an item written twice is one)."""
    out: dict[str, list[dict[str, Any]]] = {}
    for e in entries:
        if isinstance(e, dict) and isinstance(e.get("key"), str) and e["key"] in keys:
            out.setdefault(e["key"], []).append(e)
    return out


def _read_entries(
    entries: list[dict[str, Any]], grades: list[str]
) -> tuple[list[str], list[str], dict[str, list[str]], list[str]]:
    """An item's entries gathered: values, remarks, values by grade, and values per grade to write out
    (no grade list, or a grade not in it)."""
    known = {g.lower(): g for g in grades} if len(grades) >= 2 else {}
    values, remarks, loose = [], [], []
    per_grade: dict[str, list[str]] = {}
    for e in entries:
        values.append(_text(e.get("value")) or "")
        remarks.append(_text(e.get("remarks")) or "")
        for g in e.get("byGrade") or []:
            grade = _text(g.get("grade")) if isinstance(g, dict) else None
            v = _text(g.get("value")) if isinstance(g, dict) else None
            if grade is None or v is None or _DASH.match(v):
                continue  # "-": the grade does not get it
            name = known.get(_one_line(grade).lower())
            if name is None:
                loose.append(f"{_one_line(grade)}: {v}")
            else:
                per_grade.setdefault(name, []).append(v)
    return values, remarks, per_grade, loose


def _benefit(
    key: str, label: str, entries: list[dict[str, Any]], grades: list[str], notes: _Notes
) -> dict[str, Any] | None:
    values, remarks, per_grade, loose = _read_entries(entries, grades)
    value, remark = _joined(values), _joined(remarks)
    by_grade = [{"grade": g, "value": _joined(per_grade[g]) or ""} for g in grades if g in per_grade]
    if by_grade and len(by_grade) == len(grades) and len({_one_line(x["value"]) for x in by_grade}) == 1:
        same = by_grade[0]["value"]  # the same for every grade: one value
        value = same if value is None else value if _within(same, value) else _joined([value, same])
        by_grade = []
    if loose:
        if value is None and not by_grade:
            value = _joined(loose)
        else:
            remark = _joined([*loose, remark or ""])
    if by_grade and value is not None:  # the form keeps a value per grade or a value: kept in the remarks
        if not (remark and _within(value, remark)):
            remark = _joined([_unsaid(value, grades, [x["value"] for x in by_grade]) or "", remark or ""])
        value = None
    own = {x["grade"]: x["value"] for x in by_grade}
    remark = _without_repeats(remark, [value or "", *own.values()], own)
    value, remark = _fit_value(value, remark)
    value = notes.cut(value, VALUE_MAX, f"{label}: the value")
    remark = notes.cut(remark, REMARKS_MAX, f"{label}: the remarks")
    for x in by_grade:
        x["value"] = notes.cut(x["value"], VALUE_MAX, f"{label}: {x['grade']}'s value") or ""
    if value is None and remark is None and not by_grade:
        return None
    found: dict[str, Any] = {"key": key, "value": value, "remarks": remark}
    if by_grade:
        found["byGrade"] = by_grade
    return found


def _step(key: str, label: str, entries: list[dict[str, Any]], notes: _Notes) -> dict[str, Any] | None:
    applies = next((e["applies"] for e in entries if isinstance(e.get("applies"), bool)), None)
    remarks = _without_repeats(_joined([_text(e.get("remarks")) or "" for e in entries]), [])
    remarks = notes.cut(remarks, REMARKS_MAX, f"{label}: the remarks")
    if applies is None and remarks is None:
        return None
    return {"key": key, "applies": applies, "remarks": remarks}


def mapped(answer: dict[str, Any], payload: CompanyReadBenefitsJob) -> tuple[dict[str, Any], list[str]]:
    """The reading as the contract has it, and what did not fit the form (to check)."""
    notes = _Notes()
    labels = {it.key: it.label for it in [*payload.benefits, *payload.preOffer]}
    saved = [_one_line(g) for g in payload.grades if _one_line(g)]
    grades = _grades(answer, saved)
    used = {  # a saved grade the AI gave values for, without listing it again
        _one_line(g["grade"]).lower()
        for b in answer.get("benefits") or []
        if isinstance(b, dict)
        for g in (b.get("byGrade") or [])
        if isinstance(g, dict) and isinstance(g.get("grade"), str)
    }
    for s in saved:
        if s.lower() in used and s.lower() not in (g.lower() for g in grades) and len(grades) < GRADES_MAX:
            grades.append(s)
    benefit_keys, step_keys = {it.key for it in payload.benefits}, {it.key for it in payload.preOffer}
    benefits = [
        b
        for key, entries in _gathered(answer.get("benefits") or [], benefit_keys).items()
        if (b := _benefit(key, labels[key], entries, grades, notes)) is not None
    ]
    if not any("byGrade" in b for b in benefits):
        grades = []  # no value differs by grade: no grades to add to the company's
    steps = [
        step
        for key, entries in _gathered(answer.get("preOffer") or [], step_keys).items()
        if (step := _step(key, labels[key], entries, notes)) is not None
    ]
    placed = [t for b in benefits for t in (b["value"] or "", b["remarks"] or "")]
    placed += [x["value"] for b in benefits for x in b.get("byGrade", [])]
    placed += [step["remarks"] or "" for step in steps]
    not_placed: list[str] = []
    for said in answer.get("notPlaced") or []:
        n = _one_line(said) if isinstance(said, str) else ""
        if (
            not n
            or any(_within(n, t) for t in placed if t)
            or any(_words(n) == _words(x) for x in not_placed)
        ):
            continue  # empty, already in an item, or said
        not_placed.append(notes.cut(n, NOT_PLACED_CHARS, "A fact not placed") or n)
    if len(not_placed) > NOT_PLACED_MAX:
        notes.said.append(f"{len(not_placed) - NOT_PLACED_MAX} more facts not placed were left out")
        not_placed = not_placed[:NOT_PLACED_MAX]
    return {"grades": grades, "benefits": benefits, "preOffer": steps, "notPlaced": not_placed}, notes.said
