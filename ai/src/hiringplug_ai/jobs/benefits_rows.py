"""Facts the AI put in the wrong row of the benefits form, moved to their own
(benefits_answer.py): dental or optical cover left under medical when the
form has a row for it, a statutory contribution under medical, annual leave
under the other leave, flexible hours under the work mode. What a fact is of
is known by its name (benefits_kinds.py), and by the item the AI itself said
it saw it in ("seen"). Which rows a form has is the agency's own choice
(Settings), so a row is known by its label; a form without one keeps the
fact where it is. A fact whose own row already says it goes from the wrong
row only. Pure: unit tested.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import TYPE_CHECKING, Any

from . import benefits_kinds as kinds
from .benefits_facts import numbers_in
from .benefits_names import at_home, named_in, names_in
from .benefits_parts import JOIN, joined, label, parts, within, words

if TYPE_CHECKING:
    from ..contracts import CompanyBenefitsTemplateItem

_I = re.IGNORECASE
Benefit = dict[str, Any]
IsIt = Callable[[str], bool]
_TOO = (  # "medical, dental and vision cover": dental and vision have a row of their own
    r"(?:group\s+)?(?:dental|optical|vision|eye\s?care|spectacles|pergigian|optik\w*)(?:\s+(?:care|insurance))?"
)
_AND_TOO = re.compile(rf"(?:\s*(?:,\s*(?:and\s+)?|/|&|\band\b|\bdan\b)\s*{_TOO}\b)+(?!\s*:)", _I)
_TOO_AND = re.compile(
    rf"\b(?:{_TOO}\s*(?:,|/|&|\band\b|\bdan\b)\s*)+(?=\w*\s?(?:medical|health|hospital))", _I
)
_MEDICAL = re.compile(r"\b(?:medical|health\w*|perubatan|outpatient|hospital\w*)\b", _I)
_MEDICAL_AND = re.compile(  # "Medical and dental cover for the family": dental cover for the family
    rf"^(?:[\w-]+\s+){{0,2}}?(?:medical|health\w*|perubatan|outpatient|hospital\w*)\s*"
    rf"(?:,|/|&|\band\b|\bdan\b)\s*(?=(?:and\s+)?{_TOO}\b)",
    _I,
)
_DENTAL = re.compile(rf"\b{_TOO}\b", _I)
_ENDS_MEDICAL = re.compile(r"\b(?:medical|health\w*|perubatan|hospital\w*)$", _I)
_HOURS = re.compile(r"\b(?:hours?|day weeks?|day work\w*|shifts?|overtime)\b", _I)
_TIER = re.compile(  # a step of a scale: "RM 3,001 to RM 6,000: RM 40", "above 5 years: 22 days"
    r"(?:[A-Z]{0,3}[$\u20ac\u00a3\u00a5\u20b9]?\s?\d[^:;]*:|(?:below|above|over|under|up to|from|between|"
    r"less than|more than|exceeding|after|next|first)\b)",
    _I,
)
_COLON = re.compile(r":\s")
_SENTENCE = re.compile(r"(?<=[\w)%])\.\s+(?=[A-Z])")
_MORE = re.compile(r"[a-z][^;]*\d")  # "children RM 100 each", after "Incentive: spouse: RM 200"
_LISTS = 2  # "Incentive: Clerks: RM 200"
_ANY_BENEFIT = re.compile(
    r"cover|leave|allowance|benefits?|insurance|plans?|claims?|treatment|limits?|scheme"
)


def _row(items: list[CompanyBenefitsTemplateItem], says: str, never: str = r"(?!)") -> str | None:
    """The one item whose label says this."""
    keys = [i.key for i in items if re.search(says, i.label, _I) and not re.search(never, i.label, _I)]
    return keys[0] if len(keys) == 1 else None


def _shared(m: re.Match[str]) -> str:
    """What stays of "Private health, dental and vision insurance" beside the health: its "insurance"."""
    shared = m.group(0).lower().endswith("insurance") and _ENDS_MEDICAL.search(m.string[: m.start()])
    return " insurance" if shared else ""


def _alone(text: str | None) -> str | None:
    """The medical row's text without "and dental" beside a cover, once dental has its own row."""
    if not text:
        return text
    out = []
    for part in parts(text):
        if _MEDICAL.search(part) and not numbers_in(part):
            part = _TOO_AND.sub("", _AND_TOO.sub(_shared, part))  # noqa: PLW2901 - the part, tidied
        out.append(part.strip(" ,"))
    return JOIN.join(p for p in out if p) or None


