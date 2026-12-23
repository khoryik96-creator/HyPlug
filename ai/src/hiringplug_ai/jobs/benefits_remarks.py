"""The remarks beside a benefit's value, or its values per grade
(benefits_answer.py): what a value written beside values per grade says that
they do not, and the remarks without what the value says already. A doubt
keeps the fact: said twice costs a glance, lost costs a wrong offer. Pure:
unit tested.
"""

from __future__ import annotations

import re

from .benefits_facts import numbers_in
from .benefits_parts import JOIN, label, parts, unlabelled, within, words

_GRADE_NAMED = re.compile(r"\s*\(([^()]{1,60})\)\s*$")  # "max 18 days (Executive)"
_SHARED_OUT = re.compile(r"\s*([^()]+?)\s*\(([^()]{1,120})\)\s*(?:[,/]|\band\b|$)")  # one of "A (G1), B (G2)"
_CODES = re.compile(r"\s*\([^()]*\)\s*$")  # "Manager (M1-M2)" is "Manager" in a sentence
_ALL_GRADES = re.compile(r"\b(?:all|every|each)\s+(?:grades?|staff|employees)\b", re.IGNORECASE)
_FIGURE = re.compile(r"\d+(?:[.,]\d+)*")
_NO_NAME = re.compile(  # of a value, naming no benefit: "14 to 18 days, by grade" only sums the grades up
    r"and|the|for|per|all|any|with|from|max(?:imum)?|min(?:imum)?|not|are|has|days?|weeks?|months?|years?|"
    r"hours?|annum|annually|monthly|grades?|levels?|job|depending|according|based|var(?:y|ies)|differs?|"
    r"rang(?:e|ing)|between|staff|employees?|each|every|respectively|different|values?|entitle(?:d|ment)|"
    r"receives?"
)


def named_grades(name: str, grades: list[str]) -> list[str]:
    """The grades a remark's closing "(...)" names: all of them, or the one it names or begins
    ("Manager" for "Manager (M1-M2)"); none when it names no grade, or more than one could be meant."""
    n = " ".join(name.split())
    if _ALL_GRADES.fullmatch(n) or n.lower() == "all":
        return list(grades)
    said = words(n)
    hits = [g for g in grades if g.lower() == n.lower()]
    hits = hits or [g for g in grades if said and words(g)[: len(said)] == said]
    return hits if len(hits) == 1 else []


def _without_grades(part: str, grades: list[str]) -> tuple[str, list[str]]:
    """A part without the grades it names ("Manager" for "Manager (M1-M2)"), and those grades."""
    bare, found = _ALL_GRADES.sub(" ", part), []
    for g in sorted(grades, key=len, reverse=True):  # "Senior Manager" before "Manager"
        short = _CODES.sub("", g)
        names = [re.escape(n) for n in (g, short) if n == g or len(n) >= 3]
        bare, n = re.subn(rf"(?<!\w)(?:{'|'.join(names)})(?!\w)", " ", bare, flags=re.IGNORECASE)
        found += [g] if n else []
    return bare, found


def unsaid(value: str, grades: list[str], own: dict[str, str], name: str) -> str | None:
    """The parts of a value written beside values per grade that no grade's value says (what every
    grade shares, say); None when it only sums them up ("14 days (Executive) / 18 days (Manager)").
    What is of one grade must be in that grade's own value, and keeps the name of what it is of:
    "Exam leave: not eligible (Manager)"."""
    everyone = " ; ".join(own.values())
    kept: list[str] = []
    under: str | None = None  # the benefit the parts before were of
    for part in parts(value):
        under = label(part) or under
        end = _GRADE_NAMED.search(part)
        whose = named_grades(end.group(1), grades) if end is not None else []
        rest = _GRADE_NAMED.sub(" ", part) if whose else part  # "(Manager)" for "Manager (M1-M2)"
        bare, named = _without_grades(rest, grades)  # "(E1-E3)" is no figure of the benefit
        only = {*whose, *named}
        said = own.get(next(iter(only)), "") if len(only) == 1 else everyone
        known = {*words(said), *words(name)}
        told = [w for w in words(bare) if len(w) >= 3 and not w[0].isdigit() and not _NO_NAME.fullmatch(w)]
        if numbers_in(bare) <= numbers_in(said) and all(w in known for w in told):
            continue
        of_one = len(whose) == 1 and label(part) is None and under is not None
        kept.append(f"{under}: {part}" if of_one else part)
    return JOIN.join(kept) or None


