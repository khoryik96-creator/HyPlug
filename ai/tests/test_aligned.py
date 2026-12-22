"""A pasted table kept a table (extraction/aligned.py): columns lined up with
spaces, or typed with tabs, are written as cells apart, so the AI reading a
client's benefits takes each figure for its own grade. Made-up text only."""

from __future__ import annotations

from hiringplug_ai.extraction.aligned import as_cells
from hiringplug_ai.extraction.text import clean_text

MATRIX = """\
ITEM                    EXECUTIVE           MANAGER             SENIOR MANAGER
Outpatient              RM1,200 (single) /  RM1,800 (single) /  As charged
                        RM2,000 (married)   RM3,000 (married)
Medical leave           14 days (<2 yrs)    22 days             22 days
                        18 days (2-5 yrs)
Health screening        -                   RM500 per yr        RM1,000 per yr
Hospitalisation leave   60 days a year ------------------------------- (all grades)
Car allowance           -                   RM900 per month     RM1,600 per month
"""


def test_columns_lined_up_with_spaces_are_read_as_cells() -> None:
    # Tidied as before, "Outpatient RM1,200 (single) / RM1,800 (single) / As charged" put the
    # Manager's figure under the Executive (1.254.1).
    lines = clean_text(as_cells(MATRIX)).split("\n")
    assert lines == [
        "ITEM | EXECUTIVE | MANAGER | SENIOR MANAGER",
        "Outpatient | RM1,200 (single) / RM2,000 (married) | RM1,800 (single) / RM3,000 (married) "
        "| As charged",
        "Medical leave | 14 days (<2 yrs); 18 days (2-5 yrs) | 22 days | 22 days",
        "Health screening | - | RM500 per yr | RM1,000 per yr",
        "Hospitalisation leave | 60 days a year (all grades) | 60 days a year (all grades) | "
        "60 days a year (all grades)",
        "Car allowance | - | RM900 per month | RM1,600 per month",
    ]


def test_a_cell_filling_its_column_is_parted_from_the_next_by_one_space() -> None:
    text = (
        "Item        Executive   Manager\n"
        "Dental      RM300 a yr  RM500 a yr\n"
        "Optical     RM250 2 yrs RM400 2 yrs\n"
        "Phone       RM80 / mth  RM150 / mth\n"
    )
    assert clean_text(as_cells(text)).split("\n")[2] == "Optical | RM250 2 yrs | RM400 2 yrs"


def test_a_spreadsheets_rows_keep_their_empty_cells() -> None:
    text = "Benefit\tExecutive\tManager\tDirector\nFuel card\t\t\tRM600 a month\nDental\tRM300\tRM500\tRM800"
    assert clean_text(as_cells(text)).split("\n") == [
        "Benefit | Executive | Manager | Director",
        "Fuel card | | | RM600 a month",
        "Dental | RM300 | RM500 | RM800",
    ]


def test_prose_and_drawn_tables_are_left_as_they_are() -> None:
    text = (
        "Welcome to Contoh Logistik.  We are glad you are here.\n"
        "4.1 Office staff work Monday to Friday, 8.30 am to 5.30 pm, with a\n"
        "    one-hour lunch break.  Flexi-start is allowed.\n"
        "    Ask your manager.\n"
        "| Benefit   | Entitlement |  Remarks  |\n"
        "| Dental    | RM 300      |  Yearly   |\n"
        "| Optical   | RM 250      |  2 years  |\n"
        "                                       Page 3 of 48\n"
    )
    assert as_cells(text) == text


def test_an_empty_first_cell_holds_its_place() -> None:
    # A merged first cell, and nothing for the Executive: the Manager's allowance stood under no grade,
    # and the row after it one grade to the left.
    sheet = (
        "Benefit\tExecutive\tManager\nAllowance\tRM 200\tRM 300\n\t\tRM 500 car allowance\n\tRM 400\tRM 600\n"
    )
    assert as_cells(sheet).splitlines() == [
        "Benefit | Executive | Manager",
        "Allowance | RM 200 | RM 300",
        " |  | RM 500 car allowance",
        " | RM 400 | RM 600",
    ]


def test_an_empty_corner_and_a_table_copied_from_a_later_column() -> None:
    corner = "\tExecutive\tManager\nMedical\tRM 900\tRM 1,800"
    assert as_cells(corner).splitlines() == [" | Executive | Manager", "Medical | RM 900 | RM 1,800"]
    # Tabs every row starts with are the page's margin, no empty cells.
    margin = "\t\tExecutive\tManager\n\t\tRM 900\tRM 1,800"
    assert as_cells(margin).splitlines() == ["Executive | Manager", "RM 900 | RM 1,800"]
