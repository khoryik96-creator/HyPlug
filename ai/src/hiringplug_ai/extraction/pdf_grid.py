"""A PDF's ruled tables read as a grid (a table of values, e.g. benefits by
grade; the benefits reader, never a CV's layout). As words only, a table's
columns run together, a wrapped cell mixes with its neighbours' lines and a
cell merged across two grades is read as the first one's. Here each table is
rows of cells (grid_cells.py), in its place between the text above, beside
and below it, which is read as before.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from .columns import find_gutter
from .grid_cells import EDGE, Box, Grid, Word, grid


def _middle(c: dict[str, Any]) -> tuple[float, float]:
    return (c["x0"] + c["x1"]) / 2, (c["top"] + c["bottom"]) / 2


def _turned(chars: list[dict[str, Any]]) -> str:
    """Text written up or down the cell (a narrow column's heading)."""
    up = sum(1 for c in chars if c["matrix"][1] > 0) * 2 >= len(chars)
    columns: list[list[dict[str, Any]]] = []
    for c in sorted(chars, key=lambda c: c["x0"] if up else -c["x0"]):
        if columns and abs(columns[-1][0]["x0"] - c["x0"]) <= EDGE:
            columns[-1].append(c)
        else:
            columns.append([c])
    lines = []
    for column in columns:
        column.sort(key=lambda c: -c["bottom"] if up else c["top"])
        lines.append("".join(c["text"] for c in column).strip())
    return " ".join(line for line in lines if line)


def _words(chars: list[dict[str, Any]], cell: Box) -> list[Word]:
    from pdfplumber.utils.text import extract_words  # noqa: PLC0415

    turned = [c for c in chars if not c.get("upright", True)]
    if len(turned) * 2 > len(chars):
        return [Word(_turned(turned), cell)]
    return [Word(w["text"], (w["x0"], w["top"], w["x1"], w["bottom"])) for w in extract_words(chars)]


def _grids(page: Any) -> list[Grid]:
    found: list[Grid] = []
    for table in sorted(page.find_tables(), key=lambda t: (t.bbox[1], t.bbox[0])):
        x0, top, x1, bottom = (float(v) for v in table.bbox)
        if any(
            g.box[0] - 1 <= x0 and g.box[1] - 1 <= top and x1 <= g.box[2] + 1 and bottom <= g.box[3] + 1
            for g in found
        ):
            continue  # a box drawn inside a table: its text is read with the table's
        inside = [c for c in page.chars if x0 <= _middle(c)[0] <= x1 and top <= _middle(c)[1] <= bottom]

        def words_in(cell: Box, chars: list[dict[str, Any]] = inside) -> list[Word]:
            a, t, b, u = cell
            return _words([c for c in chars if a <= _middle(c)[0] < b and t <= _middle(c)[1] < u], cell)

        cells: list[Box] = [(float(c[0]), float(c[1]), float(c[2]), float(c[3])) for c in table.cells]
        read = grid((x0, top, x1, bottom), cells, words_in)
        if read is not None:
            found.append(read)
    return found


def grid_page_text(page: Any, read: Callable[[Any], str]) -> str:
    """The page's text with each ruled table a grid in its place; read is how the rest is read."""
    grids = _grids(page)
    if not grids:
        return read(page)

    def outside(obj: dict[str, Any]) -> bool:
        if obj.get("object_type") != "char":
            return True
        x, y = _middle(obj)
        return not any(g.box[0] <= x <= g.box[2] and g.box[1] <= y <= g.box[3] for g in grids)

    rest = page.filter(outside)
    x0, top, x1, bottom = (float(v) for v in page.bbox)
    gutter = find_gutter(rest.extract_words(), x1)
    if gutter is None or any(g.box[0] < gutter - 1 and g.box[2] > gutter + 1 for g in grids):
        return _in_place(rest, (x0, top, x1, bottom), grids, read)
    sides = [
        _in_place(rest, box, [g for g in grids if box[0] - 1 <= g.box[0] and g.box[2] <= box[2] + 1], read)
        for box in ((x0, top, gutter, bottom), (gutter, top, x1, bottom))  # a page in two columns
    ]
    return "\n".join(s for s in sides if s.strip())


def _in_place(page: Any, box: Box, grids: list[Grid], read: Callable[[Any], str]) -> str:
    """A part of the page: the text above each table, the text beside it, the table, and the rest."""
    x0, top, x1, bottom = box
    parts: list[str] = []
    for g in grids:
        for end in (g.box[1], g.box[3]):
            if end - top > 1:
                parts.append(read(_part(page, (x0, top, x1, end))))
                top = end
        parts.append("\n".join(g.lines))
    if bottom - top > 1:
        parts.append(read(_part(page, (x0, top, x1, bottom))))
    return "\n".join(p for p in parts if p.strip())


def _part(page: Any, box: Box) -> Any:
    """A part of the page holding the characters whose middle is in it."""

    def inside(obj: dict[str, Any]) -> bool:
        if obj.get("object_type") != "char":
            return True
        x, y = _middle(obj)
        return box[0] <= x < box[2] and box[1] <= y < box[3]

    return page.filter(inside).crop(box, strict=False)
