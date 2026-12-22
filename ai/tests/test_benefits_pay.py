"""The amounts of a text that are the job's pay (benefits_pay.py): never shown, and never hiding a
benefit's amount beside them. Made-up texts only."""

from __future__ import annotations

import pytest

from hiringplug_ai.jobs.benefits_check import missing
from hiringplug_ai.jobs.benefits_pay import masked

NOTHING = {"benefits": [], "preOffer": [], "notPlaced": ["-"]}


@pytest.mark.parametrize(
    ("line", "shown"),
    [
        (
            "Salary up to RM5,000, annual leave 14 days, medical RM 1,200, dental RM 300",
            "Salary up to \u2026, annual leave 14 days, medical RM 1,200, dental RM 300",
        ),
        ("RM 5,000 basic pay, phone RM 80", "\u2026 basic pay, phone RM 80"),
        ("Salary RM 5,000 (junior), senior RM 6,500", "Salary \u2026 (junior), senior \u2026"),
        ("RM 3,000 - 4,500 per month", "\u2026 per month"),
        ("Salary RM 5,000, club card RM 300", "Salary \u2026, club card RM 300"),
    ],
)
def test_only_the_pay_itself_is_left_out(line: str, shown: str) -> None:
    assert masked(line) == shown


@pytest.mark.parametrize(
    "line",
    [
        "Phone allowance RM 80 a month, paid with the salary",
        "Accident compensation up to RM 50,000",
        "Workmen's compensation: RM 9,000",
        "Petrol card: RM 300 - RM 500 a month",
        "Annual wage supplement: RM 2,000",
        "Salary advance up to RM 2,000",
    ],
)
def test_a_benefits_amount_is_never_taken_for_pay(line: str) -> None:
    assert masked(line) == line
    assert missing(line, NOTHING), "left out of the reading, so it is said"


def test_the_benefits_of_a_one_line_ad_are_looked_for() -> None:
    line = "Salary up to RM5,000, annual leave 14 days, medical RM 1,200, dental RM 300"
    [said] = missing(line, {**NOTHING, "notPlaced": ["Annual leave: 14 days"]})
    assert said.startswith("RM 1,200, RM 300 in ")
    assert "5,000" not in said
