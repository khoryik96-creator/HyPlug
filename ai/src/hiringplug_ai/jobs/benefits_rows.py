"""Facts the AI put in the wrong row of the benefits form, moved to their own
(benefits_answer.py): dental or optical cover left under medical when the
form has a row for it, a statutory contribution under medical, annual leave
under the other leave. Which rows a form has is the agency's own choice
(Settings), so a row is known by its label; a form without one keeps the
fact where it is. A fact whose own row already says it goes from the wrong
row only. Pure: unit tested.
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Any

from .benefits_facts import numbers_in
from .benefits_parts import JOIN, joined, label, parts, within, words

if TYPE_CHECKING:
    from ..contracts import CompanyBenefitsTemplateItem

_I = re.IGNORECASE
_DENTAL = re.compile(
    r"\b(?:dental|dentist|optical|vision|spectacles|eye\s?(?:care|wear)|pergigian|cermin mata)\b", _I
)
_COVER = re.compile(  # a cover dental or optical is only part of
    r"\b(?:outpatient|out-patient|clinics?|specialist|hospital\w*|surg\w*|life|accident|insurance|medical|"
    r"medicine|physio\w*|maternity|GP)\b",
    _I,
)
_STATUTORY = re.compile(
    r"\b(?:EPF|KWSP|SOCSO|PERKESO|EIS|CPF|401\s?\(?k\)?|provident fund|pension|retirement)\b", _I
)
_ANNUAL = re.compile(
    r"(?:paid\s+)?(?:annual\s+(?:leave|vacation)|vacation(?:\s+(?:leave|time|days))?|paid\s+time\s+off|PTO|"
    r"cuti\s+(?:tahunan|rehat))\b",
    _I,
)
_ACCOUNT = re.compile(
    r"\b(?:spending account|flexi\w*[- ]\w*[- ]?(?:benefits?|dollars?|points?|account)|wallet)\b", _I
)
_TOO = (  # "medical, dental and vision cover": dental and vision have a row of their own
    r"(?:dental|optical|vision|eye\s?care|spectacles|pergigian|optik\w*)(?:\s+(?:care|insurance))?"
)
_AND_TOO = re.compile(rf"(?:\s*(?:,\s*(?:and\s+)?|/|&|\band\b|\bdan\b)\s*{_TOO}\b)+(?!\s*:)", _I)
_TOO_AND = re.compile(
    rf"\b(?:{_TOO}\s*(?:,|/|&|\band\b|\bdan\b)\s*)+(?=\w*\s?(?:medical|health|hospital))", _I
)
_MEDICAL = re.compile(r"\b(?:medical|health\w*|perubatan|outpatient|hospital\w*)\b", _I)
_HOURS = re.compile(r"\b(?:hours?|day weeks?|day work\w*|shifts?|overtime)\b", _I)
_OTHER_LEAVE = re.compile(
    r"(?:paid\s+|unpaid\s+)?(?:unpaid|sick|medical|hospitali[sz]ation|maternity|paternity|parental|childcare|"
    r"marriage|compassionate|bereavement|birthday|study|exam|sabbatical|volunteer|replacement|"
    r"(?:public\s+)?holidays?)\b",
    _I,
)
_HEAD = 60  # how far into a fact its name stands
_DENIED = r"(?:\bno\b|\bnot\b|\bnever\b|\bwithout\b|\bwaived?\b|n't\b|\btidak\b|\btiada\b|\btanpa\b|\bnone\b)"


def denied(step: str, text: str) -> bool:
    """Whether the text says a hiring step is not done: a "no" beside its name."""
    names = [w for w in words(step) if len(w) >= 5 and w not in ("check", "process", "highest")] or words(
        step
    )
    named = rf"\b(?:{'|'.join(re.escape(n) for n in names)})"
    return bool(re.search(rf"{_DENIED}[^.;\n]{{0,60}}{named}|{named}[^.;\n]{{0,60}}{_DENIED}", text, _I))


def _row(items: list[CompanyBenefitsTemplateItem], says: str, never: str = r"(?!)") -> str | None:
    """The one item whose label says this."""
    keys = [i.key for i in items if re.search(says, i.label, _I) and not re.search(never, i.label, _I)]
    return keys[0] if len(keys) == 1 else None


def _name(part: str) -> str:
    return label(part) or part[:_HEAD]


def _dental(part: str) -> bool:
    return bool(_DENTAL.search(_name(part))) and not _COVER.search(_name(part))


def _statutory(part: str) -> bool:
    return bool(_STATUTORY.search(_name(part))) and not _COVER.search(part)


def _annual(part: str) -> bool:
    return bool(_ANNUAL.match(part))


def _account(part: str) -> bool:
    """A yearly sum to spend on several things, dental and optical among them."""
    return bool(_ACCOUNT.search(label(part) or ""))


def _alone(text: str | None) -> str | None:
    """The medical row's text without "and dental" beside a cover, once dental has its own row."""
    if not text:
        return text
    out = []
    for part in parts(text):
        if _MEDICAL.search(part) and not numbers_in(part):
            part = _TOO_AND.sub("", _AND_TOO.sub("", part))  # noqa: PLW2901 - the part, tidied
        out.append(part.strip(" ,"))
    return JOIN.join(p for p in out if p) or None


