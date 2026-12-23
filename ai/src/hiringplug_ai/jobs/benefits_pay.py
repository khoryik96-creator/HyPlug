"""Which amounts of a client's text are the job's pay, never a benefit's
(benefits_check.py, benefits_names.py): they are not looked for in what was
read, and never shown in what the recruiter is asked to check. An amount
goes with the last thing named before it ("Salary up to RM 5,000, medical
RM 1,200"), or with the one after it when none is ("RM 5,000 basic pay").
Pure: unit tested.
"""

from __future__ import annotations

import re

from .benefits_facts import MONEY, each_in_full, number

_BENEFIT = re.compile(  # what an amount beside it is of, when it is not the pay
    r"\b(?:allowances?|subsid\w*|claims?|reimburs\w*|insur\w*|coverage|covers?|leaves?|cuti|elaun|bonus\w*|"
    r"incentives?|commissions?|epf|kwsp|socso|cpf|contribut\w*|medical|dental|optical|outpatient|hospital\w*|"
    r"pension|gratuity|loans?|discounts?|mileage|holidays?|vacation|time off|overtime|maternity|paternity|"
    r"parking|phone|meals?|petrol|transport\w*|travel\w*|supplements?|death|disability|accident\w*)\b",
    re.IGNORECASE,
)
_SALARY = re.compile(  # "Annual wage supplement", "salary advance" and "workmen's compensation" are benefits
    r"\b(?:salary|salaries|wages?)\b(?!\s+(?:supplements?|advances?|loans?|continu\w+|deduct\w+))|"
    r"\b(?:basic pay|remuneration|ctc|gross pay|take[- ]home|gaji|upah|"
    r"(?<!accident )(?<!accidental )(?<!injury )(?<!workmen )(?<!workmen's )(?<!workers' )(?<!worker's )"
    r"(?<!s\u2019 )(?<!\u2019s )(?<!death )(?<!disability )compensation)\b|"
    r"\bbasic\s*(?::|(?:is|up to|from|RM|MYR|SGD)\b)",  # "Basic is up to RM 3,900", no cover
    re.IGNORECASE,
)
_PAY_RANGE = re.compile(  # "RM 3,000 - RM 4,500 per month": the job's pay
    rf"(?:{MONEY.pattern})\s*(?:-|\u2013|\u2014|to|~|hingga)\s*(?:{MONEY.pattern}|\d[\d,.]*\s?[kK]?)",
    re.IGNORECASE,
)
_PAY_LEAST = 1000  # a range of smaller amounts, with no salary named, is an allowance's or a claim's
_CLAUSE = re.compile(r"[;|]|[.,]\s|\s[+&]\s|\bplus\b")
_SENTENCE = re.compile(r"[.!?]\s")
_OF_PAY = re.compile(  # who gets which pay, no other thing: "RM 5,000 (junior), senior RM 6,500"
    r"\b(?:junior|senior|entry|fresh\w*|experienced?|degree|diploma|max\w*|min\w*|or|up|to|from|per|month\w*|"
    r"year\w*|annum|after|probation|confirm\w*|depending|on|about|approx\w*|around|and|gross|nett?)\b|"
    r"\([^()]*\)|[^A-Za-z]",
    re.IGNORECASE,
)


def _whose(line: str, start: int, end: int) -> bool:
    """Whether the amount at a place in the line is pay: what is named last before it, or first after it
    in its own clause, says so."""
    since = max([m.end() for m in _SENTENCE.finditer(line, 0, start)], default=0)
    said = [
        (m.start(), m.end(), pay)
        for p, pay in ((_SALARY, True), (_BENEFIT, False))
        for m in p.finditer(line, since, end)
        if m.start() < start
    ]
    if said:
        _, at, pay = max(said)
        between = line[at:start]
        other = MONEY.search(between) and _OF_PAY.sub("", MONEY.sub("", _CLAUSE.split(between)[-1]))
        return pay and not other  # "salary RM 5,000, club card RM 300": the second is another thing
    clause = _CLAUSE.split(line[end:])[0]
    return bool(_SALARY.search(clause)) and not _BENEFIT.search(clause)


def pay_in(line: str) -> list[tuple[int, int]]:
    """The places in the line of the amounts that are the job's pay."""
    out = [m.span() for m in MONEY.finditer(line) if _whose(line, *m.span())]
    if _BENEFIT.search(line) is None:
        for m in _PAY_RANGE.finditer(line):
            if number(m.group(0)) >= _PAY_LEAST:
                out.append(m.span())
    return out


def names_pay(line: str) -> bool:
    """Whether the line speaks of the job's pay ("Basic salary | 5000 | 6500")."""
    return bool(_SALARY.search(line))


def masked(line: str, after: int = 0) -> str:
    """The line with the job's pay left out ("Salary \u2026, medical RM 1,200"), from a place in it on:
    what stands before still says what the amounts are of."""
    before = each_in_full(line[:after])
    full = before + each_in_full(line[after:])
    spans = sorted((s for s in pay_in(full) if s[0] >= len(before)), reverse=True)
    if not spans:
        return line[after:]
    done = len(full)
    for start, end in spans:
        if end <= done:
            full = full[:start] + "\u2026" + full[end:]
            done = start
    return full[len(before) :]
