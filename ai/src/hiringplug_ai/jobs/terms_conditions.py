"""Fees for the same salaries that differ by a condition only: exclusive or
not, retained or contingent, how many are hired, paid early
(terms_answer.py). The form takes one fee a salary, so the ordinary one is the
rate and the others go in its remarks. Rates told apart by job level or
service stay apart: which salary each is for is the recruiter's to say. Pure:
unit tested.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from decimal import Decimal
from textwrap import shorten
from typing import Any

from .terms_checks import plain

Raw = dict[str, Any]

_CONDITION = re.compile(  # not "exclusive of SST", said of any fee
    r"exclusiv(?:e|ity)\b(?!\s+of\b)|e[ck]sklusif|\bretain(?:ed|er)\b|\bcontingen(?:t|cy)\b|"
    r"\bvolume\b|\bhead\s?counts?\b|\bif\b[^.\n]{0,40}\b(?:paid|settled)\b[^.,;\n]{0,20}|"
    r"\bearl(?:y|ier)\s+(?:payment|settlement)|\b(?:paid|settled)\s+early\b|\bprompt\s+payment\b|"
    # "4 to 9 hires", "10+ placements", "the second hire"; not "Executive hires", a level
    r"\d\s*(?:\+|or more|and above|(?:-|\u2013|to)\s*\d+)?\s*"
    r"(?:hires?|placements?|candidates?|positions?|roles?)\b|"
    r"\b(?:first|second|third|next|\d+(?:st|nd|rd|th))\s+(?:hire|placement|candidate)\b",
    re.IGNORECASE,
)
_ORDINARY = re.compile(
    r"\b(?:non|not|bukan|tidak)[\s-]*(?:an\s+)?(?:exclusiv|e[ck]sklusif)|\bcontingen(?:t|cy)\b|"
    r"\b(?:standard|ordinary|normal)\b",
    re.IGNORECASE,
)


def _remarks(rate: Raw) -> str:
    said = rate.get("remarks")
    return said if isinstance(said, str) else ""


def _condition(rate: Raw) -> tuple[bool, tuple[str, ...]] | None:
    """What a rate depends on, to tell two apart by: "exclusive" and "not exclusive" are two."""
    said = tuple(m.group(0).lower() for m in _CONDITION.finditer(_remarks(rate)))
    return (_ORDINARY.search(_remarks(rate)) is not None, said) if said else None


def _ordinary(rates: list[Raw]) -> Raw:
    """The fee for one hire, not exclusive, paid as usual: said to be, or with no condition, or the first."""
    for of_kind in (lambda r: _ORDINARY.search(_remarks(r)), lambda r: not _CONDITION.search(_remarks(r))):
        found = next((r for r in rates if of_kind(r)), None)
        if found is not None:
            return found
    return rates[0]


def _short(text: str, most: int) -> str:
    return shorten(text, max(most, 1), placeholder="…")


def one_a_salary(
    rates: list[Raw],
    salaries: Callable[[Raw], object],
    fee: Callable[[Raw], Decimal | None],
    periods: Callable[[Raw, Raw, str], str],
    most: int,
) -> tuple[list[Raw], dict[int, list[str]]]:
    """The rates with fees that differ by a condition put together, in their order, and by the number of
    each such rate (from 1) the other fees now in its remarks. salaries: what a rate's salaries are,
    alike for two rates of the same; fee: a rate's fee as the document has it, or none; periods: the
    guarantee and payment of another fee that are not the main one's, in words; most: the letters a rate's
    remarks hold, shared out so that no fee is cut off."""
    groups: dict[object, list[Raw]] = {}
    for rate in rates:
        group = groups.setdefault(salaries(rate), [])
        if rate not in group:  # an AI may say one twice
            group.append(rate)
    out: list[Raw] = []
    others: dict[int, list[str]] = {}
    for group in groups.values():
        told_apart = len({_condition(r) for r in group}) == len(group)  # the same said of each is of none
        fees = [f for f in map(fee, group) if f is not None]
        if len(group) == 1 or not told_apart or len(fees) < len(group):
            out += group
            continue
        main, each = _ordinary(group), most // len(group) - 1
        lines: list[str] = []
        for r, f in zip(group, fees, strict=True):
            if r is not main:
                head = f"{plain(f)}%: "
                own = periods(r, main, f"{len(out) + 1} ({plain(f)}%)")
                said = _short(_remarks(r), each - len(head) - len(own) - 2) if _remarks(r) else ""
                lines.append((head + "; ".join(filter(None, [said, own]))).rstrip())
        said = _remarks(main) if len(_remarks(main)) <= each else _short(_remarks(main), each)
        out.append({**main, "remarks": "\n".join(filter(None, [said, *lines]))})
        others[len(out)] = [line.partition(":")[0] for line in lines]
    return out, others
