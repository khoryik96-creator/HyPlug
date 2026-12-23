"""document.render_pdf: a formatted CV edited in the Word-like editor, whose
About Him / Her box was dragged up against the table above it. LibreOffice
pushed the table under the box and left most of the CV out (one page of
three); the Word file was fine. All text is invented."""

from __future__ import annotations

import io
import re
import zipfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pdfplumber
import pytest
from lxml import etree

from hiringplug_ai import cvstudio, docx_boxes, docx_text, office, pdf_check
from hiringplug_ai.jobs import render_pdf

NAMESPACES = " ".join(
    f'xmlns:{prefix}="{uri}"'
    for prefix, uri in {
        "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
        "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
        "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
        "mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
        "wps": "http://schemas.microsoft.com/office/word/2010/wordprocessingShape",
        "wp14": "http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing",
        "v": "urn:schemas-microsoft-com:vml",
        "o": "urn:schemas-microsoft-com:office:office",
    }.items()
)
EMPTY = "<w:p/>"
SUMMARY = [
    "ABOUT HER",
    "Orders executive with six years in trading.",
    "Runs the orders desk for forty customers.",
]
WORK = [f"Point {n}: kept the monthly stock and sales reports of branch {n} right." for n in range(1, 71)]
TERMS = "These closing terms are pinned to the foot of the last page."
POINT = 12700


def paragraph(text: str, settings: str = "") -> str:
    return f'<w:p>{settings}<w:r><w:t xml:space="preserve">{text}</w:t></w:r></w:p>'


def table(position: str = "Orders Executive") -> str:
    rows = [
        ("Dana Lim", "NOTICE PERIOD: 1 month"),
        (f"LAST POSITION: {position}", "LAST COMPANY: Northwind Trading"),
    ]
    cells = [
        "".join(
            f'<w:tc><w:tcPr><w:tcW w:w="4500" w:type="dxa"/></w:tcPr>{paragraph(cell)}</w:tc>' for cell in row
        )
        for row in rows
    ]
    grid = '<w:tblGrid><w:gridCol w:w="4500"/><w:gridCol w:w="4500"/></w:tblGrid>'
    settings = '<w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr>'
    return f"<w:tbl>{settings}{grid}{''.join(f'<w:tr>{row}</w:tr>' for row in cells)}</w:tbl>"


def box(points_down: float) -> str:
    """The About box as the Word-like editor writes it: a drawing that keeps
    its lines to itself, with Word's older copy of it."""
    down = round(points_down * POINT)
    inside = f"<w:txbxContent>{''.join(paragraph(line) for line in SUMMARY)}</w:txbxContent>"
    drawing = f"""<w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0"
 relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">
<wp:simplePos x="0" y="0"/>
<wp:positionH relativeFrom="margin"><wp:posOffset>-69850</wp:posOffset></wp:positionH>
<wp:positionV relativeFrom="paragraph"><wp:posOffset>{down}</wp:posOffset></wp:positionV>
<wp:extent cx="5730875" cy="3780790"/><wp:effectExtent l="0" t="0" r="3175" b="0"/><wp:wrapTopAndBottom/>
<wp:docPr id="5" name="Group 28"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData
 uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm>
<a:off x="0" y="0"/><a:ext cx="5730875" cy="3780790"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
<a:solidFill><a:srgbClr val="EAEAFE"/></a:solidFill></wps:spPr><wps:txbx>{inside}</wps:txbx><wps:bodyPr>
<a:noAutofit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing>"""
    older = f"""<w:pict><v:rect style="position:absolute;width:451.2pt;height:297.7pt" fillcolor="#EAEAFE">
<v:textbox>{inside}</v:textbox></v:rect></w:pict>"""
    return (
        f'<w:r><mc:AlternateContent><mc:Choice Requires="wps">{drawing}</mc:Choice>'
        f"<mc:Fallback>{older}</mc:Fallback></mc:AlternateContent></w:r>"
    )


