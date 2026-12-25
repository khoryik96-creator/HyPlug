"""Terms of business in the many forms agencies write them in (made-up ones only): bands said with "above"
and "below", by the month, in thousands and in other countries' figures, two fees for one salary, a fee by
slices, a table in a scan or a picture, an old Word file, a file too long to read at once. What the AI
answers is given; what the form gets of it, and what the AI is given, is what is tested."""

from __future__ import annotations

import io
import json
from decimal import Decimal
from pathlib import Path
from typing import Any

import docx
import numpy as np
import pytest
from docx.shared import Cm
from PIL import Image, ImageDraw, ImageFont

from hiringplug_ai import office
from hiringplug_ai.extraction import DEFAULT_LIMITS, TesseractOcr
from hiringplug_ai.extraction.ocr_grid import evened
from hiringplug_ai.extraction.pictures import pictures_text
from hiringplug_ai.jobs import Deps, read_terms
from hiringplug_ai.jobs.benefits_text import plain_of
from hiringplug_ai.jobs.terms_answer import reading
from hiringplug_ai.jobs.terms_figures import in_thousands, limits, numbers, percentages
from hiringplug_ai.jobs.terms_prompt import prompt

from .test_read_benefits import FakeProvider
from .test_read_terms import days, job, months, rate

SAME = " Guarantee 3 months. Payment 30 days."
WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
TABLE = [
    ("Annual salary", "Fee", "Guarantee"),
    ("RM36,000 to RM60,000", "16%", "60 days"),
    ("RM60,001 to RM100,000", "18%", "90 days"),
    ("RM100,001 and above", "20%", "120 days"),
]


def form(text: str, *rates: dict[str, Any], **over: Any) -> tuple[list[tuple[Any, ...]], str]:
    """The bands and fees the form gets, and all the recruiter is told to check."""
    got = reading({"rates": list(rates), **over}, text + SAME)
    return [(t["salaryFrom"], t["salaryBelow"], t["feePercent"]) for t in got.tiers], "\n".join(got.checks)


def monthly(low: object, high: object, fee: object) -> dict[str, Any]:
    return rate(low, high, fee, salaryPer="month")


