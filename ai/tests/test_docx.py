from __future__ import annotations

import io

import pytest
from docx import Document
from docx.oxml import OxmlElement, parse_xml

from hiringplug_ai.extraction import extract
from hiringplug_ai.parsing import parse_cv

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
V = 'xmlns:v="urn:schemas-microsoft-com:vml"'


def build_cv() -> bytes:
    doc = Document()
    doc.sections[0].header.paragraphs[0].text = "Lim Wei Jie | +65 9123 4567"
    doc.add_paragraph("PROFESSIONAL EXPERIENCE")
    doc.add_paragraph("Led the month-end close", style="List Bullet")
    doc.add_paragraph("Implemented SAP S/4HANA", style="List Bullet")
    table = doc.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "Company"
    table.cell(0, 1).text = "Period"
    table.cell(1, 0).text = "Acme Sdn Bhd"
    duties = table.cell(1, 1)
    duties.text = "2019 - 2024"
    duties.add_paragraph("Managed a team of 5")
    # A text box (summary panel). Word keeps a modern copy and a fallback copy.
    box = (
        f"<w:p {W} {V}><w:r><w:pict><v:shape><v:textbox><w:txbxContent>"
        "<w:p><w:r><w:t>ABOUT THE CANDIDATE</w:t></w:r></w:p>"
        "<w:p><w:r><w:t>Chartered accountant, 8 years</w:t></w:r></w:p>"
        "</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>"
    )
    doc.element.body.insert(0, parse_xml(box))
    doc.element.body.insert(1, parse_xml(box))  # the duplicate fallback copy
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def test_word_cv_keeps_header_bullets_tables_and_text_boxes() -> None:
    result = extract(build_cv(), ocr=None)
    assert result.status == "extracted"
    assert result.extractor.startswith("python-docx@")
    assert result.text is not None
    lines = result.text.split("\n")
    assert lines[0] == "Lim Wei Jie | +65 9123 4567", "page headers come first: names live there"
    assert lines.count("ABOUT THE CANDIDATE") == 1, "a text box's fallback copy is dropped"
    assert "Chartered accountant, 8 years" in lines
    assert "• Led the month-end close" in lines, "list paragraphs keep a bullet marker"
    assert "Company | Period" in lines, "a row of one-line cells stays one line"
    assert "2019 - 2024" in lines, "multi-paragraph cells keep one line each"
    assert "Managed a team of 5" in lines


def test_an_empty_word_document_fails_clearly() -> None:
    out = io.BytesIO()
    Document().save(out)
    result = extract(out.getvalue(), ocr=None)
    assert result.status == "failed"
    assert result.error == "The Word document has no readable text."


def test_tables_inside_table_cells_are_read() -> None:
    # Layout tables nest contact details in a cell (old .doc files converted by
    # LibreOffice look like this too).
    doc = Document()
    outer = doc.add_table(rows=1, cols=2)
    outer.cell(0, 0).paragraphs[0].text = "Nur Aisyah binti Rahman"
    inner = outer.cell(0, 1).add_table(rows=2, cols=2)
    inner.cell(0, 0).text, inner.cell(0, 1).text = "Email", "nur@example.com"
    inner.cell(1, 0).text, inner.cell(1, 1).text = "Mobile", "012-000 0001"
    buffer = io.BytesIO()
    doc.save(buffer)
    text = extract(buffer.getvalue(), ocr=None).text or ""
    assert "Email | nur@example.com" in text
    assert "Mobile | 012-000 0001" in text


