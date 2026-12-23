"""A copy of a Word file, for LibreOffice only, whose boxes stay clear of the
text above them and on their page.

A formatted CV has a table (name, notice period, last position...) and, under
it, the About Him / Her box: a drawing that keeps its lines to itself ("top
and bottom" wrapping). Word and the Word-like editor never move the table for
the box. LibreOffice does: once the box touches the table (dragged up against
it in the editor, or a table grown down to it), it pushes the table down,
behind the box or below it, tries the page again until it gives up, and may
leave the rest of the document out (seen in 24.2 and 26.8.3).

In the copy the box starts just below the table, as Word shows it. Two more
places go wrong in LibreOffice alone: a box level with the text it is anchored
to is drawn empty, its own text printed across the lines below it, so it
starts a little lower; and one that reaches past the page's foot is cut there
(24.2) or has its text printed above it, across the body's lines (25.2 and
later), where Word keeps it on the page, so it stands at the page's foot.

A copy is made only once pdf_check.py finds text lost or misplaced
(jobs/render_pdf.py); the Word file itself is never changed.
"""

from __future__ import annotations

import io
import zipfile
import zlib
from collections.abc import Callable, Collection, Iterator

from lxml import etree

DOCUMENT = "word/document.xml"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
WP = "{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}"
MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"

EMU_PER_POINT = 12700
_EMU_PER_TWENTIETH = 635  # of a point, as Word measures pages
# How far below the table (or the top of its own text) the box starts, in
# points, tried in turn. What LibreOffice takes for touching differs by
# document: up to 1.5 points in a formatted CV, 5 in a plainer file (24.2 and
# 26.8.3). 3 are not seen on a page; 15.3 is where a formatted CV has its box
# when HyPlug makes it.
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


def clear_of_text(docx: bytes, clearance: float) -> bytes | None:
    """A copy whose boxes start this many points below the table above them,
    or below the top of the text they are anchored to, or where they are when
    that is lower; None when there is no box to move, or it is not a Word file
    that can be read."""
    clear = round(clearance * EMU_PER_POINT)

    def move(anchor: etree._Element) -> bool:
        table = table_above(anchor)
        return _lower(anchor, clear) if table is None else _move_below(anchor, table, clear)

    return _changed(docx, lambda root: [move(anchor) for anchor in list(top_and_bottom(root))])


def on_the_page(docx: bytes, boxes: Collection[int]) -> bytes | None:
    """A copy in which these boxes (their numbers, in the document's order)
    stand at the foot of their page; None as for clear_of_text."""
    if not boxes:
        return None
    return _changed(
        docx,
        lambda root: [_at_foot(anchor) for n, anchor in enumerate(list(top_and_bottom(root))) if n in boxes],
    )


def _changed(docx: bytes, change: Callable[[etree._Element], list[bool]]) -> bytes | None:
    """A copy of a Word file with this change made to its document.xml; None
    when nothing changed, or it is not a Word file that can be read."""
    try:
        with zipfile.ZipFile(io.BytesIO(docx)) as source:
            root = part(source, DOCUMENT)
            if not any(change(root)):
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


def part(docx: zipfile.ZipFile, name: str) -> etree._Element:
    """One of a Word file's XML parts; one of UNREADABLE when there is none to read."""
    if docx.getinfo(name).file_size > _LARGEST:
        raise zipfile.LargeZipFile(f"{name} is too large to look into")
    parser = etree.XMLParser(resolve_entities=False, huge_tree=True)
    return etree.fromstring(docx.read(name), parser)


def table_above(anchor: etree._Element) -> etree._Element | None:
    """The table that starts above a box, and so stays there in Word however
    far down it reaches: just before the box's paragraph (unless the box is
    wholly above where it ends), or just after it, when the box is set
    further down than the table starts (a short CV's box is)."""
    host = host_of(anchor)
    if host is None or not from_paragraph(anchor):
        return None
    below = down(anchor)
    table, between = _next_table(host, before=True)
    if table is not None:
        return table if below + _height(anchor) > 0 else None
    table, between = _next_table(host, before=False)
    return table if below > (between + 1) * _LINE else None


