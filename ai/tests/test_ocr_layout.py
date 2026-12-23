"""A page Tesseract read the wrong way is read again (extraction/ocr_layout.py): a table with no lines
drawn, taken for columns of text, row by row, and an infographic's scattered words wherever they stand.
Made-up pages only."""

from __future__ import annotations

import pytest
from PIL import Image, ImageDraw, ImageFont

from hiringplug_ai.extraction import DEFAULT_LIMITS
from hiringplug_ai.extraction.ocr import TesseractOcr
from hiringplug_ai.extraction.ocr_layout import (
    ROWS,
    by_column,
    cells_apart,
    in_pieces,
    without_scraps,
)

RATES = [
    ("Grade", "Meals", "Lodging"),
    ("Directors", "85.00", "260.00"),
    ("Managers", "60.00", "180.00"),
    ("Executives", "45.00", "130.00"),
    ("Clerks", "40.00", "110.00"),
    ("Drivers", "35.00", "90.00"),
]
COLUMNS = "Directors\nManagers\nExecutives\nClerks\n\n85.00\n60.00\n45.00\n40.00"


def test_a_table_read_a_column_at_a_time_is_known() -> None:
    assert by_column(COLUMNS)
    assert by_column("85.00 260.00\n60.00 180.00\n45.00 130.00\n40.00 110.00")
    assert not by_column("Directors 85.00 260.00\nManagers 60.00 180.00\nExecutives 45.00 130.00")
    assert not by_column("Annual leave\n14\n\nMedical\nRM 900\n\nDental\nRM 300"), (
        "one figure under each name"
    )


def test_the_gaps_of_a_row_set_its_cells_apart() -> None:
    read = (
        "Grade      Meals    Lodging\nDirectors  = 85.00    | 260.00\nSenior Managers 45.00 130.00\n"
        "Notes: see HR"
    )
    assert cells_apart(read).splitlines() == [
        "Grade | Meals | Lodging",
        "Directors | 85.00 | 260.00",
        "Senior Managers | 45.00 | 130.00",
        "Notes: see HR",
    ]
    assert cells_apart("Claims RM 45.00 - 60.00 a day") == "Claims RM 45.00 - 60.00 a day"


def test_scattered_words_are_known_and_their_scraps_dropped() -> None:
    scraps = "\n".join(
        ["Benefits", "e @ _|", "= ~ o", "Leave", ") ( e", "|| x", "a) %", "= -", "e e", "_ |"] * 2
    )
    assert in_pieces(scraps)
    assert not in_pieces("\n".join(["Annual leave: 14 days a year", "Medical cover for the family"] * 8))
    assert without_scraps("Marriage leave\ne @ _|\n14 days\n~") == "Marriage leave\n14 days"


def test_a_page_is_read_again_only_when_that_loses_none_of_its_words(monkeypatch: pytest.MonkeyPatch) -> None:
    asked: list[str] = []

    def reading(again: str) -> str:
        def said(_self: TesseractOcr, _image: object, _limits: object, config: str = "") -> str:
            asked.append(config)
            return again

        monkeypatch.setattr(TesseractOcr, "_text", said)
        monkeypatch.setattr("hiringplug_ai.extraction.ocr.read_tables", lambda *_: None)
        return TesseractOcr("eng")._with_tables(Image.new("L", (90, 60), "white"), COLUMNS, DEFAULT_LIMITS)

    rows = "Directors   85.00\nManagers   60.00\nExecutives   45.00\nClerks   40.00"
    assert reading(rows) == rows.replace("   ", " | ")
    assert reading("Directors   85.00\nsomething else") == COLUMNS, "words lost: as it was first read"
    assert asked == [ROWS, ROWS]


def test_a_table_with_no_lines_drawn_keeps_each_figure_beside_its_grade() -> None:
    # An allowance circular's scan: the figures stood under one another with no grade, and 60.00 read
    # "$0.00", so a grade got another's rate.
    page = Image.new("L", (1240, 900), "white")
    draw = ImageDraw.Draw(page)
    draw.text(
        (90, 60),
        "Allowances of Contoh Logistik on courses, by grade",
        font=ImageFont.load_default(size=30),
        fill="black",
    )
    for r, row in enumerate(RATES):
        for x, cell in zip((90, 620, 960), row, strict=True):
            draw.text((x, 160 + 90 * r), cell, font=ImageFont.load_default(size=28), fill="black")
    ocr = TesseractOcr("eng")
    read = ocr._with_tables(page, ocr._text(page, DEFAULT_LIMITS), DEFAULT_LIMITS)
    lines = [" ".join(line.replace("|", " ").split()) for line in read.splitlines()]
    assert [row for row in map(" ".join, RATES) if row not in lines] == []