def word_file(body: str) -> bytes:
    frame = (
        '<w:pPr><w:framePr w:w="9026" w:wrap="around" w:vAnchor="margin" w:hAnchor="margin" w:xAlign="left"'
        ' w:yAlign="bottom"/></w:pPr>'
    )
    page = (
        '<w:pgSz w:w="11900" w:h="16840"/>'
        '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>'
    )
    body = f"{body}{paragraph(TERMS, frame)}{EMPTY}<w:sectPr>{page}</w:sectPr>"
    document = f'<w:document {NAMESPACES} mc:Ignorable="wp14"><w:body>{body}</w:body></w:document>'
    kind = "application/vnd.openxmlformats"
    main = f"{kind}-officedocument.wordprocessingml.document.main+xml"
    parts = {
        "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        f'<Default Extension="rels" ContentType="{kind}-package.relationships+xml"/><Override'
        f' PartName="/word/document.xml" ContentType="{main}"/>'
        "</Types>",
        "_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
        'officeDocument" Target="word/document.xml"/></Relationships>',
        "word/document.xml": document,
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as target:
        for name, xml in parts.items():
            target.writestr(name, xml)
    return out.getvalue()


def work() -> str:
    return EMPTY * 2 + paragraph("WORK EXPERIENCES") + "".join(map(paragraph, WORK))


def dragged_up(points_down: float) -> bytes:
    """The box anchored to the paragraph below the table, as the editor
    leaves it once dragged."""
    return word_file(f"{EMPTY}{table()}<w:p>{box(points_down)}</w:p>{work()}")


def lines(pdf: bytes) -> list[tuple[int, float, str]]:
    """Each line of the PDF: its page, how far down it starts, its text."""
    with pdfplumber.open(io.BytesIO(pdf)) as document:
        return [
            (number, line["top"], line["text"])
            for number, page in enumerate(document.pages, 1)
            for line in page.extract_text_lines()
        ]


def place(found: list[tuple[int, float, str]], text: str) -> tuple[int, float]:
    """The page and height of the one line with this text."""
    [spot] = [(page, top) for page, top, line in found if text in line]
    return spot


def made(data: bytes) -> list[tuple[int, float, str]]:
    assert office.available(), "LibreOffice is needed to make PDFs (see AGENTS.md)"
    pdf, error = render_pdf.make_pdf(data)
    assert pdf is not None, error
    return lines(pdf)


@pytest.mark.parametrize("points_down", [0.25, -5, -40])
def test_a_box_dragged_up_to_the_table_leaves_nothing_out(points_down: float) -> None:
    found = made(dragged_up(points_down))
    text = " ".join(line for _, _, line in found)
    missing = [line for line in [*WORK, *SUMMARY, "WORK EXPERIENCES", TERMS] if line not in text]
    assert missing == [], "left out of the preview"
    in_order = [
        place(found, t) for t in ("Dana Lim", "LAST POSITION", "ABOUT HER", SUMMARY[-1], "WORK EXPERIENCES")
    ]
    assert in_order == sorted(in_order), "the table, the box below it, then the work"
    assert {page for page, _ in in_order} == {1}


def formatted_cv() -> bytes:
    """A formatted CV as HyPlug makes it, its box anchored below the table
    (a summary of several lines)."""
    summary = [f"Runs the orders desk for the customers of branch {n}, " * 3 for n in range(1, 10)]
    points = [f"Kept the monthly stock and sales reports of branch {n} right." for n in range(1, 25)]
    role = {"title": "Orders Executive", "date_range": "Jan 2021 to Present", "bullets": points}
    cv: dict[str, Any] = {
        "candidate": {"name": "Dana Lim", "position": "Orders Executive", "company": "Contoh Logistik"},
        "summary_bullets": summary,
        "work_experiences": [
            {"company": "Contoh Logistik", "date_range": "Jan 2021 to Present", "roles": [role]},
        ],
        "education": [],
        "certifications": [],
        "skills": ["Stock control", "Forklift licence"],
    }
    return cvstudio.render(cv, alignment="left", bullet_levels=[])


def with_box_at(docx: bytes, points_down: float) -> bytes:
    """The same Word file with its box dragged up to so far below its paragraph's top."""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(docx)) as source, zipfile.ZipFile(out, "w") as target:
        for item in source.infolist():
            part = source.read(item)
            if item.filename == docx_boxes.DOCUMENT:
                place = rb'(<wp:positionV relativeFrom="paragraph"><wp:posOffset>)194310<'
                part, moved = re.subn(place, rb"\g<1>%d<" % round(points_down * POINT), part)
                assert moved == 1, "the box is where the renderer puts it"
            target.writestr(item, part)
    return out.getvalue()