def host_of(anchor: etree._Element) -> etree._Element | None:
    """The paragraph a box is anchored to; None for one in a table's cell,
    which grows for its box, as in Word."""
    host = next(anchor.iterancestors(W + "p"), None)
    return None if host is None or any(True for _ in host.iterancestors(W + "tc")) else host


def from_paragraph(anchor: etree._Element) -> bool:
    """Whether a box is placed by the paragraph it is anchored to, so moves with it."""
    position = anchor.find(WP + "positionV")
    return position is not None and position.get("relativeFrom") == "paragraph"


def down(anchor: etree._Element) -> int:
    """How far below its paragraph's top a box is set."""
    return _whole(anchor.findtext(f"{WP}positionV/{WP}posOffset"))


def _height(anchor: etree._Element) -> int:
    return number(anchor.find(WP + "extent"), "cy")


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
    clear += _margin(anchor, "distT", "t")
    here = host_of(anchor) is first
    if position is None or (here and down(anchor) >= clear):
        return False
    _place(position, clear)
    if not here:
        etree.SubElement(first, W + "r").append(_taken_out(anchor))
    return True


def _lower(anchor: etree._Element, clear: int) -> bool:
    """Start a box that is level with the text it is anchored to, or above
    it, just below that text's top; False for any other box."""
    host, position = host_of(anchor), anchor.find(WP + "positionV")
    if host is None or position is None or not from_paragraph(anchor) or down(anchor) > 0:
        return False
    if not any(t.text and next(t.iterancestors(W + "p")) is host for t in host.iter(W + "t")):
        return False
    _place(position, clear + _margin(anchor, "distT", "t"))
    return True


def _at_foot(anchor: etree._Element) -> bool:
    """Stand a box at the foot of the page its paragraph is on, above the
    page's margin; False when it is too tall for that, or placed otherwise."""
    host, position = host_of(anchor), anchor.find(WP + "positionV")
    section = None if host is None else _section(host)
    if section is None or position is None or not from_paragraph(anchor):
        return False
    size, margins = section.find(W + "pgSz"), section.find(W + "pgMar")
    foot = (number(size, W + "h") - number(margins, W + "bottom")) * _EMU_PER_TWENTIETH
    top = foot - _height(anchor) - _margin(anchor, "distB", "b")
    if top < number(margins, W + "top") * _EMU_PER_TWENTIETH:
        return False
    position.set("relativeFrom", "page")
    _place(position, top)
    return True


def _section(paragraph: etree._Element) -> etree._Element | None:
    """The settings of the section a paragraph is in: they come after it."""
    top = [paragraph, *paragraph.iterancestors()][-3:][0]  # the body's own child it is, or is in
    for beside in [top, *top.itersiblings()]:
        found = beside if beside.tag == W + "sectPr" else beside.find(f"{W}pPr/{W}sectPr")
        if found is not None:
            return found
    return None


def _margin(anchor: etree._Element, distance: str, side: str) -> int:
    """The room a box keeps free on one side, with what its shadow, say, takes."""
    return _whole(anchor.get(distance)) + number(anchor.find(WP + "effectExtent"), side)


def _place(position: etree._Element, below: int) -> None:
    for old in list(position):
        position.remove(old)
    etree.SubElement(position, WP + "posOffset").text = str(below)


def _taken_out(anchor: etree._Element) -> etree._Element:
    """The drawing that holds this anchor (with Word's older copy of it, when
    it has one), taken out of its run."""
    drawing = next(anchor.iterancestors(W + "drawing"))
    whole = next((up for up in drawing.iterancestors(MC + "AlternateContent")), drawing)
    run = whole.getparent()
    if run is not None:
        run.remove(whole)
    return whole


def number(element: etree._Element | None, name: str) -> int:
    """A whole number an element has as this attribute, 0 without one."""
    return 0 if element is None else _whole(element.get(name))


def _whole(value: str | None) -> int:
    try:
        return int(value or 0)
    except ValueError:
        return 0