# Layout-table CVs (from CV Studio's nested-table fix): the name, skills,
# employers and duties sit in tables inside table cells, the dates in text
# boxes anchored beside their employer. All fictional.
def _layout_cv() -> bytes:
    doc = Document()
    outer = doc.add_table(rows=1, cols=2)
    outer.cell(0, 0).text = ""
    body = outer.cell(0, 1)
    body.add_table(rows=1, cols=1).cell(0, 0).text = "Example Candidate"
    body.add_paragraph("Hybrid Cloud Engineer with enterprise platform experience.")
    skills = body.add_table(rows=2, cols=1)
    skills.cell(0, 0).text = "SKILLS"
    skills.cell(1, 0).text = "Linux, VMware, AWS and automation"
    body.add_paragraph("WORK EXPERIENCE")
    job = body.add_table(rows=1, cols=2)
    date = job.cell(0, 0).paragraphs[0]
    for _ in range(2):  # Word's modern copy and its fallback copy
        box, p, r, t = (OxmlElement(x) for x in ("w:txbxContent", "w:p", "w:r", "w:t"))
        t.text = "Sep 2024 to Present"
        r.append(t)
        p.append(r)
        box.append(p)
        run, pict = OxmlElement("w:r"), OxmlElement("w:pict")
        pict.append(box)
        run.append(pict)
        date._p.append(run)
    details = job.cell(0, 1).add_table(rows=1, cols=1).cell(0, 0)
    details.text = "Example Cloud Services"
    details.add_paragraph("Hybrid Cloud Engineer")
    details.add_paragraph("Maintain production Linux clusters.", style="List Bullet")
    body.add_paragraph("EDUCATION")
    body.add_table(rows=1, cols=1).cell(0, 0).text = "Example University | Engineering degree"
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def _assert_layout_read(text: str) -> None:
    order = [
        "Example Candidate",
        "Hybrid Cloud Engineer with",
        "SKILLS",
        "Linux, VMware",
        "WORK EXPERIENCE",
        "Sep 2024 to Present",
        "Example Cloud Services",
        "Maintain production Linux clusters.",
        "EDUCATION",
        "Example University",
    ]
    positions = [text.index(s) for s in order]
    assert positions == sorted(positions), "read in document order: the date beside its employer"
    assert text.count("Sep 2024 to Present") == 1, "the text box's fallback copy is not read twice"
    assert "• Maintain production Linux clusters." in text


def test_layout_tables_are_read_in_order_with_their_date_boxes() -> None:
    result = extract(_layout_cv(), ocr=None)
    assert result.status == "extracted"
    assert result.text is not None
    _assert_layout_read(result.text)


@pytest.mark.parametrize("tag", ["sdt", "customXml", "ins", "moveTo"])
def test_content_controls_and_tracked_insertions_are_read_through(tag: str) -> None:
    doc = Document(io.BytesIO(_layout_cv()))
    date = doc.element.body.xpath(".//w:tc/w:p[w:r/w:pict/w:txbxContent]")[0]
    employer = doc.element.body.xpath(".//w:tbl")[4]
    for child in (date, employer):
        parent, wrapper = child.getparent(), OxmlElement("w:" + tag)
        holder = OxmlElement("w:sdtContent") if tag == "sdt" else wrapper
        if holder is not wrapper:
            wrapper.append(holder)
        parent.replace(child, wrapper)
        holder.append(child)
    out = io.BytesIO()
    doc.save(out)
    result = extract(out.getvalue(), ocr=None)
    assert result.text is not None
    _assert_layout_read(result.text)


def test_deleted_revisions_are_not_read() -> None:
    doc = Document()
    cell = doc.add_table(rows=1, cols=1).cell(0, 0)
    cell.text = "Kept text"
    gone = cell.add_paragraph("Deleted text")._p
    wrapper = OxmlElement("w:del")
    gone.getparent().replace(gone, wrapper)
    wrapper.append(gone)
    out = io.BytesIO()
    doc.save(out)
    assert extract(out.getvalue(), ocr=None).text == "Kept text"


def test_a_layout_nested_too_deeply_fails_clearly() -> None:
    doc = Document()
    cell = doc.add_table(rows=1, cols=1).cell(0, 0)
    cell.text = "Fictional CV text"
    child = cell.paragraphs[0]._p
    for _ in range(34):
        parent, wrapper, content = child.getparent(), OxmlElement("w:sdt"), OxmlElement("w:sdtContent")
        wrapper.append(content)
        parent.replace(child, wrapper)
        content.append(child)
        child = wrapper
    out = io.BytesIO()
    doc.save(out)
    result = extract(out.getvalue(), ocr=None)
    assert result.status == "failed"
    assert "nested too deeply" in (result.error or "")