@pytest.mark.parametrize("points_down", [-3, -40])
def test_a_formatted_cv_with_its_box_dragged_up_is_shown_whole(points_down: float) -> None:
    """HyPlug's own CV, its box moved in the Word-like editor: the preview was
    one page, without the work experience, the table hidden behind the box."""
    data = with_box_at(formatted_cv(), points_down)
    pdf, error = render_pdf.make_pdf(data)
    assert pdf is not None, error
    assert pdf_check.compare(data, pdf) == pdf_check.Difference(0, 0)
    found = lines(pdf)
    order = [
        place(found, text) for text in ("Dana Lim", "ABOUT HIM / HER", "branch 24 right", "This Introduction")
    ]
    assert order == sorted(order)
    assert order[0][0] == order[1][0] == 1, "the table and the box on the first page"


def test_a_table_grown_down_to_the_box_is_not_hidden_behind_it() -> None:
    """A short CV's box is anchored above the table, at a set height: a longer
    last position makes the table reach it."""
    long = (
        "Orders Executive for Deliveries, Suppliers and Stock Control in the northern branches " * 4 + "Ipoh"
    )
    found = made(word_file(f"<w:p>{box(100)}</w:p>{table(long)}{work()}"))
    in_order = [place(found, text) for text in ("Dana Lim", "Ipoh", "ABOUT HER", "WORK EXPERIENCES")]
    assert in_order == sorted(in_order)


def test_a_box_clear_of_the_table_is_left_as_it_is(monkeypatch: pytest.MonkeyPatch) -> None:
    turns = counted(monkeypatch, office.convert)
    found = made(dragged_up(15.3))
    assert len(turns) == 1, "made once, from the Word file itself"
    assert place(found, "LAST POSITION") < place(found, "ABOUT HER") < place(found, "WORK EXPERIENCES")


Convert = Callable[[Path, Path, str], bytes | None]


def counted(monkeypatch: pytest.MonkeyPatch, convert: Convert) -> list[bytes]:
    """The files given to LibreOffice from here on, converted by convert."""
    given: list[bytes] = []

    def one(path: Path, tmp: Path, to: str) -> bytes | None:
        given.append(path.read_bytes())
        return convert(path, tmp, to)

    monkeypatch.setattr(office, "convert", one)
    return given


def test_a_preview_that_leaves_a_section_out_is_not_shown(monkeypatch: pytest.MonkeyPatch) -> None:
    """Whatever the cause: a PDF without the work experience is never shown
    as if it were the CV."""
    without_work, _ = render_pdf.make_pdf(word_file(EMPTY + table()))
    assert without_work is not None
    plain_cv = word_file(EMPTY + table() + work())
    given = counted(monkeypatch, lambda _path, _tmp, _to: without_work)
    assert render_pdf.make_pdf(plain_cv) == (None, render_pdf.WRONG)
    assert given == [plain_cv], "no box to move: not tried again"


def test_a_preview_with_the_table_hidden_is_not_shown(monkeypatch: pytest.MonkeyPatch) -> None:
    """All of the text is there, but the name and position are behind the box
    or below it, and no copy comes out better."""
    data = dragged_up(0.25)
    out_of_order = office_pdf(data)
    given = counted(monkeypatch, lambda _path, _tmp, _to: out_of_order)
    assert render_pdf.make_pdf(data) == (None, render_pdf.WRONG)
    assert len(given) == 1 + len(docx_boxes.CLEARANCES), "every distance was tried"


def office_pdf(data: bytes) -> bytes:
    """What LibreOffice makes of a Word file, right or wrong."""
    pdf = render_pdf._convert(data)
    assert pdf is not None
    return pdf


