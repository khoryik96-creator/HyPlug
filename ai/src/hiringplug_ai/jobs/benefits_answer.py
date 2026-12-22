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
- A value longer than the form takes moves its last facts to the remarks;
  what still runs past a limit is cut at the end of a fact, and the recruiter
  is told what is missing (the notes, shown as "Check these").
- Remarks repeating the value, or a grade's own value when they name that
  grade ("max 18 days (Executive)"), and a not-placed fact already in an
  item, are left out. So is what only says that the text does not say
  ("Optical: not stated"), and a step said not to apply that the text never
  says is not done.
- A fact in the wrong row is moved to its own (benefits_rows.py).
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any

from .benefits_facts import numbers_in
from .benefits_grades import by_grade_of
from .benefits_names import only_named
from .benefits_parts import cut_at, joined, label, parts, unlabelled, within, without_placeholders, words
from .benefits_rows import denied, in_their_rows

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
_GRADE_NAMED = re.compile(r"\s*\(([^()]{1,60})\)\s*$")  # "max 18 days (Executive)"
_ALL_GRADES = re.compile(r"\b(?:all|every|each)\s+(?:grades?|staff|employees)\b", re.IGNORECASE)


def _text(value: Any) -> str | None:
    return without_placeholders(value.strip() or None) if isinstance(value, str) else None


def _one_line(value: str) -> str:
    return " ".join(value.split())


def _unsaid(value: str, grades: list[str], grade_values: list[str]) -> str | None:
    """The parts of a value written beside values per grade that no grade's value says (what every
    grade shares, say); None when it only sums them up ("14 days (Executive) / 18 days (Manager)")."""
    said = " ; ".join(grade_values)
    numbers, known = numbers_in(said), set(words(said))
    kept: list[str] = []
    for part in parts(value):
        bare = _ALL_GRADES.sub(" ", part)
        for g in sorted(grades, key=len, reverse=True):  # "(E1-E3)" is no figure of the benefit
            bare = re.sub(re.escape(g), " ", bare, flags=re.IGNORECASE)
        figures = numbers_in(bare)
        if figures:
            if not figures <= numbers:
                kept.append(part)
        elif any(w not in known for w in words(bare) if len(w) >= 4):
            kept.append(part)
    return joined(kept)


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


def _named(name: str, grades: list[str]) -> list[str]:
    """The grades a remark's closing "(...)" names: all of them, or the one it names or begins
    ("Manager" for "Manager (M1-M2)"); none when it names no grade, or more than one could be meant."""
    n = _one_line(name)
    if _ALL_GRADES.fullmatch(n) or n.lower() == "all":
        return list(grades)
    said = words(n)
    hits = [g for g in grades if g.lower() == n.lower()]
    hits = hits or [g for g in grades if said and words(g)[: len(said)] == said]
    return hits if len(hits) == 1 else []


def _without_repeats(
    remarks: str | None, said: list[str], by_grade: dict[str, str] | None = None
) -> str | None:
    """The remarks without the parts the value (or a grade's value) already says. A part naming its
    grade ("max 18 days (Executive)", "Executive: 14 days") goes only when that grade's own value says
    it, and one listed under a name ("Plan B: ...; dental 20%") stays with it: the value's words may be
    another plan's."""
    if remarks is None:
        return None
    grades = by_grade or {}
    kept: list[str] = []
    under: str | None = None  # the name the parts before were listed under
    for part in parts(remarks):
        named = label(part)
        under = named or under
        if named:
            whose = _named(named, list(grades))
            if whose and all(within(unlabelled(part), grades[g]) for g in whose):
                continue
        if (named or under is None) and any(within(part, s) for s in said if s):
            continue
        end = _GRADE_NAMED.search(part) if grades else None
        if end is not None:
            whose = _named(end.group(1), list(grades))
            if whose and all(within(part[: end.start()], grades[g]) for g in whose):
                continue
        kept.append(part)
    return "; ".join(kept) or None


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
        value = joined(more)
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
    if by_grade and value is not None:  # the form keeps a value per grade or a value: kept in the remarks
        if not (remark and within(value, remark)):
            remark = joined([_unsaid(value, grades, [x["value"] for x in by_grade]) or "", remark or ""])
        value = None
    own = {x["grade"]: x["value"] for x in by_grade}
    remark = _without_repeats(remark, [value or "", *own.values()], own)
    if value is None and remark is None and not by_grade:
        return None
    found: dict[str, Any] = {"key": key, "value": value, "remarks": remark}
    if by_grade:
        found["byGrade"] = by_grade
    return found


def _fitted(benefit: dict[str, Any], name: str, notes: _Notes) -> None:
    """The benefit within the form's limits: a value too long gives its last facts to the remarks."""
    if benefit["value"] and len(benefit["value"]) > VALUE_MAX:
        benefit["value"], rest = cut_at(benefit["value"], VALUE_MAX)
        benefit["remarks"] = "; ".join(t for t in (rest, benefit["remarks"]) if t)
    benefit["remarks"] = notes.cut(benefit["remarks"], REMARKS_MAX, f"{name}: the remarks")
    for x in benefit.get("byGrade", []):
        x["value"] = notes.cut(x["value"], VALUE_MAX, f"{name}: {x['grade']}'s value") or ""


def _step(
    key: str, name: str, entries: list[dict[str, Any]], text: str, notes: _Notes
) -> dict[str, Any] | None:
    applies = next((e["applies"] for e in entries if isinstance(e.get("applies"), bool)), None)
    remarks = joined([_text(e.get("remarks")) or "" for e in entries])
    if applies is False and not denied(name, f"{text}\n{remarks or ''}"):
        applies = None  # a step the text does not ask for: not known, never "No"
    remarks = notes.cut(remarks, STEP_REMARKS_MAX, f"{name}: the remarks")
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


def _not_placed(answer: dict[str, Any], placed: list[str], notes: _Notes) -> list[str]:
    out: list[str] = []
    for said in answer.get("notPlaced") or []:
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
        if (b := _benefit(key, labels[key], entries, grades)) is not None
    ]
    benefits = in_their_rows(benefits, payload.benefits)
    for b in benefits:
        _fitted(b, labels[b["key"]], notes)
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
    not_placed = _not_placed(answer, placed, notes)
    return {"grades": grades, "benefits": benefits, "preOffer": steps, "notPlaced": not_placed}, notes.said
