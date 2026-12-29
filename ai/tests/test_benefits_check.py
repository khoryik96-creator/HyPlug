"""The benefits reader checks its own answer against the text (benefits_check.py):
facts left out or cut short are listed for the recruiter. Made-up text only."""

from __future__ import annotations

from typing import Any

from hiringplug_ai.jobs.benefits_check import MAX_CHECKS, checks, missing


def reading(*values: str, not_placed: list[str] | None = None, **graded: list[str]) -> dict[str, Any]:
    benefits: list[dict[str, Any]] = [
        {"key": f"k{i}", "value": v, "remarks": None} for i, v in enumerate(values)
    ]
    for key, by_grade in graded.items():
        grades = [{"grade": f"G{i}", "value": v} for i, v in enumerate(by_grade)]
        benefits.append({"key": key, "value": None, "remarks": None, "byGrade": grades})
    return {"benefits": benefits, "preOffer": [], "notPlaced": not_placed or []}


def test_an_amount_the_reading_dropped_is_listed_with_where_the_text_says_it() -> None:
    text = "Medical: RM 1,200 a year\nDental: RM 300 a year, self only"
    got = missing(text, reading("Medical: RM 1,200 a year"))
    assert got == ["RM 300 in “Dental: RM 300 a year, self only”"]


def test_nothing_is_listed_when_every_fact_is_read() -> None:
    text = (
        "Annual leave: 14 / 18 / 22 days by grade\n"
        "Medical: RM1.2k a year; EPF 13%; GPA 24x monthly basic\n"
        "Exam leave: 2 days per paper, 2 children covered"
    )
    got = missing(
        text,
        reading(
            "RM 1,200 a year",
            "Exam leave: 2 days per paper",
            not_placed=["EPF employer 13 percent", "24 x monthly basic"],
            annual_leave=["14 days", "18 days", "22 days"],
        ),
    )
    assert got == []


def test_a_small_number_needs_its_unit_to_count_as_read() -> None:
    text = "Exam leave: 2 days per paper"
    assert missing(text, reading("Up to 2 papers a year")) == ["2 days in “Exam leave: 2 days per paper”"]
    assert missing("Covers up to 2 children", reading("Medical: covers children")) == [], "no unit: no fact"


def test_a_married_figure_kept_apart_from_its_single_figure_is_listed() -> None:
    text = "Outpatient: RM 1,200 single / RM 2,000 married"
    got = missing(text, reading("Outpatient: RM 1,200 a year", not_placed=["Married staff: RM 2,000"]))
    assert got == [
        "RM 2,000 is not beside RM 1,200 in what was read: “Outpatient: RM 1,200 single / RM 2,000 married”"
    ]
    assert missing(text, reading("Outpatient: RM 1,200 (single) / RM 2,000 (married)")) == []


def test_a_salarys_amounts_are_never_checked_or_shown() -> None:
    text = "Basic salary RM 8,500 a month, reviewed yearly with a 5% increment"
    got = missing(text, reading("Medical: RM 1,200"))
    assert got == ["5% in “Basic salary … a month, reviewed yearly with a 5% increment”"]
    assert "8,500" not in got[0]
    assert missing("Basic is up to RM 3,900 | RM 3,100 (fresh graduate)", {}) == []
    assert missing("Basic dental cover up to RM 450", {}) != []


def test_a_wrapped_table_cell_is_shown_after_its_line() -> None:
    text = "AL increment      +1 day every 2 yrs of\n                  service, max 18 days"
    got = missing(text, reading("Annual leave: 14 days, +1 day every 2 yrs"))
    assert got == ["18 days in “AL increment +1 day every 2 yrs of service, max 18 days”"]


def test_a_long_paragraph_is_checked_sentence_by_sentence() -> None:
    lead = "Staff enjoy a generous package that the company reviews every year with the union. " * 3
    text = lead + "Claims older than 3 months will not be paid. Dental is RM 300 a year."
    got = missing(text, reading("Dental: RM 300 a year"))
    assert got == ["3 months in “Claims older than 3 months will not be paid.”"]


def test_what_did_not_fit_comes_first_and_the_list_stays_short() -> None:
    text = "\n".join(f"Perk {i}: RM {100 + i} a month" for i in range(MAX_CHECKS + 5))
    got = checks(text, reading(), ["Special benefits: the remarks ran past the form"])
    assert got[0] == "Special benefits: the remarks ran past the form"
    assert len(got) == MAX_CHECKS
    assert got[-1] == "…and 7 more: compare the reading with the text"


