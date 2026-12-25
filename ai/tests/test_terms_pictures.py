"""Terms of business whose rates are in a picture (made-up ones only): a scan, a photo, a table pasted into
a Word file or a PDF as a screenshot, beside pages of text and of scans; and an old Word file."""

from __future__ import annotations

import dataclasses
import io
import json
from pathlib import Path

import docx
import numpy as np
from docx.shared import Cm
from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfWriter
from pypdf.generic import RectangleObject
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from hiringplug_ai import office
from hiringplug_ai.extraction import DEFAULT_LIMITS, TesseractOcr
from hiringplug_ai.extraction.ocr_grid import evened
from hiringplug_ai.extraction.pictures import pictures_text
from hiringplug_ai.jobs import Deps, read_terms
from hiringplug_ai.jobs.benefits_text import plain_of

from .test_read_benefits import FakeProvider
from .test_read_terms import days, job, rate

WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
TABLE = [
    ("Annual salary", "Fee", "Guarantee"),
    ("RM36,000 to RM60,000", "16%", "60 days"),
    ("RM60,001 to RM100,000", "18%", "90 days"),
    ("RM100,001 and above", "20%", "120 days"),
]


def _drawn(*, lines: bool) -> bytes:
    """A picture of the table, as a screenshot or a scan has it."""
    page = Image.new("L", (1240, 420), "white")
    draw = ImageDraw.Draw(page)
    for r, row in enumerate(TABLE):
        for x, cell in zip((40, 560, 860), row, strict=True):
            draw.text((x, 40 + 90 * r), cell, font=ImageFont.load_default(size=30), fill="black")
            if lines:
                draw.rectangle(
                    (x - 20, 20 + 90 * r, {40: 540, 560: 840, 860: 1200}[x], 110 + 90 * r),
                    outline="black",
                    width=3,
                )
    out = io.BytesIO()
    page.save(out, "PNG")
    return out.getvalue()


def _rows(text: str) -> list[str]:
    return [" ".join(line.replace("|", " ").split()) for line in text.splitlines()]


WANTED = [" ".join(row) for row in TABLE]


def test_a_scan_of_a_table_without_lines_keeps_each_period_in_its_row() -> None:
    # The guarantees came last, one under another, and nobody could tell which rate each was of.
    plain = plain_of("image/png", _drawn(lines=False), TesseractOcr("eng"), DEFAULT_LIMITS)
    assert [row for row in WANTED if row not in _rows(plain.text)] == []


def test_a_line_under_the_table_of_a_photo_taken_in_shadow_is_read() -> None:
    # The part under the table was read on its own, its shadow taken for the ink: the payment and the
    # guarantee were lost, and nobody was told.
    under = "Payment within 30 days. Replacement guarantee of 60 days for every level."
    table = Image.open(io.BytesIO(_drawn(lines=True)))
    page = Image.new("L", (1240, 1700), 255)
    page.paste(table, (0, 60))
    ImageDraw.Draw(page).text((40, 520), under, font=ImageFont.load_default(size=26), fill=20)
    paper = np.asarray(page, dtype=np.float32) * np.linspace(0.72, 0.98, page.width, dtype=np.float32)
    grain = np.random.default_rng(1).normal(0, 4, paper.shape)
    out = io.BytesIO()
    Image.fromarray(np.clip(paper + grain, 0, 255).astype(np.uint8)).save(out, "PNG")
    text = plain_of("image/png", out.getvalue(), TesseractOcr("eng"), DEFAULT_LIMITS).text
    assert under in text
    assert [row for row in WANTED if row not in _rows(text)] == []


def test_a_clean_scan_is_read_as_it_is() -> None:
    page = np.full((300, 400), 255, dtype=np.uint8)
    page[100:110, 50:300] = 0
    assert np.array_equal(np.asarray(evened(page)), page)


def _word_file(*, picture: bool) -> bytes:
    file = docx.Document()
    file.add_paragraph("Contoh Search and Northwind Trading agree on these fees.")
    if picture:
        file.add_picture(io.BytesIO(_drawn(lines=True)), width=Cm(15))
    else:
        table = file.add_table(4, 3)
        for r, row in enumerate(TABLE):
            for c, cell in enumerate(row):
                table.cell(r, c).text = cell if c < 2 or r < 2 else ""
        table.cell(1, 2).merge(table.cell(3, 2)).text = "90 days"
    file.add_paragraph("Invoices are payable within thirty days. Late payment is charged 1.5% a month.")
    out = io.BytesIO()
    file.save(out)
    return out.getvalue()


def _asked(data: bytes, kind: str) -> tuple[str, list[str]]:
    """What the AI is given of a file, and what the recruiter is told to check."""
    ai = FakeProvider(json.dumps({"rates": [rate(36000, 60000, 16, guarantee=days(60), payment=None)]}))
    ocr = TesseractOcr("eng")
    deps = Deps(download=lambda *_: data, ocr=ocr, limits=DEFAULT_LIMITS, max_download_bytes=1 << 22, ai=ai)
    got = read_terms.run(job(contentType=kind), deps)[0].payload
    return ai.calls[0][1], [str(c) for c in got.checkThese]  # type: ignore[attr-defined]


def test_a_table_pasted_in_as_a_picture_is_read(tmp_path: Path) -> None:
    # The text has a percentage of its own, the late interest: the rates are only in the picture.
    data = _word_file(picture=True)
    word = tmp_path / "terms.docx"
    word.write_bytes(data)
    as_pdf = office.convert(word, tmp_path, "pdf")
    assert as_pdf is not None
    for file, kind in ((data, WORD), (as_pdf, "application/pdf")):
        asked, told = _asked(file, kind)
        assert [row for row in WANTED if row not in _rows(asked)] == [], kind
        assert "payable within thirty days" in asked
        assert asked.count("agree on these fees") == 1, "the picture alone, not the page over again"
        assert read_terms.FROM_PICTURE in told


