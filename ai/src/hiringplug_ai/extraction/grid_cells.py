"""A drawn table's cells as rows of text (pdf_grid.py, ocr_grid.py): each row
is one line, its cells apart (" | "), a cell's own lines joined, and a cell
merged across columns or rows read in each place it stands for, as a Word
table is (docx_reader.py). Pure: unit tested through both readers. All
places are in points (1/72 inch), from the page's top left.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from itertools import pairwise

CELL = " | "
EDGE = 3.0  # points two drawn edges may differ by and still be one
SPACE = 16.0  # points kept for a cell's own margins and the space before a wrapped word
CLEAR = 0.8  # of a line's height: the clear space between rows, more than between a cell's own lines
REPEATED_MAX = 80  # a merged cell this long or shorter is read again in each row it stands for
Box = tuple[float, float, float, float]  # left, top, right, bottom
_BULLET = re.compile(r"[\u2022\u25aa\u25cf*]|[-\u2013\u2014]\s|\(?[0-9a-z]{1,2}[.)]\s")
_OWN_LINE = re.compile(r"[A-Z0-9]")  # how a line of its own starts; a wrapped one may as well


@dataclass(frozen=True)
class Word:
    text: str
    box: Box


@dataclass(frozen=True)
class Grid:
    box: Box
    lines: list[str]


@dataclass(frozen=True)
class _Line:
    at: float
    text: str
    own: bool  # a line of its own (a list in the cell), not the line above wrapped


def _edges(values: list[float]) -> list[float]:
    out: list[float] = []
    for v in sorted(values):
        if not out or v - out[-1] > EDGE:
            out.append(v)
    return out


def _span(edges: list[float], start: float, end: float) -> range:
    """The columns (or rows) between two edges, at least one."""
    first = max((i for i, e in enumerate(edges) if e <= start + EDGE), default=0)
    last = max((i for i, e in enumerate(edges) if e < end - EDGE), default=first)
    return range(min(first, len(edges) - 2), min(max(last, first), len(edges) - 2) + 1)


def _lines(words: list[Word], width: float) -> list[_Line]:
    """A cell's words as its lines; one wraps the line above when its first word had no room there."""
    rows: list[list[Word]] = []
    for w in sorted(words, key=lambda w: w.box[1] + w.box[3]):
        above = rows[-1][-1].box if rows else None
        near = min(above[3] - above[1], w.box[3] - w.box[1]) / 2 if above else 0.0
        if above and abs((above[1] + above[3]) - (w.box[1] + w.box[3])) / 2 <= max(near, EDGE):
            rows[-1].append(w)
        else:
            rows.append([w])
    out: list[_Line] = []
    room = 0.0
    for row in rows:
        row.sort(key=lambda w: w.box[0])
        first, last = row[0].box, row[-1].box
        said = " ".join(w.text for w in row)
        fits = first[2] - first[0] < room  # it could have stood on the line above
        own = bool(_BULLET.match(said) or (_OWN_LINE.match(said) and fits))
        out.append(_Line((first[1] + first[3]) / 2, said, own))
        room = width - (last[2] - first[0]) - SPACE
    return out


def _joined(lines: list[_Line]) -> str:
    text = ""
    for line in lines:
        text += line.text if not text else ("; " if line.own else " ") + line.text
    return text


def _by_row(lines: list[_Line], rows: list[tuple[float, float]]) -> list[str] | None:
    """A cell drawn once beside several rows, holding a line of its own for each: a line per row."""
    if len(rows) < 2 or len(lines) != len(rows) or not all(line.own for line in lines[1:]):
        return None
    if any(not top <= line.at < bottom for line, (top, bottom) in zip(lines, rows, strict=True)):
        return None
    return [line.text for line in lines]


def _one_column(a: list[str], b: list[str]) -> bool:
    """Two columns that say the same in every row where both speak: one column, its edge drawn twice."""
    pairs = list(zip(a, b, strict=True))
    same = sum(1 for x, y in pairs if x and x == y)
    return same >= 2 and same * 2 >= len(a) and all(x == y or not x or not y for x, y in pairs)


def _parted(cells: list[Box], words_in: Callable[[Box], list[Word]]) -> list[Box]:
    """The cells with a row that holds several rows of values parted (a table with lines drawn only
    between its columns): where a clear space runs across it between rows most columns speak in."""
    rows: dict[tuple[int, int], list[Box]] = {}
    for c in cells:
        rows.setdefault((round(c[1] / EDGE), round(c[3] / EDGE)), []).append(c)
    out: list[Box] = []
    for row in rows.values():
        words = [(k, w) for k, c in enumerate(row) for w in words_in(c)]
        spans: list[list[float]] = []  # from, to, of each run of text down the row
        speak: list[set[int]] = []
        heights = sorted(w.box[3] - w.box[1] for _, w in words)
        for k, w in sorted(words, key=lambda x: x[1].box[1]):
            if spans and w.box[1] - spans[-1][1] < heights[len(heights) // 2] * CLEAR:
                spans[-1][1] = max(spans[-1][1], w.box[3])
                speak[-1].add(k)
            else:
                spans.append([w.box[1], w.box[3]])
                speak.append({k})
        if len(row) < 3 or len(spans) < 2 or any(len(s) * 2 < len(row) for s in speak):
            out += row
            continue
        cuts = [(a[1] + b[0]) / 2 for a, b in pairwise(spans)]
        for c in row:
            tops, ends = [c[1], *cuts], [*cuts, c[3]]
            out += [(c[0], t, c[2], b) for t, b in zip(tops, ends, strict=True)]
    return out


def grid(box: Box, cells: list[Box], words_in: Callable[[Box], list[Word]]) -> Grid | None:
    """The table as lines of cells; None for a box or a frame drawn round text."""
    cells = _parted(cells, words_in)
    xs = _edges([v for c in cells for v in (c[0], c[2])])
    ys = _edges([v for c in cells for v in (c[1], c[3])])
    if len(xs) < 3 or len(ys) < 3:
        return None
    rows = [[""] * (len(xs) - 1) for _ in range(len(ys) - 1)]
    for cell in cells:
        lines = _lines(words_in(cell), cell[2] - cell[0])
        down = _span(ys, cell[1], cell[3])
        each = _by_row(lines, [(ys[r], ys[r + 1]) for r in down])
        text = _joined(lines)
        for n, r in enumerate(down):
            if n and each is None and len(text) > REPEATED_MAX:
                break
            for k in _span(xs, cell[0], cell[2]):
                rows[r][k] = text if each is None else each[n]
    columns: list[list[str]] = []
    for k in range(len(xs) - 1):
        column = [row[k] for row in rows]
        if columns and _one_column(columns[-1], column):
            columns[-1] = [x or y for x, y in zip(columns[-1], column, strict=True)]
        elif any(column):  # a column with nothing in it: spacing
            columns.append(column)
    kept = [list(row) for row in zip(*columns, strict=True)]
    if sum(1 for row in kept if len({c for c in row if c}) >= 2) < 2:
        return None
    out = []
    for row in kept:
        said = {c for c in row if c}
        if said:  # a row that is one cell across the table: a heading inside it, once
            out.append(next(iter(said)) if len(said) == 1 and all(row) else CELL.join(row).rstrip(" |"))
    return Grid(box, out)