@pytest.mark.parametrize(
    ("text", "rates", "bands"),
    [
        (
            "Up to 240,000: 20%. Above 240,000: 25%.",
            [rate(None, 240000, 20), rate(240000, None, 25)],
            [(None, "240001", "20"), ("240001", None, "25")],
        ),
        (  # the AI adds the 1 itself: a figure the document does not have, and right all the same
            "Up to 240,000: 20%. More than 240,000: 25%.",
            [rate(None, 240000, 20), rate(240001, None, 25)],
            [(None, "240001", "20"), ("240001", None, "25")],
        ),
        (
            "Below RM72,000 | 18%\nRM72,000 - RM144,000 | 20%\nExceeding RM144,000 | 25%",
            [rate(None, 72000, 18), rate(72000, 144000, 20), rate(144000, None, 25)],
            [(None, "72000", "18"), ("72000", "144001", "20"), ("144001", None, "25")],
        ),
        (
            "Not exceeding 60,000: 15%. Exceeding 60,000: 20%.",
            [rate(None, 60000, 15), rate(60000, None, 20)],
            [(None, "60001", "15"), ("60001", None, "20")],
        ),
        (
            "<60K - 15%\n60-100K - 18%\n>100K - 22%",
            [rate(None, 60000, 15), rate(60000, 100000, 18), rate(100000, None, 22)],
            [(None, "60000", "15"), ("60000", "100001", "18"), ("100001", None, "22")],
        ),
        (  # the AI starts the second at 60,001: exactly 60,000 had no rate
            "<60K pa - 15%\n60K-100K pa - 18%\n>100K pa - 22%",
            [rate(None, 60000, 15), rate(60001, 100000, 18), rate(100001, None, 22)],
            [(None, "60000", "15"), ("60000", "100001", "18"), ("100001", None, "22")],
        ),
        (  # by the month: no salary falls between RM3,000 and RM3,001 a month
            "RM3,000 and below 15%, RM3,001 to RM8,000 18%, RM8,001 and above 20%",
            [monthly(None, 3000, 15), monthly(3001, 8000, 18), monthly(8001, None, 20)],
            [(None, "36012", "15"), ("36012", "96012", "18"), ("96012", None, "20")],
        ),
        (
            "Annual salary (RM'000): up to 60 18%, 61 - 120 20%, 121 and above 25%",
            [rate(None, 60, 18), rate(61, 120, 20), rate(121, None, 25)],
            [(None, "61000", "18"), ("61000", "121000", "20"), ("121000", None, "25")],
        ),
        (
            "Annual salary (RM'000): up to 60 18%, 61 - 120 20%, 121 and above 25%",
            [rate(None, 60000, 18), rate(61000, 120000, 20), rate(121000, None, 25)],
            [(None, "61000", "18"), ("61000", "121000", "20"), ("121000", None, "25")],
        ),
        (  # the AI starts each band 1 above the one before: 60,001 of "61", and of "above 120"
            "Annual salary (RM'000): up to 60 18%, 61 - 120 20%, above 120 25%",
            [rate(None, 60000, 18), rate(60001, 120000, 20), rate(120001, None, 25)],
            [(None, "61000", "18"), ("61000", "121000", "20"), ("121000", None, "25")],
        ),
        (
            "Sampai dengan Rp 120.000.000 15%\n"
            "Rp 120.000.001 - Rp 300.000.000 17,5%. Di atas Rp 300.000.000 20%",
            [
                rate(None, 120000000, 15),
                rate("120.000.001", "Rp 300.000.000", "17,5%"),
                rate(300000000, None, 20),
            ],
            [(None, "120000001", "15"), ("120000001", "300000001", "17.5"), ("300000001", None, "20")],
        ),
        (
            "Up to ₹10,00,000 8.33%. ₹10,00,001 to ₹25,00,000 10%. Above ₹25 Lakhs 12.5%",
            [rate(None, 1000000, 8.33), rate(1000001, 2500000, 10), rate("₹25 Lakhs", None, 12.5)],
            [(None, "1000001", "8.33"), ("1000001", "2500001", "10"), ("2500001", None, "12.5")],
        ),
    ],
)
def test_the_bands_a_document_words_its_own_way_meet(
    text: str, rates: list[dict[str, Any]], bands: list[tuple[Any, ...]]
) -> None:
    got, told = form(text, *rates)
    assert got == bands
    assert [line for line in told.splitlines() if "multiplied by 12" not in line] == [], "nothing to check"


def test_what_the_form_cannot_hold_is_told() -> None:
    shared, told = form(
        "60,000 to 120,000: 18%; 120,000 to 240,000: 20%", rate(60000, 120000, 18), rate(120000, 240000, 20)
    )
    assert shared == [("60000", "120000", "18"), ("120000", "240001", "20")]
    assert "“Up to” 120,000" in told, "which rate has exactly 120,000 is not said"
    _, told = form(
        "To 100,000: 18% exclusive, 20% not. From 100,001: 23%",
        rate(None, 100000, 18),
        rate(None, 100000, 20),
        rate(100001, None, 23),
    )
    assert "Rates 1 and 2 are for the same salaries" in told
    assert "Rates 1 and 3" not in told
    _, told = form(
        "10,000 to 50,000: 15%. 51,000 and above: 20%", rate(10000, 50000, 15), rate(51000, None, 20)
    )
    assert "No rate is for salaries from 50,001 to below 51,000" in told
    slices = "15% on the first RM100,000 and 20% on the balance above RM100,000"
    _, told = form(slices, rate(None, 100000, 15), rate(100000, None, 20), bySlice=True)
    assert "its own part of the salary only" in told
    assert "its own part" not in form(slices, rate(None, 100000, 15), bySlice="no")[1]


