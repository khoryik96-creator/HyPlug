"""Tables of a client's text whose columns did not survive it (benefits_check.py):
a cell that ran across several plans leaves its row fewer figures than the
table has columns, and a scan may be read a column at a time, names first
and figures after. The AI then has to guess which plan or grade a figure is
of, and a wrong guess looks as sure as a right one, so the recruiter is told
to compare. Pure: unit tested.
"""

from __future__ import annotations

import re

from .benefits_facts import MONEY

MIN_COLUMNS = 3  # columns, or figures in a row, from which a row says it is a table's
ROWS = 40  # lines under a table's heading looked at
ALONE = 4  # lines of figures alone, one after another: a table read a column at a time
_NUMBERED = re.compile(
    r"\b(plan|grade|gred|class|kelas|pelan|tier|level|option|category|kategori)\s?(\d{1,2}|[A-Z])\b", re.I
)
_VALUE = re.compile(r"\d+%|\d+[ -]?bed\b", re.I)
_FIGURES = re.compile(r"[^\W_]*\d[\d.,/%-]*(?:\s+[^\W_]*\d[\d.,/%-]*)*")
UNEVEN = (
    "The columns of a table in it do not line up ({n} figures for {of} columns in “{row}”): compare what "
    "each {what} gets with the table itself"
)
BY_COLUMN = (
    "A table in it was read a column at a time, so a figure may stand beside the wrong row: compare the "
    "figures from “{row}” on with the table itself"
)
_SHOWN = 80


def _columns(line: str) -> tuple[str, int] | None:
    """What a heading row numbers ("Plan 1 Plan 2 Plan 3") and how many of them it has."""
    found = [(m.group(1).lower(), m.group(2)) for m in _NUMBERED.finditer(line)]
    if len(found) < MIN_COLUMNS or len({w for w, _ in found}) > 1 or len(set(found)) < len(found):
        return None
    return found[0][0], len(found)


def _uneven(lines: list[str]) -> str | None:
    for i, line in enumerate(lines):
        heading = _columns(line)
        if heading is None:
            continue
        what, of = heading
        for row in lines[i + 1 : i + 1 + ROWS]:
            if _columns(row) is not None:
                break
            given = max(len(MONEY.findall(row)), len(_VALUE.findall(row)))
            if " | " not in row and MIN_COLUMNS <= given < of:
                return UNEVEN.format(n=given, of=of, row=row[:_SHOWN].strip(), what=what)
    return None


def _by_column(lines: list[str]) -> str | None:
    alone: list[str] = []
    for line in lines:
        if not line:
            continue
        alone = [*alone, line] if _FIGURES.fullmatch(line) else []
        if len(alone) >= ALONE and any(len(row.split()) >= 2 for row in alone):
            return BY_COLUMN.format(row=alone[0][:_SHOWN])
    return None


def astray(text: str) -> list[str]:
    """What to tell the recruiter of tables whose figures cannot be told apart by column for certain."""
    lines = [" ".join(line.split()) for line in text.splitlines()]
    return [said for said in (_uneven(lines), _by_column(lines)) if said]
