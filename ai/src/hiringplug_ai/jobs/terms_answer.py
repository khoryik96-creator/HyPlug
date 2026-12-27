"""The AI's reading of a client's terms (read_terms.py) as the contract has it,
checked against the document in code. The form's rates run from a salary up
to, not including, another, a month is 30 days: that arithmetic is done here,
never by the AI. A figure the document does not have is left empty, and the
recruiter is told ("Check these"), as they are of a percentage in the
document that nothing read has, and of rates the form cannot tell apart
(terms_checks.py). Pure: unit tested.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import Any

from .terms_checks import (
    AT_ONCE,
    BY_MONTH,
    EDGE,
    GUARANTEE,
    MORE,
    NO_DATE,
    NOT_THERE,
    OTHER_FEES,
    PAYMENT,
    REFUND_SCALE,
    TOO_LONG,
    TWO_WAYS,
    money,
    not_placed,
    plain,
    told,
)
from .terms_conditions import one_a_salary
from .terms_figures import dates, figure_in, in_thousands, limits, numbers, two_ways, written
from .terms_refunds import DAYS, guarantee

MAX_RATES = 20
MAX_CHECKS = 12
REMARKS_MAX = 500
NOTES_MAX = 2000
MOST_DAYS = 365
MONTHS = 12
THOUSAND = 1000
_RATE = ("salaryFrom", "salaryTo", "feePercent", "guarantee", "payment", "remarks")
_CURRENCY = re.compile(r"^[A-Z]{3}$")
_SIGNS = {  # a currency given as the document signs it
    "RM": "MYR", "S$": "SGD", "SG$": "SGD", "US$": "USD", "HK$": "HKD", "A$": "AUD", "AU$": "AUD",
    "NZ$": "NZD", "NT$": "TWD", "RP": "IDR", "RS": "INR", "\u20b9": "INR", "\u00a3": "GBP", "\u20ac": "EUR",
    "\u20b1": "PHP", "\u0e3f": "THB", "\u20ab": "VND", "RMB": "CNY",
}  # fmt: skip


@dataclass
class _Rate:
    low: Decimal | None  # in full, also of a table in thousands
    high: Decimal | None  # as the document says it: the last salary of the band
    fee: Decimal | None
    guarantee: int | None
    payment: int | None
    remarks: str | None
    times: int = 1  # what the limits are to be multiplied by: 12 of a monthly salary
    step: int = 1  # how far apart two of the document's salaries are: 1,000 in a table in thousands

    def empty(self) -> bool:
        return all(
            v is None for v in (self.low, self.high, self.fee, self.guarantee, self.payment, self.remarks)
        )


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


def _number(v: object, most: int | None = None) -> Decimal | None:
    """A figure as the AI may write it: 20, "20%", "RM 60,000", "60K", "Rp 120.000.000"; most: the most it
    can be, to tell "8.333" from eight thousand."""
    if isinstance(v, bool) or v is None:
        return None
    said = [Decimal(str(v))] if isinstance(v, int | float) else figure_in(str(v))
    return next((n for n in said if n.is_finite() and n >= 0 and (most is None or n <= most)), None)


def _period(v: object) -> tuple[Decimal, str] | None:
    """A period as the AI gives it: how many, and of what ("month")."""
    if not isinstance(v, dict):
        return None
    count, unit = _number(v.get("count")), str(v.get("unit") or "days").lower().rstrip("s")
    return None if count is None or unit not in DAYS else (count, unit)


def _shown(count: Decimal, unit: str) -> str:
    return f"{plain(count)} {unit}{'' if count == 1 else 's'}"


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


class _Checker:
    def __init__(self, text: str, currency: str | None) -> None:
        self.said, self.written = numbers(text), written(text)
        self.over, self.under = limits(text)
        self.at_once = AT_ONCE.search(text) is not None
        self.thousands = in_thousands(text)
        self.currency = currency
        self.checks: list[str] = []
        self.in_remarks: dict[tuple[str, int], str] = {}  # periods the form cannot hold, by what and rate

    def tell(self, line: str) -> None:
        if line not in self.checks:
            self.checks.append(line)

    def kept(self, v: Decimal | None, n: int | str, what: str, shown: str) -> Decimal | None:
        """The figure, when the document says it; else none, and the recruiter is told."""
        if v is None or v in self.said:
            return v
        self.tell(NOT_THERE.format(what=what, n=n, figure=shown))
        return None

    def salary(self, v: object, n: int, what: str) -> Decimal | None:
        """A band's limit; one more or less than the document's figure is it too: "above 60,000" is from
        60,001. From 0 is no limit."""
        said = _number(v) or None
        if said is None:
            return None
        if self.thousands and said not in self.said and said > THOUSAND and said % THOUSAND == 1:
            # 60,001 is "above 60" in thousands, or the start of "61 to 120"
            said -= 1
            return said + THOUSAND if said not in self.over and said + THOUSAND in self.said else said
        if said not in self.said and said - 1 in self.over ^ self.under:
            return said - 1  # "above 60,000", or "below 60,000", then "60,000 to 100,000": from 60,001
        if {said - 1, said + 1} & self.said:
            return said
        return self.kept(said, n, what, money(said, self.currency))

    def in_full(self, band: list[Decimal], by_month: bool) -> bool:
        """Whether the AI gave a band of a table in thousands in full: 5000, of its 5. A month's salary is
        never millions; a year's in the thousands is, unless the table has it only as 5."""

        def of_the_table(v: Decimal) -> bool:
            return any((v + d) / THOUSAND in self.written for d in (-1, 0, 1))

        return by_month or any(
            v >= 10 * THOUSAND or (v >= THOUSAND and v not in self.written and of_the_table(v)) for v in band
        )

    def days(self, v: object, n: int, what: str) -> int | None:
        period = _period(v)
        if period is None:
            return None
        count, unit = period
        if count == 0:  # "due upon presentation"; no guarantee is none, not one of 0 days
            return 0 if what == PAYMENT and self.at_once else None
        shown = _shown(count, unit)
        if self.kept(count, n, what, shown) is None:
            return None
        days = count * DAYS[unit]
        if days > MOST_DAYS:
            self.tell(TOO_LONG.format(what=what, n=n, figure=shown, most=MOST_DAYS))
            self.in_remarks[what, n] = f"{what.removeprefix('The ').capitalize()}: {shown}"
            return None
        return math.ceil(days)

    def periods(self, other: dict[str, Any], main: dict[str, Any], n: str) -> str:
        """The guarantee and payment of another fee for a rate's salaries, where they are not the rate's."""
        out: list[str] = []
        for key, what in (("guarantee", GUARANTEE), ("payment", PAYMENT)):
            its, mains = _period(other.get(key)), _period(main.get(key))
            if its is None or (mains is not None and its[0] * DAYS[its[1]] == mains[0] * DAYS[mains[1]]):
                continue
            if its[0] == 0:
                out += ["payment at once"] if what == PAYMENT and self.at_once else []
            elif self.kept(its[0], n, what, _shown(*its)) is not None:
                out.append(f"{key} {_shown(*its)}")
        return ", ".join(out)

    def fee(self, raw: dict[str, Any]) -> Decimal | None:
        """A rate's fee, when the document says it."""
        said = _number(raw.get("feePercent"), 100)
        return said if said and said in self.said else None

    def remarks(self, v: object, n: int) -> str | None:
        """What is special about the rate, with a period the form cannot hold."""
        periods = [s for (_, rate), s in self.in_remarks.items() if rate == n]
        said = _text(v, REMARKS_MAX - sum(len(p) + 1 for p in periods))
        return _text([said, *periods], REMARKS_MAX)

    def rate(self, raw: dict[str, Any], n: int) -> _Rate:
        low = self.salary(raw.get("salaryFrom"), n, "The lowest salary")
        high = self.salary(raw.get("salaryTo"), n, "The highest salary")
        by_month = str(raw.get("salaryPer") or "").lower().startswith("month") and bool(low or high)
        if by_month:
            self.tell(BY_MONTH)
        if low is not None and high is not None and low > high:
            low, high = high, low
        given, step = [v for v in (low, high) if v is not None], 1
        if self.thousands and given:
            full = self.in_full(given, by_month)
            low, high = (v if v is None or (full and v >= THOUSAND) else v * THOUSAND for v in (low, high))
            step = THOUSAND if all(v % THOUSAND == 0 for v in (low, high) if v is not None) else 1
        fee = _number(raw.get("feePercent"), 100) or None
        return _Rate(
            low,
            high,
            self.kept(fee, n, "The fee", f"{plain(fee or Decimal(0))}%"),
            self.days(raw.get("guarantee"), n, GUARANTEE),
            self.days(raw.get("payment"), n, PAYMENT),
            self.remarks(raw.get("remarks"), n),
            MONTHS if by_month else 1,
            step,
        )

    def bands(self, rates: list[_Rate]) -> list[tuple[Decimal | None, Decimal | None]]:
        """The rates' yearly salaries as the form has them, from and up to, not including: "above 60,000"
        starts at 60,001, "to 60,000" ends there, "below 60,000" at 60,000."""
        met = {r.high for r in rates} & {r.low for r in rates}
        unsure = {v for v in met if v is not None and (v in self.over) == (v in self.under)}
        for v in sorted(unsure):  # "60,000 to 120,000" and "120,000 to 240,000"
            self.tell(EDGE.format(figure=money(v, self.currency)))

        def starts(low: Decimal, times: int) -> Decimal:
            return low * times + (1 if low in self.over and low not in unsure else 0)

        def ends(high: Decimal, r: _Rate) -> Decimal:
            if high in unsure or high in self.under:
                return high * r.times
            after = [o.low for o in rates if o.low is not None and o.low > high and o.times == r.times]
            if after and min(after) <= high + r.step:  # "to 60" and "61 to 120": none falls between
                return starts(min(after), r.times)
            return high * r.times + (1 if high == int(high) else 0)

        return [
            (None if r.low is None else starts(r.low, r.times), None if r.high is None else ends(r.high, r))
            for r in rates
        ]


