"""The AI's reading of a client's terms (read_terms.py) as the contract has it,
checked against the document in code. The form's rates run from a salary up
to, not including, another, a month is 30 days: that arithmetic is done here,
never by the AI. A figure the document does not have is left empty, and the
recruiter is told ("Check these"), as they are of a percentage in the
document that nothing read has. Pure: unit tested.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import Any

from .terms_figures import dates, numbers, percentages, two_ways

MAX_RATES = 20
MAX_CHECKS = 12
REMARKS_MAX = 500
NOTES_MAX = 2000
MOST_DAYS = 365
MONTHS = Decimal(12)
_DAYS = {"day": 1, "week": 7, "month": 30}
_CURRENCY = re.compile(r"^[A-Z]{3}$")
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
BY_LEVEL = (
    "The rates are by job level, not by salary. The form tells rates apart by salary: give each level its "
    "salary range before you save, or keep one rate and put the others in its remarks"
)
BY_MONTH = "The document gives monthly salaries: the form's are yearly, so each was multiplied by 12"
EDGE = (
    "“Up to” {figure}: in the form a salary of exactly that much falls in the next rate, so make it 1 more "
    "if it matters"
)
NOT_PLACED = "{percent}% in “{around}” is in none of what was read"
NO_DATE = "Signed on: Bola read {when}, which the document does not say, so it was left empty"
TWO_WAYS = "Signed on: the document's date can be read two ways round: check the day and the month ({when})"


@dataclass
class _Rate:
    low: Decimal | None
    high: Decimal | None  # as the document says it: the last salary of the band
    fee: Decimal | None
    guarantee: int | None
    payment: int | None
    remarks: str | None


@dataclass
class Read:
    """What was read, as the contract's CompanyTermsReadJob has it."""

    tiers: list[dict[str, Any]] = field(default_factory=list)
    currency: str | None = None
    signed: date | None = None
    notes: str | None = None
    checks: list[str] = field(default_factory=list)

    def anything(self) -> bool:
        return bool(self.tiers or self.signed or self.notes)


def _number(v: object) -> Decimal | None:
    """A figure as the AI may write it: 20, "20%", "RM 60,000", "60K"."""
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, int | float):
        n = Decimal(str(v))
    else:
        found = re.search(r"\d[\d,]*(?:\.\d+)?", str(v))
        if not found:
            return None
        n = Decimal(found.group().replace(",", ""))
        if re.match(r"\s?k\b", str(v)[found.end() :], re.IGNORECASE):
            n *= 1000
    return n if n.is_finite() and n >= 0 else None


def _text(v: object, most: int) -> str | None:
    if isinstance(v, list):  # notes given as a list of lines
        v = "\n".join(str(x) for x in v if x)
    if not isinstance(v, str):
        return None
    lines = [" ".join(line.split()) for line in v.splitlines()]
    out = "\n".join(line for line in lines if line).strip()
    if len(out) > most:
        out = out[: most - 1].rstrip() + "…"
    return out or None


def _money(n: Decimal, currency: str | None) -> str:
    return f"{'RM' if currency in (None, 'MYR') else currency} {n.normalize():,f}"


def _plain(n: Decimal) -> str:
    """The amount as the contract's DecimalAmount: no exponent, at most two decimals."""
    return f"{n.quantize(Decimal('0.01')).normalize():f}"


class _Checker:
    def __init__(self, text: str, currency: str | None) -> None:
        self.said = numbers(text)
        self.currency = currency
        self.checks: list[str] = []

    def tell(self, line: str) -> None:
        if line not in self.checks:
            self.checks.append(line)

    def kept(self, v: Decimal | None, n: int, what: str, shown: str) -> Decimal | None:
        """The figure, when the document says it; else none, and the recruiter is told."""
        if v is None or v in self.said:
            return v
        self.tell(NOT_THERE.format(what=what, n=n, figure=shown))
        return None

    def days(self, v: object, n: int, what: str) -> int | None:
        if not isinstance(v, dict):
            return None
        count = _number(v.get("count"))
        unit = str(v.get("unit") or "days").lower().rstrip("s")
        if count is None or unit not in _DAYS:
            return None
        if self.kept(count, n, what, f"{_plain(count)} {unit}{'' if count == 1 else 's'}") is None:
            return None
        days = count * _DAYS[unit]
        return int(days) if days == int(days) and days <= MOST_DAYS else None

    def rate(self, raw: dict[str, Any], n: int) -> _Rate:
        low, high = _number(raw.get("salaryFrom")) or None, _number(raw.get("salaryTo"))
        low = self.kept(low, n, "The lowest salary", _money(low or Decimal(0), self.currency))
        high = self.kept(high, n, "The highest salary", _money(high or Decimal(0), self.currency))
        if str(raw.get("salaryPer") or "").lower().startswith("month") and (low or high):
            low, high = (None if v is None else v * MONTHS for v in (low, high))
            self.tell(BY_MONTH)
        if low is not None and high is not None and low > high:
            low, high = high, low
        fee = _number(raw.get("feePercent"))
        if fee is not None and not 0 < fee <= 100:
            fee = None
        return _Rate(
            low,
            high,
            self.kept(fee, n, "The fee", f"{_plain(fee or Decimal(0))}%"),
            self.days(raw.get("guarantee"), n, "The guarantee"),
            self.days(raw.get("payment"), n, "The payment period"),
            _text(raw.get("remarks"), REMARKS_MAX),
        )


