"""The text of a client's benefits as the AI is given it (benefits_text.py):
the file read with its tables, a long one in parts. Made-up files only."""

from __future__ import annotations

import dataclasses

import pytest

from hiringplug_ai.extraction import DEFAULT_LIMITS, Extraction
from hiringplug_ai.jobs import benefits_text
from hiringplug_ai.jobs.benefits_text import (
    FROM_PICTURE,
    MAX_CHARS,
    NO_TEXT,
    PART_CHARS,
    SCATTERED,
    in_parts,
    source_of,
)


def test_the_ticks_of_words_symbol_fonts_are_ticks(monkeypatch: pytest.MonkeyPatch) -> None:
    # A table of who gets which allowance: every tick came out as a character that means nothing.
    table = "Unpaid leave | \uf050 | \uf04f\nStudy course | \uf0fc | \uf0fb"
    read = "Unpaid leave | \u2713 | \u2717\nStudy course | \u2713 | \u2717"
    assert source_of("text/plain", table.encode(), None, DEFAULT_LIMITS).text == read
    result = Extraction("extracted", table, 1, "pdfplumber@1", [])
    monkeypatch.setattr(benefits_text, "extract", lambda data, **options: result)
    assert source_of("application/pdf", b"made up", None, DEFAULT_LIMITS).text == read


def test_the_rupee_sign_of_an_old_font_is_one(monkeypatch: pytest.MonkeyPatch) -> None:
    result = Extraction("extracted", "Phone: up to ` 1,400 a month", 1, "pdfplumber@1", [])
    monkeypatch.setattr(benefits_text, "extract", lambda data, **options: result)
    read = source_of("application/pdf", b"made up", None, DEFAULT_LIMITS).text
    assert read == "Phone: up to \u20b9 1,400 a month"


def test_a_long_table_cut_in_two_keeps_its_heading_in_both() -> None:
    table = ["Cover | Plan 1 | Plan 2", *(f"Cover number {i} | RM {i}00 | RM {i}50" for i in range(1, 800))]
    parts, notes = in_parts("Benefits\n\n" + "\n".join(table))
    assert len(parts) > 1
    assert all(p.startswith("Cover | Plan 1 | Plan 2\nCover number ") for p in parts[1:])
    assert sum(p.count("Cover number") for p in parts) == 799
    assert notes == []


def test_parts_are_cut_where_a_section_ends() -> None:
    section = "Allowance {}\n" + "Paid monthly with the salary of that month.\n" * 40
    parts, _ = in_parts("\n".join(section.format(i) for i in range(20)))
    assert len(parts) > 1
    assert all(p.startswith("Allowance ") for p in parts)
    assert all(len(p) <= PART_CHARS * 1.3 for p in parts)


def test_a_file_too_long_keeps_what_says_most_of_benefits() -> None:
    chapters = [
        f"Chapter {i}\n" + "Keep the workshop floor clean and dry at all times.\n" * 60 for i in range(60)
    ]
    chapters[40] = "Chapter 40\n" + "Medical leave is 15 days and outpatient claims are RM 900.\n" * 60
    parts, notes = in_parts("\n".join(chapters))
    assert sum(len(p) for p in parts) <= MAX_CHARS
    assert any("outpatient claims are RM 900" in p for p in parts)
    assert notes == [benefits_text.TOO_LONG]


@pytest.mark.parametrize(
    ("extractor", "text", "error", "notes"),
    [
        ("pdfplumber@1", "Annual leave: 15 days", None, []),
        ("tesseract@5", "Annual leave: 15 days a year", None, [FROM_PICTURE]),
        ("tesseract@5", "|| ~ a i", NO_TEXT, []),  # a photo of anything else reads as a few marks
        # an infographic, its words apart: whole benefits are missed, and only its figures were said
        ("tesseract@5", "Marriage leave\nFlexi-time\nGym\nGifts\n" * 6, None, [SCATTERED]),
    ],
)
def test_a_picture_is_said_to_be_one(
    extractor: str, text: str, error: str | None, notes: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    result = Extraction("extracted", text, 1, extractor, ["Little text was read from the picture."])
    asked: list[bool] = []

    def extract(data: bytes, **options: object) -> Extraction:
        asked.append(options["grid"] is True)
        return dataclasses.replace(result)

    monkeypatch.setattr(benefits_text, "extract", extract)
    source = source_of("image/png", b"made up", None, DEFAULT_LIMITS)
    assert asked == [True], "its tables are read cell by cell"
    assert (source.error, source.notes) == (error, notes)


def test_a_table_whose_columns_were_lost_is_said_of_a_paste_too() -> None:
    text = "Benefit Plan 1 Plan 2 Plan 3 Plan 4\nSurgery $15,000 $12,000 $9,000"
    [note] = source_of("text/plain", text.encode(), None, DEFAULT_LIMITS).notes
    assert note.startswith("The columns of a table in it do not line up")
