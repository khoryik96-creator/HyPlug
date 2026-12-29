"""The AI's answer of a client's benefits mapped to the form (benefits_answer.py):
nothing it read is dropped quietly. Made-up answers only; no AI is called."""

from __future__ import annotations

from typing import Any

from hiringplug_ai.jobs.benefits_answer import NOT_PLACED_MAX, REMARKS_MAX, VALUE_MAX, fitted, mapped

from .test_read_benefits import job

TEMPLATE = [
    {"key": "annual_leave", "label": "Annual leave"},
    {"key": "medical", "label": "Medical and insurance"},
    {"key": "dental_optical", "label": "Dental & optical"},
    {"key": "special", "label": "Special benefits"},
]


def read(answer: dict[str, Any], grades: list[str] | None = None) -> tuple[dict[str, Any], list[str]]:
    """The form as it is filled in, and what the recruiter is told of it."""
    payload = job(benefits=TEMPLATE, grades=grades or [])
    found, notes = mapped(answer, payload)
    shown, cut = fitted(found, {it.key: it.label for it in [*payload.benefits, *payload.preOffer]})
    return shown, [*cut, *notes]


def item(reading: dict[str, Any], key: str) -> dict[str, Any]:
    found: dict[str, Any] = next(b for b in reading["benefits"] if b["key"] == key)
    return found


def test_an_item_written_twice_is_joined_not_cut_to_its_first_entry() -> None:
    # Bluewater's list: the AI split medical into two entries and the second (GHS) was dropped.
    got, _ = read(
        {
            "benefits": [
                {"key": "medical", "value": "Outpatient: RM 1,200 a year", "remarks": "Panel clinics"},
                {"key": "medical", "value": "GHS: RM 150 room and board a night", "remarks": None},
            ]
        }
    )
    medical = item(got, "medical")
    assert medical["value"] == "Outpatient: RM 1,200 a year; GHS: RM 150 room and board a night"
    assert medical["remarks"] == "Panel clinics"
    assert len(got["benefits"]) == 1


def test_the_items_own_name_is_not_said_beside_its_value() -> None:
    # A union agreement read in parts: the next part only named the leave again.
    entries = [{"key": "annual_leave", "value": v} for v in ("19 days a year", "Annual holidays")]
    assert item(read({"benefits": entries})[0], "annual_leave")["value"] == "19 days a year"
    assert item(read({"benefits": entries[1:]})[0], "annual_leave")["value"] == "Annual holidays"


def test_a_value_beside_values_per_grade_moves_to_the_remarks() -> None:
    answer = {
        "grades": ["Executive", "Manager"],
        "benefits": [
            {
                "key": "medical",
                "value": "Claimed with original receipts",
                "byGrade": [
                    {"grade": "Executive", "value": "RM 1,200 a year"},
                    {"grade": "Manager", "value": "RM 1,800 a year"},
                ],
            }
        ],
    }
    medical = item(read(answer)[0], "medical")
    assert medical["value"] is None, "the form keeps a value per grade or a value"
    assert medical["remarks"] == "Claimed with original receipts", "never dropped"
    assert [g["value"] for g in medical["byGrade"]] == ["RM 1,200 a year", "RM 1,800 a year"]


def test_a_value_that_only_sums_up_the_grades_is_not_said_again() -> None:
    answer = {
        "grades": ["Executive", "Manager"],
        "benefits": [
            {
                "key": "annual_leave",
                "value": "14 to 18 days, by grade",
                "byGrade": [
                    {"grade": "Executive", "value": "14 days"},
                    {"grade": "Manager", "value": "18 days"},
                ],
            }
        ],
    }
    leave = item(read(answer)[0], "annual_leave")
    assert leave["value"] is None
    assert leave["remarks"] is None, "the range only repeats the grades' values"


def test_a_value_summing_up_the_grades_keeps_only_what_every_grade_shares() -> None:
    # The AI wrote each item twice, as a value naming every grade and as values per grade; the
    # whole value went to the remarks ("(E1-E3)" read as figures the grades did not say).
    answer = {
        "grades": ["Executive (E1-E3)", "Manager (M1-M2)"],
        "benefits": [
            {
                "key": "medical",
                "value": "GHS: RM150 per night (Executive (E1-E3)) / RM250 per night (Manager (M1-M2)); "
                "GHS covers children below 21 (all grades)",
                "byGrade": [
                    {"grade": "Executive (E1-E3)", "value": "GHS: RM150 per night"},
                    {"grade": "Manager (M1-M2)", "value": "GHS: RM250 per night"},
                ],
            }
        ],
    }
    medical = item(read(answer)[0], "medical")
    assert medical["remarks"] == "GHS covers children below 21 (all grades)"


