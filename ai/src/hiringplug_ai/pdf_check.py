"""Does a PDF made from a Word file say what the Word file says?

LibreOffice can end a layout it does not manage by leaving text out, without
an error: a one-page PDF of a three-page CV, its table pushed behind the box
below it (docx_boxes.py). So each PDF is compared with its Word file: the
body's paragraphs (tables included) are looked for in the PDF's own text.

Only what is certain counts. A paragraph is there when its beginning, middle
or end is; accents, spaces, case and punctuation are not compared, nor what
Word itself may cut or change: text in boxes, in rows of a set height, hidden
or deleted text, fields. Other scripts than Latin are not compared.
"""

from __future__ import annotations

import io
import unicodedata
import zipfile
from collections import defaultdict
from collections.abc import Iterator
from dataclasses import dataclass

import pypdfium2
from lxml import etree
from pypdfium2 import raw

from .docx_boxes import MC, UNREADABLE, W, document, table_above, top_and_bottom

# Shorter paragraphs ("CV", a year) prove nothing, found or not.
_SHORTEST = 6
_PROBE = 14  # letters looked for at a paragraph's beginning, middle and end

_NOT_COMPARED = (W + "txbxContent", MC + "Fallback", W + "del", W + "moveFrom")


@dataclass(frozen=True, order=True)
class Difference:
    """What is wrong with a PDF: the share of the body's letters that are not
    in it, and of those drawn behind a box that keeps its lines to itself, or
    below it though their table stands above it."""

    lost: float
    misplaced: float

    def any(self) -> bool:
        return self.lost > 0 or self.misplaced > 0


def compare(docx: bytes, pdf: bytes) -> Difference | None:
    """The PDF compared with the Word file it was made from; None when it is
    not a .docx, or one of them cannot be read."""
    try:
        with zipfile.ZipFile(io.BytesIO(docx)) as source:
            root = document(source)
        seen = _Drawn(pdf)
    except (*UNREADABLE, pypdfium2.PdfiumError):
        return None
    try:
        paragraphs = [(p, text) for p in root.iter(W + "p") if (text := _own_text(p))]
        letters = sum(len(text) for _, text in paragraphs)
        if not letters:
            return Difference(0, 0)
        boxes = [
            _Box(area, table_above(box))
            for box in top_and_bottom(root)
            if (area := seen.area_of(_box_texts(box))) is not None
        ]
        lost = misplaced = 0
        for p, text in paragraphs:
            spots = seen.spots(text)
            if not spots:
                lost += len(text)
            elif boxes and _misplaced(p, [seen.area(spot) for spot in spots], boxes):
                misplaced += len(text)
        return Difference(lost / letters, misplaced / letters)
    finally:
        seen.close()


def plain(text: str) -> str:
    """Only the letters a to z and digits, without accents or case."""
    basic = "".join(c for c in text if ord(c) <= 0xFFFF)  # letters drawn as symbols: not every PDF names them
    return "".join(c for c in unicodedata.normalize("NFKD", basic).casefold() if c.isascii() and c.isalnum())


def _own_text(paragraph: etree._Element) -> str:
    """The text of a body paragraph that must be in the PDF ("" for one that
    is not compared)."""
    for up in paragraph.iterancestors():
        if up.tag in _NOT_COMPARED:
            return ""
        if up.tag == W + "tr" and _set_height(up.find(f"{W}trPr/{W}trHeight")):
            return ""
    if _set_height(paragraph.find(f"{W}pPr/{W}framePr")) or _has_field(paragraph):
        return ""
    text = plain("".join(_shown(paragraph)))
    return text if len(text) >= _SHORTEST else ""


def _shown(paragraph: etree._Element) -> Iterator[str]:
    for t in paragraph.iter(W + "t"):
        for up in t.iterancestors():
            if up is paragraph:
                yield t.text or ""
                break
            if up.tag in _NOT_COMPARED or (up.tag == W + "r" and up.find(f"{W}rPr/{W}vanish") is not None):
                break


