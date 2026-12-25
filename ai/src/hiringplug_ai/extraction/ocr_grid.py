"""A scan's or a picture's ruled tables read as a grid (the benefits reader).

Tesseract reads a page of text line by line. A table with lines drawn round
its cells breaks that: figures standing alone are dropped as specks, a
wrapped cell mixes with its neighbours and the drawn lines are read as
letters. Here the drawn lines are found first (long dark runs of pixels),
the page is turned straight by them, and they are rubbed out; the words are
then read wherever they stand and put in the cells the lines drew
(grid_cells.py). What is outside the tables is read as any page is.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from itertools import pairwise
from typing import Any

import numpy as np
import numpy.typing as npt

from .grid_cells import Box, Grid, Word, grid
from .ocr_ground import on_white, runs

PAGE = 595.0  # a page's width in points: pixels are measured by it
RUN = 0.05  # a drawn line runs unbroken at least this share of the page's width
RUN_DOWN = 0.022  # and a line down, about a row of text
THICK = 5.0  # points: a line is no thicker
DRAWN = 0.6  # of a cell's side drawn: a border
OPEN = 10  # times a line's own play: a column with no line on its outer side is wider
SKEW = 3.0  # degrees a page may lie turned and still be put straight
MARK = 60  # this many dark pixels in an empty cell are a mark, not dust
READ_AGAIN = 20  # cells of a table read again on their own, at most: each is another run of Tesseract
LARGER = 1.5  # times: a table's words are read enlarged, or a small "60%" is read "0%"
UNREAD = "[mark]"  # what stands in a cell that is not a word: a tick, mostly (the AI is told)
WORDS_SURE = 50.0  # Tesseract's confidence, of 100, that a letter or two are a word and no scrap of a line
SPOT = 24  # pixels a side: how finely the light on a photographed page is measured
_QUOTED = re.compile(r"['\"\u2018\u2019\u201c\u201d]+[A-Z]")  # a grade: 'B'
_FIVE = re.compile(r"\$\d[\d.,]*$")
Bits = npt.NDArray[np.bool_]
Read = Callable[[Any], str]
ReadWord = tuple[str, float, tuple[int, int, int, int]]  # text, confidence, left, top, right, bottom
ReadWords = Callable[[Any], list[ReadWord]]


def _drawn(grey: npt.NDArray[np.uint8]) -> tuple[Bits, Bits]:
    """The lines drawn across and down the page."""
    paper = float(np.median(grey))
    dark = grey < max(min(paper - 40.0, 190.0), 60.0)
    width = grey.shape[1]
    across, down = runs(dark, int(width * RUN)), runs(dark.T, int(width * RUN_DOWN)).T
    thick = int(width / PAGE * THICK)  # a cell filled with a colour is dark both ways, and no line
    return across & ~runs(across.T, thick).T, down & ~runs(down, thick)


def _skew(across: Bits) -> float:
    """How many degrees the drawn lines lie off level."""
    ys, xs = np.nonzero(across)
    if len(ys) < 200:
        return 0.0
    step = max(len(ys) // 20000, 1)
    ys, xs = ys[::step].astype(float), xs[::step].astype(float)
    best, best_score = 0.0, -1.0
    for angle in np.arange(-SKEW, SKEW + 0.05, 0.1):
        level = np.round(ys - xs * np.tan(np.radians(angle))).astype(int)
        score = float((np.bincount(level - level.min()).astype(float) ** 2).sum())
        if score > best_score:
            best, best_score = float(angle), score
    return best


def _places(cover: npt.NDArray[np.float64], least: float, gap: float) -> list[tuple[int, int]]:
    """The lines' places: where at least `least` of a row (or column) of pixels is drawn, from and to."""
    out: list[tuple[int, int]] = []
    for at in np.nonzero(cover >= least)[0]:
        if out and at - out[-1][1] <= gap:
            out[-1] = (out[-1][0], int(at))
        else:
            out.append((int(at), int(at)))
    return out


