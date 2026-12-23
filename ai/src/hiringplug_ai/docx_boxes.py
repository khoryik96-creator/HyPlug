"""A copy of a Word file, for LibreOffice only, whose boxes stay clear of the
table above them.

A formatted CV has a table (name, notice period, last position...) and, under
it, the About Him / Her box: a drawing that keeps its lines to itself ("top
and bottom" wrapping). Word and the Word-like editor never move the table for
the box. LibreOffice does: once the box touches the table (dragged up against
it in the editor, or a table grown down to it), it pushes the table down,
behind the box or below it, tries the page again until it gives up, and may
leave the rest of the document out (seen in 24.2 and 26.8.3).

In the copy the box starts just below the table, as Word shows it. It is made
only once pdf_check.py finds text lost or misplaced (jobs/render_pdf.py); the
Word file itself is never changed.
"""

from __future__ import annotations

import io
import zipfile
import zlib
from collections.abc import Iterator

from lxml import etree

DOCUMENT = "word/document.xml"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
WP = "{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}"
MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"

EMU_PER_POINT = 12700
# How far below the table the box starts, in points, tried in turn. What
# LibreOffice takes for touching differs by document: up to 1.5 points in a
# formatted CV, 5 in a plainer file (24.2 and 26.8.3). 3 are not seen on a
# page; 15.3 is where a formatted CV has its box when HyPlug makes it.
CLEARANCES = (3, 8, 15.3)
_LINE = 24 * EMU_PER_POINT  # more than an empty line takes

# Not a Word file, or one that cannot be looked into (damaged, locked, or a
# document.xml far larger than any CV's): LibreOffice's PDF is all there is.
UNREADABLE = (
    zipfile.BadZipFile,
    zipfile.LargeZipFile,
    zlib.error,
    RuntimeError,
    KeyError,
    etree.XMLSyntaxError,
)
_LARGEST = 50 << 20


def below_table(docx: bytes, clearance: float) -> bytes | None:
    """A copy whose boxes under a table start this many points below it, or
    where they are when that is lower; None when there is no box to move, or
    it is not a Word file that can be read."""
    clear = round(clearance * EMU_PER_POINT)
    try:
        with zipfile.ZipFile(io.BytesIO(docx)) as source:
            root = document(source)
            boxes = [(anchor, table_above(anchor)) for anchor in top_and_bottom(root)]
            moved = [_move_below(anchor, table, clear) for anchor, table in boxes if table is not None]
            if not any(moved):
                return None
            body = etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)
            out = io.BytesIO()
            with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as target:
                for item in source.infolist():
                    target.writestr(item, body if item.filename == DOCUMENT else source.read(item))
            return out.getvalue()
    except UNREADABLE:
        return None


def top_and_bottom(root: etree._Element) -> Iterator[etree._Element]:
    """The floating drawings of the body's own text that keep their lines to
    themselves (not one inside another, nor Word's older copy of one)."""
    for anchor in root.iter(WP + "anchor"):
        if anchor.find(WP + "wrapTopAndBottom") is None:
            continue
        if not any(up.tag in (W + "txbxContent", MC + "Fallback") for up in anchor.iterancestors()):
            yield anchor


def document(docx: zipfile.ZipFile) -> etree._Element:
    """A Word file's document.xml; one of UNREADABLE when there is none to read."""
    if docx.getinfo(DOCUMENT).file_size > _LARGEST:
        raise zipfile.LargeZipFile("document.xml is too large to look into")
    parser = etree.XMLParser(resolve_entities=False, huge_tree=True)
    return etree.fromstring(docx.read(DOCUMENT), parser)


def table_above(anchor: etree._Element) -> etree._Element | None:
    """The table that starts above a box, and so stays there in Word however
    far down it reaches: just before the box's paragraph (unless the box is
    wholly above where it ends), or just after it, when the box is set
    further down than the table starts (a short CV's box is)."""
    host = _host(anchor)
    if host is None or not _from_paragraph(anchor):
        return None
    down = _down(anchor)
    table, between = _next_table(host, before=True)
    if table is not None:
        size = anchor.find(WP + "extent")
        height = _number(size.get("cy")) if size is not None else 0
        return table if down + height > 0 else None
    table, between = _next_table(host, before=False)
    return table if down > (between + 1) * _LINE else None


def _host(anchor: etree._Element) -> etree._Element | None:
    """The paragraph a box is anchored to; None for one in a table's cell,
    which grows for its box, as in Word."""
    host = next(anchor.iterancestors(W + "p"), None)
    return None if host is None or any(True for _ in host.iterancestors(W + "tc")) else host


def _from_paragraph(anchor: etree._Element) -> bool:
    position = anchor.find(WP + "positionV")
    return position is not None and position.get("relativeFrom") == "paragraph"


def _down(anchor: etree._Element) -> int:
    """How far below its paragraph's top a box is set."""
    return _number(anchor.findtext(f"{WP}positionV/{WP}posOffset"))


def _next_table(paragraph: etree._Element, *, before: bool) -> tuple[etree._Element | None, int]:
    """The table beside a paragraph, and how many empty ones are between."""
    between = 0
    for beside in paragraph.itersiblings(preceding=before):
        if beside.tag == W + "tbl":
            return beside, between
        if beside.tag == W + "p" and _empty(beside):
            between += 1
        elif beside.tag not in (W + "bookmarkStart", W + "bookmarkEnd", W + "proofErr"):
            break
    return None, between


def _empty(paragraph: etree._Element) -> bool:
    return not any(True for _ in paragraph.iter(W + "t", W + "drawing", W + "pict", W + "object", W + "br"))


def _paragraph_below(table: etree._Element) -> etree._Element:
    below = next(iter(table.itersiblings()), None)
    if below is not None and below.tag == W + "p":
        return below
    paragraph = etree.Element(W + "p")  # a table right after it: Word would join them without one
    table.addnext(paragraph)
    return paragraph


def _move_below(anchor: etree._Element, table: etree._Element, clear: int) -> bool:
    """Anchor the box to the first paragraph below the table, clear of it;
    False when it is so already."""
    position = anchor.find(WP + "positionV")
    first = _paragraph_below(table)
    edge = anchor.find(WP + "effectExtent")  # a shadow's, say
    clear += _number(anchor.get("distT")) + (_number(edge.get("t")) if edge is not None else 0)
    here = _host(anchor) is first
    if position is None or (here and _down(anchor) >= clear):
        return False
    for part in list(position):
        position.remove(part)
    etree.SubElement(position, WP + "posOffset").text = str(clear)
    if not here:
        etree.SubElement(first, W + "r").append(_taken_out(anchor))
    return True


def _taken_out(anchor: etree._Element) -> etree._Element:
    """The drawing that holds this anchor (with Word's older copy of it, when
    it has one), taken out of its run."""
    drawing = next(anchor.iterancestors(W + "drawing"))
    whole = next((up for up in drawing.iterancestors(MC + "AlternateContent")), drawing)
    run = whole.getparent()
    if run is not None:
        run.remove(whole)
    return whole


def _number(value: str | None) -> int:
    try:
        return int(value or 0)
    except ValueError:
        return 0
