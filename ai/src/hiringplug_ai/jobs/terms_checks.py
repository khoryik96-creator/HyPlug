"""What the recruiter is told to check of a client's terms as Bola read them
(terms_answer.py): figures the document does not have, what it does not say,
rates the form cannot tell apart, a fee the form works out another way, and
percentages in the document that nothing read has. Pure: unit tested.
"""

from __future__ import annotations

import re
from decimal import Decimal
from itertools import pairwise
from typing import Any

from .terms_figures import percentages

Tier = dict[str, Any]
GUARANTEE, PAYMENT = "The guarantee", "The payment period"
AT_ONCE = re.compile(  # nothing to count: payment falls due with the invoice
    r"\b(?:up)?on\s+(?:presentation|receipt|demand|invoice|issuance)\b|\bimmediate(?:ly)?\b|"
    r"\bserta[- ]merta\b|\bdengan segera\b",
    re.IGNORECASE,
)
_EACH = 3  # percentages nothing read has: the first three are told with their sentence, the rest in one line
_NEVER_A_FEE = {Decimal(0), Decimal(100)}  # "100% refund", "week 9 or more: 0%"
_AROUND = 90  # how much of the text beside a figure is shown, at most
_SENTENCE_END = re.compile(r"[.;]\s+|\n")

NOT_THERE = "{what} of rate {n}: Bola read {figure}, which the document does not say, so it was left empty"
NO_FEE = (
    "No fee percentage was found for rate {n}: fill it in, or say how the fee is worked out in its remarks"
)
NO_GUARANTEE = (
    "The document does not say how long the guarantee (replacement period) is, that Bola could find"
)
NO_PAYMENT = "The document does not say how many days the client has to pay, that Bola could find"
SOME_HAVE = (
    "{what} was found for some of the rates only: fill it in for {which}, or leave it empty if there is none"
)
TOO_LONG = "{what} of rate {n} is {figure}, more than the form's {most} days: it is in the remarks instead"
BY_LEVEL = (
    "The rates are by level, not by salary. The form tells rates apart by salary: give each level its "
    "salary range before you save, or keep one rate and put the others in its remarks"
)
SAME_SALARIES = (
    "Rates {which} are for the same salaries, and the form takes one rate a salary: keep one, and put "
    "{others} in its remarks"
)
OTHER_FEES = (
    "Rate {n}: the document has another fee for the same salaries ({fees}). The form takes one, so it is in "
    "the rate's remarks"
)
REFUND_SCALE = "The guarantee was taken from the document's refund scale, which ends at {end}: check it"
GAP = "No rate is for salaries from {low} to below {high}: the document leaves them out"
BY_SLICE = (
    "Each percentage is charged on its own part of the salary only. The form takes one percentage of the "
    "whole salary, so work out each placement's fee by the document"
)
BY_MONTH = "The document gives monthly salaries: the form's are yearly, so each was multiplied by 12"
EDGE = (
    "“Up to” {figure}: in the form a salary of exactly that much falls in the next rate, so make it 1 more "
    "if it matters"
)
NOT_PLACED = "{percent}% in “{around}” is in none of what was read"
NOT_PLACED_MANY = "So are {percents}: see in the document whether one is another fee"
NO_DATE = "Signed on: Bola read {when}, which the document does not say, so it was left empty"
MORE = "And {n} more to check: go through every rate with the document"
TWO_WAYS = "Signed on: the document's date can be read two ways round: check the day and the month ({when})"


def money(n: Decimal, currency: str | None) -> str:
    sign = "" if currency is None else "RM " if currency == "MYR" else f"{currency} "
    return f"{sign}{n.normalize():,f}"


def plain(n: Decimal) -> str:
    """The amount as the contract's DecimalAmount: no exponent, at most two decimals."""
    return f"{n.quantize(Decimal('0.01')).normalize():f}"