def _cells(across: Bits, down: Bits) -> list[list[tuple[int, int, int, int]]]:
    """Each table's cells, in pixels: the spaces between its lines, joined where no line parts them."""
    width = across.shape[1]
    gap = width / PAGE * 2
    rows = _places(across.sum(axis=1) / width, 0.08, gap)
    columns = _places(down.sum(axis=0) / width, RUN_DOWN, gap)
    pad = int(gap)

    def side(r: int, c: tuple[int, int]) -> bool:  # is column line c drawn beside row r?
        band = down[rows[r][1] + 1 : rows[r + 1][0], max(c[0] - pad, 0) : c[1] + pad + 1]
        return bool(band.size) and float(band.any(axis=1).mean()) >= DRAWN

    def top(r: int, a: tuple[int, int], b: tuple[int, int]) -> bool:  # is row line r drawn from a to b?
        band = across[max(rows[r][0] - pad, 0) : rows[r][1] + pad + 1, a[1] + 1 : b[0]]
        return bool(band.size) and float(band.any(axis=0).mean()) >= DRAWN

    tables: list[list[tuple[int, list[tuple[int, int]]]]] = []
    for r in range(len(rows) - 1):
        sides = [c for c in columns if side(r, c)]
        if sides:  # a table left open at its sides: as far as the lines across it run
            drawn = np.nonzero(across[max(rows[r][0] - pad, 0) : rows[r][1] + pad + 1].any(axis=0))[0]
            start, end = (int(drawn[0]), int(drawn[-1])) if len(drawn) else (width, 0)
            sides = [(start, start)] * (sides[0][0] - start > OPEN * gap) + sides
            sides += [(end, end)] * (end - sides[-1][1] > OPEN * gap)
        if len(sides) < 2:
            tables.append([])
        else:
            if not tables:
                tables.append([])
            tables[-1].append((r, sides))
    out = []
    for table in tables:
        if not table:
            continue
        spaces: list[list[int]] = []  # left, top, right, bottom in pixels
        for r, sides in table:
            for a, b in pairwise(sides):
                above = next((s for s in spaces if s[3] == r and s[0] == a[1] and s[2] == b[0]), None)
                if above is not None and not top(r, a, b):
                    above[3] = r + 1  # nothing drawn between: one cell
                else:
                    spaces.append([a[1], r, b[0], r + 1])
        out.append([(s[0], rows[s[1]][1], s[2], rows[s[3]][0]) for s in spaces])
    return out


def _word(text: str, confidence: float) -> str | None:
    """A word read in the table, or None for a scrap of a line or a speck."""
    said = text.strip().strip("|[]{}_~\u2014=\u00ab\u00bb").strip()
    letters = sum(c.isalnum() for c in said)
    if letters == 0:
        return said if said in ("-", "/", "&") else None
    sure = letters > 2 or any(c.isdigit() for c in said) or _QUOTED.match(said) is not None
    return said if sure or confidence >= WORDS_SURE else None


def _fives(words: list[Word]) -> list[Word]:
    """Figures read with a "$" for their 5 ("$7.50" for 57.50) in a table that gives no dollars."""
    figures = [w for w in words if any(c.isdigit() for c in w.text)]
    signed = [w for w in figures if _FIVE.match(w.text)]
    if not signed or len(signed) * 5 > len(figures):
        return words
    return [Word("5" + w.text[1:], w.box) if _FIVE.match(w.text) else w for w in words]


