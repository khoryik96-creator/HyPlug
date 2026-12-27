"""Does a PDF made from a Word file say what the Word file says?

LibreOffice can end a layout it does not manage by leaving text out, without
an error: a one-page PDF of a three-page CV, its table pushed behind the box
below it (docx_boxes.py). So each PDF is compared with its Word file: the
body's paragraphs (tables included) are looked for in the PDF's own text.

Only what is certain counts (docx_text.py says what is left out). A paragraph
is there when its beginning, middle or end is; accents, spaces, case and
punctuation are not compared. It is misplaced when its beginning is at a wrong
place and at fewer right ones than the document has it.

The text inside a box is not compared: Word too cuts it in a box that is too
short. Only a box that runs past the page's foot is, as Word keeps it on the
page: LibreOffice 24.2 cuts it there, 25.2 and later print its text above it,
across the lines of the body. Every place in the PDF is looked at once, however
often its words are repeated, so a long table takes no longer than a long text.
"""

from __future__ import annotations

import io
import json
import logging
import zipfile
from collections import defaultdict
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field
from itertools import takewhile
from statistics import median_low
from typing import NamedTuple

import pypdfium2
from lxml import etree
from pypdfium2 import raw

from .docx_boxes import (
    EMU_PER_POINT,
    UNREADABLE,
    WP,
    W,
    down,
    from_paragraph,
    host_of,
    number,
    table_above,
    top_and_bottom,
)
from .docx_text import SHORTEST, WordText, plain
from .pdfium import StoppedError, TooSlowError, answer, apart

log = logging.getLogger(__name__)

SECONDS = 60  # for one comparison; that of 17 pages takes a quarter of one
_PROBE = 14  # letters looked for at a paragraph's beginning, middle and end
_NUMBERING = 4  # letters a list may draw before each of its paragraphs: "viii"
_LINE = 24  # points: a box less high than this may show no line in Word either
_ART = "{http://schemas.openxmlformats.org/drawingml/2006/main}prstTxWarp"  # letters drawn as shapes


@dataclass(frozen=True, order=True)
class Difference:
    """What is wrong with a PDF: the share of the document's letters that are
    not in it, and of those drawn behind a box that keeps its lines to itself,
    or below it though their table stands above it. And the boxes that run past
    the page's foot, by their number in the document: those that lost text
    there, and those that must, by where the text before them ends."""

    lost: float
    misplaced: float
    past: tuple[int, ...] = field(default=(), compare=False)

    def any(self) -> bool:
        return self.lost > 0 or self.misplaced > 0


def compare(docx: bytes, pdf: bytes) -> Difference | None:
    """The PDF compared with the Word file it was made from, in a program of
    its own (pdfium.py); None when it is not a .docx, or one of them cannot be
    read, or not in time."""
    try:
        said = apart("pdf_check", str(len(docx)), data=docx + pdf, seconds=SECONDS)
    except (TooSlowError, StoppedError) as exc:
        log.warning("a pdf could not be compared with its Word file", extra={"reason": str(exc)})
        return None
    found = json.loads(said)
    return found and Difference(found["lost"], found["misplaced"], tuple(found["past"]))


def _answer(data: bytes, args: list[str]) -> bytes:
    found, at = None, int(args[0])
    if (difference := _compare(data[:at], data[at:])) is not None:
        found = {"lost": difference.lost, "misplaced": difference.misplaced, "past": difference.past}
    return json.dumps(found).encode()


def _compare(docx: bytes, pdf: bytes) -> Difference | None:
    try:
        with zipfile.ZipFile(io.BytesIO(docx)) as source:
            word = WordText(source)
        seen = _Drawn(pdf)
    except (*UNREADABLE, pypdfium2.PdfiumError):
        return None
    try:
        body = word.body()
        anchors = [
            (anchor, [word.of_box(inside) for inside in anchor.iter(W + "txbxContent")])
            for anchor in top_and_bottom(word.root)
        ]
        texts = {text for _, text in body} | {t for _, inside in anchors for part in inside for t in part}
        seen.look_for({probe for text in texts for probe in _probes(text)})
        boxes = [_box(anchor, inside, seen) for anchor, inside in anchors]
        starts = _Starts(body, seen)
        letters = sum(len(text) for _, text in body)
        lost = sum(len(text) for _, text in body if not seen.shows(text))
        past = []
        for n, (box, (anchor, _)) in enumerate(zip(boxes, anchors, strict=True)):
            if box.past_foot and (missing := sum(seen.cut_off(text) for text in box.texts)):
                past.append(n)
                lost += missing
                letters += sum(map(len, box.texts))
            elif box.area is not None and starts.past_foot(anchor, box.area.page):
                past.append(n)
        if not letters:
            return Difference(0, 0)
        return Difference(lost / letters, _misplaced(body, boxes, seen) / letters, tuple(past))
    except pypdfium2.PdfiumError:
        return None
    finally:
        seen.close()


