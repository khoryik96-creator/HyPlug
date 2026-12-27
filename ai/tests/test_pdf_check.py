"""The check of a PDF against its Word file (pdf_check.py): what is wrong is
found and mended, and a document that comes out right is never refused. The
documents are made here and turned into PDFs by LibreOffice; all text is
invented."""

from __future__ import annotations

import io
import re
import zipfile
from collections.abc import Callable
from copy import deepcopy
from typing import Any

import pypdfium2
import pytest
from lxml import etree

from hiringplug_ai import cvstudio, docx_boxes, pdf_check
from hiringplug_ai.docx_boxes import DOCUMENT, WP, W
from hiringplug_ai.jobs import render_pdf

from .test_render_pdf_boxes import (
    EMPTY,
    POINT,
    SUMMARY,
    box,
    counted,
    lines,
    made,
    office_pdf,
    paragraph,
    place,
    table,
    word_file,
    work,
)

RIGHT = pdf_check.Difference(0, 0)
POINTS = [
    "Plans the daily rota for both shifts of the northern warehouse.",
    "Checks every delivery note against its invoice before noon.",
    "Trains new pickers on scanners, safety rules and returns.",
    "Agrees collection dates with forty suppliers in the region.",
    "Reports stock losses to the branch manager each Friday.",
]


def wrong(data: bytes) -> pdf_check.Difference:
    """What is wrong with LibreOffice's own PDF of a Word file."""
    difference = pdf_check.compare(data, office_pdf(data))
    assert difference is not None
    return difference


def cv(summary: list[str], jobs: int = 3) -> bytes:
    """A formatted CV as HyPlug makes it."""
    roles = [
        {
            "title": f"Orders Executive {n}",
            "date_range": f"Jan {2020 - n} to Dec {2020 - n}",
            "bullets": [f"{point[:-1]}, year {n}." for point in POINTS],
        }
        for n in range(jobs)
    ]
    content: dict[str, Any] = {
        "candidate": {"name": "Dana Lim", "position": "Orders Executive", "company": "Contoh Logistik"},
        "summary_bullets": summary,
        "work_experiences": [
            {"company": f"Northwind Trading {n}", "date_range": role["date_range"], "roles": [role]}
            for n, role in enumerate(roles)
        ],
        "education": [],
        "certifications": [],
        "skills": ["Stock control"],
    }
    return cvstudio.render(content, alignment="left", bullet_levels=[])


def edited(data: bytes, change: Callable[[etree._Element, etree._Element], None]) -> bytes:
    """The Word file after an edit of its body and its box."""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as source, zipfile.ZipFile(out, "w") as target:
        root = docx_boxes.part(source, DOCUMENT)
        [anchor] = docx_boxes.top_and_bottom(root)
        change(root.find(W + "body"), anchor)
        for item in source.infolist():
            target.writestr(item, etree.tostring(root) if item.filename == DOCUMENT else source.read(item))
    return out.getvalue()


def dragged(anchor: etree._Element, points: float) -> None:
    down = anchor.find(f"{WP}positionV/{WP}posOffset")
    down.text = str(int(down.text) + round(points * POINT))


SUMMARY_POINTS = [
    f"Runs the orders desk of branch {n}, with its suppliers, stock counts and delivery dates, "
    f"and keeps the promises made to the customers there; point {n} of the summary."
    for n in range(8)
]


def test_a_redlined_job_description_is_shown() -> None:
    """LibreOffice prints the words a client deleted between the ones that
    stay: the PDF is right, though it does not say what the text now says."""

    def run(text: str) -> str:
        return f'<w:r><w:t xml:space="preserve">{text}</w:t></w:r>'

    def gone(text: str) -> str:
        words = f'<w:r><w:delText xml:space="preserve">{text}</w:delText></w:r>'
        return f'<w:del w:id="1" w:author="Mei Tan" w:date="2026-01-05T00:00:00Z">{words}</w:del>'

    def new(text: str) -> str:
        return f'<w:ins w:id="2" w:author="Mei Tan" w:date="2026-01-05T00:00:00Z">{run(text)}</w:ins>'

    duties = [
        [run("Lead "), gone("ten"), new("fourteen"), run(" pickers")],
        [run("Plan the "), gone("weekly"), new("daily"), run(" rota")],
        [run("Check "), gone("incoming"), new("all"), run(" stock "), gone("by hand"), new("with scanners")],
        [run("Report "), gone("losses"), new("stock losses"), run(" to the "), gone("owner")],
    ]
    data = word_file(
        paragraph("Job description: Warehouse Supervisor")
        + "".join(f"<w:p>{''.join(duty)}</w:p>" for duty in duties)
        + paragraph("Contoh Logistik has six branches in the north.")
    )
    text = " ".join(line for _, _, line in made(data))
    assert "Warehouse Supervisor" in text
    assert "with scanners" in text
    assert wrong(data) == RIGHT