def _limits(t: Tier) -> tuple[Decimal, Decimal]:
    low, below = t["salaryFrom"], t["salaryBelow"]
    return Decimal(low or 0), Decimal("Infinity") if below is None else Decimal(below)


def _and(items: list[str]) -> str:
    return " and ".join(", ".join(items).rsplit(", ", 1))


def _same_salaries(tiers: list[Tier]) -> list[list[int]]:
    """The rates that share salaries, together, by their numbers."""
    groups: list[list[int]] = []
    ends = Decimal(0)
    for n, t in sorted(enumerate(tiers, 1), key=lambda of: _limits(of[1])):
        low, below = _limits(t)
        if groups and low < ends:
            groups[-1].append(n)
            ends = max(ends, below)
        else:
            groups.append([n])
            ends = below
    return [sorted(group) for group in groups if len(group) > 1]


def told(
    tiers: list[Tier], *, by_slice: bool, currency: str | None, in_remarks: frozenset[tuple[str, int]]
) -> list[str]:
    """What the rates lack, and what the form cannot hold of them; in_remarks: the periods put in a rate's
    remarks (TOO_LONG)."""
    out = [NO_FEE.format(n=n) for n, t in enumerate(tiers, 1) if t["feePercent"] is None]
    for key, none, what in (
        ("guaranteeDays", NO_GUARANTEE, GUARANTEE),
        ("paymentTermsDays", NO_PAYMENT, PAYMENT),
    ):
        without = [n for n, t in enumerate(tiers, 1) if t[key] is None and (what, n) not in in_remarks]
        if tiers and len(without) == len(tiers):
            out.append(none)
        elif without:
            out.append(SOME_HAVE.format(what=what, which="rate " + _and([str(n) for n in without])))
    if by_slice and len(tiers) > 1:
        out.append(BY_SLICE)
    if len([t for t in tiers if t["salaryFrom"] is None and t["salaryBelow"] is None]) > 1:
        out.append(BY_LEVEL)
        return out
    for group in _same_salaries(tiers):  # a line each, not one for each two of them
        others = "the other" if len(group) == 2 else "the others"
        out.append(SAME_SALARIES.format(which=_and([str(n) for n in group]), others=others))
    for one, other in pairwise(tiers):
        ends, starts = _limits(one)[1], _limits(other)[0]
        if ends < starts:
            out.append(GAP.format(low=money(ends, currency), high=money(starts, currency)))
    return out


def not_placed(text: str, tiers: list[Tier], notes: str | None) -> list[str]:
    """The document's percentages that nothing read has."""
    said = "\n".join([notes or "", *(t["remarks"] or "" for t in tiers)])
    placed = {p for p, _ in percentages(said)} | {Decimal(t["feePercent"]) for t in tiers if t["feePercent"]}
    left: dict[Decimal, int] = {}  # each once, where it first stands
    for percent, at in percentages(text):
        if percent not in placed | _NEVER_A_FEE:
            left.setdefault(percent, at)
    out = [NOT_PLACED.format(percent=plain(p), around=_sentence(text, at)) for p, at in left.items()]
    if len(out) > _EACH + 1:
        out[_EACH:] = [NOT_PLACED_MANY.format(percents=_and([f"{plain(p)}%" for p in list(left)[_EACH:]]))]
    return out


def _sentence(text: str, at: int) -> str:
    """The sentence or line a figure stands in, by whole words, for the recruiter to find it by."""
    before, after = text[max(0, at - _AROUND) : at], text[at : at + _AROUND]
    starts = [m.end() for m in _SENTENCE_END.finditer(before)]
    if starts:
        before = before[starts[-1] :]
    elif at > _AROUND:
        before = before.partition(" ")[2]
    end = _SENTENCE_END.search(after)
    if end:
        after = after[: end.end()]
    elif at + _AROUND < len(text):
        after = after.rpartition(" ")[0] or after
    return " ".join((before + after).split()).rstrip(".;")