def test_values_per_grade_without_a_grade_list_are_written_out() -> None:
    # Hollowfern's ESOS: one grade named, no grade list: the value was dropped with the grade.
    got, _ = read(
        {"benefits": [{"key": "special", "byGrade": [{"grade": "Senior Manager", "value": "ESOS"}]}]}
    )
    special = item(got, "special")
    assert special["value"] == "Senior Manager: ESOS"
    assert "byGrade" not in special
    assert got["grades"] == []
    answer = {
        "grades": ["Executive", "Manager"],
        "benefits": [
            {
                "key": "annual_leave",
                "byGrade": [
                    {"grade": "Executive", "value": "14 days"},
                    {"grade": "Manager", "value": "18 days"},
                    {"grade": "Director", "value": "25 days"},
                ],
            }
        ],
    }
    leave = item(read(answer)[0], "annual_leave")
    assert leave["remarks"] == "Director: 25 days", "a grade not in the list is kept in words"


def test_a_dash_for_a_grade_is_not_a_value() -> None:
    answer = {
        "grades": ["Executive", "Manager"],
        "benefits": [
            {
                "key": "special",
                "byGrade": [
                    {"grade": "Executive", "value": "-"},
                    {"grade": "Manager", "value": "Car allowance: RM 900 a month"},
                ],
            }
        ],
    }
    special = item(read(answer)[0], "special")
    assert special["byGrade"] == [{"grade": "Manager", "value": "Car allowance: RM 900 a month"}]


def test_the_same_value_for_every_grade_is_one_value() -> None:
    answer = {
        "grades": ["Executive", "Manager"],
        "benefits": [
            {
                "key": "annual_leave",
                "byGrade": [{"grade": "Executive", "value": "1 day"}, {"grade": "Manager", "value": "1 day"}],
            },
            {
                "key": "medical",
                "byGrade": [
                    {"grade": "Executive", "value": "RM 500"},
                    {"grade": "Manager", "value": "RM 800"},
                ],
            },
        ],
    }
    got, _ = read(answer)
    assert item(got, "annual_leave") == {"key": "annual_leave", "value": "1 day", "remarks": None}
    assert got["grades"] == ["Executive", "Manager"]


def test_grades_written_in_capitals_are_spelt_as_the_company_does() -> None:
    answer = {
        "grades": ["EXECUTIVE (E1-E3)", "SENIOR MANAGER (S1-S2)"],
        "benefits": [
            {
                "key": "annual_leave",
                "byGrade": [
                    {"grade": "EXECUTIVE (E1-E3)", "value": "14 days"},
                    {"grade": "SENIOR MANAGER (S1-S2)", "value": "21 days"},
                ],
            }
        ],
    }
    got, _ = read(answer)
    assert got["grades"] == ["Executive (E1-E3)", "Senior Manager (S1-S2)"]
    assert [g["grade"] for g in item(got, "annual_leave")["byGrade"]] == got["grades"]
    saved, _ = read(answer, grades=["Executive (e1-e3)"])
    assert saved["grades"][0] == "Executive (e1-e3)", "a grade the company has keeps its spelling"


def test_a_saved_grade_given_values_without_being_listed_is_kept() -> None:
    answer = {
        "grades": ["Executive"],
        "benefits": [
            {
                "key": "annual_leave",
                "byGrade": [
                    {"grade": "Executive", "value": "14 days"},
                    {"grade": "Manager", "value": "18 days"},
                ],
            }
        ],
    }
    got, _ = read(answer, grades=["Executive", "Manager"])
    assert got["grades"] == ["Executive", "Manager"]
    assert len(item(got, "annual_leave")["byGrade"]) == 2


def test_remarks_saying_the_value_again_are_left_out() -> None:
    answer = {
        "benefits": [
            {
                "key": "dental_optical",
                "value": "Dental: RM 300 a year",
                "remarks": "Dental: RM 300 a year; self only",
            }
        ]
    }
    assert item(read(answer)[0], "dental_optical")["remarks"] == "self only"


def test_a_fact_not_placed_already_in_an_item_is_not_listed_twice() -> None:
    answer = {
        "benefits": [{"key": "special", "value": "Free parking at the office"}],
        "notPlaced": ["Free parking", "Probation: 3 months", "probation:  3 months", " "],
    }
    assert read(answer)[0]["notPlaced"] == ["Probation: 3 months"]


def test_many_facts_not_placed_are_all_kept_and_more_than_the_form_shows_are_said() -> None:
    facts = [f"Note {i}: made-up clause number {i}" for i in range(NOT_PLACED_MAX + 3)]
    got, notes = read({"notPlaced": facts})
    assert len(got["notPlaced"]) == NOT_PLACED_MAX, "10 dropped the eleventh quietly"
    assert notes == ["3 more facts not placed were left out"]


def test_a_value_too_long_for_the_form_moves_its_end_to_the_remarks() -> None:
    parts = [f"Cover {i}: RM {i},000 a year for the employee and family" for i in range(90)]
    got, notes = read({"benefits": [{"key": "medical", "value": "; ".join(parts), "remarks": "Panel only"}]})
    medical = item(got, "medical")
    assert len(medical["value"]) <= VALUE_MAX
    assert medical["remarks"].endswith("Panel only")
    assert "Cover 89" in medical["remarks"], "nothing cut: the rest is in the remarks"
    assert notes == []


