"""How a page was laid out, seen from what Tesseract read of it (the benefits
reader). Tesseract takes a table without drawn lines for columns of text:
every row's name first, then every figure, and nobody can tell whose a figure
is. And it takes a picture whose words stand apart (an infographic) for a
page of text, and reads scraps. Such a page is read again another way
(ocr.py): a table row by row, scattered words wherever they stand. Pure:
unit tested.
"""

from __future__ import annotations

import re

ROWS = "--psm 4 -c preserve_interword_spaces=1"  # one column of rows, the gaps in them kept
APART = "--psm 11"  # words wherever they stand
MIN_ROWS = 3  # lines of figures alone, one after another, of a table read a column at a time
MIN_LINES = 12  # lines from which a page's scraps say something
SCRAPS = 0.4  # of a page's words: it was read in pieces
MIN_CENTS = 2  # amounts with cents on a line: a table's row
CELL = " | "

_FIGURE = (
    r"(?:\d+\s?(?:days?|weeks?|months?|mths?|years?|hari|minggu|bulan|tahun)|\d%|"  # "60 days", "8%"
    r"[^\W_]{0,3}[$\u20ac\u00a3\u20b9]?\d[\d.,]*\d%?)"
)
_FIGURES = re.compile(rf"[^\w|]*{_FIGURE}(?:[^\w|]+{_FIGURE})*[^\w|]*", re.IGNORECASE)
_WIDE = re.compile(r"\s{3,}|\s{2,}(?=\W{0,2}\d)")
_CENTS = r"\d[\d,]*[.,]\d\d(?!\d)"
_BESIDE = re.compile(  # "Senior Manager 45.00 130.00": a gap lost; "RM 45.00 - 60.00" has none
    rf"(?<=\S)(?<!RM)(?<!MYR)(?<!SGD)(?<!S\$)(?<![-\u2013/])\s+(?=[^\w\s\-\u2013/]?{_CENTS})", re.IGNORECASE
)
_DOT = re.compile(r"^[.,\u2018'](?:\s+|$)")
_SPECKS = " _=~|:;<>*\u00ab\u00bb\u201c\u201d"  # read off a cell's edges
_WORD = re.compile(r"[^\W\d_]{3,}")
_AMOUNT = re.compile(r"\d{2,}")
_SHORT = re.compile(r"a|i|of|to|in|on|at|by|or|an|as|is|we|us|my|no|up|if|it|be|[-&/+|\u2022]", re.IGNORECASE)


def by_column(text: str) -> bool:
    """Whether a table was read a column at a time: line after line of figures alone, no row's name."""
    run = 0
    for line in (one.strip() for one in text.splitlines() if one.strip()):
        run = run + 1 if _FIGURES.fullmatch(line) else 0
        if run >= MIN_ROWS:
            return True
    return False


def cells_apart(text: str) -> str:
    """A reading that kept its gaps, with the cells of each row set apart by " | "."""
    out = []
    for line in text.splitlines():
        if len(re.findall(_CENTS, line)) >= MIN_CENTS:
            line = _BESIDE.sub("   ", line)  # noqa: PLW2901 - the line, its gaps put back
        cells = [_DOT.sub("", c.strip(_SPECKS)) for c in _WIDE.split(line.strip())]
        out.append(CELL.join(c for c in cells if c))
    return "\n".join(out)


def _scrap(line: str) -> bool:
    return not _WORD.search(line) and not _AMOUNT.search(line)


def in_pieces(text: str) -> bool:
    """Whether most of what was read is scraps ("e @ _|"), of words that stand apart in a picture."""
    lines = [line for line in text.splitlines() if line.strip()]
    tokens = [t for line in lines for t in line.split()]
    scraps = sum(1 for t in tokens if _scrap(t) and not _SHORT.fullmatch(t))
    return len(lines) >= MIN_LINES and scraps >= len(tokens) * SCRAPS


def words(text: str) -> set[str]:
    return {w.lower() for w in _WORD.findall(text)}


def without_scraps(text: str) -> str:
    """The lines that say something, in the order read."""
    return "\n".join(line.strip() for line in text.splitlines() if line.strip() and not _scrap(line))