def test_the_copy_is_shown_only_when_it_is_better(monkeypatch: pytest.MonkeyPatch) -> None:
    whole, _ = render_pdf.make_pdf(dragged_up(15.3))
    broken, _ = render_pdf.make_pdf(word_file(EMPTY + table()))
    data = dragged_up(0)
    given = counted(monkeypatch, lambda path, _tmp, _to: broken if path.read_bytes() == data else whole)
    assert render_pdf.make_pdf(data) == (whole, None)
    assert len(given) == 2, "right at the first try: no other copy"
    counted(monkeypatch, lambda path, _tmp, _to: broken if path.read_bytes() == data else None)
    assert render_pdf.make_pdf(data) == (None, render_pdf.WRONG), "the copy could not be made either"


def test_what_word_itself_hides_or_changes_is_not_missed() -> None:
    def run(text: str, settings: str) -> str:
        return f"<w:r><w:rPr>{settings}</w:rPr><w:t>{text}</w:t></w:r>"

    field = '<w:r><w:fldChar w:fldCharType="{}"/></w:r>'
    body = "".join(
        [
            paragraph("Arif Rahman keeps the café\u2019s stock, “first in, first out”"),
            f"<w:p>{run('A note, hidden', '<w:vanish/>')}{run('SHOWN in capitals', '<w:caps/>')}</w:p>",
            '<w:p><w:del w:id="1" w:author="Mei Tan"><w:r><w:delText>A line gone</w:delText></w:r></w:del>'
            "</w:p>",
            f"<w:p>{field.format('begin')}<w:r><w:instrText>AUTHOR</w:instrText></w:r>{field.format('separate')}"
            f"<w:r><w:t>A name from long ago</w:t></w:r>{field.format('end')}</w:p>",
            '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:trPr>'
            f'<w:trHeight w:val="300" w:hRule="exact"/></w:trPr><w:tc>{paragraph("Seen")}'
            f"{paragraph('Cut off by the row height')}</w:tc></w:tr></w:tbl>",
            paragraph("仓库主管"),
        ]
    )
    data = word_file(body)
    pdf, error = render_pdf.make_pdf(data)
    assert pdf is not None, error
    assert pdf_check.compare(data, pdf) == pdf_check.Difference(0, 0)


def test_only_a_word_file_is_compared() -> None:
    pdf, _ = render_pdf.make_pdf(dragged_up(15.3))
    assert pdf is not None
    for other in (b"{\\rtf1 Orders Executive}", b"PK\x03\x04 a broken file", b""):
        assert pdf_check.compare(other, pdf) is None
        assert docx_boxes.clear_of_text(other, 3) is None
    assert pdf_check.compare(dragged_up(15.3), b"%PDF-1.4 nothing in it") is None


def test_the_copy_changes_the_box_and_nothing_else() -> None:
    data = dragged_up(0.25)
    copy = docx_boxes.clear_of_text(data, 3)
    assert copy is not None
    with zipfile.ZipFile(io.BytesIO(data)) as before, zipfile.ZipFile(io.BytesIO(copy)) as after:
        assert before.namelist() == after.namelist()
        moved = after.read(docx_boxes.DOCUMENT).decode()
    assert f"<wp:posOffset>{3 * POINT}</wp:posOffset>" in moved
    text = docx_text.plain("".join(etree.fromstring(moved.encode()).itertext()))
    assert all(docx_text.plain(line) in text for line in [*SUMMARY, *WORK, TERMS])


def test_a_box_that_touches_no_table_is_not_moved() -> None:
    def moved(body: str) -> bool:
        return docx_boxes.clear_of_text(word_file(body), 3) is not None

    assert moved(f"{table()}<w:p>{box(2)}</w:p>{work()}")
    assert not moved(f"{table()}<w:p>{box(5)}</w:p>{work()}"), "clear of the table above it"
    assert not moved(f"{table()}{paragraph('Between')}<w:p>{box(-5)}</w:p>{work()}"), "not beside the table"
    assert not moved(f"{EMPTY * 30}{table()}<w:p>{box(-400)}</w:p>{work()}"), "wholly above the table"
    assert not moved(f"<w:p>{box(5)}</w:p>{work()}"), "no table"
    in_a_cell = table().replace("</w:p></w:tc>", f"{box(-5)}</w:p></w:tc>", 1)
    assert not moved(in_a_cell + work()), "in the table: the cell grows for it"
