"""A page in three columns or more, read column by column, left to right (grid
mode: terms of business and other small print; never a CV).

columns.py splits a page once, at its widest gap: on a page of three columns
two of them were still read across, a clause of one inside a clause of the
other ("payable within 14 days of receipt. Receipt  (including VAT) or other
repayment"). Here each side of the gap is looked at again. Lines that cross a
gap (a title) are kept in their place. A page of one or two columns is read as
columns.py reads it.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from .columns import column_text, find_gutter, page_text
from .pdf_grid import part
from .spacing import word_options, word_rows

MAX_DEPTH = 3  # at most eight columns


@dataclass
class _Split:
    """Where a part of the page splits in two, and how each side splits again."""

    x: float
    left: _Split | None
    right: _Split | None


def columns_text(page: Any) -> str:
    """The page's text, column by column however many it has."""
    split = _split(page, MAX_DEPTH)
    if split is None or (split.left is None and split.right is None):
        return page_text(page)
    return _read(page, split)


def _split(page: Any, depth: int) -> _Split | None:
    x0, top, x1, bottom = (float(v) for v in page.bbox)
    # Its own width counts, not the page's.
    words = [{**w, "x0": w["x0"] - x0, "x1": w["x1"] - x0} for w in page.extract_words(**word_options(page))]
    found = find_gutter(words, x1 - x0) if depth else None
    if found is None:
        return None
    x = found + x0
    return _Split(
        x,
        _split(part(page, (x0, top, x, bottom)), depth - 1),
        _split(part(page, (x, top, x1, bottom)), depth - 1),
    )


def _read(page: Any, split: _Split | None) -> str:
    if split is None:
        return column_text(page)
    x0, top, x1, bottom = (float(v) for v in page.bbox)
    parts: list[str] = []

    def sides(start: float, end: float) -> None:
        if end - start > 1:
            parts.append(_read(part(page, (x0, start, split.x, end)), split.left))
            parts.append(_read(part(page, (split.x, start, x1, end)), split.right))

    for row in word_rows(page.extract_words(**word_options(page))):
        if any(w["x0"] < split.x < w["x1"] for w in row.words):  # a line across the gap
            sides(top, row.top)
            parts.append(" ".join(w["text"] for w in sorted(row.words, key=lambda w: w["x0"])))
            top = row.bottom
    sides(top, bottom)
    return "\n".join(p for p in parts if p.strip())