def test_fees_that_differ_by_a_condition_are_one_rate() -> None:
    # The form takes one fee a salary: each band was there twice, and could not be saved.
    text = "Up to RM100,000 | 18% exclusive | 20% not\nAbove RM100,000 | 22% exclusive | 25% not"
    got = reading(
        {
            "rates": [
                rate(None, 100000, 18, remarks="Exclusive"),
                rate(None, 100000, 20, remarks="Non-exclusive"),
                rate(100000, None, 25),
                rate(100000, None, 22, remarks="Exclusive assignment"),
            ]
        },
        text + SAME,
    )
    assert [(t["salaryFrom"], t["feePercent"], t["remarks"]) for t in got.tiers] == [
        (None, "20", "Non-exclusive\n18%: Exclusive"),
        ("100001", "25", "22%: Exclusive assignment"),
    ]
    told = "\n".join(got.checks)
    assert "Rate 1: the document has another fee for the same salaries (18%)" in told
    assert "Rate 2: the document has another fee for the same salaries (22%)" in told
    assert "none of what was read" not in told
    assert "one rate a salary" not in told
    hires = [rate(None, None, f, remarks=f"{n} hires a year") for f, n in ((20, "1 to 3"), (18, "4 to 9"))]
    got = reading({"rates": hires}, "1 to 3 hires a year: 20%. 4 to 9 hires a year: 18%." + SAME)
    assert [(t["feePercent"], t["remarks"]) for t in got.tiers] == [
        ("20", "1 to 3 hires a year\n18%: 4 to 9 hires a year")
    ]


def test_an_entry_said_twice_or_empty_is_no_rate_of_its_own() -> None:
    empty = {"salaryFrom": None, "salaryTo": None, "salaryPer": "year", "feePercent": None}
    got = reading({"rates": [empty, rate(None, None, 20), rate(None, None, 20)]}, "The fee is 20%." + SAME)
    assert [t["feePercent"] for t in got.tiers] == ["20"]
    assert got.checks == []


def test_long_remarks_leave_room_for_the_other_fee() -> None:
    terms = "Paid when the candidate starts, on the first year's salary. " * 9
    fees = [
        rate(None, None, f, remarks=f"{n}: {terms}") for f, n in ((20, "Non-exclusive"), (18, "Exclusive"))
    ]
    got = reading({"rates": fees}, "20%, or 18% exclusive." + SAME)
    assert [t["feePercent"] for t in got.tiers] == ["20"]
    said = str(got.tiers[0]["remarks"])
    assert len(said) <= 500
    assert said.startswith("Non-exclusive: Paid")
    assert "\n18%: Exclusive: Paid" in said


def test_what_is_said_of_any_fee_is_no_condition() -> None:
    # "Exclusive of SST" and "paid in two parts" made one rate of two levels.
    for said in ("fee exclusive of SST, paid in two parts", "one replacement, if the invoice was paid"):
        levels = [rate(None, None, f, remarks=f"{n}: {said}") for f, n in ((18, "Executive"), (25, "Head"))]
        got = reading({"rates": levels}, "Executive 18%, Head 25%." + SAME)
        assert [t["feePercent"] for t in got.tiers] == ["18", "25"]
    early = [rate(None, None, f, remarks=f"If paid within {n} days") for f, n in ((20, 30), (18, 7))]
    got = reading({"rates": early}, "20% paid within 30 days, 18% within 7 days." + SAME)
    assert [t["feePercent"] for t in got.tiers] == ["20"]
    searches = [rate(None, None, 13, remarks="Retained"), rate(None, None, 15, remarks="Contingent")]
    got = reading({"rates": searches}, "Retained 13%, contingent 15%." + SAME)
    assert [(t["feePercent"], t["remarks"]) for t in got.tiers] == [("15", "Contingent\n13%: Retained")]


REFUNDS = {
    "table": "Rebate\nWeeks worked | Rebate\nLess than 4 | 80%\n4 to 8 | 40%\n8 to 12 | 15%\nOver 12 | 0%",
    "week by week": "Credit note\nWeek 4 | 87.5%\nWeek 8 | 50%\nWeek 12 | 12.5%\nWeek 13 or more | 0%",
    "sentence": "The Agency refunds 80% within 4 weeks, 40% within 8 weeks and 15% within 12 weeks.",
    "days and weeks": "If they leave: up to 28 days: 80%; 5-8 weeks: 40%; 9 to 12 weeks: 15%",
    "Malay": "Bayaran balik\nMinggu 1-4: 80%\nMinggu 5-8: 40%\nMinggu 9-12: 15 peratus",
}