def test_a_long_table_with_the_same_words_takes_no_longer(monkeypatch: pytest.MonkeyPatch) -> None:
    """Each place in the PDF is looked at a few times at most, not once more
    for every row that has the same words (12 pages took 27 seconds)."""

    def row(n: int) -> str:
        cells = [f"{n} Jan 2026", "Completed on time", "Northwind Trading"]
        return "<w:tr>" + "".join(f"<w:tc><w:tcPr/>{paragraph(cell)}</w:tc>" for cell in cells) + "</w:tr>"

    grid = "<w:tblPr/><w:tblGrid>" + '<w:gridCol w:w="3000"/>' * 3 + "</w:tblGrid>"
    rows = "".join(row(n) for n in range(150))
    data = word_file(f"<w:p>{box(0)}</w:p><w:tbl>{grid}{rows}</w:tbl>")
    pdf = office_pdf(data)
    looks = 0
    look = pypdfium2.PdfTextPage.get_charbox

    def one(page: pypdfium2.PdfTextPage, *args: Any, **settings: Any) -> Any:
        nonlocal looks
        looks += 1
        return look(page, *args, **settings)

    monkeypatch.setattr(pypdfium2.PdfTextPage, "get_charbox", one)
    assert pdf_check._compare(data, pdf) == RIGHT  # in this process, where the looks are counted
    letters = sum(len(line) for _, _, line in lines(pdf))
    assert 0 < looks < 2 * letters


@pytest.mark.parametrize("points_down", [0, -20])
def test_a_box_level_with_the_first_point_is_not_printed_across_it(points_down: float) -> None:
    """The box was anchored to the first job's first point: LibreOffice drew
    it empty, and its text across the points below."""

    def move(body: etree._Element, anchor: etree._Element) -> None:
        first = next(p for p in body.iter(W + "p") if POINTS[0][:-1] in "".join(p.itertext(W + "t")))
        run = etree.Element(W + "r")
        run.append(docx_boxes._taken_out(anchor))
        first.insert(1, run)
        anchor.find(f"{WP}positionV/{WP}posOffset").text = str(points_down * POINT)

    data = edited(cv(SUMMARY_POINTS[:3]), move)
    assert wrong(data).misplaced > render_pdf.MOST_MISPLACED
    pdf, error = render_pdf.make_pdf(data)
    assert pdf is not None, error
    assert pdf_check.compare(data, pdf) == RIGHT
    found = lines(pdf)
    in_order = [
        place(found, text) for text in ("ABOUT HIM", "point 2 of the summary", "northern warehouse, year 0")
    ]
    assert in_order == sorted(in_order)


@pytest.mark.parametrize("points_down", [350, 700])
def test_a_box_dragged_past_the_foot_of_the_page_is_shown_whole(points_down: float) -> None:
    """Word keeps the box on its page. LibreOffice 24.2 cut it at the page's
    foot, or left all of it out; 25.2 (the server's) and 26.2 printed its text
    above it, across the jobs, and the PDF was refused."""
    data = edited(cv(SUMMARY_POINTS), lambda _, anchor: dragged(anchor, points_down))
    found = wrong(data)
    assert found.any()
    assert found.past == (0,)
    pdf, error = render_pdf.make_pdf(data)
    assert pdf is not None, error
    assert pdf_check.compare(data, pdf) == RIGHT
    text = " ".join(line for _, _, line in lines(pdf))
    assert [n for n in range(8) if f"point {n} of the summary" not in text] == []


def longer_table(body: etree._Element, anchor: etree._Element) -> None:
    """Two rows more, and the box dragged down: it has hardly room below them."""
    last = body.findall(f"{W}tbl/{W}tr")[-1]
    for _ in range(2):
        last.addnext(deepcopy(last))
    anchor.find(f"{WP}positionV/{WP}posOffset").text = str(250 * POINT)


def line_above_box(body: etree._Element, anchor: etree._Element) -> None:
    """A line typed between the table and a box that was made shorter, and
    dragged up onto that line: it has room on the page."""
    host = docx_boxes.host_of(anchor)
    assert host is not None
    typed = etree.SubElement(etree.Element(W + "body"), W + "p")
    etree.SubElement(etree.SubElement(typed, W + "r"), W + "t").text = "Introduced to Contoh Logistik"
    host.addprevious(typed)
    height = anchor.find(WP + "extent").get("cy")
    for part in anchor.iter():
        if part.get("cy") == height:
            part.set("cy", str(330 * POINT))
    anchor.find(f"{WP}positionV/{WP}posOffset").text = str(-3 * POINT)