def _probes(text: str) -> set[str]:
    middle = max(0, (len(text) - _PROBE) // 2)
    return {text[:_PROBE], text[middle : middle + _PROBE], text[-_PROBE:]}


def _everywhere(text: str, wanted: Iterable[str]) -> dict[str, list[int]]:
    """Where in a text each of these is, everywhere it is, in one reading."""
    found: dict[str, list[int]] = {probe: [] for probe in wanted}
    for length in {len(probe) for probe in found}:
        for at in range(len(text) - length + 1):
            if (spots := found.get(text[at : at + length])) is not None:
                spots.append(at)
    return found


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

    def height(self) -> float:
        return self.top - self.bottom


def _top(area: _Area) -> float:
    return area.top


def _around(areas: Sequence[_Area]) -> _Area:
    return _Area(
        areas[0].page,
        min(a.left for a in areas),
        min(a.bottom for a in areas),
        max(a.right for a in areas),
        max(a.top for a in areas),
    )


@dataclass(frozen=True)
class _Place:
    """Where a text box's own text is drawn."""

    letters: int  # how many of them are there
    certain: bool  # most are, and the same words are nowhere else
    area: _Area  # theirs, or of its first paragraph when that is not certain


@dataclass(frozen=True)
class _Box:
    """A drawing that keeps its lines to itself, with one text box in it or more."""

    texts: list[str]
    words: str  # all of its text, as plain() has it
    area: _Area | None  # where its text is drawn, when that is certain
    table: etree._Element | None  # the table it stands under
    past_foot: bool  # it runs past the page's foot, or is not in the PDF at all


def _box(anchor: etree._Element, inside: list[list[str]], seen: _Drawn) -> _Box:
    height = number(anchor.find(WP + "extent"), "cy") / EMU_PER_POINT
    drawn = [place for texts in inside if (place := seen.place_of(texts)) is not None]
    drawn.sort(key=lambda place: -place.letters)
    area = None
    # One in a table's cell keeps only that cell's lines to itself, in Word too.
    for place in drawn if host_of(anchor) is not None else ():
        both = place.area if area is None else _around([area, place.area])
        if place.certain and place.area.page == both.page and both.height() <= height:
            area = both
    if _word_may_cut(anchor):
        past_foot = False
    elif drawn:
        text = area or max((place.area for place in drawn), key=_top)
        past_foot = text.top < height <= seen.height(text.page)
    else:
        past_foot = height >= _LINE and all(art.get("prst") == "textNoShape" for art in anchor.iter(_ART))
    texts = [text for texts in inside for text in texts]
    words = plain("".join(t.text or "" for t in anchor.iter(W + "t")))
    return _Box(texts, words, area, table_above(anchor), past_foot)


class _Starts:
    """How high a box can start, by the text before the paragraph it is anchored to."""

    def __init__(self, body: list[tuple[etree._Element, str]], seen: _Drawn) -> None:
        self._texts = dict(body)
        self._seen = seen

    def past_foot(self, anchor: etree._Element, page: int) -> bool:
        """Whether a box is certain to run past the foot of this page, the one
        its own text is on."""
        host = host_of(anchor)
        height = number(anchor.find(WP + "extent"), "cy") / EMU_PER_POINT
        if host is None or _word_may_cut(anchor) or height > self._seen.height(page):
            return False
        above = self._foot_of_text_before(host, page)
        return above is not None and above - down(anchor) / EMU_PER_POINT < height

    def _foot_of_text_before(self, host: etree._Element, page: int) -> float | None:
        """How far above the page's foot the text just before a paragraph
        ends; None when it is on another page, or not certain."""
        for before in host.itersiblings(preceding=True):
            areas = [area for p in before.iter(W + "p") if (area := self._area(p)) is not None]
            if areas:
                return min(area.bottom for area in areas) if {area.page for area in areas} == {page} else None
        return None

    def _area(self, paragraph: etree._Element) -> _Area | None:
        """Where a paragraph's beginning is, when it is at one place only."""
        if paragraph not in self._texts or paragraph.find(f"{W}pPr/{W}framePr") is not None:
            return None
        spots = self._seen.spots[self._texts[paragraph][:_PROBE]]
        return self._seen.area(spots[0]) if len(spots) == 1 else None


def _word_may_cut(anchor: etree._Element) -> bool:
    """Whether a box may be cut at the page's foot, or not be seen, in Word
    too: one placed on the page itself, in a table's cell, or hidden."""
    settings = anchor.find(WP + "docPr")
    hidden = settings is not None and settings.get("hidden") in ("1", "true")
    in_hidden_text = any(run.find(f"{W}rPr/{W}vanish") is not None for run in anchor.iterancestors(W + "r"))
    return not from_paragraph(anchor) or host_of(anchor) is None or hidden or in_hidden_text


def _misplaced(body: list[tuple[etree._Element, str]], boxes: list[_Box], seen: _Drawn) -> int:
    """How many letters are in paragraphs drawn behind a box, or below one
    that stands under their own table."""
    areas = defaultdict(list)
    for box in boxes:
        if box.area is not None:
            areas[box.area.page].append(box.area)
    if not areas:
        return 0

    def behind(spot: int) -> bool:
        return any(seen.area(spot).behind(area) for area in areas.get(seen.page(spot), ()))

    # Word places a frame itself, over a box if need be.
    placed = {p: text for p, text in body if p.find(f"{W}pPr/{W}framePr") is None}
    count = _Count("\n".join(text for _, text in body), "\n".join(box.words for box in boxes), seen)
    wrong = count.certain(list(placed.values()), behind)
    for box in boxes:
        if box.area is None or box.table is None:
            continue

        def out_of_place(spot: int, area: _Area = box.area) -> bool:
            if seen.page(spot) != area.page:
                return seen.page(spot) > area.page or behind(spot)
            return seen.area(spot).below(area) or behind(spot)

        rows = [placed[p] for p in box.table.iter(W + "p") if p in placed]
        for start, letters in count.certain(rows, out_of_place).items():
            wrong[start] = max(wrong.get(start, 0), letters)
    return sum(wrong.values())


class _Count:
    """How many times each paragraph's beginning is in the document, in its
    boxes and in the PDF."""

    def __init__(self, body: str, boxes: str, seen: _Drawn) -> None:
        starts = {text[:_PROBE] for text in body.split("\n")}
        self._drawn = seen.spots
        self._boxed = {start: len(spots) for start, spots in _everywhere(boxes, starts).items()}
        self._unseen = {  # a beginning that a page's end breaks in two, say
            start: max(0, len(spots) + self._boxed[start] - len(self._drawn[start]))
            for start, spots in _everywhere(body, starts).items()
        }

    def certain(self, texts: list[str], wrong_at: Callable[[int], bool]) -> dict[str, int]:
        """Of the paragraphs with the same beginning, the letters of as many
        as are certain to be drawn at a wrong place: more than the boxes
        themselves have there, and more than there are at other places, or
        not found at all."""
        letters = defaultdict(list)
        for text in texts:
            letters[text[:_PROBE]].append(len(text))
        copies = _everywhere("\n".join(texts), letters)
        wrong = {}
        for start, lengths in letters.items():
            there = sum(map(wrong_at, self._drawn[start]))
            elsewhere = len(self._drawn[start]) - there
            certain = min(there - self._boxed[start], len(copies[start]) - elsewhere - self._unseen[start])
            if certain > 0:
                wrong[start] = sum(sorted(lengths)[:certain])
        return wrong


class _Found(NamedTuple):
    """The beginning of one of a text box's paragraphs, somewhere in the PDF."""

    shift: int  # how much further on it is than in the box
    spot: int
    letters: int  # how many of the paragraph's letters follow
    paragraph: int


class _Drawn:
    """A PDF's text, letter by letter, and where each letter is."""

    def __init__(self, pdf: bytes) -> None:
        self._document = pypdfium2.PdfDocument(pdf)
        try:
            self._read()
        except pypdfium2.PdfiumError:
            self.close()
            raise

    def _read(self) -> None:
        self._heights = [page.get_height() for page in self._document]
        self._pages = [page.get_textpage() for page in self._document]
        letters: list[str] = []
        self._where: list[tuple[int, int]] = []  # of each letter: its page, its number on the page
        for sheet, page in enumerate(self._pages):
            for index in range(page.count_chars()):
                code = raw.FPDFText_GetUnicode(page, index)
                for letter in plain(chr(code)) if 0 < code <= 0xFFFF else "":
                    letters.append(letter)
                    self._where.append((sheet, index))
        self._text = "".join(letters)
        self.spots: dict[str, list[int]] = {}  # where each probe looked for is
        self._areas: dict[int, _Area] = {}

    def close(self) -> None:
        self._document.close()

    def look_for(self, probes: Iterable[str]) -> None:
        self.spots = _everywhere(self._text, probes)

    def page(self, spot: int) -> int:
        return self._where[spot][0]

    def height(self, page: int) -> float:
        return float(self._heights[page])

    def area(self, spot: int) -> _Area:
        """The area of the first letters from spot on."""
        if spot not in self._areas:
            self._areas[spot] = self._area(spot, spot + SHORTEST)
        return self._areas[spot]

    def _area(self, start: int, end: int) -> _Area:
        """The area of these letters, those on the page of the first."""
        page = self.page(start)
        letters = [index for sheet, index in self._where[start:end] if sheet == page]
        return _around([_Area(page, *self._pages[page].get_charbox(index)) for index in letters])

    def shows(self, text: str) -> bool:
        """Whether a paragraph's beginning, middle or end is in the PDF."""
        return any(self.spots[probe] for probe in _probes(text))

    def cut_off(self, text: str) -> int:
        """How many letters at the end of a box's paragraph are not to be
        seen: LibreOffice draws a box cut at the page's foot on the next page
        too, off its edge."""
        if any(map(self._on_page, self.spots[text[-_PROBE:]])):
            return 0
        begun = [self._as_far_as(text, spot) for spot in self.spots[text[:_PROBE]] if self._on_page(spot)]
        return len(text) - max(begun, default=0)

    def _on_page(self, spot: int) -> bool:
        area = self.area(spot)
        return 0 < (area.bottom + area.top) / 2 < self.height(area.page)

    def _as_far_as(self, text: str, spot: int) -> int:
        """How many letters of a paragraph that begins at spot are there."""
        drawn = zip(text, self._text[spot : spot + len(text)], strict=False)
        return sum(1 for _ in takewhile(lambda pair: pair[0] == pair[1], drawn))

    def place_of(self, texts: list[str]) -> _Place | None:
        """Where a text box's own paragraphs are. The same words may be
        elsewhere too, but a box is drawn one paragraph after the other: each
        as far on from the first as in the box, but for the numbers its lists
        draw. The place with the most of its letters is its own. None when it is
        not in the PDF."""
        found = []
        before = 0
        for n, text in enumerate(texts):
            for spot in self.spots[text[:_PROBE]]:
                if self._on_page(spot):
                    found.append(_Found(spot - before, spot, self._as_far_as(text, spot), n))
            before += len(text)
        found.sort()
        own, letters = self._together(found, _NUMBERING * len(texts))
        if not own:
            return None
        mine = set(own)
        _, others = self._together([one for one in found if one not in mine], _NUMBERING * len(texts))
        usual = median_low(one.shift for one in own)
        own.sort(key=lambda one: -abs(one.shift - usual))  # of the same words twice, the one in line stays
        parts = {one.paragraph: self._area(one.spot, one.spot + one.letters) for one in own}
        if letters * 2 > before and others * 2 < letters:
            return _Place(letters, True, _around(list(parts.values())))
        # Cut short or said twice: it still has its first line, at the highest place that can be it.
        begun = [self._area(one.spot, one.spot + one.letters) for one in found if one.paragraph == 0]
        return _Place(letters, False, max(begun, key=_top)) if begun else None

    def _together(self, found: list[_Found], apart: int) -> tuple[list[_Found], int]:
        """Those that are in line with one another on one page, the ones with
        the most letters, and how many letters that is."""
        best: list[_Found] = []
        first = most = 0
        for last, one in enumerate(found):
            while found[first].shift < one.shift - apart:
                first += 1
            near = [
                other for other in found[first : last + 1] if self.page(other.spot) == self.page(one.spot)
            ]
            there = {
                other.paragraph: other.letters for other in sorted(near, key=lambda other: other.letters)
            }
            if (letters := sum(there.values())) > most:
                best, most = near, letters
        return best, most


if __name__ == "__main__":
    answer(_answer)