@pytest.mark.parametrize("said", REFUNDS.values(), ids=REFUNDS)
@pytest.mark.parametrize("read", [4, 8, None])
def test_the_guarantee_lasts_as_long_as_the_refund_scale(said: str, read: int | None) -> None:
    # The AI took a step in the middle for the whole guarantee, and nobody was told.
    raw = rate(None, None, 20, guarantee={"count": read, "unit": "weeks"} if read else None)
    got = reading({"rates": [raw]}, f"The fee is 20%, due in 30 days.\n{said}\n")
    assert [t["guaranteeDays"] for t in got.tiers] == [84]
    assert "refund scale, which ends at 12 weeks: check it" in "\n".join(got.checks)


@pytest.mark.parametrize(
    "said",
    [
        "Guarantee 60 days. Discount: 5% if paid within 7 days, 3% within 14 days",
        "Guarantee\nUp to RM60,000 | 25% | 60 days\nUp to RM90,000 | 20% | 90 days",
        "Guarantee 60 days. Refund: 80% within 30 days, 40% within 60 days, 10% after 60 days",
        "Guarantee 60 days. Refund: 80% within 30 days, 40% within 60 days",
        "Guarantee 60 days. 50% of the fee is refunded within 90 days",
    ],
)
def test_a_guarantee_the_document_says_stands(said: str) -> None:
    raw = rate(None, None, 20, guarantee=days(60))
    got = reading({"rates": [raw]}, f"The fee is 20%, due in 30 days.\n{said}\n")
    assert [t["guaranteeDays"] for t in got.tiers] == [60]
    assert "refund scale" not in "\n".join(got.checks)


def test_levels_and_fees_the_document_does_not_say_stay_apart() -> None:
    levels = [
        rate(None, None, 18, remarks="Executive hires"),
        rate(None, None, 25, remarks="Director placements"),
    ]
    got = reading({"rates": levels}, "Executive 18%, Director 25%." + SAME)
    assert [t["feePercent"] for t in got.tiers] == ["18", "25"], "each for salaries only the recruiter knows"
    unsaid = [rate(None, None, 20), rate(None, None, 17, remarks="Exclusive")]
    got = reading({"rates": unsaid}, "The fee is 20%." + SAME)
    assert [t["feePercent"] for t in got.tiers] == ["20", None]
    assert any("Bola read 17%, which the document does not say" in c for c in got.checks)


def test_a_period_found_for_some_rates_only_is_told() -> None:
    text = "Up to 60,000: 15%. From 60,001: 20%. From 120,001: 25%"
    bands = [
        rate(None, 60000, 15),
        rate(60001, 120000, 20, guarantee=None),
        rate(120001, None, 25, guarantee=None),
    ]
    _, told = form(text, *bands)
    assert "The guarantee was found for some of the rates only: fill it in for rate 2 and 3" in told
    assert "how long the guarantee" not in told


def test_a_guarantee_longer_than_the_form_takes_goes_in_the_remarks() -> None:
    # An executive search's 18 months, beside 12 for the next level of service: it was dropped untold.
    text = "Ultimate 35%, 18 month guarantee. Elite 30%, 12 month guarantee."
    long = rate(None, None, 35, guarantee=months(18), remarks="Ultimate")
    got = reading({"rates": [long, rate(None, None, 30, guarantee=months(12), remarks="Elite")]}, text + SAME)
    assert [(t["guaranteeDays"], t["remarks"]) for t in got.tiers] == [
        (None, "Ultimate\nGuarantee: 18 months"),
        (360, "Elite"),
    ]
    assert "The guarantee of rate 1 is 18 months, more than the form's 365 days" in got.checks[0]
    assert not any("fill it in for rate 1" in c for c in got.checks), "it is in the remarks already"


def test_a_refund_by_the_week_is_not_a_line_a_percentage() -> None:
    scale = "\n".join(f"Week {n + 1} | {100 - 12.5 * n:g}%" for n in range(9))
    _, told = form(f"The fee is 20%.\n{scale}", rate(None, None, 20))
    lines = told.splitlines()
    assert len(lines) == 4
    assert lines[0] == "87.5% in “Week 2 | 87.5%” is in none of what was read"
    assert lines[3].startswith("So are 50%, 37.5%, 25% and 12.5%")
    assert "100%" not in told, "all of the fee back, never a fee"
    assert "none of what" not in form(f"The fee is 20%.\n{scale}", rate(None, None, 20), notes=scale)[1]


