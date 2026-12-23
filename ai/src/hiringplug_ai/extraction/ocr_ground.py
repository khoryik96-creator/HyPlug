"""The coloured cells of a picture's table made white (the benefits reader).

A table's headings mostly stand on a colour, often in white: to the grid
(ocr_grid.py) such a cell is one dark patch, its words lost and its lines
hidden, so a grade table lost the names of its grades. Here each patch of
colour is made white, what is written on it dark, and a line is drawn where
the patch ends, as a cell ends there.
"""

from __future__ import annotations

from typing import Any

import numpy as np
import numpy.typing as npt

PAGE = 595.0  # a page's width in points: the picture is looked at a pixel a point
AROUND = 11  # points: the colour a place stands on is what most of this square about it is
SHADE = 25.0  # greys darker than the paper: a colour (a paler one hides nothing)
WIDE, HIGH = 20, 6  # points: a patch is at least this wide and high, and its straight ends this long
Bits = npt.NDArray[np.bool_]


def runs(dark: Bits, length: int) -> Bits:
    """The pixels in a row of at least `length` dark ones side by side."""
    height, width = dark.shape
    padded = np.zeros((height, width + 2), dtype=np.int8)
    padded[:, 1:-1] = dark
    steps = np.diff(padded, axis=1)
    (rows, starts), (_, ends) = np.nonzero(steps == 1), np.nonzero(steps == -1)
    long = (ends - starts) >= length
    marks = np.zeros((height, width + 1), dtype=np.int32)
    np.add.at(marks, (rows[long], starts[long]), 1)
    np.add.at(marks, (rows[long], ends[long]), -1)
    return np.asarray(np.cumsum(marks, axis=1)[:, :width] > 0)


def _ends(filled: Bits) -> Bits:
    """The last pixels of the patches at their straight sides."""
    level, upright = np.zeros_like(filled), np.zeros_like(filled)
    level[1:] |= filled[1:] & ~filled[:-1]
    level[:-1] |= filled[:-1] & ~filled[1:]
    upright[:, 1:] |= filled[:, 1:] & ~filled[:, :-1]
    upright[:, :-1] |= filled[:, :-1] & ~filled[:, 1:]
    return runs(level, WIDE) | runs(upright.T, HIGH).T


def on_white(image: Any) -> Any:
    """The picture (in greys) with its patches of colour white and the words on them dark."""
    from PIL import Image, ImageFilter  # noqa: PLC0415

    small = (round(PAGE), max(round(PAGE * image.height / image.width), 1))
    if image.width < small[0] or image.height < AROUND:
        return image
    # A pixel of each point as it is, not their average: small words in close lines would be a grey patch
    ground = image.resize(small, Image.Resampling.NEAREST).filter(ImageFilter.MedianFilter(AROUND))
    grey = np.asarray(image, dtype=np.uint8)
    filled = np.asarray(ground, dtype=np.uint8) < float(np.median(grey)) - SHADE
    filled = runs(filled, WIDE) & runs(filled.T, HIGH).T
    if not filled.any():
        return image

    def full(bits: Bits) -> Bits:
        whole = Image.fromarray(bits.astype(np.uint8) * 255).resize(image.size, Image.Resampling.NEAREST)
        return np.asarray(whole) > 0

    colour = np.asarray(ground.resize(image.size, Image.Resampling.NEAREST), dtype=np.float32)
    apart = np.abs(grey.astype(np.float32) - colour)
    inked = 255.0 - apart * 255.0 / np.maximum(colour, 255.0 - colour)
    ends = full(_ends(filled))
    out = np.where(full(filled) & ~ends, inked, grey).astype(np.uint8)
    out[ends & (apart < SHADE)] = 0  # but not what is past the patch's end, or a letter that touches it
    return Image.fromarray(out)
