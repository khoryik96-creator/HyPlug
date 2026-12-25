"""Fees for the same salaries that differ by a condition only: exclusive or
not, how many are hired, paid early (terms_answer.py). The form takes one fee
a salary, so the ordinary one is the rate and the others go in its remarks.
Rates told apart by job level or service stay apart: which salary each is for
is the recruiter's to say. Pure: unit tested.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from decimal import Decimal
from typing import Any

Raw = dict[str, Any]

_CONDITION = re.compile(
    r"exclusiv|e[ck]sklusif|\bvolume\b|\bhead\s?counts?\b|\bpaid\b|\bearl(?:y|ier)\b|\bprompt\b|"
    # "4 to 9 hires", "10+ placements", "the second hire"; not "Executive hires", a level
    r"\d\s*(?:\+|or more|and above|(?:-|\u2013|to)\s*\d+)?\s*"
    r"(?:hires?|placements?|candidates?|positions?|roles?)\b|"
    r"\b(?:first|second|third|next|\d+(?:st|nd|rd|th))\s+(?:hire|placement|candidate)\b",
    re.IGNORECASE,
)
_ORDINARY = re.compile(
    r"\b(?:non|not|bukan|tidak)[\s-]*(?:an\s+)?(?:exclusiv|e[ck]sklusif)|\b(?:standard|ordinary|normal)\b",
    re.IGNORECASE,
)


def _remarks(rate: Raw) -> str:
    said = rate.get("remarks")
    return said if isinstance(said, str) else ""


def _ordinary(rates: list[Raw]) -> Raw:
    """The fee for one hire, not exclusive, paid as usual: said to be, or with no condition, or the first."""
    for of_kind in (lambda r: _ORDINARY.search(_remarks(r)), lambda r: not _CONDITION.search(_remarks(r))):
        found = next((r for r in rates if of_kind(r)), None)
        if found is not None:
            return found
    return rates[0]


def one_a_salary(
    rates: list[Raw], salaries: Callable[[Raw], object], fee: Callable[[Raw], Decimal | None]
) -> tuple[list[Raw], dict[int, list[str]]]:
    """The rates with fees that differ by a condition put together, in their order, and by the number of
    each such rate (from 1) the other fees now in its remarks. salaries: what a rate's salaries are,
    alike for two rates of the same; fee: a rate's fee as the document has it, or none."""
    groups: dict[object, list[Raw]] = {}
    for rate in rates:
        groups.setdefault(salaries(rate), []).append(rate)
    out: list[Raw] = []
    others: dict[int, list[str]] = {}
    for group in groups.values():
        under = [r for r in group if _CONDITION.search(_remarks(r))]
        fees = [fee(r) for r in group]
        if len(group) == 1 or len(under) < len(group) - 1 or None in fees:
            out += group
            continue
        main = _ordinary(group)
        rest = [f"{f:f}%: {_remarks(r)}" for r, f in zip(group, fees, strict=True) if r is not main]
        out.append({**main, "remarks": "\n".join(filter(None, [_remarks(main), *rest]))})
        others[len(out)] = [line.partition(":")[0] for line in rest]
    return out, others
