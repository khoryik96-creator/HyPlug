"""What the AI answered of a client's benefits, mapped to the contract
(company.read_benefits; Go cleans it again). Pure: unit tested.

Nothing the AI read is dropped quietly (1.254.1):
- An item written twice (the AI sometimes splits one item into several
  entries, and a long text is read in parts) is joined into one, never cut
  down to its first entry.
- A value per grade stands for the value (the form keeps one or the other):
  what a value written beside values per grade says that they do not (what
  every grade shares) moves to the remarks; values per
  grade that are all the same are one value; with fewer than two grades, or
  for a grade not in the list, the values per grade are written out in the
  text; a grade cell that is only a dash ("not eligible") is left out. A
  value written out one grade after another is values per grade
  (benefits_grades.py).
- A value longer than the form takes, once the reading is put in short
  (benefits_short.py), moves its last facts to the remarks; what still runs
  past a limit is cut at the end of a fact, and the recruiter is told what is
  missing (the notes, shown as "Check these").
- Remarks repeating the value, or a grade's own value when they name that
  grade ("max 18 days (Executive)"), and a not-placed fact already in an
  item, are left out. So is what only says that the text does not say
  ("Optical: not stated"), and a step said not to apply that the text never
  says is not done (benefits_steps.py).
- A fact in the wrong row is moved to its own (benefits_rows.py), and the
  job's pay to what is not placed.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any

from .benefits_facts import numbers_in
from .benefits_grades import by_grade_of
from .benefits_names import only_named
from .benefits_parts import JOIN, between, cut_at, joined, parts, within, without_placeholders, words
from .benefits_remarks import unsaid, without_repeats
from .benefits_rows import in_their_rows, pay_apart
from .benefits_steps import applied

if TYPE_CHECKING:
    from ..contracts import CompanyReadBenefitsJob

VALUE_MAX = 4000
REMARKS_MAX = 8000
STEP_REMARKS_MAX = 2000
GRADE_MAX = 60
GRADES_MAX = 12
NOT_PLACED_MAX = 30
NOT_PLACED_CHARS = 1000
CUT_SHOWN = 90  # of what was cut, so the recruiter finds it in the text

_DASH = re.compile(r"^[\s\-\u2010-\u2015\u2212]*$")


def _text(value: Any) -> str | None:
    return without_placeholders(value.strip() or None) if isinstance(value, str) else None


def _one_line(value: str) -> str:
    return " ".join(value.split())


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
        self.facts_cut = 0

    def cut(self, text: str | None, limit: int, what: str) -> str | None:
        if text is None or len(text) <= limit:
            return text
        kept, rest = cut_at(text, limit)
        start = rest if len(rest) <= CUT_SHOWN else rest[:CUT_SHOWN].rsplit(" ", 1)[0] + "\u2026"
        self.said.append(
            f"{what} ran past the {limit:,} characters the form takes, so its end was cut, from "
            f"\u201c{start}\u201d ({len(rest):,} characters)"
        )
        return kept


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


def _benefit(key: str, name: str, entries: list[dict[str, Any]], grades: list[str]) -> dict[str, Any] | None:
    values, remarks, per_grade, loose = _read_entries(entries, grades)
    value, remark = joined(values), joined(remarks)
    more = [p for p in parts(value or "") if not only_named(name, p)]
    if more and len(more) < len(parts(value or "")):  # "Annual holidays", from the next part of the text
        value = JOIN.join(more)  # as they stand: a tier two groups share is under both
    apart = by_grade_of(value, grades) if value is not None and not per_grade else None
    if apart is not None:  # one grade after another in the value
        per_grade, value = {g: [v] for g, v in apart[0].items()}, apart[1]
    by_grade = [{"grade": g, "value": joined(per_grade[g]) or ""} for g in grades if g in per_grade]
    if by_grade and len(by_grade) == len(grades) and len({_one_line(x["value"]) for x in by_grade}) == 1:
        same = by_grade[0]["value"]  # the same for every grade: one value
        value = same if value is None else value if within(same, value) else joined([value, same])
        by_grade = []
    if loose:
        if value is None and not by_grade:
            value = joined(loose)
        else:
            remark = joined([*loose, remark or ""])
    own = {x["grade"]: x["value"] for x in by_grade}
    if by_grade and value is not None:  # the form keeps a value per grade or a value: kept in the remarks
        if not (remark and within(value, remark)):
            shared = unsaid(value, grades, own, name)
            remark = joined([shared or "", remark or ""])
        value = None
    remark = without_repeats(remark, value, own)
    if value is None and remark is None and not by_grade:
        return None
    found: dict[str, Any] = {"key": key, "value": value, "remarks": remark}
    if by_grade:
        found["byGrade"] = by_grade
    return found


def _in_the_form(benefit: dict[str, Any], name: str, notes: _Notes) -> dict[str, Any]:
    """The benefit within the form's limits: a value too long gives its last facts to the remarks."""
    out = dict(benefit)
    if out["value"] and len(out["value"]) > VALUE_MAX:
        out["value"], rest = cut_at(out["value"], VALUE_MAX)
        out["remarks"] = between(out["value"]).join(t for t in (rest, out["remarks"]) if t)
    out["remarks"] = notes.cut(out["remarks"], REMARKS_MAX, f"{name}: the remarks")
    if out.get("byGrade"):
        cut = [notes.cut(x["value"], VALUE_MAX, f"{name}: {x['grade']}'s value") for x in out["byGrade"]]
        out["byGrade"] = [{**x, "value": v or ""} for x, v in zip(out["byGrade"], cut, strict=True)]
    return out