def shown(data: bytes) -> list[tuple[int, float, str]] | None:
    """The preview's lines; None when it is refused, which is better than one in another order."""
    pdf, error = render_pdf.make_pdf(data)
    assert pdf is not None or error == render_pdf.WRONG
    return None if pdf is None else lines(pdf)


def test_a_box_at_the_foot_never_goes_to_the_next_page() -> None:
    """There was no room left for it below the table: it came after the first
    job, on page 2, with all of its text, so that was shown."""
    found = shown(edited(cv(SUMMARY_POINTS), longer_table))
    assert found is None or place(found, "ABOUT HIM / HER")[0] == 1


def test_a_box_that_has_room_is_not_put_at_the_foot() -> None:
    """LibreOffice printed the line before it below it: measured from there it
    was past the foot, and came after the first job."""
    found = shown(edited(cv(SUMMARY_POINTS[:5]), line_above_box))
    assert found is None or place(found, "ABOUT HIM / HER") < place(found, "WORK EXPERIENCES")


def test_a_box_whose_text_is_printed_above_it_is_past_the_foot() -> None:
    """As LibreOffice 25.2 draws one dragged 350 points down, whichever version
    runs here: nothing is cut, so only where the table ends says it."""
    data = edited(cv(SUMMARY_POINTS), lambda _, anchor: dragged(anchor, 350))
    # Its text as that version prints it: at its height were it on the page.
    drawn = office_pdf(edited(cv(SUMMARY_POINTS), lambda _, anchor: dragged(anchor, 60)))
    found = pdf_check.compare(data, drawn)
    assert found is not None
    assert found.lost == 0
    assert found.past == (0,)
    near = edited(cv(SUMMARY_POINTS), lambda _, anchor: dragged(anchor, 60))
    assert wrong(near).past == (), "one that ends on the page is left where it is"


def test_what_word_cuts_in_a_box_that_is_too_short_is_not_missed() -> None:
    small = box(15).replace('cy="3780790"', f'cy="{30 * POINT}"')
    data = word_file(f"{table()}<w:p>{small}</w:p>{work()}")
    assert SUMMARY[-1] not in " ".join(line for _, _, line in made(data)), "cut, as in Word"
    assert wrong(data) == RIGHT


def test_a_box_too_short_is_not_looked_for_at_another_place() -> None:
    """Its last point, cut in the box, is said again at the page's foot: that
    is not where the box is, so not why its other points are cut."""
    inside = "".join(map(paragraph, [f"Branch {n}" for n in range(12)] + SUMMARY_POINTS[:4]))
    small = box(0).replace('cy="3780790"', f'cy="{120 * POINT}"')
    small = small.replace("</w:txbxContent>", f"{inside}</w:txbxContent>")
    rows = "".join(paragraph(f"Line {n} of the work.") for n in range(39))
    data = word_file(f"<w:p>{small}</w:p>{rows}{paragraph(SUMMARY_POINTS[3])}")
    said = [spot[:2] for spot in lines(office_pdf(data)) if SUMMARY_POINTS[3][:40] in spot[2]]
    assert len(said) == 1, "in the box it is cut, as in Word"
    assert said[0][0] == 1
    assert said[0][1] > 725, "at the foot of the page"
    assert wrong(data) == RIGHT


def test_a_box_left_out_is_noticed_unless_it_is_hidden_in_word_too() -> None:
    """Its first point begins like the position in the table, which is there."""
    far = box(900)
    data = word_file(f"{table()}<w:p>{far}</w:p>{work()}")
    assert wrong(data).past == (0,)
    assert SUMMARY[-1] in " ".join(line for _, _, line in made(data))
    hidden = far.replace("<w:r>", "<w:r><w:rPr><w:vanish/></w:rPr>", 1)
    assert wrong(word_file(f"{table()}<w:p>{hidden}</w:p>{work()}")) == RIGHT


def test_a_box_that_says_what_other_lines_say_is_not_mistaken_for_them() -> None:
    """The box's only point begins like the position in the table, and a CV
    whose box repeats a point of the first job: both come out right."""
    for summary in (["Orders Executive with six years in trading and logistics."], [POINTS[0]]):
        assert wrong(cv(summary, jobs=1)) == RIGHT
    same = "Northwind Trading"
    twice = box(15).replace(SUMMARY[0], same).replace(SUMMARY[1], "").replace(SUMMARY[2], "")
    data = word_file(f"{paragraph(same)}{paragraph('Rows below')}{table()}<w:p>{twice}</w:p>{work()}")
    assert wrong(data) == RIGHT


