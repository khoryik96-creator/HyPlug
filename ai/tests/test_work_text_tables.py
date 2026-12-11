"""Work history as a table drawn without rules, its columns kept apart only
by space ("Company_Name  Client_Name  Project  From  To"), some cells wrapped
onto a second line, and no job titles: the title is in the file name. All
text is invented."""

from __future__ import annotations

import io

from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from hiringplug_ai.contracts import ParsedJob
from hiringplug_ai.extraction import extract
from hiringplug_ai.extraction.text_tables import (
    Column,
    column_of,
    is_heading,
    is_work_header,
    rows_as_lines,
    table_rows,
)
from hiringplug_ai.parsing import newest, parse_cv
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
    cols = [
        Column("Company Name", 40, 105),
        Column("Client Name", 150, 195),
        Column("From", 370, 390),
        Column("To", 450, 460),
    ]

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
        title_from_file_name("Resume-Arjun_Example_Sybase_DB_Architect.pdf", "Arjun Example")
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
        file_name_words("Resume-Arjun_Example_Sybase_DB_Architect.pdf")
        == "Resume Arjun Example Sybase DB Architect"
    )


def sidebar_cv() -> bytes:
    """The same kind of table on a page with a skills sidebar on its left, its
    dates centred under their headers, and an employer in capitals wrapped
    onto a second line."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    c.setFont("Helvetica", 9)
    c.drawString(160, 800, "ARJUN EXAMPLE")
    c.drawString(20, 730, "SKILLS")
    c.drawString(160, 730, "Professional Summary:")
    cols = [160, 300, 410, 490]
    y = 714
    for x, text in zip(cols, ["Company_Name", "Client_Name", "From", "To"], strict=True):
        c.drawString(x, y, text)
    rows = [
        [("SAMPEL TECHNOLOGIES", "Nordik Bank", "01 Nov 2014", "22 Feb 2016"), ("LIMITED", "", "", "")],
        [("Contoh Navy", "Contoh Navy", "01 Apr 2007", "28 Feb 2011")],
    ]
    side = iter(["Sybase ASE", "Python", "Shell"])
    for row in rows:
        for line in row:
            y -= 13
            c.drawString(20, y, next(side, ""))
            for x, text in zip(cols, line, strict=True):
                if text:
                    # dates centred under From and To: they start left of their headers
                    c.drawString(x - 12 if text[:2].isdigit() else x, y, text)
    c.drawString(160, y - 30, "EDUCATION")
    c.drawString(160, y - 44, "MCA, Contoh University, 2011")
    c.save()
    return buf.getvalue()


def test_a_sidebar_centred_dates_and_a_wrapped_name_in_capitals_keep_each_row_whole() -> None:
    text = extract(sidebar_cv(), ocr=None).text
    assert text is not None
    assert (
        "Duration: 01 Nov 2014 - 22 Feb 2016\nOrganization: SAMPEL TECHNOLOGIES LIMITED\nClient: Nordik Bank"
        in text
    ), "centred dates are dates; LIMITED is the employer's second line; the sidebar is not in the row"
    assert "Duration: 01 Apr 2007 - 28 Feb 2011\nOrganization: Contoh Navy" in text
    assert "Python" in text, "the sidebar is still read, beside the table"
    assert text.index("Contoh Navy") < text.index("EDUCATION"), "the heading set apart below ends the table"


def test_columns_meet_halfway_between_their_headers() -> None:
    cols = [Column("Company Name", 40, 105), Column("From", 200, 220), Column("To", 300, 312)]
    assert column_of(cols, {"x0": 188, "x1": 232, "text": "01 Nov 2014"}) == 1, (
        "a date centred under From starts left of it"
    )
    assert column_of(cols, {"x0": 40, "x1": 120, "text": "Contoh Berhad"}) == 0
    assert column_of(cols, {"x0": 290, "x1": 330, "text": "Present"}) == 2


def test_a_heading_ends_a_table_but_a_wrapped_cell_does_not() -> None:
    assert is_heading("Technical Skills:", 1, 10, dated=False)
    assert is_heading("EDUCATION", 20, 10, dated=False), "capitals set apart"
    assert not is_heading("LIMITED", 2, 10, dated=False), "capitals right under a row: its cell wrapped"
    assert not is_heading("TCS TCS 2010 2012", 20, 10, dated=True), "a row in capitals"


def test_a_file_name_title_keeps_its_joining_words_and_goes_to_the_current_job() -> None:
    assert title_from_file_name("Aina_Rahman_Head_of_Sales.pdf", "Aina Rahman") == "Head of Sales"
    assert (
        title_from_file_name("CV for Senior Accountant - Aina Rahman.pdf", "Aina Rahman")
        == "Senior Accountant"
    )
    old = ParsedJob(
        title=None, company=None, dates=None, startDate="2007-04", endDate="2011-02", current=False
    )
    new = ParsedJob(title=None, company=None, dates=None, startDate="2016-02", endDate=None, current=False)
    assert newest([old, new]) is new, "a CV listing its jobs oldest first"
    now = ParsedJob(title=None, company=None, dates=None, startDate="2012-01", endDate=None, current=True)
    assert newest([old, new, now]) is now, "the one marked current first"


def test_continue_after_a_dash_is_now() -> None:
    found = find_range("09 Jun 2022 \u2013 Continue")  # an en dash, as Word writes it
    assert found is not None
    assert found.current
    assert found.start == "2022-06"


def test_continue_in_prose_is_not_a_date_range() -> None:
    assert find_range("Returned to KL in 2019 to continue leading the SAP programme") is None
    assert find_range("2018 - Continuous Improvement Award") is None
    assert find_range("in 2019 to continue.") is None
    assert find_range("Moved to Singapore in 2019 to continue  my studies") is None, "justified prose"
    assert find_range("in 2019 to continue") is None, "after to, only a capitalised Continue"
    for line in [
        "Mar 2021 - Continuing",
        "09 Jun 2022 \u2013 Continue    HCL Technologies",  # another column after it
        "09 Jun 2022 \u2013   Continue",  # a padded cell
        "09-Jun-2022 to Continue",
        "Jun 2022 - Continue | HCL",
    ]:
        found = find_range(line)
        assert found is not None, line
        assert found.current, line