def test_payment_with_the_invoice_is_no_days() -> None:
    none = rate(None, None, 15, payment=days(0), guarantee=days(0))
    at_once = reading({"rates": [none]}, "Fee: 15%. Payment due upon presentation of invoice.")
    assert [(t["paymentTermsDays"], t["guaranteeDays"]) for t in at_once.tiers] == [(0, None)]
    unsaid = reading({"rates": [none]}, "Fee: 15%.")
    assert unsaid.tiers[0]["paymentTermsDays"] is None, "0 the document does not say"
    assert any("how many days the client has to pay" in c for c in unsaid.checks)


@pytest.mark.parametrize(
    ("sign", "code"),
    [
        ("RM", "MYR"),
        ("S$", "SGD"),
        ("Rp.", "IDR"),
        ("£", "GBP"),
        ("sgd", "SGD"),
        ("$", None),
        ("ringgit", None),
    ],
)
def test_a_currency_given_as_its_sign_is_its_code(sign: str, code: str | None) -> None:
    assert reading({"currency": sign}, "").currency == code


@pytest.mark.parametrize(
    ("text", "said"),
    [
        ("₹10,00,001", "1000001"),
        ("₹25 Lakhs", "2500000"),
        ("12.5 LPA", "1250000"),
        ("1 crore", "10000000"),
        ("Rp 120.000.001,-", "120000001"),
        ("Rp 120 juta", "120000000"),
        ("€60.000,50", "60000.50"),
        ("CHF 60'000", "60000"),
        ("RM 60, 000", "60000"),
        ("60-100K", "60000"),
        ("60 to RM100K", "60000"),
        ("20,000-29,999AED per month", "29999"),
        ("€ 5.000,- whichever is higher", "5000"),
        ("Salary (RM'000): 60", "60000"),
        ("17,5%", "17.5"),
        ("22½%", "22.5"),
        ("22 1/2 %", "22.5"),
        ("two and a half months", "2.5"),
        ("one-and-a-half months", "1.5"),
        ("half a month's salary", "0.5"),
        ("one hundred and twenty days", "120"),
        ("one hundred and fifty thousand ringgit", "150000"),
        ("seratus dua puluh hari", "120"),
        ("tiga puluh lima ribu", "35000"),
        ("dua belas bulan", "12"),
    ],
)
def test_the_ways_a_figure_is_written(text: str, said: str) -> None:
    assert Decimal(said) in numbers(text)


def test_a_figure_is_not_read_into_what_is_not_there() -> None:
    assert Decimal(1000) not in numbers("RM60,000")
    assert Decimal(6000) not in numbers("60,000 for 6 months")
    assert Decimal(33) not in numbers("three (3) months, three days")
    assert not in_thousands("RM60,000 and CHF 60'000")
    assert [p for p, _ in percentages("17,5% of the fee, 22½ per cent, 20 - 25%")] == [
        Decimal("17.5"),
        Decimal("22.5"),
        Decimal(25),
    ]
    over, under = limits(
        "Not more than 50,000; no less than 40,000; above RM60,000; >= 70K; < S$80K; di bawah RM90,000"
    )
    assert (over, under) == ({Decimal(60000)}, {Decimal(80000), Decimal(90000)})


def test_a_long_file_keeps_its_table_whole() -> None:
    filler = (
        "Any notice shall be given in writing not less than 14 days before, and 40% of it is payable.\n" * 40
    )
    rows = "SCHEDULE A\n" + "\n".join(" | ".join(row) for row in TABLE) + "\n"
    text = "MADE ON 3 March 2026\n" + filler * 12 + rows + filler * 12 + "SIGNED by the Client"
    got, cut = read_terms.shortened(text)
    assert cut
    assert len(got) <= read_terms.MAX_CHARS
    for line in ("MADE ON 3 March 2026", *(" | ".join(row) for row in TABLE), "SIGNED by the Client"):
        assert line in got.splitlines(), "cut between lines only"
    assert "[...]" in got, "the AI sees where some is left out"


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


def test_the_ai_is_told_how_the_forms_differ() -> None:
    asked = prompt("Northwind Trading", "Fee: 20%")
    for case in (
        "percentage of the fee itself is never a rate",
        "not exclusive",
        "minimum fee",
        "bySlice",
        "0 days",
    ):
        assert case in asked, case
    assert months(3) == {"count": 3, "unit": "months"}