def test_tabs_stay_column_gaps_and_soft_breaks_new_lines() -> None:
    # Made-up CV: the name and title parted by a tab, and a two-column table whose
    # cells are one paragraph each, broken into lines with Shift+Enter (w:br).
    doc = Document()
    doc.add_paragraph("YUSUF HAKIM BIN SALLEH\tNETWORK ENGINEER")
    doc.add_paragraph("\tKuala Lumpur\t\t012-555 4545\t")
    doc.add_paragraph("Configured routers\tfor 40 branches", style="List Bullet")
    left, right = doc.add_table(rows=1, cols=2).rows[0].cells
    left.text = "LIM MEI LING\nFinance Manager\nSKILLS\nSAP FI"
    right.text = "EXPERIENCE\nFinance Manager\nGemilang Retail Sdn Bhd\nApr 2019 - Present"
    box = (
        f"<w:p {W} {V}><w:r><w:pict><v:shape><v:textbox><w:txbxContent>"
        "<w:p><w:pPr><w:tabs><w:tab w:val='left' w:pos='2000'/></w:tabs></w:pPr>"
        "<w:r><w:t>Email</w:t><w:tab/><w:t>yusuf@example.com</w:t><w:br/><w:t>Puchong</w:t></w:r></w:p>"
        "</w:txbxContent></v:textbox></v:shape></w:pict></w:r></w:p>"
    )
    doc.element.body.append(parse_xml(box))
    out = io.BytesIO()
    doc.save(out)
    text = extract(out.getvalue(), ocr=None).text
    assert text is not None
    lines = text.split("\n")
    assert lines[:3] == [
        "YUSUF HAKIM BIN SALLEH   NETWORK ENGINEER",
        "Kuala Lumpur   012-555 4545",
        "• Configured routers   for 40 branches",
    ]
    assert lines[3:11] == [
        "LIM MEI LING",
        "Finance Manager",
        "SKILLS",
        "SAP FI",
        "EXPERIENCE",
        "Finance Manager",
        "Gemilang Retail Sdn Bhd",
        "Apr 2019 - Present",
    ], "each soft line break is a line; each cell's lines stay together"
    assert lines[11:] == ["Email   yusuf@example.com", "Puchong"], "a text box keeps its tabs and breaks too"

    profile = parse_cv(text)
    assert profile.fullName is not None
    assert profile.fullName.value == "Yusuf Hakim Bin Salleh"
    assert profile.fullName.quote in text
    jobs = [(j.title and j.title.value, j.company and j.company.value) for j in profile.experience]
    assert ("Finance Manager", "Gemilang Retail Sdn Bhd") in jobs


def benefits_matrix() -> bytes:
    # A made-up grade matrix: a cell merged across the grades and a cell of two paragraphs.
    doc = Document()
    table = doc.add_table(rows=3, cols=3)
    for i, text in enumerate(["ITEM", "EXECUTIVE", "MANAGER"]):
        table.cell(0, i).text = text
    table.cell(1, 0).text = "Hospitalisation leave"
    table.cell(1, 1).merge(table.cell(1, 2)).text = "60 days a year, all grades"
    table.cell(2, 0).text = "Medical leave"
    tiers = table.cell(2, 1)
    tiers.text = "14 days (below 2 years)"
    tiers.add_paragraph("18 days (2 years or more)")
    table.cell(2, 2).text = "22 days"
    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def test_a_benefits_table_is_read_a_row_a_line_with_every_grade_under_its_column() -> None:
    # Read for a CV, the merged cell was said once and a cell's second paragraph went to a line of
    # its own, so the AI could not tell which grade a value was for (1.254.1).
    result = extract(benefits_matrix(), ocr=None, grid=True)
    assert result.text is not None
    lines = result.text.split("\n")
    assert "Hospitalisation leave | 60 days a year, all grades | 60 days a year, all grades" in lines
    assert "Medical leave | 14 days (below 2 years); 18 days (2 years or more) | 22 days" in lines
    cv = extract(benefits_matrix(), ocr=None)
    assert cv.text is not None
    assert "18 days (2 years or more)" in cv.text.split("\n"), "a CV is read as before"


def test_a_word_table_typed_with_spaces_is_read_as_cells_in_grid_mode() -> None:
    doc = Document()
    for line in (
        "ITEM          EXECUTIVE           MANAGER",
        "Outpatient    RM1,200 (single) /  RM1,800 (single) /",
        "              RM2,000 (married)   RM3,000 (married)",
        "Dental        RM300 per yr        RM500 per yr",
    ):
        doc.add_paragraph(line)
    out = io.BytesIO()
    doc.save(out)
    result = extract(out.getvalue(), ocr=None, grid=True)
    assert result.text is not None
    lines = result.text.split("\n")
    assert "Outpatient | RM1,200 (single) / RM2,000 (married) | RM1,800 (single) / RM3,000 (married)" in lines
    cv = extract(out.getvalue(), ocr=None)
    assert cv.text is not None
    assert "Dental RM300 per yr RM500 per yr" in cv.text.split("\n"), "a CV is read as before"