def test_a_range_summing_up_tiers_does_not_count_as_reading_the_last_tier() -> None:
    # Northwind's annual leave: "14 to 20 days, by length of service" with only two tiers in the
    # remarks; the top tier, 20 days above 5 years, was dropped and the range hid it (1.254.1).
    text = "Annual leave:\n- Below 2 yrs: 14 days\n- 2 to 5 yrs: 16 days\n- Above 5 yrs: 20 days"
    leave = {"key": "annual_leave", "value": "14 to 20 days, by length of service", "remarks": None}
    leave["remarks"] = "Below 2 years: 14 days; 2 to 5 years: 16 days"
    got = missing(text, {"benefits": [leave], "preOffer": [], "notPlaced": []})
    assert got == ["20 days in \u201c- Above 5 yrs: 20 days\u201d"]
    leave["remarks"] = "Below 2 years: 14 days; 2 to 5 years: 16 days; above 5 years: 20 days"
    assert missing(text, {"benefits": [leave], "preOffer": [], "notPlaced": []}) == []


def test_a_share_plan_read_under_its_short_name_is_not_listed() -> None:
    text = "* Stock options: ESOP grant after a year's service for the senior team"
    assert missing(text, reading("ESOP grant after a year's service for the senior team")) == []


def test_clause_numbers_and_a_list_of_contents_are_no_figures() -> None:
    # A union agreement laid out as a table: each clause's number was listed as a figure left out.
    text = (
        "PART 3 | LEAVE | 13\nClause 14 | Sick leave | 17\nClause 15 | Family leave | 19\n\n"
        "14.2 | Sick leave: 10 days a year\n14.13 | Leave may be saved up to 40 days"
    )
    assert missing(text, reading("Sick leave: 10 days a year; up to 40 days saved")) == []
    assert missing(text, reading("Sick leave: 10 days a year")) == [
        "40 days in “14.13 | Leave may be saved up to 40 days”"
    ]


def test_the_number_of_a_heading_counts_no_hours_or_days() -> None:
    # "4.6 hours" was listed, of a handbook's "4.6 Working hours and flexible work".
    text = (
        "4.5 Rest days\nTwo days a week.\n4.6 Working hours and flexible work\n8 hours a day, Monday to "
        "Friday.\n4.7 Days in lieu\nOne day for each public holiday worked."
    )
    assert missing(text, reading("8 hours a day; 2 days off a week; 1 day in lieu")) == []
    # A figure at the start of a line that counts something is one, with no heading before or after it.
    text = "Working time\n7.5 Hours a day\n37.5 Hours a week"
    assert missing(text, reading("7.5 hours a day")) == ["37.5 Hours in “37.5 Hours a week”"]


def test_rows_of_amounts_whose_columns_were_lost_are_one_line() -> None:
    text = "Premiums a year by age\n" + "\n".join(
        f"{a} to {a + 4} ${a * 7}.50 ${a * 5}.25 ${a * 3}.10" for a in range(31, 60, 5)
    )
    got = missing(text, reading("Group cover: premiums by age"))
    assert len(got) == 1
    assert "rows of a table, from “31 to 35 $217.50" in got[0]


def test_the_second_amount_of_a_pair_or_a_range_cut_short_is_listed() -> None:
    pair = missing("Medical: MYR 3,000 (single) / 3,500 (married)", reading("Medical: MYR 3,000"))
    assert len(pair) == 1
    assert "3,500" in pair[0]
    assert missing("Travel claim: RM500-1,000 a month", reading("RM500 a month"))
    assert missing("Employer's EPF 12-15%", reading("EPF: 15%"))
    assert missing("Leave: 14, 16 & 18 days", reading("18 days"))
    apart = reading("Medical: MYR 3,000", not_placed=["Married: MYR 3,500"])
    assert "not beside" in missing("Medical: MYR 3,000 (single) / 3,500 (married)", apart)[0]


def test_a_range_of_amounts_is_no_phone_number() -> None:
    assert missing("Dental: RM 200-300 a year", reading("Dental"))
    assert missing("Dental: RM 300-1200 a year", reading("Dental: covered"))
    assert missing("Dental: 300-1200 MYR a year", reading("Dental: covered"))
    text = "Medical cover: call 03-7712 3456 or +60 12 345 6789"
    assert missing(text, reading("Medical")) == []


def test_a_period_of_its_own_kind_is_listed_when_no_item_gives_it() -> None:
    # "each pay period" read as "monthly": what it costs the employee a year reads wrong.
    text = "Medical insurance: S$ 40 is deducted each pay period"
    [line] = checks(text, reading("Medical insurance: S$ 40, monthly payroll deduction"), [])
    assert line.startswith("“each pay period” is not in what was read")
    assert checks(text, reading("Medical insurance: S$ 40 deducted each pay period"), []) == []