def _dental_beside(text: str | None) -> list[str]:
    """Dental and optical named beside another cover with no figure of their own, as a row of theirs says
    them: "Medical and dental cover for the family" is dental cover for the family too."""
    out: list[str] = []
    for part in parts(text or ""):
        if numbers_in(part) or not (_AND_TOO.search(part) or _TOO_AND.search(part)):
            continue
        rest = _MEDICAL_AND.sub("", part)
        name = kinds.name_of(rest)
        named = [w for w in re.split(r",|/|&|\band\b|\bdan\b", name) if w.strip()]
        whole = name == kinds.name_of(rest.split(",")[0]) or all(_DENTAL.search(w) for w in named)
        if rest == part or not whole or not kinds.dental(rest):
            rest = JOIN.join(m.group(0).strip() for m in _DENTAL.finditer(part))
        out += [p[:1].upper() + p[1:] for p in parts(rest)]
    return out


def _medical_beside(part: str) -> bool:
    """Whether a part gives a medical cover with dental or optical beside it, and no figure."""
    beside = _AND_TOO.search(part) or _TOO_AND.search(part)
    return bool(_MEDICAL.search(part) and beside) and not numbers_in(part) and not kinds.account(part)


def _covers_said(special: Benefit, own: list[Benefit]) -> None:
    """Takes "medical and dental fees" out of the special row when the rows for them say it all."""
    said = {w for row in own for field in ("value", "remarks") for w in words(row[field] or "")}
    for field in ("value", "remarks"):
        kept = [
            p
            for p in parts(special[field] or "")
            if numbers_in(p)
            or not (_MEDICAL.search(p) and _DENTAL.search(p))
            or not {w for w in words(p) if len(w) >= 4} <= said
        ]
        special[field] = JOIN.join(kept) or None


def _under(part: str, heading: str) -> bool:
    """Whether a part goes on from a moved one: a step of its scale, or, under a heading with a list of
    its own ("Incentive: Clerks: RM 200; Managers: RM 500"), a line that names no benefit."""
    if names_in(kinds.name_of(part)):
        return False
    lists = _colons(heading) >= _LISTS
    return bool(_TIER.match(part)) or (lists and (_colons(part) >= 1 or bool(_MORE.match(part))))


def _colons(part: str) -> int:
    """How many names a part starts with, a scale's own among them, however long they are."""
    return len(_COLON.findall(re.sub(r"\([^()]*\)", "", part)))


def _sentences(part: str, is_it: IsIt) -> list[str]:
    """A part of several sentences apart, when one of them is of the other row and the part is not:
    "Group Dental. Company-paid term life: RM 50,000"."""
    said = _SENTENCE.split(part)
    return said if len(said) > 1 and not is_it(part) and any(is_it(s) for s in said) else [part]


def _taken(text: str | None, is_it: IsIt) -> tuple[str | None, list[str]]:
    """The text without the facts that are of the other row, and those facts, a scale with its steps."""
    if not text:
        return text, []
    left: list[str] = []
    moved: list[str] = []
    heading: str | None = None  # the moved fact the next ones may be steps of
    for part in (s for p in parts(text) for s in _sentences(p, is_it)):
        if is_it(part):
            heading = part if _colons(part) else None
        elif heading is None or not _under(part, heading):
            heading = None
            left.append(part)
            continue
        moved.append(part)
    return (JOIN.join(left) or None, moved) if moved else (text, [])