def _tier(r: _Rate, low: Decimal | None, below: Decimal | None) -> dict[str, Any]:
    return {
        "salaryFrom": None if low is None else plain(low),
        "salaryBelow": None if below is None else plain(below),
        "feePercent": None if r.fee is None else plain(r.fee),
        "guaranteeDays": r.guarantee,
        "paymentTermsDays": r.payment,
        "remarks": r.remarks,
    }


def _lowest_first(raw: dict[str, Any]) -> tuple[Decimal, bool, Decimal]:
    low, high = _number(raw.get("salaryFrom")), _number(raw.get("salaryTo"))
    return low or Decimal(0), high is None, high or Decimal(0)


def _says(raw: dict[str, Any]) -> bool:
    """Whether an entry has anything in it: an empty one is not a rate, and is not counted as one."""
    return any(raw.get(k) is not None for k in _RATE)


def _salaries(raw: dict[str, Any]) -> tuple[Decimal | None, Decimal | None, str]:
    per = str(raw.get("salaryPer") or "year").lower()[:5]
    return _number(raw.get("salaryFrom")) or None, _number(raw.get("salaryTo")) or None, per


def _by_refund_scale(rates: list[dict[str, Any]], text: str, check: _Checker) -> list[dict[str, Any]]:
    """The rates with the guarantee the document's refund scale gives, when the AI took one of its steps
    for the whole, or none."""
    read: set[int | None] = set()
    for raw in rates:
        period = _period(raw.get("guarantee"))
        read.add(None if period is None else math.ceil(period[0] * DAYS[period[1]]))
    end = guarantee(text, read.pop()) if len(read) == 1 else None
    if end is None:
        return rates
    check.tell(REFUND_SCALE.format(end=f"{end.number} {end.unit}{'' if end.number == 1 else 's'}"))
    return [{**raw, "guarantee": {"count": end.number, "unit": end.unit}} for raw in rates]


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
    code = str(answer.get("currency") or "").strip().rstrip(".").upper()
    code = _SIGNS.get(code, code)
    out = Read(currency=code if _CURRENCY.match(code) else None)
    check = _Checker(text, out.currency)
    raw = answer.get("rates")
    given = [r for r in raw if isinstance(r, dict) and _says(r)] if isinstance(raw, list) else []
    given.sort(key=_lowest_first)  # numbered as the form shows them
    given = _by_refund_scale(given, text, check)
    given, others = one_a_salary(given, _salaries, check.fee, check.periods, REMARKS_MAX)
    for n, fees in others.items():
        check.tell(OTHER_FEES.format(n=n, fees=" and ".join(fees)))
    rates = [check.rate(r, n) for n, r in enumerate(given, 1)]
    said = [r for r in rates if not r.empty()][:MAX_RATES]
    out.tiers = [_tier(r, *band) for r, band in zip(said, check.bands(said), strict=True)]
    out.notes = _text(answer.get("notes"), NOTES_MAX)
    out.signed = _signed(answer.get("signedOn"), text, check)
    by_slice, long = answer.get("bySlice") is True, frozenset(check.in_remarks)
    for line in told(out.tiers, by_slice=by_slice, currency=out.currency, in_remarks=long):
        check.tell(line)
    out.checks = [*check.checks, *not_placed(text, out.tiers, out.notes)]
    if len(out.checks) > MAX_CHECKS:
        out.checks[MAX_CHECKS - 1 :] = [MORE.format(n=len(out.checks) - MAX_CHECKS + 1)]
    return out