def test_a_paragraph_repeated_behind_the_box_is_still_noticed() -> None:
    """The company in the hidden table is named again further on."""
    again = paragraph("LAST COMPANY: Northwind Trading") + paragraph("Dana Lim")
    data = word_file(f"{EMPTY}{table()}<w:p>{box(0.25)}</w:p>{work()}{again}")
    pdf = office_pdf(data)
    without = word_file(f"{EMPTY}{table()}<w:p>{box(0.25)}</w:p>{work()}")
    found, plain = pdf_check.compare(data, pdf), wrong(without)
    assert found is not None
    assert plain.misplaced > 0
    assert found.misplaced > plain.misplaced * 0.8


def with_styles(data: bytes, styles: str) -> bytes:
    """The Word file with these styles."""
    kind = "application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"
    part = f'<Override PartName="/word/styles.xml" ContentType="{kind}"/>'
    schemas = "http://schemas.openxmlformats.org"
    link = (
        f'<Relationships xmlns="{schemas}/package/2006/relationships"><Relationship Id="rId1"'
        f' Type="{schemas}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'
    )
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as source, zipfile.ZipFile(out, "w") as target:
        for item in source.infolist():
            text = source.read(item).decode()
            target.writestr(item, text.replace("</Types>", f"{part}</Types>"))
        target.writestr("word/_rels/document.xml.rels", link)
        target.writestr("word/styles.xml", f'<w:styles xmlns:w="{W[1:-1]}">{styles}</w:styles>')
    return out.getvalue()


def test_text_hidden_by_a_style_is_not_missed() -> None:
    def style(kind: str, name: str, rest: str) -> str:
        return f'<w:style w:type="{kind}" w:styleId="{name}"><w:name w:val="{name}"/>{rest}</w:style>'

    hidden, on_note = "<w:rPr><w:vanish/></w:rPr>", '<w:basedOn w:val="Note"/>'
    styles = "".join(
        [
            style("paragraph", "Note", hidden),
            style("paragraph", "Reply", on_note),
            style("paragraph", "Open", f'{on_note}<w:rPr><w:vanish w:val="0"/></w:rPr>'),
            style("character", "Aside", hidden),
        ]
    )
    data = with_styles(
        word_file(
            paragraph("Contoh Logistik is hiring a buyer.")
            + paragraph("A note only the writer sees.", '<w:pPr><w:pStyle w:val="Note"/></w:pPr>')
            + paragraph("A reply only the writer sees.", '<w:pPr><w:pStyle w:val="Reply"/></w:pPr>')
            + paragraph("An answer that everybody sees.", '<w:pPr><w:pStyle w:val="Open"/></w:pPr>')
            + '<w:p><w:r><w:rPr><w:rStyle w:val="Aside"/></w:rPr><w:t>An aside nobody sees.</w:t></w:r></w:p>'
        ),
        styles,
    )
    text = " ".join(line for _, _, line in made(data))
    assert "everybody sees" in text
    assert "the writer sees" not in text
    assert wrong(data) == RIGHT
    without = word_file(paragraph("Contoh Logistik is hiring a buyer."))
    shorter = pdf_check.compare(data, office_pdf(without))
    assert shorter is not None
    assert shorter.lost > 0, "the answer is not in it: that is missed"


def test_a_column_past_the_pages_edge_is_not_missed() -> None:
    width = '<w:tcPr><w:tcW w:w="3600" w:type="dxa"/></w:tcPr>'
    row = "".join(
        f"<w:tc>{width}{paragraph(f'Column {name}, row of {{0}}')}</w:tc>"
        for name in ("alpha", "bravo", "charlie", "delta")
    )
    grid = '<w:gridCol w:w="3600"/>' * 4
    rows = "".join(
        f"<w:tr>{row.format(town)}</w:tr>" for town in ("Ipoh", "Kuala Lumpur", "Kuching", "Melaka")
    )
    settings = '<w:tblPr><w:tblW w:w="14400" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr>'
    data = word_file(f"<w:tbl>{settings}<w:tblGrid>{grid}</w:tblGrid>{rows}</w:tbl>")
    text = " ".join(line for _, _, line in made(data))
    assert "Column charlie" in text
    assert "Column delta" not in text, "off the page, as in Word"
    assert wrong(data) == RIGHT


def test_a_pdf_good_enough_to_show_is_not_swapped_for_one_that_is_not(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A copy that has all of the text, but hides some of it, is not better."""
    data = word_file(f"{table()}<w:p>{box(0)}</w:p>{work()}")
    found = iter([pdf_check.Difference(0.02, 0)])
    monkeypatch.setattr(pdf_check, "compare", lambda *_: next(found, pdf_check.Difference(0, 0.1)))
    given = counted(
        monkeypatch, lambda path, _tmp, _to: b"%PDF- " + re.sub(rb"\W", b"", path.read_bytes()[-40:])
    )
    pdf, error = render_pdf.make_pdf(data)
    assert error is None
    assert pdf == b"%PDF- " + re.sub(rb"\W", b"", data[-40:]), "the Word file's own"
    assert len(given) > 1, "copies were tried"