def test_what_runs_past_the_form_is_cut_and_said() -> None:
    clauses = [f"Clause {i}: made-up condition number {i}" for i in range(260)]
    got, notes = read(
        {"benefits": [{"key": "special", "value": "Perks", "remarks": "; ".join(clauses)}]},
    )
    remarks = item(got, "special")["remarks"]
    assert len(remarks) <= REMARKS_MAX
    last = int(remarks.rsplit(" ", 1)[1])
    assert remarks.endswith(clauses[last]), "cut between two clauses"
    assert len(notes) == 1
    assert notes[0].startswith("Special benefits: the remarks ran past the 8,000 characters the form takes")
    assert f"from \u201cClause {last + 1}: made-up" in notes[0], "where the missing part starts"


def test_the_form_takes_a_long_schedule_whole() -> None:
    # An insurance schedule of six plans ran past the 1,000 characters a value took, and its last plans
    # were cut (1.254.1).
    plans = "; ".join(
        f"Plan {p}: " + ", ".join(f"cover {c} RM {p}{c}00" for c in range(1, 12)) for p in range(1, 7)
    )
    assert 1000 < len(plans) <= VALUE_MAX
    got, notes = read({"benefits": [{"key": "medical", "value": plans}]})
    assert (item(got, "medical")["value"], notes) == (plans, [])


def test_a_figure_two_plans_share_stays_under_both() -> None:
    # The second plan's "ward RM 200 a day" was dropped as said already.
    value = "Plan 1: ward RM 200 a day; surgery RM 9,000; Plan 2: ward RM 200 a day; surgery RM 6,000"
    remarks = "Plan 2: accident RM 400; ward RM 200 a day"
    got, _ = read({"benefits": [{"key": "medical", "value": value, "remarks": remarks}]})
    assert item(got, "medical")["value"] == value
    assert item(got, "medical")["remarks"] == remarks


def test_a_step_the_text_never_denies_is_not_a_no() -> None:
    answer = {
        "preOffer": [{"key": "background_check", "applies": False}, {"key": "payslips", "applies": False}]
    }
    got, _ = mapped(answer, job(benefits=TEMPLATE), "Payslips are not needed. Annual leave: 15 days.")
    assert got["preOffer"] == [{"key": "payslips", "applies": False, "remarks": None}]


def test_what_only_says_nothing_is_said_is_not_filled_in() -> None:
    answer = {
        "benefits": [
            {"key": "special", "value": "Not stated"},
            {"key": "medical", "value": "Group cover", "remarks": "Limit not specified"},
        ]
    }
    got, _ = read(answer)
    assert got["benefits"] == [{"key": "medical", "value": "Group cover", "remarks": None}]


def test_remarks_naming_a_grade_go_when_that_grades_own_value_says_it() -> None:
    # Northwind's grade matrix: the AI repeated each grade's leave in the remarks, "(Executive)" after it.
    grades = ["Executive (E1-E3)", "Manager (M1-M2)"]
    answer = {
        "grades": grades,
        "benefits": [
            {
                "key": "annual_leave",
                "byGrade": [
                    {"grade": grades[0], "value": "14 days; +1 day every 2 yrs of service, max 18 days"},
                    {"grade": grades[1], "value": "18 days; +1 day every 2 yrs of service, max 22 days"},
                ],
                "remarks": "+1 day every 2 yrs of service, max 18 days (Executive); "
                "+1 day every 2 yrs of service, max 22 days (Manager); "
                "max 18 days (Manager); carry forward 5 days (all grades); "
                "forfeited if not taken by 31 Mar (Senior); pro-rated in the year of joining",
            }
        ],
    }
    leave = item(read(answer, grades)[0], "annual_leave")
    assert leave["remarks"] == (
        "max 18 days (Manager); carry forward 5 days (all grades); "
        "forfeited if not taken by 31 Mar (Senior); pro-rated in the year of joining"
    ), "only what the named grade's own value says goes: the rest is kept, never lost"


def test_a_value_written_grade_by_grade_is_shown_by_grade() -> None:
    # A matrix with three benefits by grade had medical in one long value, each grade's covers in a row.
    answer = {
        "grades": ["Executive", "Manager"],
        "benefits": [
            {"key": "medical", "value": "EXECUTIVE: clinic RM900 a year. MANAGER: clinic RM1,400 a year"},
        ],
    }
    got = read(answer)[0]
    assert got["grades"] == ["Executive", "Manager"]
    medical = item(got, "medical")
    assert medical["value"] is None
    assert medical["byGrade"] == [
        {"grade": "Executive", "value": "clinic RM900 a year"},
        {"grade": "Manager", "value": "clinic RM1,400 a year"},
    ]


def test_a_tier_two_groups_share_is_kept_under_both() -> None:
    # The drivers' last tier went with a bare "Annual leave" beside the value: the office's says the same.
    value = "Office staff: Year 1: 14 days; Year 5: 18 days; Drivers: Year 1: 12 days; Year 5: 18 days"
    entries = [{"key": "annual_leave", "value": v} for v in ("Annual leave", value)]
    assert item(read({"benefits": entries})[0], "annual_leave")["value"] == value