def _named(fact: str) -> set[str]:
    """The words of a fact's own name: "replacement" of "Replacement leave: 1 day"."""
    said = [w for w in words(label(fact) or fact) if len(w) >= 3 and not w[0].isdigit()]
    return {w for w in said if not _ANY_BENEFIT.fullmatch(w)} or set(said)


def _says(row: Benefit, fact: str) -> bool:
    """Whether a row already gives a fact: in its words, or with every figure of it in one that has its
    name, or no name at all. "Dental: RM 300" does not say "Optical: RM 300"."""
    said = [row["value"] or "", row["remarks"] or "", *(x["value"] for x in row.get("byGrade", []))]
    if any(within(fact, s) for s in said if s):
        return True
    figures, name = numbers_in(fact), _named(fact)
    return bool(figures) and any(
        figures <= numbers_in(p) and (name <= set(words(p)) or not re.search(r"[^\W\d_]{4}", p))
        for s in said
        for p in parts(s)
    )


def _move(
    found: dict[str, Benefit], a: str | None, b: str | None, is_it: IsIt, *, empty: bool = False
) -> None:
    """The facts of row b written in row a, moved there (empty: only into a row the AI left empty)."""
    if a is None or b is None or a == b or a not in found or (empty and b in found):
        return
    row = found[a]
    by_grade = [(x, *_taken(x["value"], is_it)) for x in row.get("byGrade", [])]
    if b not in found and any(moved for _, _, moved in by_grade):
        its_own = [{"grade": x["grade"], "value": JOIN.join(moved)} for x, _, moved in by_grade if moved]
        found[b] = {"key": b, "value": None, "remarks": None, "byGrade": its_own}
    for x, left, moved in by_grade:
        if moved and all(_says(found[b], m) for m in moved):
            x["value"] = left or ""
    if by_grade:
        row["byGrade"] = [x for x, _, _ in by_grade if x["value"]]
        if not row["byGrade"]:
            del row["byGrade"]
    had = row["value"]
    for field in ("value", "remarks"):
        left, moved = _taken(row[field], is_it)
        if field == "remarks" and had and not row["value"] and not row.get("byGrade"):  # its conditions too
            stay = [p for p in parts(left or "") if names_in(p)]
            moved = [p for p in parts(row[field] or "") if p not in stay]
            left = JOIN.join(stay) or None
        if not moved:
            continue
        row[field] = left
        if b not in found:
            found[b] = {"key": b, "value": JOIN.join(moved), "remarks": None}
            continue
        new = [m for m in moved if not _says(found[b], m)]
        if new:
            at = "value" if field == "value" and not found[b].get("byGrade") else "remarks"
            found[b][at] = JOIN.join([*([found[b][at]] if found[b][at] else []), *new])


def _said_once(found: dict[str, Benefit], mode: str | None, hours: str | None) -> None:
    """A four-day week written under both the work mode and the working hours, under the hours alone."""
    if mode not in found or hours not in found or mode is None or hours is None:
        return
    for field in ("value", "remarks"):
        text = found[hours][field] or ""
        kept = [p for p in parts(found[mode][field] or "") if not within(p, text) or not _HOURS.search(p)]
        found[mode][field] = JOIN.join(kept) or None
    if not found[mode]["value"] and not found[mode].get("byGrade"):  # conditions of what it no longer says
        kept = [
            p for p in parts(found[mode]["remarks"] or "") if not within(p, found[hours]["remarks"] or "")
        ]
        found[mode]["remarks"] = JOIN.join(kept) or None