def fitted(found: dict[str, Any], labels: dict[str, str]) -> tuple[dict[str, Any], list[str]]:
    """The reading within the form's limits, and what was cut (to check)."""
    notes = _Notes()
    benefits = [_in_the_form(b, labels[b["key"]], notes) for b in found["benefits"]]
    steps = [
        {**s, "remarks": notes.cut(s["remarks"], STEP_REMARKS_MAX, f"{labels[s['key']]}: the remarks")}
        for s in found["preOffer"]
    ]
    return {**found, "benefits": benefits, "preOffer": steps}, notes.said


def _step(
    key: str, name: str, entries: list[dict[str, Any]], text: str, notes: _Notes
) -> dict[str, Any] | None:
    remarks = joined([_text(e.get("remarks")) or "" for e in entries])
    said = [e["applies"] for e in entries if isinstance(e.get("applies"), bool)]
    applies, unsure = applied(name, said, f"{text}\n{remarks or ''}")
    notes.said += [unsure] if unsure else []
    if applies is None and remarks is None:
        return None
    return {"key": key, "applies": applies, "remarks": remarks}


def _already(fact: str, placed: list[str]) -> bool:
    """Whether an item says a not-placed fact: in its words, or the same figures and the same main words
    in another order."""
    run = f" {' '.join(words(fact))} "  # "Free parking" in "Free parking at the office"
    if any(within(fact, t) or (" " in run.strip() and run in f" {' '.join(words(t))} ") for t in placed):
        return True
    figures = numbers_in(fact)
    main = {w for w in words(fact) if len(w) >= 4 and not w[0].isdigit()}
    if not main or (not figures and len(main) < 3):
        return False
    share = 0.8 if figures else 1.0
    return any(figures <= numbers_in(t) and len(main & set(words(t))) >= share * len(main) for t in placed)


def _not_placed(facts: list[Any], placed: list[str], notes: _Notes) -> list[str]:
    out: list[str] = []
    for said in facts:
        n = _one_line(_text(said) or "")
        if not n or _already(n, placed) or any(words(n) == words(x) for x in out):
            continue  # empty, already in an item, or said
        out.append(n)
    long = [n for n in out if len(n) > NOT_PLACED_CHARS]
    if len(long) == 1:
        notes.cut(long[0], NOT_PLACED_CHARS, "A fact not placed")
    elif long:
        notes.said.append(f"{len(long)} facts not placed were cut at {NOT_PLACED_CHARS:,} characters")
    out = [cut_at(n, NOT_PLACED_CHARS)[0] for n in out]
    if len(out) > NOT_PLACED_MAX:
        notes.said.append(f"{len(out) - NOT_PLACED_MAX} more facts not placed were left out")
        out = out[:NOT_PLACED_MAX]
    return out


def mapped(
    answer: dict[str, Any], payload: CompanyReadBenefitsJob, text: str = ""
) -> tuple[dict[str, Any], list[str]]:
    """The reading as the contract has it, in full (fitted() cuts it to the form), and what to check."""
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
        if (b := _benefit(key, labels[key], entries, grades)) is not None
    ]
    seen = answer.get("seen")
    benefits = in_their_rows(benefits, payload.benefits, seen if isinstance(seen, dict) else None)
    pay = pay_apart(benefits, payload.benefits)
    benefits = [b for b in benefits if b["value"] or b["remarks"] or b.get("byGrade")]
    if not any("byGrade" in b for b in benefits):
        grades = []  # no value differs by grade: no grades to add to the company's
    steps = [
        step
        for key, entries in _gathered(answer.get("preOffer") or [], step_keys).items()
        if (step := _step(key, labels[key], entries, text, notes)) is not None
    ]
    placed = [t for b in benefits for t in (b["value"], b["remarks"]) if t]
    placed += [x["value"] for b in benefits for x in b.get("byGrade", [])]
    placed += [step["remarks"] for step in steps if step["remarks"]]
    not_placed = _not_placed([*pay, *(answer.get("notPlaced") or [])], placed, notes)
    return {"grades": grades, "benefits": benefits, "preOffer": steps, "notPlaced": not_placed}, notes.said
