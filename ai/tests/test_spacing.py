"""A PDF that stores no spaces between words (Word's "Save as PDF" with some
fonts): words are told apart only by a 2.5-point gap at a 9-point size, under
pdfplumber's fixed 3-point tolerance, and were read as one word
("DatabaseAdministrator · HongLeongBank(PetalingJaya,Malaysia)")."""

from __future__ import annotations

import io
from collections.abc import Callable

import pdfplumber
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from hiringplug_ai.extraction import extract
from hiringplug_ai.extraction.spacing import word_options

LINES = [
    "NURUL AINA BINTI KAMAL",
    "Database Administrator",
    "Hong Leong Bank (Petaling Jaya, Malaysia)",
    "I am basically working as an IT professional with more than 15 years of experience",
]


def spaceless_pdf(gap: float = 2.5, size: int = 9) -> bytes:
    """Every word drawn on its own, with no space character anywhere."""
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=A4)
    c.setFont("Helvetica", size)
    y = 780.0
    for line in LINES:
        x = 60.0
        for word in line.split(" "):
            c.drawString(x, y, word)
            x += c.stringWidth(word, "Helvetica", size) + gap
        y -= 14
    c.showPage()
    c.save()
    return buffer.getvalue()


def test_a_pdf_without_spaces_is_read_as_words() -> None:
    text = extract(spaceless_pdf(), ocr=None).text or ""
    for line in LINES:
        assert line in text, text


def test_a_pdf_with_spaces_reads_as_before() -> None:
    """A page that does store its spaces keeps pdfplumber's usual reading."""
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=A4)
    c.setFont("Helvetica", 9)
    for i, line in enumerate(LINES):
        c.drawString(60, 780 - 14 * i, line)
    c.showPage()
    c.save()
    with pdfplumber.open(io.BytesIO(buffer.getvalue())) as pdf:
        assert word_options(pdf.pages[0]) == {}, "pdfplumber's own rules"
    text = extract(buffer.getvalue(), ocr=None).text or ""
    for line in LINES:
        assert line in text, text


def test_a_page_with_spaces_keeps_its_rules_even_with_narrow_gaps() -> None:
    """Gaps between 1.35 and 3 points (under pdfplumber's 3-point tolerance,
    over the no-spaces ratio) on a page that stores its spaces: its own rules,
    not the no-spaces ones, which would split those words."""
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=A4)
    c.setFont("Helvetica", 9)
    c.drawString(60, 780, "Database Administrator")
    x = 60.0
    for letters in ("Pe", "tal", "ing"):  # one word, its letters 2 points apart
        c.drawString(x, 760, letters)
        x += c.stringWidth(letters, "Helvetica", 9) + 2
    c.showPage()
    c.save()
    with pdfplumber.open(io.BytesIO(buffer.getvalue())) as pdf:
        assert word_options(pdf.pages[0]) == {}
    assert "Petaling" in (extract(buffer.getvalue(), ocr=None).text or "")


def _spaceless(c: canvas.Canvas, x: float, y: float, text: str) -> None:
    """Text drawn word by word at 9 points, 2.5 points apart, with no space character."""
    for word in text.split(" "):
        c.drawString(x, y, word)
        x += c.stringWidth(word, "Helvetica", 9) + 2.5


def _work_table(c: canvas.Canvas, head: list[str], row: list[str], draw: Callable[..., None]) -> None:
    """A ruled table: a header row and one job, three columns."""
    xs, top = [50.0, 230.0, 410.0, 545.0], 700.0
    for y in (top, top - 18, top - 40):
        c.line(xs[0], y, xs[-1], y)
    for x in xs:
        c.line(x, top, x, top - 40)
    for k, (h, v) in enumerate(zip(head, row, strict=True)):
        draw(c, xs[k] + 3, top - 12, h)
        draw(c, xs[k] + 3, top - 32, v)


def test_a_work_table_without_spaces_is_read_cell_by_cell() -> None:
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=A4)
    c.setFont("Helvetica", 9)
    for i, line in enumerate(LINES[:1]):
        _spaceless(c, 60, 780 - 14 * i, line)
    _work_table(
        c,
        ["Role", "Organization", "Duration"],
        ["Database Administrator", "Hong Leong Bank Berhad", "03/2016 to 08/2024"],
        _spaceless,
    )
    c.showPage()
    c.save()
    text = extract(buffer.getvalue(), ocr=None).text or ""
    assert "Duration: 03/2016 to 08/2024" in text, text
    assert "Role: Database Administrator" in text, text
    assert "Organization: Hong Leong Bank Berhad" in text, text


def _letter_spaced(c: canvas.Canvas, x: float, y: float, text: str) -> None:
    """A heading drawn letter by letter, 5 points apart ("R O L E")."""
    for letter in text:
        c.drawString(x, y, letter)
        x += c.stringWidth(letter, "Helvetica", 9) + 5


def test_a_letter_spaced_header_still_marks_a_work_table() -> None:
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=A4)
    c.setFont("Helvetica", 9)
    c.drawString(60, 780, "NURUL AINA BINTI KAMAL")

    def draw(c: canvas.Canvas, x: float, y: float, text: str) -> None:
        if text.isupper():  # the headers
            _letter_spaced(c, x, y, text)
        else:
            c.drawString(x, y, text)

    _work_table(
        c,
        ["ROLE", "ORGANIZATION", "DURATION"],
        ["Database Administrator", "Hong Leong Bank Berhad", "03/2016 to 08/2024"],
        draw,
    )
    c.showPage()
    c.save()
    text = extract(buffer.getvalue(), ocr=None).text or ""
    assert "Role: Database Administrator" in text, text
    assert "Organization: Hong Leong Bank Berhad" in text, text


def test_a_column_without_spaces_on_a_page_with_them_reads_as_before() -> None:
    """The choice is the page's: a crop holding one word per line (a sidebar)
    has no space character, yet its page stores them, so it is read as usual."""
    buffer = io.BytesIO()
    c = canvas.Canvas(buffer, pagesize=A4)
    c.setFont("Helvetica", 9)
    for i, word in enumerate(["Python", "SQL", "Excel"]):
        c.drawString(40, 780 - 14 * i, word)
    c.drawString(300, 780, "Database Administrator")
    c.showPage()
    c.save()
    with pdfplumber.open(io.BytesIO(buffer.getvalue())) as pdf:
        page = pdf.pages[0]
        sidebar = page.within_bbox((0, 0, 200, page.height))
        assert not any(ch["text"] == " " for ch in sidebar.chars)
        assert word_options(sidebar) == word_options(page) == {}
