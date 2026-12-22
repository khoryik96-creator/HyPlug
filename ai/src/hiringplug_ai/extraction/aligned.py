"""A pasted table kept a table (the benefits reader, 1.254.1). A grade matrix pasted from a
spreadsheet comes with tabs between its cells, and one copied from a PDF or
an email lines its columns up with spaces. The text is tidied before the AI
reads it (runs of spaces become one), so its columns ran together
("Outpatient RM1,200 (single) / RM1,800 (single) / As charged") and the AI
put the Manager's figure under the Executive. Here each row is written with
its cells apart ("Outpatient | RM1,200 (single) / RM2,000 (married) | ..."),
as a Word table is read: a cell wrapped onto the lines below is joined to its
row, and a cell running across columns (a "-- all grades" note) is repeated
under each. Pure: unit tested.

Only lines that keep to columns shared by at least three lines are changed,
so prose (with the odd double space after a full stop) is left as it is.
"""

from __future__ import annotations

import re
from collections import Counter

CELL = " | "
MIN_LINES = 3  # lines that start a cell at a column before it counts as one
SLACK = 3  # characters a column may drift by

_GAP = re.compile(r"\S(?:.*?\S)??(?=\s{2,}|\s*$)")
_STARTS = re.compile(
    r"[A-Z0-9$\u20ac\u00a3\u00a5\u20b9]"
)  # how a cell's value starts: "RM800", "S$250", "14 days"
_RULE = re.compile(r"\s*[-=_.\u2013\u2014]{4,}\s*")  # "60 days ---------- (all grades)": a line drawn across
_JOINS = re.compile(r"(?:[/,(&+\-]|\b(?:of|and|or|incl\.?|per|with|to|the|for|a|in))$", re.IGNORECASE)


def _cells(line: str, columns: list[int] | None = None) -> list[tuple[int, int, str]]:
    """The line's cells (text set apart by two spaces or more): start, end, text. With the columns, a
    cell that fills its column to the brim is parted from the next one by a single space."""
    out: list[tuple[int, int, str]] = []
    for m in _GAP.finditer(line):
        start, end = m.start(), m.end()
        for c in columns or []:
            if start < c - 1 < end - 1 and line[c - 1] == " " and _STARTS.match(line, c):
                out.append((start, c - 1, line[start : c - 1]))
                start = c
        out.append((start, end, line[start:end]))
    return out


def _columns(lines: list[str]) -> list[int]:
    """Where columns start: a place where at least MIN_LINES lines start a cell after a gap."""
    starts: Counter[int] = Counter()
    for line in lines:
        cells = _cells(line)
        if len(cells) >= 2:  # a gap inside the line (an indented paragraph has none)
            starts.update({s for s, _, _ in cells})
    found: list[int] = []
    for at in sorted(starts):
        if found and at - found[-1] <= SLACK:
            continue  # a column drifting a character or two
        near = sum(c for s, c in starts.items() if abs(s - at) <= SLACK)
        if near >= MIN_LINES:
            found.append(at)
    return found


def _column(columns: list[int], at: int) -> int:
    return max((i for i, c in enumerate(columns) if c <= at + SLACK), default=0)


def _row(columns: list[int], line: str, wrapped: bool) -> list[str] | None:
    """The line's text under each column (a cell across columns under each), or None when the line
    does not keep to the columns (prose, a heading). A line of one cell is a row's wrapped cell, or
    nothing."""
    cells = _cells(line)
    if not cells or (len(cells) < 2 and not (wrapped and cells[0][0] > 0)):
        return None
    cells = _cells(line, columns)
    if any(all(abs(s - c) > SLACK for c in columns) for s, _, _ in cells):
        return None
    row = [""] * len(columns)
    for start, end, cell in cells:
        text = " ".join(_RULE.sub(" ", cell).split()) or cell
        first = _column(columns, start)
        last = _column(columns, end - 1 - SLACK)
        for i in range(first, max(first, last) + 1):
            row[i] = text
    return row


def _joined(before: str, more: str) -> str:
    if not before:
        return more
    if not more:
        return before
    glue = " " if more[0].islower() or _JOINS.search(before) else "; "
    return before + glue + more


def _tabbed(lines: list[str], drawn: set[int]) -> dict[int, str]:
    """The rows of tables pasted from a spreadsheet, tabs between their cells, by line. An empty first
    cell (a merged grade's next row, or the corner over the row names) holds its place, or every figure
    of the row would move one grade to the left; only tabs the whole table starts with are dropped."""
    rows = {i for i, line in enumerate(lines) if "\t" in line.strip("\t ")} - drawn
    for i in sorted({i + step for i in rows for step in (-1, 1)} - rows - drawn):
        if 0 <= i < len(lines) and lines[i].startswith("\t") and lines[i].strip():
            rows.add(i)  # one cell alone, under or over the others
    out: dict[int, str] = {}
    for first in sorted(i for i in rows if i - 1 not in rows):
        block = [first]
        while block[-1] + 1 in rows:
            block.append(block[-1] + 1)
        cells = {i: [c.strip() for c in lines[i].rstrip("\t ").split("\t")] for i in block}
        empty = min(next(n for n, c in enumerate(row) if c) for row in cells.values())
        out.update({i: CELL.join(row[empty:]) for i, row in cells.items()})
    return out


def as_cells(text: str) -> str:
    """The text with each table row's cells set apart by " | "; everything else as it was."""
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    out: list[str] = []
    drawn = {i for i, line in enumerate(lines) if "|" in line}  # a table drawn with bars: as it is
    pasted = _tabbed(lines, drawn)
    tabbed = set(pasted)
    lines = [pasted.get(i, line) for i, line in enumerate(lines)]
    columns = _columns([line.expandtabs() for i, line in enumerate(lines) if i not in tabbed | drawn])
    rows: list[list[str]] = []  # the table row being read, kept to join its wrapped lines
    for i, raw in enumerate(lines):
        line = raw if i in tabbed else raw.expandtabs()
        plain = len(columns) >= 2 and i not in tabbed | drawn
        row = _row(columns, line, bool(rows)) if plain else None
        if row is None:
            rows = []
            out.append(raw)
        elif line[0].isspace() and rows:  # a wrapped cell: its row goes on
            rows[-1] = [_joined(a, b) for a, b in zip(rows[-1], row, strict=True)]
            out[-1] = CELL.join(rows[-1]).rstrip(" |")
        else:
            rows = [row]
            out.append(CELL.join(row).rstrip(" |"))
    return "\n".join(out)