def _alike(part: str, value: str) -> bool:
    """Whether a value says a part, or the same of another figure: "max 18 days" beside "max 22 days"."""
    return within(part, value) or within(_FIGURE.sub("0", part), _FIGURE.sub("0", value))


def _of_every(part: str, value: str, grades: dict[str, str]) -> bool:
    """Whether the value, or each grade's value, says a part named for no grade: a remark is every
    grade's, so what one grade's value alone says stays for the others."""
    if within(part, value):
        return True
    own = list(grades.values())
    return any(within(part, v) for v in own) and all(_alike(part, v) for v in own)


def _of_grade(part: str, under: str | None, value: str) -> bool:
    """Whether a grade's value says a part named for it: in its words, or, with the heading it stands
    under ("AL carry forward: Executive: max 5 days"), in one of its facts."""
    if within(part, value):
        return True
    main, said = {w for w in words(under or "") if len(w) >= 4}, set(words(part))
    facts = [set(words(fact)) for fact in parts(value)]
    return bool(main and said) and any(said <= fact and main & fact for fact in facts)


def _each_said(part: str, grades: dict[str, str]) -> bool:
    """Whether a part that gives several grades theirs ("Carry forward: max 5 days (Executive), max 7 days
    (Manager)") says nothing their own values do not."""
    name, rest = label(part), unlabelled(part)
    found = list(_SHARED_OUT.finditer(rest))
    if not name or len(found) < 2 or "".join(m.group(0) for m in found) != rest:
        return False
    for m in found:
        whose = [named_grades(g, list(grades)) for g in re.split(r",|&|\band\b", m.group(2))]
        if not all(whose) or not all(_of_grade(m.group(1), name, grades[g]) for gs in whose for g in gs):
            return False
    return True


def without_repeats(
    remarks: str | None, value: str | None, by_grade: dict[str, str] | None = None
) -> str | None:
    """The remarks without the parts the value (or the grades' values) already say. A part naming its
    grade ("max 18 days (Executive)", "Executive: 14 days") goes only when that grade's own value says
    it, any other only when every grade's does, and one listed under a name ("Plan B: ...; dental 20%")
    stays with it: the value's words may be another plan's."""
    if remarks is None:
        return None
    grades = by_grade or {}
    kept: list[str] = []
    under: str | None = None  # the name the parts before were listed under
    left: str | None = None  # a heading gone with its first grade: "AL carry forward: Executive: ..."
    for part in parts(remarks):
        name, rest, heading = label(part), part, None
        whose = named_grades(name, list(grades)) if name else []
        if name and not whose and (inner := label(unlabelled(part))) is not None:
            whose = named_grades(inner, list(grades))
            heading, rest = (name, unlabelled(part)) if whose else (None, part)
        if whose:
            under = heading or under
            if all(_of_grade(unlabelled(rest), under, grades[g]) for g in whose):
                left = heading or left
                continue
            kept.append(f"{left}: {part}" if left and heading is None else part)
            left = None
            continue
        under, left = name or under, None
        if ((name or under is None) and _of_every(part, value or "", grades)) or _each_said(part, grades):
            continue
        end = _GRADE_NAMED.search(part) if grades else None
        whose = named_grades(end.group(1), list(grades)) if end is not None else []
        if end is not None and whose and all(within(part[: end.start()], grades[g]) for g in whose):
            continue
        kept.append(part)
    return JOIN.join(kept) or None