def evened(page: npt.NDArray[np.uint8]) -> Any:
    """A part of a photographed page with its shadows taken out: each spot measured against the paper
    round it. Tesseract draws one line between ink and paper for the whole part, so on one with a line or
    two of text the shadow was read as the ink and the text was lost. White paper stays as it is."""
    from PIL import Image, ImageFilter  # noqa: PLC0415

    picture = Image.fromarray(page)
    small = picture.resize(
        (max(picture.width // SPOT, 1), max(picture.height // SPOT, 1)), Image.Resampling.BOX
    )
    paper = small.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(3))
    around = np.asarray(paper.resize(picture.size, Image.Resampling.BICUBIC), dtype=np.float32)
    light = np.clip(page.astype(np.float32) * 255 / np.maximum(around, 1), 0, 255)
    return Image.fromarray(light.astype(np.uint8))


def read_tables(image: Any, read: Read, read_words: ReadWords) -> str | None:
    """The picture's text with its ruled tables as grids, or None when none is drawn in it."""
    from PIL import Image  # noqa: PLC0415

    image = on_white(image)
    across, down = _drawn(np.asarray(image, dtype=np.uint8))
    if not _cells(across, down) and not across.any():
        return None
    turn = _skew(across)
    if abs(turn) >= 0.15:
        image = image.rotate(turn, fillcolor=255, resample=Image.Resampling.BICUBIC)
        across, down = _drawn(np.asarray(image, dtype=np.uint8))
    tables = _cells(across, down)
    if not tables:
        return None
    clean = np.asarray(image, dtype=np.uint8).copy()
    lines = across | down
    for shift in (-2, -1, 1, 2):  # a line's grey edges go with it
        lines = lines | np.roll(across, shift, axis=0) | np.roll(down, shift, axis=1)
    clean[lines] = 255
    scale = PAGE / image.width
    height = clean.shape[0]
    parts: list[str] = []
    done = 0
    for cells in tables:
        x0, y0 = min(c[0] for c in cells), min(c[1] for c in cells)
        x1, y1 = max(c[2] for c in cells), max(c[3] for c in cells)
        table = _table(clean, (x0, y0, x1, y1), cells, scale, read_words)
        if table is None:
            continue
        if y0 - done > 10:
            parts.append(read(evened(clean[done:y0])))
        parts.append("\n".join(table.lines))
        done = y1
    if done == 0:
        return None
    if height - done > 10:
        parts.append(read(evened(clean[done:])))
    return "\n\n".join(p.strip() for p in parts if p.strip())


Pixels = tuple[int, int, int, int]


def _words_of(page: npt.NDArray[np.uint8], box: Pixels, read_words: ReadWords) -> list[Word]:
    """The words in a part of the page, at their places on it, in pixels."""
    from PIL import Image  # noqa: PLC0415

    x0, y0, x1, y1 = box
    margin = 20  # white round it: Tesseract reads a word against the edge badly
    larger = Image.fromarray(page[y0:y1, x0:x1]).resize(
        (round((x1 - x0) * LARGER), round((y1 - y0) * LARGER)), Image.Resampling.LANCZOS
    )
    piece = Image.new("L", (larger.width + 2 * margin, larger.height + 2 * margin), 255)
    piece.paste(larger, (margin, margin))
    words = []
    for text, confidence, (a, t, b, u) in read_words(piece):
        said = _word(text, confidence)
        if said is not None:
            left, top, right, bottom = ((v - margin) / LARGER for v in (a, t, b, u))
            words.append(Word(said, (left + x0, top + y0, right + x0, bottom + y0)))
    return words


def _inside(words: list[Word], cell: Box) -> list[Word]:
    a, t, b, u = cell
    return [w for w in words if a <= (w.box[0] + w.box[2]) / 2 < b and t <= (w.box[1] + w.box[3]) / 2 < u]


def _unread(page: npt.NDArray[np.uint8], cell: Pixels, words: list[Word]) -> bool:
    """Whether something is drawn in a cell besides the words read in it: a word missed, or a tick."""
    x0, y0, x1, y1 = cell
    inset = max((x1 - x0) // 12, 6)
    dark = page[y0:y1, x0:x1] < 110
    dark[:6], dark[-6:], dark[:, :inset], dark[:, -inset:] = False, False, False, False
    for w in words:
        a, t, b, u = (int(v) for v in w.box)
        dark[max(t - y0 - 3, 0) : max(u - y0 + 3, 0), max(a - x0 - 3, 0) : max(b - x0 + 3, 0)] = False
    return int(dark.sum()) >= MARK


def _table(
    page: npt.NDArray[np.uint8], box: Pixels, cells: list[Pixels], scale: float, read_words: ReadWords
) -> Grid | None:
    words = _words_of(page, box, read_words)
    again = 0
    for cell in sorted(cells, key=lambda c: (c[1], c[0])):
        had = _inside(words, cell)
        # "Plan C" is read as "Plan" among a whole table's words, and its column then as another plan's:
        # on its own it is read whole. So are the cells of the headings, and those with something unread.
        heads = bool(had) and cell[1] - box[1] <= 2 / scale
        if not heads and not _unread(page, cell, had):
            continue
        alone = _inside(_words_of(page, cell, read_words), cell) if again < READ_AGAIN else []
        again += 1
        if sum(len(w.text) for w in alone) > sum(len(w.text) for w in had):
            words = [w for w in words if w not in had] + alone
        elif not had:
            words.append(Word(UNREAD, cell))

    def scaled(b: Box) -> Box:
        return (b[0] * scale, b[1] * scale, b[2] * scale, b[3] * scale)

    placed = [Word(w.text, scaled(w.box)) for w in _fives(words)]
    return grid(scaled(box), [scaled(c) for c in cells], lambda cell: _inside(placed, cell))
