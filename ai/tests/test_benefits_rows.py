"""Facts the AI wrote in the wrong row of the benefits form, moved to their
own (benefits_rows.py). Made-up answers only."""

from __future__ import annotations

from typing import Any

import pytest

from hiringplug_ai.contracts import CompanyBenefitsTemplateItem
from hiringplug_ai.jobs.benefits_rows import denied, in_their_rows

ITEMS = [
    CompanyBenefitsTemplateItem.model_validate({"key": k, "label": label})
    for k, label in (
        ("annual_leave", "Annual leave"),
        ("other_leave", "Other leave"),
        ("medical", "Medical and insurance"),
        ("work_mode", "Work mode"),
        ("working_hours", "Working hours"),
        ("dental_optical", "Dental & optical"),
        ("special", "Special benefits"),
    )
]


def rows(values: dict[str, str], items: list[CompanyBenefitsTemplateItem] = ITEMS) -> dict[str, Any]:
    read = [{"key": k, "value": v, "remarks": None} for k, v in values.items()]
    return {b["key"]: b["value"] or b["remarks"] for b in in_their_rows(read, items)}


@pytest.mark.parametrize(
    ("written", "expected"),
    [
        (  # the owner's own finding: dental and optical said again under medical
            {"medical": "Outpatient: RM 1,500; Dental: RM 250", "dental_optical": "Dental: RM 250"},
            {"medical": "Outpatient: RM 1,500", "dental_optical": "Dental: RM 250"},
        ),
        (
            {"medical": "Outpatient: RM 1,500; Optical: RM 180"},
            {"medical": "Outpatient: RM 1,500", "dental_optical": "Optical: RM 180"},
        ),
        (
            {"medical": "Medical, dental and vision cover for the family", "dental_optical": "Dental"},
            {"medical": "Medical cover for the family", "dental_optical": "Dental"},
        ),
        (  # with no row of its own filled, the phrase is all there is
            {"medical": "Medical and dental cover"},
            {"medical": "Medical and dental cover"},
        ),
        (
            {"medical": "Group insurance; EPF and SOCSO"},
            {"medical": "Group insurance", "special": "EPF and SOCSO"},
        ),
        (
            {"annual_leave": "Unpaid leave: 30 days; 16 days a year"},
            {"annual_leave": "16 days a year", "other_leave": "Unpaid leave: 30 days"},
        ),
        (
            {"other_leave": "Paid time off: 20 days; Sick leave"},
            {"annual_leave": "Paid time off: 20 days", "other_leave": "Sick leave"},
        ),
        (
            {"dental_optical": "Dental: from the account; Flexi benefits account: RM 900 for gym, dental"},
            {
                "dental_optical": "Dental: from the account",
                "special": "Flexi benefits account: RM 900 for gym, dental",
            },
        ),
        (
            {"work_mode": "Summer: 4-day weeks", "working_hours": "Summer: 4-day weeks"},
            {"working_hours": "Summer: 4-day weeks"},
        ),
        (
            {
                "medical": "Paid medical fees",
                "dental_optical": "Paid dental fees",
                "special": "Paid medical and dental fees",
            },
            {"medical": "Paid medical fees", "dental_optical": "Paid dental fees"},
        ),
    ],
)
def test_each_fact_is_in_its_own_row(written: dict[str, str], expected: dict[str, str]) -> None:
    assert rows(written) == expected


def test_a_form_without_a_dental_row_keeps_dental_under_medical() -> None:
    items = [i for i in ITEMS if i.key != "dental_optical"]
    assert rows({"medical": "Outpatient; Dental: RM 250"}, items) == {"medical": "Outpatient; Dental: RM 250"}


def test_a_dental_part_of_a_broader_cover_stays_with_it() -> None:
    assert rows({"medical": "Accidental dental within hospital cover"}) == {
        "medical": "Accidental dental within hospital cover"
    }


def test_values_per_grade_move_to_their_row_too() -> None:
    grades = [
        {"grade": "Executive", "value": "Outpatient: RM 900; Dental: RM 200"},
        {"grade": "Manager", "value": "Outpatient: RM 1,400; Dental: RM 350"},
    ]
    got = in_their_rows([{"key": "medical", "value": None, "remarks": None, "byGrade": grades}], ITEMS)
    assert [[g["value"] for g in b["byGrade"]] for b in got] == [
        ["Outpatient: RM 900", "Outpatient: RM 1,400"],
        ["Dental: RM 200", "Dental: RM 350"],
    ]


def test_a_step_is_denied_only_when_the_text_says_so() -> None:
    assert denied("Reference check", "We do not ask for a reference check.")
    assert denied("Payslips + bonus slips", "Payslips are not needed")
    assert not denied("Reference check", "No bonus in the first year.\nReference check by HR")