def _covers_said(special: dict[str, Any], own: list[dict[str, Any]]) -> None:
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


def _other_leave(part: str) -> bool:
    return bool(_OTHER_LEAVE.match(part))


def _taken(text: str | None, is_it: Any) -> tuple[str | None, list[str]]:
    """The text without the facts that are of the other row, and those facts."""
    if not text:
        return text, []
    all_parts = parts(text)
    moved = [p for p in all_parts if is_it(p)]
    if not moved:
        return text, []
    return JOIN.join(p for p in all_parts if p not in moved) or None, moved


def _says(row: dict[str, Any], fact: str) -> bool:
    """Whether a row already gives a fact: in its words, or with every figure of it."""
    said = [row["value"] or "", row["remarks"] or "", *(x["value"] for x in row.get("byGrade", []))]
    if any(within(fact, s) for s in said if s):
        return True
    figures = numbers_in(fact)
    return bool(figures) and figures <= {n for s in said for n in numbers_in(s)}


def _move(found: dict[str, dict[str, Any]], a: str | None, b: str | None, is_it: Any, *, empty: bool) -> None:
    """The facts of row b written in row a, moved there (empty: only into a row the AI left empty)."""
    if a is None or b is None or a not in found or (empty and b in found):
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
    for field in ("value", "remarks"):
        left, moved = _taken(row[field], is_it)
        if not moved:
            continue
        row[field] = left
        if b not in found:
            found[b] = {"key": b, "value": JOIN.join(moved), "remarks": None}
            continue
        new = [m for m in moved if not _says(found[b], m)]
        if new:
            at = "value" if field == "value" and not found[b].get("byGrade") else "remarks"
            found[b][at] = joined([found[b][at] or "", *new])


def _said_once(found: dict[str, dict[str, Any]], mode: str | None, hours: str | None) -> None:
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


def in_their_rows(
    benefits: list[dict[str, Any]], items: list[CompanyBenefitsTemplateItem]
) -> list[dict[str, Any]]:
    """The benefits with each fact in the row that is its own."""
    found = {b["key"]: b for b in benefits}
    medical = _row(items, r"medical|insurance", r"dental|optical")
    special = _row(items, r"special|other benefit|perks")
    dental = _row(items, r"dental|optical")
    _move(found, medical, dental, _dental, empty=False)
    _move(found, special, dental, _dental, empty=False)
    _move(found, medical, special, _statutory, empty=False)
    if dental in found:
        _move(found, dental, special, _account, empty=False)
        if medical in found:
            row = found[medical]
            row["value"], row["remarks"] = _alone(row["value"]), _alone(row["remarks"])
            if special in found:
                _covers_said(found[special], [found[medical], found[dental]])
    annual, other = _row(items, r"annual leave"), _row(items, r"\bleave\b", r"annual")
    _move(found, other, annual, _annual, empty=True)
    _move(found, annual, other, _other_leave, empty=False)
    _said_once(found, _row(items, r"work mode|work arrangement"), _row(items, r"working hours|hours"))
    order = [b["key"] for b in benefits]
    order += [i.key for i in items if i.key in found and i.key not in order]
    return [found[k] for k in order if found[k]["value"] or found[k]["remarks"] or found[k].get("byGrade")]