def _as_seen(
    found: dict[str, Benefit], seen: dict[str, Any], items: list[CompanyBenefitsTemplateItem]
) -> None:
    """A benefit the AI saw as one item's and then wrote in another's goes where it said, unless it
    stands in the row that bears its name."""
    labels = {i.key: i.label for i in items}
    for name, key in seen.items():
        if not isinstance(key, str) or key not in labels:
            continue
        if key in found and named_in(name, " ; ".join(texts_of(found[key]))):
            continue
        same = {n for n, k in seen.items() if k == key}

        def its(part: str, name: str = name, same: set[str] = same) -> bool:
            says = names_in(kinds.name_of(part))
            return name in says and all(n in same for n in says)

        for a in [k for k in found if k != key and not at_home(name, labels.get(k, ""))]:
            _move(found, a, key, its)


def texts_of(row: Benefit) -> list[str]:
    said = [row["value"], row["remarks"], *(x["value"] for x in row.get("byGrade", []))]
    return [t for t in said if t]


def pay_apart(benefits: list[Benefit], items: list[CompanyBenefitsTemplateItem]) -> list[str]:
    """Takes the job's pay out of the benefits: it is none, and is shown with what is not placed. Under the
    working hours and the work mode any pay is, elsewhere what is called so ("Pay averages RM 900 a week")."""
    out: list[str] = []
    keys = {i.key for i in items if re.search(r"hours|work mode|work arrangement", i.label, _I)}
    for b in benefits:
        is_pay = kinds.pay if b["key"] in keys else kinds.job_pay
        for field in ("value", "remarks"):
            said = parts(b[field] or "")
            if any(is_pay(p) for p in said):
                out += [p for p in said if is_pay(p)]
                b[field] = JOIN.join(p for p in said if not is_pay(p)) or None
    return out


def in_their_rows(
    benefits: list[Benefit], items: list[CompanyBenefitsTemplateItem], seen: dict[str, Any] | None = None
) -> list[Benefit]:
    """The benefits with each fact in the row that is its own."""
    found = {b["key"]: b for b in benefits}
    medical = _row(items, r"medical|insurance", r"dental|optical")
    special = _row(items, r"special|other benefit|perks")
    dental = _row(items, r"dental|optical")
    annual, other = _row(items, r"annual leave"), _row(items, r"\bleave\b", r"annual")
    mode, hours = _row(items, r"work mode|work arrangement"), _row(items, r"working hours|hours")
    _move(found, medical, dental, kinds.dental)
    _move(found, special, dental, kinds.dental)
    _move(found, medical, special, kinds.statutory)
    _move(found, medical, special, kinds.for_pets)
    if medical in found and dental is not None and dental not in found:
        beside = [p for t in (found[medical]["value"], found[medical]["remarks"]) for p in _dental_beside(t)]
        if beside:
            found[dental] = {"key": dental, "value": joined(beside), "remarks": None}
    if medical is not None and medical not in found and dental in found:
        beside = [p for p in parts(found[dental]["value"] or "") if _medical_beside(p)]
        if beside:  # "Private health, dental and vision insurance", written under dental alone
            found[medical] = {"key": medical, "value": _alone(JOIN.join(beside)), "remarks": None}
            own = [d for p in parts(found[dental]["value"]) for d in (_dental_beside(p) or [p])]
            found[dental]["value"] = joined(own)
    if dental in found:
        _move(found, dental, special, kinds.account)
        _move(found, dental, medical, kinds.staff_cover)
    if dental in found and medical in found:
        row = found[medical]
        row["value"], row["remarks"] = _alone(row["value"]), _alone(row["remarks"])
        if special in found:
            _covers_said(found[special], [found[medical], found[dental]])
    _move(found, other, annual, kinds.annual, empty=True)
    _move(found, annual, other, kinds.other_leave)
    _move(found, other, medical, kinds.paid_by_cover)
    _move(found, other, special, kinds.incentive)
    _move(found, mode, hours, kinds.flexible_hours)
    _move(found, hours, special, kinds.allowance)
    _move(found, mode, special, kinds.allowance)
    _as_seen(found, seen or {}, items)
    _said_once(found, mode, hours)
    order = [b["key"] for b in benefits]
    order += [i.key for i in items if i.key in found and i.key not in order]
    return [found[k] for k in order if texts_of(found[k])]
