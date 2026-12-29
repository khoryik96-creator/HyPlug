"""The figures and benefits a client's text gives, in English and Malay
(benefits_facts.py, benefits_names.py). Made-up texts only."""

from __future__ import annotations

import pytest

from hiringplug_ai.jobs.benefits_facts import Fact, facts_in, figures, given, in_digits, numbers_in
from hiringplug_ai.jobs.benefits_names import names_in, names_missing


def found(text: str) -> list[tuple[str, float]]:
    return [(f.kind, f.number) for f in facts_in(in_digits(text))]


@pytest.mark.parametrize(
    ("text", "facts"),
    [
        ("MYR 2,700 (single) / MYR 3,150 (married)", [("money", 2700), ("money", 3150)]),
        ("up to RM1.5k", [("money", 1500)]),
        ("Rs 12,50,000 a year", [("money", 1250000)]),
        ("45 sen per km", [("money", 0.45)]),
        ("\u00a3400 and 250 dirhams", [("money", 400), ("money", 250)]),
        ("sixteen (16) weeks", [("week", 16)]),
        ("tiga (3) bulan, 14 hari", [("month", 3), ("day", 14)]),
        ("one week off", [("week", 1)]),
        ("twenty-five working days, thirteen weeks", [("day", 25), ("week", 13)]),  # it read 5 days
        ("a 9-month term", [("month", 9)]),
        ("up to 5 unused days, or three unutilised days", [("day", 5), ("day", 3)]),
        ("14 / 18 / 22 days", [("day", 14), ("day", 18), ("day", 22)]),
        ("EPF 13% or 12 per cent", [("percent", 13), ("percent", 12)]),
        ("24 x monthly salary", [("times", 24)]),
        ("TRY 2 of our Sdn Bhd 5", []),  # no money, though both are currency codes
    ],
)
def test_a_figure_is_read_with_what_it_counts(text: str, facts: list[tuple[str, float]]) -> None:
    assert found(text) == facts


def test_a_count_in_digits_leaves_the_words_around_it() -> None:
    assert in_digits("within three (3) months, leave (14) days") == "within 3 months, leave 14 days"
    assert in_digits("from two (2) to twenty-one (21) days") == "from 2 to 21 days"


@pytest.mark.parametrize(
    ("text", "reading"),
    [
        ("2 years", "24 months"),
        ("two weeks", "14 days"),
        ("1 year", "an annual limit"),
        ("RM 1,500", "1500 a year"),
        ("RM 40", "RM40.00"),
    ],
)
def test_the_same_fact_said_another_way_is_given(text: str, reading: str) -> None:
    assert all(given(f, figures(reading)) for f in facts_in(in_digits(text)))


def test_a_small_figure_of_something_else_does_not_give_a_fact() -> None:
    assert not given(facts_in("5 days")[0], figures("RM 5 a meal; 5 instalments"))
    assert numbers_in("RM1,500 or 1.5k") == {1500}


def test_the_benefits_a_text_names_are_found_in_english_and_malay() -> None:
    assert names_in("Kemudahan: cuti tahunan, elaun makan, KWSP dan PERKESO") == [
        "Annual leave",
        "EPF",
        "SOCSO",
        "Meals",
    ]
    assert names_in("The Harbour Services Commission runs a hybrid cloud and system health checks") == []
    assert names_in("Pay scales follow the Harbour Pay Commission, now in force") == []
    assert names_in("Closed on the Sultan's Birthday; hours may change e.g. for childcare") == []
    assert names_in("A day off on the employee's birthday; childcare leave") == [
        "Birthday leave",
        "Childcare",
    ]


def test_a_benefit_named_but_not_read_is_missing_with_where_it_stands() -> None:
    text = "We offer yearly bonuses.\nOutpatient care for parents of single staff\nCompany laptop"
    missing = names_missing(text, ["Performance bonus", "Laptop"])
    assert [m.line for m in missing] == [
        "Outpatient cover is in the text but not in what was read: "
        "\u201cOutpatient care for parents of single staff\u201d"
    ]


def test_a_grades_code_is_no_money() -> None:
    assert facts_in("Levels 13A1 and S2 to S4") == []
    assert [f.number for f in facts_in("S$250 a year, US$40, A$35")] == [250, 40, 35]


def test_a_figure_is_read_where_it_stands_though_it_counts_days_elsewhere() -> None:
    # "hospital allowance: at most 30 days" hid that the age band "26-30" was read.
    read = figures("At most 30 days; ages 26-30: RM50.00, 31-35: RM63.00")
    assert given(Fact("30 tahun", "year", 30), read)
    assert not given(Fact("40 tahun", "year", 40), read)


def test_a_travel_claim_said_in_other_words_is_not_missing() -> None:
    text = "Staff may claim mileage for client visits"
    assert names_missing(text, ["Motor vehicle allowance: RM0.70 per kilometre"]) == []
    assert [m.name for m in names_missing(text, ["Parking"])] == ["Transport or travel"]


@pytest.mark.parametrize(
    ("text", "facts"),
    [
        ("MYR 3,000 (single) / 3,500 (married), reimbursed", [("money", 3000), ("money", 3500)]),
        ("RM500-1,000 a month", [("money", 500), ("money", 1000)]),
        ("RM 20k-50k", [("money", 20000), ("money", 50000)]),
        ("RM 80 / 100 / 120 a month", [("money", 80), ("money", 100), ("money", 120)]),
        ("500-1,000 MYR", [("money", 500), ("money", 1000)]),
        ("10-15%", [("percent", 10), ("percent", 15)]),
        ("12 to 13 per cent", [("percent", 12), ("percent", 13)]),
        ("14, 16 & 18 days", [("day", 14), ("day", 16), ("day", 18)]),
        # What only stands beside an amount is not one:
        ("RM 500, 14 days", [("money", 500), ("day", 14)]),
        ("RM 300 and 2 pax", [("money", 300)]),
        ("RM 100, 2026", [("money", 100)]),
        ("RM 1,000 to 3 employees", [("money", 1000)]),
        ("RM1,200/12 months", [("money", 1200)]),
    ],
)
def test_every_amount_of_a_range_or_a_list_is_one(text: str, facts: list[tuple[str, float]]) -> None:
    # Only the amount beside the currency was looked for: "MYR 3,000 (single) / 3,500 (married)" read as
    # "MYR 3,000" was not said, the very complaint this check is for.
    assert found(text) == facts