def _set_height(element: etree._Element | None) -> bool:
    return element is not None and element.get(W + "hRule") == "exact"


def _has_field(paragraph: etree._Element) -> bool:
    return any(True for _ in paragraph.iter(W + "fldChar", W + "fldSimple", W + "instrText"))


def _box_texts(anchor: etree._Element) -> list[str]:
    texts = (plain("".join(t.text or "" for t in p.iter(W + "t"))) for p in anchor.iter(W + "p"))
    return [text for text in texts if len(text) >= _SHORTEST]


@dataclass(frozen=True)
class _Area:
    page: int
    left: float
    bottom: float
    right: float
    top: float

    def behind(self, box: _Area) -> bool:
        level = self.page == box.page and box.bottom < (self.bottom + self.top) / 2 < box.top
        return level and self.left < box.right and self.right > box.left

    def below(self, box: _Area) -> bool:
        return self.page > box.page or (self.page == box.page and self.top < box.bottom)


@dataclass(frozen=True)
class _Box:
    text: _Area  # where the box's text is drawn
    table: etree._Element | None  # the table it stands under


def _misplaced(paragraph: etree._Element, spots: list[_Area], boxes: list[_Box]) -> bool:
    """Whether a paragraph, wherever it is drawn, is behind a box, or below
    one that stands under the paragraph's own table."""
    return all(any(_wrong_at(spot, paragraph, box) for box in boxes) for spot in spots)


def _wrong_at(spot: _Area, paragraph: etree._Element, box: _Box) -> bool:
    if spot.behind(box.text):
        return True
    return box.table is not None and spot.below(box.text) and box.table in paragraph.iterancestors(W + "tbl")


class _Drawn:
    """A PDF's text, letter by letter, and where each letter is."""

    def __init__(self, pdf: bytes) -> None:
        self._document = pypdfium2.PdfDocument(pdf)
        self._pages = [page.get_textpage() for page in self._document]
        letters: list[str] = []
        self._where: list[tuple[int, int]] = []  # of each letter: its page, its number on the page
        for number, page in enumerate(self._pages):
            for index in range(page.count_chars()):
                code = raw.FPDFText_GetUnicode(page, index)
                for letter in plain(chr(code)) if 0 < code <= 0xFFFF else "":
                    letters.append(letter)
                    self._where.append((number, index))
        self._text = "".join(letters)

    def close(self) -> None:
        self._document.close()

    def spots(self, text: str) -> list[int]:
        """Where a paragraph's beginning, middle and end are, everywhere they are."""
        middle = max(0, (len(text) - _PROBE) // 2)
        found: list[int] = []
        for probe in {text[:_PROBE], text[middle : middle + _PROBE], text[-_PROBE:]}:
            at = self._text.find(probe)
            while at >= 0:
                found.append(at)
                at = self._text.find(probe, at + 1)
        return found

    def area(self, spot: int) -> _Area:
        """The area of the letters from spot on, on the page of the first."""
        page = self._where[spot][0]
        boxes = [
            self._pages[page].get_charbox(index)
            for number, index in self._where[spot : spot + _SHORTEST]
            if number == page
        ]
        return _around(page, [_Area(page, *box) for box in boxes])

    def area_of(self, texts: list[str]) -> _Area | None:
        """The area a box's text takes, from the paragraphs found once only."""
        by_page = defaultdict(list)
        for text in texts:
            if len(spots := [s for s in self.spots(text) if self._text.startswith(text[:_PROBE], s)]) == 1:
                area = self.area(spots[0])
                by_page[area.page].append(area)
        if not by_page:
            return None
        page, areas = max(by_page.items(), key=lambda item: len(item[1]))
        return _around(page, areas)


def _around(page: int, areas: list[_Area]) -> _Area:
    return _Area(
        page,
        min(a.left for a in areas),
        min(a.bottom for a in areas),
        max(a.right for a in areas),
        max(a.top for a in areas),
    )
