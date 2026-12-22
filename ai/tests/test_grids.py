"""Ruled tables read cell by cell (extraction/grid_cells.py, pdf_grid.py and
ocr_grid.py), for a table of values such as benefits by grade. Made-up
tables, drawn here."""

from __future__ import annotations

import io
from collections.abc import Sequence
from typing import Any

from PIL import Image, ImageDraw
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

from hiringplug_ai.extraction import extract
from hiringplug_ai.extraction.grid_cells import Box, Word, grid
from hiringplug_ai.extraction.ocr_grid import ReadWord, read_tables

ROWS = [
    ("Cover", "Executive", "Manager"),
    ("Ward a day", "RM 160", "RM 270"),
    ("Surgery", "RM 9,000", "RM 14,000"),
]


def table_pdf(rows: Sequence[tuple[str, ...]], *, merged: tuple[int, int] | None = None) -> bytes:
    """A page with a line above and below a table of 120-point columns; merged: a row and the column
    whose cell runs on into the next."""
    out = io.BytesIO()
    c = canvas.Canvas(out, pagesize=A4)
    c.setFont("Helvetica", 10)
    c.drawString(60, 780, "Benefits of Contoh Logistik by grade")
    x = [60 + 120 * i for i in range(len(rows[0]) + 1)]
    y = [750 - 40 * i for i in range(len(rows) + 1)]
    for at in y:
        c.line(x[0], at, x[-1], at)
    for i, at in enumerate(x):
        for r in range(len(rows)):
            if merged != (r, i - 1):
                c.line(at, y[r], at, y[r + 1])
    for r, row in enumerate(rows):
        for i, cell in enumerate(row):
            for n, line in enumerate(cell.split("\n")):
                c.drawString(x[i] + 5, y[r] - 14 - 12 * n, line)
    c.drawString(60, y[-1] - 30, "All cover starts after probation.")
    c.showPage()
    c.save()
    return out.getvalue()


def text(data: bytes) -> str:
    return extract(data, ocr=None, grid=True).text or ""


def test_a_pdfs_table_is_read_a_row_a_line_with_its_cells_apart() -> None:
    lines = [line for line in text(table_pdf(ROWS)).splitlines() if line]
    assert lines == [
        "Benefits of Contoh Logistik by grade",
        "Cover | Executive | Manager",
        "Ward a day | RM 160 | RM 270",
        "Surgery | RM 9,000 | RM 14,000",
        "All cover starts after probation.",
    ]


def test_a_wrapped_cell_does_not_mix_with_its_neighbours() -> None:
    rows = [
        ("Cover", "Executive", "Manager"),
        ("Outpatient at a\npanel clinic", "RM 900 a year,\nself only", "As charged"),
    ]
    assert "Outpatient at a panel clinic | RM 900 a year, self only | As charged" in text(table_pdf(rows))


def test_a_cell_merged_across_two_grades_is_read_for_both() -> None:
    rows = [("Cover", "Executive", "Manager"), ("Birthday leave", "1 day", "")]
    assert "Birthday leave | 1 day | 1 day" in text(table_pdf(rows, merged=(1, 1)))


def test_a_cv_is_read_as_before() -> None:
    """Only the benefits reader asks for a grid: a CV's layout is often a table with no meaning."""
    data = table_pdf(ROWS)
    assert " | " not in (extract(data, ocr=None).text or "")


def test_rows_without_a_line_between_them_are_told_apart_by_the_space() -> None:
    cells: list[Box] = [(0, 0, 100, 90), (100, 0, 200, 90), (200, 0, 300, 90)]
    words = [Word(f"Row{i}", (5, 5 + 30 * i, 40, 15 + 30 * i)) for i in range(3)]
    words += [Word(f"RM{i}0", (105, 5 + 30 * i, 140, 15 + 30 * i)) for i in range(3)]
    words += [Word(f"RM{i}5", (205, 5 + 30 * i, 240, 15 + 30 * i)) for i in range(3)]

    def words_in(box: Box) -> list[Word]:
        return [w for w in words if box[0] <= w.box[0] < box[2] and box[1] <= w.box[1] < box[3]]

    read = grid((0, 0, 300, 90), cells, words_in)
    assert read is not None
    assert read.lines == ["Row0 | RM00 | RM05", "Row1 | RM10 | RM15", "Row2 | RM20 | RM25"]


