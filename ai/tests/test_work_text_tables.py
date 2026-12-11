"""Work history as a table drawn without rules, its columns kept apart only
by space ("Company_Name  Client_Name  Project  From  To"), some cells wrapped
onto a second line, and no job titles: the title is in the file name. All
text is invented."""

from __future__ import annotations

import io

from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from hiringplug_ai.extraction import extract
from hiringplug_ai.extraction.text_tables import Column, is_work_header, rows_as_lines, table_rows
from hiringplug_ai.parsing import parse_cv
from hiringplug_ai.parsing.dates import find_range
from hiringplug_ai.parsing.file_title import file_name_words, title_from_file_name

COLUMNS = [40, 150, 260, 370, 450]
ROWS = [
    [("Contoh Tech Pvt Ltd", "Sampel Bank Corp", "Sampel Bank Corp", "23 Feb 2016", "Till to date")],
    [("Demo Systems, Noida", "Nordik Bank ,Norway", "Nordik Bank, Norway", "01 Nov 2014", "22 Feb 2016")],
    [
        ("Demo Systems, Noida", "Harbour Corporation", "Harbour Bank,", "26 Jun 2014", "31 Oct 2014"),
        ("", "Ltd", "Australia", "", ""),
    ],
    [("Contoh Navy", "Contoh Navy", "Stores Centre", "01 Apr 2007", "28 Feb 2011")],
]


def unruled_cv() -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    c.setFont("Helvetica-Bold", 14)
    c.drawString(40, 800, "ARJUN EXAMPLE")
    c.setFont("Helvetica", 9)
    c.drawString(400, 800, "arjun@example.com")
    c.drawString(40, 770, "Profile Summary:")
    c.drawString(50, 756, "- 15 years of database administration in Sybase ASE and SQL Server.")
    c.drawString(40, 730, "Professional Summary:")
    y = 714
    for x, text in zip(COLUMNS, ["Company_Name", "Client_Name", "Project", "From", "To"], strict=True):
        c.drawString(x, y, text)
    for row in ROWS:
        for line in row:
            y -= 13
            for x, text in zip(COLUMNS, line, strict=True):
                if text:
                    c.drawString(x, y, text)
    c.drawString(40, y - 16, "Technical Skills Summary:")
    c.drawString(50, y - 30, "RDBMS  Sybase ASE 15, SQL Server 2016")
    c.save()
    return buf.getvalue()


def unruled_text() -> str:
    text = extract(unruled_cv(), ocr=None).text
    assert text is not None
    return text


def test_an_unruled_table_is_read_by_its_header_columns() -> None:
    text = unruled_text()
    assert "Company_Name" not in text, "the header becomes the rows' labels"
    assert (
        "Duration: 23 Feb 2016 - Till to date\nOrganization: Contoh Tech Pvt Ltd\nClient: Sampel Bank Corp"
        in text
    )
    assert "Client: Harbour Corporation Ltd\nProject: Harbour Bank, Australia" in text, (
        "a wrapped cell stays with its row"
    )
    assert text.index("Contoh Navy") < text.index("Technical Skills Summary:"), (
        "the table ends at the next heading"
    )


def test_each_row_is_a_job_with_its_employer_and_the_title_from_the_file_name() -> None:
    p = parse_cv(unruled_text(), "Resume-Arjun_Example_Sybase_DB_Architect.pdf")
    jobs = [
        ((j.title and j.title.value), j.company and j.company.value, j.startDate, j.current)
        for j in p.experience
    ]
    assert jobs == [
        ("Sybase DB Architect", "Contoh Tech Pvt Ltd", "2016-02", True),
        (None, "Demo Systems, Noida", "2014-11", False),
        (None, "Demo Systems, Noida", "2014-06", False),
        (None, "Contoh Navy", "2007-04", False),
    ], "never a client as the employer, nor the header; the CV gives no titles, the file name the current one"
    assert p.experience[0].title is not None
    assert p.experience[0].title.quote in file_name_words("Resume-Arjun_Example_Sybase_DB_Architect.pdf")


def test_a_header_names_an_employer_or_role_and_its_dates() -> None:
    assert is_work_header(["Company Name", "Client Name", "Project", "From", "To"])
    assert is_work_header(["Organization", "Role", "Duration"])
    assert not is_work_header(["Company Name", "Client Name", "Project"]), "no dates"
    assert not is_work_header(["Project", "From", "To"]), "no employer or role"
    assert not is_work_header(["Skill", "From", "To", "Company"]), "a column a work history does not have"


def test_rows_start_at_a_date_and_wrapped_lines_join_them() -> None:
    cols = [Column("Company Name", 40), Column("Client Name", 150), Column("From", 370), Column("To", 450)]

    def w(x: float, text: str) -> dict[str, object]:
        return {"x0": x, "x1": x + 5 * len(text), "text": text}

    lines = [
        [w(40, "Contoh"), w(70, "Sdn"), w(150, "Sampel"), w(370, "2019"), w(450, "2021")],
        [w(40, "Bhd"), w(150, "Bank")],
        [w(40, "Demo"), w(370, "Mar"), w(390, "2017"), w(450, "2019")],
    ]
    rows = table_rows(cols, lines)
    assert rows == [
        {
            "Company Name": ["Contoh", "Sdn", "Bhd"],
            "Client Name": ["Sampel", "Bank"],
            "From": ["2019"],
            "To": ["2021"],
        },
        {"Company Name": ["Demo"], "From": ["Mar", "2017"], "To": ["2019"]},
    ]
    assert rows_as_lines(cols, rows).split("\n\n")[0] == (
        "Duration: 2019 - 2021\nOrganization: Contoh Sdn Bhd\nClient: Sampel Bank"
    )


def test_till_to_date_after_a_dash_is_now() -> None:
    found = find_range("23 Feb 2016 - Till to date")
    assert found is not None
    assert found.current
    assert found.start == "2016-02"


def test_a_title_in_the_file_name() -> None:
    assert (
        title_from_file_name("Resume-Sunil_Kumar_Sybase_DB_Architect.pdf", "Sunil Kumar")
        == "Sybase DB Architect"
    )
    assert (
        title_from_file_name("CV - Aina Rahman (Senior Accountant) v2.docx", "Aina Rahman")
        == "Senior Accountant"
    )
    assert (
        title_from_file_name("Aina_Rahman_Senior_Accountant_2024.pdf", "Aina Rahman") == "Senior Accountant"
    )
    assert title_from_file_name("Aina_Rahman_CV.pdf", "Aina Rahman") is None, "no title"
    assert title_from_file_name("Aina_Rahman_Kuala_Lumpur.pdf", "Aina Rahman") is None, (
        "words that name no role"
    )
    assert (
        file_name_words("Resume-Sunil_Kumar_Sybase_DB_Architect.pdf")
        == "Resume Sunil Kumar Sybase DB Architect"
    )
