"""How far apart two letters must be to start a new word, per page; and
letter-spaced lines read back as words.

pdfplumber joins letters closer than 3 points (its default). Most PDFs also
store the spaces between words, so that is enough. Some (Word's "Save as
PDF" with certain fonts) store no space at all: words are told apart only by
the gap, here 2.5 points at a 9-point size, and were read as one word
("DatabaseAdministrator"). On a page with no space at all the gap is judged
against the letters' size instead: a word gap is far wider than the gap
between letters of a word (under half a point at that size)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from itertools import pairwise
from typing import Any

# A gap wider than this share of the letters' size starts a new word, on a
# page that stores no spaces (1.35 points at 9 points).
GAP_RATIO = 0.15


def word_options(page: Any) -> dict[str, Any]:
    """The pdfplumber options for reading this page's words and text.

    Decided on the whole page, never on a crop of it (a column or a region):
    a narrow column of one-word lines holds no space of its own although its
    page stores them."""
    while getattr(page, "parent_page", None) is not None:
        page = page.parent_page
    chars = page.chars
    if chars and not any(c.get("text") == " " for c in chars):
        return {"x_tolerance_ratio": GAP_RATIO}
    return {}


@dataclass
class Row:
    """A line of a page's words (pdfplumber's), top to bottom."""

    top: float
    bottom: float
    words: list[dict[str, Any]]


def word_rows(words: list[dict[str, Any]]) -> list[Row]:
    """The words as lines: those whose tops are within 2 points."""
    rows: list[Row] = []
    for w in sorted(words, key=lambda w: (round(w["top"]), w["x0"])):
        if rows and abs(rows[-1].top - w["top"]) <= 2:
            rows[-1].words.append(w)
            rows[-1].bottom = max(rows[-1].bottom, w["bottom"])
        else:
            rows.append(Row(w["top"], w["bottom"], [w]))
    return rows


def letter_spaced(rows: list[Row]) -> list[tuple[str, str]]:
    """Letter-spaced lines ("N O E L L E  K H O O"), read back as words: the
    text has one space between every letter, but the words' gap is wider than
    the letters'. Pairs of (as the text has it, as words)."""
    out: list[tuple[str, str]] = []
    for row in rows:
        run: list[dict[str, Any]] = []
        for w in [*sorted(row.words, key=lambda w: w["x0"]), None]:
            if w is not None and len(w["text"]) == 1 and w["text"].isalpha():
                run.append(w)
                continue
            if len(run) >= 4:
                gaps = [b["x0"] - a["x1"] for a, b in pairwise(run)]
                usual = sorted(gaps)[len(gaps) // 2]
                joined = run[0]["text"]
                for gap, letter in zip(gaps, run[1:], strict=False):
                    joined += (" " if gap > max(2 * usual, usual + 3) else "") + letter["text"]
                if " " in joined or len(joined) >= 4:
                    out.append((" ".join(x["text"] for x in run), joined))
            run = []
    return out


def respaced(text: str, rows: list[Row]) -> str:
    """The text with its letter-spaced lines (found in rows) as words."""
    for spaced, joined in letter_spaced(rows):
        text = re.sub(rf"(?<!\S){re.escape(spaced)}(?!\S)", joined, text, count=1)
    return text


def page_words(words: list[dict[str, Any]]) -> list[str]:
    """The words' texts, with those of letter-spaced lines read as words too
    ("R O L E" is also "ROLE")."""
    return [str(w.get("text", "")) for w in words] + [
        word for _, joined in letter_spaced(word_rows(words)) for word in joined.split()
    ]