def _below(rates: list[_Rate], i: int, check: _Checker) -> Decimal | None:
    """Where the form's band ends: the salary the next one starts at, or just past the band's last."""
    high = rates[i].high
    if high is None:
        return None
    follows = rates[i + 1].low if i + 1 < len(rates) else None
    if follows is not None and high < follows <= high + 1:
        return follows  # "to 60,000" and "from 60,001"
    if follows == high:  # "up to 60,000" and "above 60,000"
        check.tell(EDGE.format(figure=_money(high, check.currency)))
        return high
    return high + 1 if high == int(high) else high


def _tier(r: _Rate, below: Decimal | None) -> dict[str, Any]:
    return {
        "salaryFrom": None if r.low is None else _plain(r.low),
        "salaryBelow": None if below is None else _plain(below),
        "feePercent": None if r.fee is None else _plain(r.fee),
        "guaranteeDays": r.guarantee,
        "paymentTermsDays": r.payment,
        "remarks": r.remarks,
    }


def _not_placed(text: str, read: Read) -> list[str]:
    """The document's percentages that nothing read has."""
    said = "\n".join([read.notes or "", *(t["remarks"] or "" for t in read.tiers)])
    placed = {p for p, _ in percentages(said)} | {
        Decimal(t["feePercent"]) for t in read.tiers if t["feePercent"]
    }
    out: list[str] = []
    for percent, at in percentages(text):
        if percent in placed:
            continue
        placed.add(percent)
        out.append(NOT_PLACED.format(percent=_plain(percent), around=_sentence(text, at)))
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


def _lowest_first(raw: dict[str, Any]) -> tuple[Decimal, bool, Decimal]:
    low, high = _number(raw.get("salaryFrom")), _number(raw.get("salaryTo"))
    return low or Decimal(0), high is None, high or Decimal(0)


def _signed(v: object, text: str, check: _Checker) -> date | None:
    if not isinstance(v, str):
        return None
    try:
        when = date.fromisoformat(v.strip()[:10])
    except ValueError:
        return None
    if when not in dates(text):
        check.tell(NO_DATE.format(when=f"{when.day} {when:%B %Y}"))
        return None
    if two_ways(when, text):
        check.tell(TWO_WAYS.format(when=f"{when.day} {when:%B %Y}"))
    return when


def reading(answer: dict[str, Any], text: str) -> Read:
    """The AI's answer as the form's fields, each figure checked against the document."""
    code = str(answer.get("currency") or "").strip().upper()
    out = Read(currency=code if _CURRENCY.match(code) else None)
    check = _Checker(text, out.currency)
    raw = answer.get("rates")
    given = [r for r in raw if isinstance(r, dict)] if isinstance(raw, list) else []
    given.sort(key=_lowest_first)  # numbered as the form shows them
    rates = [check.rate(r, n) for n, r in enumerate(given, 1)]
    said = [r for r in rates if any(v is not None for v in vars(r).values())][:MAX_RATES]
    out.tiers = [_tier(r, _below(said, i, check)) for i, r in enumerate(said)]
    out.notes = _text(answer.get("notes"), NOTES_MAX)
    out.signed = _signed(answer.get("signedOn"), text, check)
    for i, r in enumerate(said, 1):
        if r.fee is None:
            check.tell(NO_FEE.format(n=i))
    if len([r for r in said if r.low is None and r.high is None]) > 1:
        check.tell(BY_LEVEL)
    if said and all(r.guarantee is None for r in said):
        check.tell(NO_GUARANTEE)
    if said and all(r.payment is None for r in said):
        check.tell(NO_PAYMENT)
    out.checks = [*check.checks, *_not_placed(text, out)][:MAX_CHECKS]
    return out
