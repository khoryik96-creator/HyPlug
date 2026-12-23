"""The text of a Word file that a PDF made from it must show (pdf_check.py).

Only what is certain counts, so a paragraph is left out when Word itself may
cut or change it: text in boxes, in rows of a set height or in columns past
the page's right edge, hidden text (by itself or by its style), fields, and
paragraphs with tracked changes, which LibreOffice prints with the words that
were deleted. Other scripts than Latin are left out too.
"""

from __future__ import annotations

import unicodedata
import zipfile
from collections.abc import Iterator

from lxml import etree

from .docx_boxes import DOCUMENT, MC, UNREADABLE, W, number, part

STYLES = "word/styles.xml"

# Shorter paragraphs ("CV", a year) prove nothing, found or not.
SHORTEST = 6

_NOT_COMPARED = (W + "txbxContent", MC + "Fallback", W + "del", W + "moveFrom")
_CHANGED = (W + "ins", W + "del", W + "moveFrom", W + "moveTo")
_FIELD = (W + "fldChar", W + "fldSimple", W + "instrText")
_DEEPEST = 20  # styles based on one another


def plain(text: str) -> str:
    """Only the letters a to z and digits, without accents or case."""
    basic = "".join(c for c in text if ord(c) <= 0xFFFF)  # letters drawn as symbols: not every PDF names them
    return "".join(c for c in unicodedata.normalize("NFKD", basic).casefold() if c.isascii() and c.isalnum())


class WordText:
    """A Word file's paragraphs, each with its text as plain() has it."""

    def __init__(self, docx: zipfile.ZipFile) -> None:
        self.root = part(docx, DOCUMENT)
        self._hidden = _hidden_styles(docx)
        self._past = _columns_past_the_page(self.root)

    def body(self) -> list[tuple[etree._Element, str]]:
        """The body's paragraphs that must be in the PDF, tables included."""
        return [(p, text) for p in self.root.iter(W + "p") if (text := self._text(p, None))]

    def of_box(self, inside: etree._Element) -> list[str]:
        """The same of the text inside a box (its w:txbxContent)."""
        return [text for p in inside.iter(W + "p") if (text := self._text(p, inside))]

    def _text(self, paragraph: etree._Element, within: etree._Element | None) -> str:
        """A paragraph's text, "" when it is not compared."""
        for up in paragraph.iterancestors():
            if up is within:
                break
            if up.tag in _NOT_COMPARED:
                return ""
            if up.tag == W + "tr" and _set_height(up.find(f"{W}trPr/{W}trHeight")):
                return ""
            if up.tag == W + "tc" and self._past_the_page(up):
                return ""
        if _set_height(paragraph.find(f"{W}pPr/{W}framePr")) or _has(paragraph, *_FIELD, *_CHANGED):
            return ""
        text = plain("".join(self._shown(paragraph)))
        return text if len(text) >= SHORTEST else ""

    def _shown(self, paragraph: etree._Element) -> Iterator[str]:
        style = _named(paragraph.find(f"{W}pPr/{W}pStyle")) in self._hidden
        for t in paragraph.iter(W + "t"):
            for up in t.iterancestors():
                if up is paragraph:
                    yield t.text or ""
                    break
                if up.tag in _NOT_COMPARED or (up.tag == W + "r" and self._is_hidden(up, style)):
                    break

    def _is_hidden(self, run: etree._Element, by_paragraph: bool) -> bool:
        own = run.find(f"{W}rPr/{W}vanish")
        if own is not None:
            return _on(own)
        return by_paragraph or _named(run.find(f"{W}rPr/{W}rStyle")) in self._hidden

    def _past_the_page(self, cell: etree._Element) -> bool:
        table = next(cell.iterancestors(W + "tbl"), None)
        first = self._past.get(table)
        return first is not None and _column(cell) >= first


def _has(paragraph: etree._Element, *tags: str) -> bool:
    return any(True for _ in paragraph.iter(*tags))


def _set_height(element: etree._Element | None) -> bool:
    return element is not None and element.get(W + "hRule") == "exact"


def _on(setting: etree._Element) -> bool:
    return setting.get(W + "val") not in ("0", "false", "off")


def _named(style: etree._Element | None) -> str | None:
    return None if style is None else style.get(W + "val")


def _hidden_styles(docx: zipfile.ZipFile) -> set[str]:
    """The styles that hide their text, themselves or by the one they are based on."""
    try:
        root = part(docx, STYLES)
    except UNREADABLE:
        return set()
    styles = {name: style for style in root.iter(W + "style") if (name := style.get(W + "styleId"))}

    def hides(name: str) -> bool:
        style = styles.get(name)
        for _ in range(_DEEPEST):
            if style is None:
                break
            if (own := style.find(f"{W}rPr/{W}vanish")) is not None:
                return _on(own)
            style = styles.get(_named(style.find(W + "basedOn")) or "")
        return False

    return {name for name in styles if hides(name)}


def _columns_past_the_page(root: etree._Element) -> dict[etree._Element, int]:
    """The tables wider than their page: the number of the first column that
    starts past its right edge."""
    past: dict[etree._Element, int] = {}
    room = 0  # from the text's left edge to the page's right edge, in twentieths of a point
    for element in reversed(root.findall(f"{W}body/*")):  # a section's settings are after its text
        section = element if element.tag == W + "sectPr" else element.find(f"{W}pPr/{W}sectPr")
        if section is not None:
            room = number(section.find(W + "pgSz"), W + "w") - number(section.find(W + "pgMar"), W + "left")
        for table in element.iter(W + "tbl") if room > 0 else ():
            at = number(table.find(f"{W}tblPr/{W}tblInd"), W + "w")
            for column, width in enumerate(table.iterfind(f"{W}tblGrid/{W}gridCol")):
                if at >= room:
                    past[table] = column
                    break
                at += number(width, W + "w")
    return past


def _column(cell: etree._Element) -> int:
    """The column of its table a cell starts in."""
    before = sum(
        max(1, number(beside.find(f"{W}tcPr/{W}gridSpan"), W + "val"))
        for beside in cell.itersiblings(W + "tc", preceding=True)
    )
    return before + number(cell.getparent().find(f"{W}trPr/{W}gridBefore"), W + "val")