def _pdf(*pages: tuple[list[str], bytes | None, tuple[float, ...]], crop: list[float] | None = None) -> bytes:
    """A PDF of pages with lines of text and a picture at a place (x, y from the bottom, width, height)."""
    out = io.BytesIO()
    c = canvas.Canvas(out, pagesize=(600, 800))
    for lines, picture, (x, y, width, height) in pages:
        for i, line in enumerate(lines):
            c.drawString(60, 670 - 16 * i, line)
        if picture:
            c.drawImage(ImageReader(io.BytesIO(picture)), x, y, width, height)
        c.showPage()
    c.save()
    if crop is None:
        return out.getvalue()
    file = PdfWriter(clone_from=io.BytesIO(out.getvalue()))
    for page in file.pages:
        page.cropbox = RectangleObject(crop)
    cropped = io.BytesIO()
    file.write(cropped)
    return cropped.getvalue()


LETTER = ["Contoh Search and Northwind Trading agree on the fees below, for each candidate hired."] * 7
PLACE = (60.0, 330.0, 480.0, 163.0)


def _signature() -> bytes:
    page = Image.new("L", (1200, 1600), "white")
    ImageDraw.Draw(page).text(
        (150, 400), "Signed for the client, 3 March 2026", font=ImageFont.load_default(size=44), fill="black"
    )
    out = io.BytesIO()
    page.save(out, "PNG")
    return out.getvalue()


def test_a_table_in_a_picture_is_read_when_another_page_is_a_scan() -> None:
    # One scanned page (the signatures) was enough for the picture with the rates to be passed over.
    data = _pdf((LETTER, _drawn(lines=True), PLACE), ([], _signature(), (0, 0, 600, 800)))
    asked, told = _asked(data, "application/pdf")
    assert [row for row in WANTED if row not in _rows(asked)] == []
    assert asked.count("Signed for the client") == 1, "the scanned page is not read twice"
    assert read_terms.FROM_PICTURE in told


def test_a_picture_on_a_cropped_page_is_cut_out_where_it_is() -> None:
    # Its place was worked out on the whole page, and cut from what the crop leaves of it.
    data = _pdf((LETTER, _drawn(lines=True), PLACE), crop=[50, 100, 550, 700])
    asked, _ = _asked(data, "application/pdf")
    assert [row for row in WANTED if row not in _rows(asked)] == []


def test_the_pictures_of_a_file_that_was_refused_are_not_read() -> None:
    # Too many pages: its pictures alone were read, and nobody was told of the pages that were not.
    data = _pdf((LETTER, _drawn(lines=True), PLACE), (LETTER, None, PLACE))
    ocr, ai = TesseractOcr("eng"), FakeProvider(json.dumps({"rates": [rate(None, None, 16)]}))
    few = dataclasses.replace(DEFAULT_LIMITS, max_pdf_pages=1)
    deps = Deps(download=lambda *_: data, ocr=ocr, limits=few, max_download_bytes=1 << 22, ai=ai)
    got = read_terms.run(job(contentType="application/pdf"), deps)[0].payload
    assert got.error == "The PDF has 2 pages; the limit is 1."  # type: ignore[attr-defined]
    assert ai.calls == []
    assert plain_of("application/pdf", b"%PDF-1.4 broken", ocr, few).refused
    assert pictures_text(data, ocr, DEFAULT_LIMITS, seen=(1,)) == "", "read already"


def test_a_picture_that_says_nothing_of_fees_is_left_out() -> None:
    logo = Image.effect_noise((900, 300), 90)
    ImageDraw.Draw(logo).text(
        (60, 90), "CONTOH SEARCH 100", font=ImageFont.load_default(size=70), fill="black"
    )
    out = io.BytesIO()
    logo.save(out, "PNG")
    file = docx.Document()
    file.add_picture(io.BytesIO(out.getvalue()), width=Cm(12))
    file.add_paragraph("The fee is 20% of the annual salary.")
    whole = io.BytesIO()
    file.save(whole)
    asked, told = _asked(whole.getvalue(), WORD)
    assert "A picture in the document" not in asked
    assert read_terms.FROM_PICTURE not in told


def test_a_file_with_no_pictures_or_no_reader_of_them() -> None:
    data, ocr = _word_file(picture=True), TesseractOcr("eng")
    assert pictures_text(data, None, DEFAULT_LIMITS) == "", "no OCR, no pictures"
    assert pictures_text(_word_file(picture=False), ocr, DEFAULT_LIMITS) == ""
    assert pictures_text(b"PK\x03\x04 broken", ocr, DEFAULT_LIMITS) == ""
    assert pictures_text(b"The fee is 20%", ocr, DEFAULT_LIMITS) == ""


def test_a_cell_merged_down_an_old_word_table_is_every_rows(tmp_path: Path) -> None:
    # antiword gives "90 days" to the first rate only.
    new = tmp_path / "terms.docx"
    new.write_bytes(_word_file(picture=False))
    old = office.convert(new, tmp_path, "doc")
    assert old is not None
    text = plain_of("application/msword", old, None, DEFAULT_LIMITS).text
    assert [(*row[:2], "90 days") for row in TABLE[1:]] == [
        tuple(line.split(" | ")) for line in text.splitlines() if " | " in line and "%" in line
    ]