def scan(
    rows: Sequence[tuple[str, ...]], tick: tuple[int, int] | None = None
) -> tuple[Image.Image, list[ReadWord]]:
    """A scanned page of a table (1,200 pixels wide), and the words an OCR finds in it."""
    page = Image.new("L", (1200, 700), 255)
    draw = ImageDraw.Draw(page)
    words: list[ReadWord] = []
    for r in range(len(rows) + 1):
        draw.line((100, 200 + 100 * r, 1000, 200 + 100 * r), fill=0, width=3)
    for i in range(4):
        draw.line((100 + 300 * i, 200, 100 + 300 * i, 200 + 100 * len(rows)), fill=0, width=3)
    for r, row in enumerate(rows):
        for i, cell in enumerate(row):
            x, y = 120 + 300 * i, 230 + 100 * r
            for word in cell.split():
                words.append((word, 90.0, (x, y, x + 12 * len(word), y + 24)))
                x += 12 * len(word) + 10
    if tick is not None:
        x, y = 240 + 300 * tick[1], 230 + 100 * tick[0]
        draw.line((x, y + 20, x + 12, y + 34, x + 40, y), fill=0, width=5)
    return page, words


def read_scan(page: Image.Image, words: list[ReadWord], angle: float = 0) -> str | None:
    # Tesseract is given the table alone, 20 pixels of white round it: its places are from there.
    placed = [(w, sure, (a - 80, t - 180, b - 80, u - 180)) for w, sure, (a, t, b, u) in words]
    return read_tables(
        page.rotate(angle, fillcolor=255),
        lambda _: "Text beside the table",
        lambda image: placed if image.width > 600 else [],  # one cell read on its own: no more
    )


def test_a_scanned_table_is_read_by_the_lines_drawn_round_its_cells() -> None:
    page, words = scan(ROWS)
    got = read_scan(page, words)
    assert got is not None
    assert [line for line in got.splitlines() if " | " in line] == [" | ".join(row) for row in ROWS]


def test_a_scan_a_little_turned_is_put_straight() -> None:
    page, words = scan(ROWS)
    got = read_scan(page, words, angle=1.2)
    assert got is not None
    assert "Surgery | RM 9,000 | RM 14,000" in got


def test_a_tick_the_ocr_reads_as_nothing_is_told() -> None:
    rows = [("Cover", "Executive", "Manager"), ("Free parking", "", "")]
    page, words = scan(rows, tick=(1, 2))
    assert "Free parking |  | [mark]" in (read_scan(page, words) or "")


def test_a_picture_with_no_table_is_not_read_as_one() -> None:
    page = Image.new("L", (1200, 700), 255)
    ImageDraw.Draw(page).line((100, 300, 1000, 300), fill=0, width=3)  # a line under a heading

    def never(_: Any) -> list[ReadWord]:
        raise AssertionError("no table to read the words of")

    assert read_tables(page, lambda _: "", never) is None


def test_a_five_read_as_a_dollar_sign_is_put_right_but_not_among_dollars() -> None:
    meals = [("Grade", "Peninsular", "Sabah"), ("1 to 16", "40.00", "55.00"), ("17 to 40", "$7.50", "65.00")]
    assert "17 to 40 | 57.50 | 65.00" in (read_scan(*scan(meals)) or "")
    dollars = [("Cover", "Plan A", "Plan B"), ("Clinic", "$7.50", "$9.00")]
    assert "Clinic | $7.50 | $9.00" in (read_scan(*scan(dollars)) or "")


def test_a_columns_heading_is_read_again_on_its_own() -> None:
    # Among a whole table's words "Plan C" was read as "Plan": its figures were then taken for Plan J's.
    page, words = scan([("Cover", "Plan", "Plan J"), ("Clinic", "$20", "$40")])
    placed = [(w, sure, (a - 80, t - 180, b - 80, u - 180)) for w, sure, (a, t, b, u) in words]

    def read(image: Any) -> list[ReadWord]:
        if image.width > 600:
            return placed
        return [("Plan", 90.0, (30, 40, 78, 64)), ("C", 90.0, (88, 40, 100, 64))]  # the cell alone

    got = read_tables(page, lambda _: "", read)
    assert got is not None
    assert got.splitlines()[0] == "Cover | Plan C | Plan J"
