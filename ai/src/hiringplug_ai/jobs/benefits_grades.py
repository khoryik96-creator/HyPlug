"""A benefit written out one grade after another ("Executive: RM80 a month;
Manager: RM150 a month"), or with each fact's grades in brackets ("Dental:
RM300 (Executive), RM500 (Manager)"), is a value per grade, as the form shows
it (benefits_answer.py). Pure: unit tested.
"""

from __future__ import annotations

import re

from .benefits_parts import JOIN, label, parts, unlabelled

_FOR_ALL = re.compile(r"\((?:for\s+)?(?:all|every)\s+(?:grades?|staff|employees)\)\s*$", re.IGNORECASE)


def _forms(grades: list[str]) -> dict[str, str]:
    """How a value may write each grade: whole, or without its codes ("Manager" for "Manager (M1-M2)")
    when that names one grade only."""
    forms = {g.lower(): g for g in grades}
    short = [re.sub(r"\s*\([^()]*\)\s*$", "", g).lower() for g in grades]
    for s, g in zip(short, grades, strict=True):
        if s and short.count(s) == 1:
            forms.setdefault(s, g)
    return forms


def by_grade_of(value: str, grades: list[str]) -> tuple[dict[str, str], str | None] | None:
    """The value of each grade, and what is said of all of them; None when the value is not written
    grade by grade, or it is not sure whose a fact is."""
    return _one_after_another(value, grades) or _in_brackets(value, grades)


def _one_after_another(value: str, grades: list[str]) -> tuple[dict[str, str], str | None] | None:
    """ "Executive: RM80 a month; Manager: RM150 a month"."""
    forms = _forms(grades)
    names = "|".join(re.escape(f) for f in sorted(forms, key=len, reverse=True))
    starts = list(re.finditer(rf"(?:^|[;.\n]\s*)({names})\s*:\s*", value, re.IGNORECASE)) if names else []
    said = [forms[m.group(1).lower()] for m in starts]
    if len(said) < 2 or len(set(said)) != len(said) or starts[0].start() != 0:
        return None
    ends = [m.start() for m in starts[1:]] + [len(value)]
    each = [parts(value[m.end() : end]) for m, end in zip(starts, ends, strict=True)]
    shared: list[str] = []
    while len(each[-1]) > 1 and _FOR_ALL.search(each[-1][-1]):
        shared.insert(0, each[-1].pop())
    if not all(each) or len(each[-1]) > max(len(e) for e in each[:-1]):
        return None  # the last facts may be every grade's
    named = re.compile(rf"\b(?:{names})(?!\w)", re.IGNORECASE)
    if any(named.search(fact) for e in each for fact in e):
        return None  # another grade's facts among one's ("Manager and Director: ...")
    return {g: JOIN.join(e) for g, e in zip(said, each, strict=True)}, JOIN.join(shared) or None


def _in_brackets(value: str, grades: list[str]) -> tuple[dict[str, str], str | None] | None:
    """ "Dental: RM300 (Executive), RM500 (Manager); Optical: ...": most facts give each grade its own."""
    forms = _forms(grades)
    names = "|".join(re.escape(f) for f in sorted(forms, key=len, reverse=True))
    each: dict[str, list[str]] = {}
    shared: list[str] = []
    apart = 0
    for fact in parts(value) if names else []:
        name, rest = label(fact), unlabelled(fact)
        ends = list(re.finditer(rf"\s*\((?:for\s+)?({names})\)\s*(?:[,/]\s*|and\s+|$)", rest, re.IGNORECASE))
        whose = [forms[m.group(1).lower()] for m in ends]
        begins = [0, *(m.end() for m in ends)][: len(ends)]
        said = [rest[a : m.start()].strip() for a, m in zip(begins, ends, strict=True)]
        left = rest[ends[-1].end() :] if ends else rest
        if len(set(whose)) != len(whose) or not all(said) or (ends and left and not _FOR_ALL.search(left)):
            return None  # a grade twice, or something said of nobody
        if any(re.search(rf"\b(?:{names})(?!\w)", t, re.IGNORECASE) for t in said):
            return None  # "RM300 for Executive and Manager (Director)"
        apart += len(whose) > 1
        for grade, text in zip(whose, said, strict=True):
            each.setdefault(grade, []).append(f"{name}: {text}" if name else text)
        if left:
            shared.append(f"{name}: {left}" if name and ends else fact)
    if not apart or apart * 2 < len(parts(value)):
        return None  # "Car allowance: RM900 (Manager)" among what everyone gets
    return {g: JOIN.join(each[g]) for g in grades if g in each}, JOIN.join(shared) or None
